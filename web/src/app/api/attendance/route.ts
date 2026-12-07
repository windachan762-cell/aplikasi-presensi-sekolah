import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, requireTeach, requireUser, err } from "@/lib/api-server";
import { savePhoto } from "@/lib/blob";
import { type Attendance, type JenisPresensi, type SelesaiJenis } from "@/lib/types";
import { newId, query, queryOne, run } from "@/lib/db";
import { ensureSelesaiColumns } from "@/lib/selesai-server";
import { ensurePiketColumns } from "@/lib/piket-server";
import { ensureTolakColumns } from "@/lib/tolak-server";
import { jamTitik, jpEfektif, selesaiEfektif } from "@/lib/selesai";
import { kirimPush, userIdsUntukTeacherRow } from "@/lib/notifikasi-server";
import { loadSettings } from "@/lib/honor-server";
import { rp } from "@/lib/format";
import { liburAktifHariIni } from "@/lib/holidays-server";
import { labelRentang } from "@/lib/periode";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function mapRow(r: Record<string, unknown>): Attendance {
  const base = {
    id: String(r.id),
    teacher_id: String(r.teacher_id),
    assignment_id: (r.assignment_id as string) || null,
    date: String(r.date),
    start_time: String(r.start_time).slice(0, 5),
    end_time: String(r.end_time).slice(0, 5),
    jp: Number(r.jp) || 0,
    material: (r.material as string) || null,
    room: (r.room as string) || null,
    photo_url: (r.photo_url as string) || null,
    submitted_at: String(r.submitted_at),
    status: r.status as Attendance["status"],
    reviewed_by: (r.reviewed_by as string) || null,
    reviewed_at: (r.reviewed_at as string) || null,
    review_note: (r.review_note as string) || null,
    alasan_tolak: (r.alasan_tolak as string) || null,
    selesai_jenis: (r.selesai_jenis as SelesaiJenis) || null,
    selesai_at: (r.selesai_at as string) || null,
    jp_aktual: r.jp_aktual == null ? null : Number(r.jp_aktual),
    alasan_dini: (r.alasan_dini as string) || null,
    menit_awal: r.menit_awal == null ? null : Number(r.menit_awal),
    toleransi_menit: r.toleransi_menit == null ? null : Number(r.toleransi_menit),
    // Presensi piket: baris lama tanpa kolom terbaca 'mengajar'.
    jenis: (r.jenis === "piket" ? "piket" : "mengajar") as JenisPresensi,
    guru_diganti_id: (r.guru_diganti_id as string) || null,
    guru_diganti_nama: (r.guru_diganti_nama as string) || null,
    alasan_piket: (r.alasan_piket as string) || null,
    mapel_label:
      r.asg_jenjang && r.asg_subject ? `${r.asg_jenjang} — ${r.asg_subject}` : null,
  };
  // Status selesai EFEKTIF dihitung di server (termasuk 'otomatis'
  // malas) agar semua layar membaca angka yang sama.
  return { ...base, selesai_efektif: selesaiEfektif(base) };
}

/**
 * Daftar absensi berdasarkan akses efektif: admin (terdeteksi): semua,
 * bisa saring ?status=&from=&to=&teacher_id=. Akun yang bisa mengajar
 * (tertaut data guru, termasuk admin yang mengajar): hanya miliknya.
 */
export async function GET(req: NextRequest) {
  const r = await requireUser();
  if ("res" in r) return r.res;
  await ensureSelesaiColumns();
  await ensurePiketColumns();
  await ensureTolakColumns();
  const sp = req.nextUrl.searchParams;
  const conds: string[] = [];
  const args: (string | number)[] = [];
  if (!r.access.isAdmin) {
    if (!r.access.canTeach) return err("Akun ini tidak punya akses presensi.", 403);
    conds.push("a.teacher_id = ?");
    args.push(r.access.teacherId as string);
  } else if (sp.get("teacher_id")) {
    conds.push("a.teacher_id = ?");
    args.push(sp.get("teacher_id") as string);
  }
  if (sp.get("status")) {
    conds.push("a.status = ?");
    args.push(sp.get("status") as string);
  }
  if (sp.get("date")) {
    conds.push("a.date = ?");
    args.push(sp.get("date") as string);
  }
  if (sp.get("from")) {
    conds.push("a.date >= ?");
    args.push(sp.get("from") as string);
  }
  if (sp.get("to")) {
    conds.push("a.date < ?");
    args.push(sp.get("to") as string);
  }
  const where = conds.length ? `WHERE ${conds.join(" AND ")}` : "";
  // Join nama guru yang diganti (piket) + label mapel ajar sesi ini —
  // mapel sesi piket milik guru yang diganti, jadi label harus datang
  // dari join server, bukan dari daftar mapel milik si pengirim.
  const rows = await query(
    `SELECT a.*, dg.full_name AS guru_diganti_nama,
            ta.jenjang AS asg_jenjang, ta.subject AS asg_subject
     FROM attendance a
     LEFT JOIN users dg ON dg.id = a.guru_diganti_id
     LEFT JOIN teaching_assignments ta ON ta.id = a.assignment_id
     ${where} ORDER BY a.date DESC, a.submitted_at DESC LIMIT 500`,
    args
  );
  return NextResponse.json({ attendance: rows.map(mapRow) });
}

/**
 * Kirim absensi guru (multipart: foto WAJIB + data sesi).
 * Foto disimpan privat (Vercel Blob / fallback lokal) — yang masuk
 * database hanya pathname-nya, bukan URL publik.
 */
export async function POST(req: NextRequest) {
  // Boleh dipakai akun apa pun yang TERDETEKSI bisa mengajar (tertaut ke
  // data guru) — termasuk admin yang juga mengajar. Admin tanpa tautan
  // guru ditolak di requireTeach.
  const r = await requireTeach();
  if ("res" in r) return r.res;
  await ensurePiketColumns();
  await ensureSelesaiColumns();
  const myTeacherId = r.access.teacherId as string;

  /* ----- Penjaga LIBUR (fitur 2026-12-07) -----
   * Selama hari ini (WIB) berada dalam rentang libur mana pun,
   * presensi BARU — mengajar maupun piket, keduanya lewat POST ini —
   * DITOLAK. Pesan membawa keterangan libur persis tulisan admin.
   * Menyelesaikan sesi yang sudah berjalan TIDAK lewat sini (rute
   * [id]/selesai) sehingga tetap boleh selama libur. */
  const libur = await liburAktifHariIni();
  if (libur) {
    return err(
      `Presensi tidak bisa dikirim karena sedang libur (${labelRentang(
        libur.tanggal_mulai,
        libur.tanggal_selesai
      )}). Keterangan dari admin: ${libur.keterangan}`,
      403
    );
  }

  /* ----- Penjaga SATU SESI AKTIF (aturan user 6 Des malam) -----
   * Satu guru hanya boleh punya SATU sesi yang belum selesai —
   * mengajar maupun piket sama-sama memblokir presensi berikutnya.
   * "Belum selesai" memakai definisi selesaiEfektif yang sama
   * dengan seluruh aplikasi: belum ditandai selesai manual/dini
   * DAN akhir terencananya belum lewat (sesi lewat jamnya berstatus
   * efektif 'otomatis' → TIDAK memblokir). Sesi yang DITOLAK admin
   * juga tidak memblokir. Penjaga ini di server (penjaga utama);
   * banner di form hanya pembantu. */
  const kandidat = await query(
    `SELECT a.*, ta.jenjang AS asg_jenjang, ta.subject AS asg_subject
     FROM attendance a
     LEFT JOIN teaching_assignments ta ON ta.id = a.assignment_id
     WHERE a.teacher_id = ? AND a.status != 'tolak' AND a.selesai_jenis IS NULL
     ORDER BY a.date ASC, a.start_time ASC`,
    [myTeacherId]
  );
  const sesiAktif = kandidat.find(
    (row) =>
      selesaiEfektif({
        date: String(row.date),
        end_time: String(row.end_time),
        selesai_jenis: row.selesai_jenis,
      }) === null
  );
  if (sesiAktif) {
    const label =
      sesiAktif.asg_jenjang && sesiAktif.asg_subject
        ? `${sesiAktif.asg_jenjang} — ${sesiAktif.asg_subject}`
        : sesiAktif.jenis === "piket"
          ? "Piket"
          : "Mengajar";
    return err(
      `Anda masih punya sesi yang belum selesai (${label} · sampai ${jamTitik(String(sesiAktif.end_time))} WIB). Selesaikan dulu sesi itu untuk presensi lagi.`,
      409
    );
  }
  const form = await req.formData().catch(() => null);
  if (!form) return err("Data presensi tidak valid.");
  const photo = form.get("photo");
  if (!(photo instanceof File) || photo.size === 0) {
    return err("Foto bukti mengajar wajib dilampirkan — tanpa foto, presensi tidak bisa dikirim.");
  }
  if (!photo.type.startsWith("image/")) return err("Berkas harus berupa foto/gambar.");
  const assignment_id = String(form.get("assignment_id") || "") || null;
  const date = String(form.get("date") || "");
  const start_time = String(form.get("start_time") || "");
  const end_time = String(form.get("end_time") || "");
  const jp = Number(form.get("jp") || 0);
  if (!date || !start_time || !end_time || end_time <= start_time) {
    return err("Tanggal/jam tidak valid — pukul selesai harus lebih akhir dari pukul mulai.");
  }
  if (!Number.isInteger(jp) || jp < 1 || jp > 8) return err("Jumlah JP harus 1–8.");

  /* ----- Jenis presensi: mengajar biasa vs PIKET (pengganti) ----- */
  const jenisRaw = String(form.get("jenis") || "mengajar");
  if (jenisRaw !== "mengajar" && jenisRaw !== "piket") {
    return err("Jenis presensi tidak valid.");
  }
  const jenis = jenisRaw as JenisPresensi;
  let guru_diganti_id: string | null = null;
  let alasan_piket: string | null = null;
  if (jenis === "piket") {
    guru_diganti_id = String(form.get("guru_diganti_id") || "") || null;
    alasan_piket = String(form.get("alasan_piket") || "").trim() || null;
    if (!guru_diganti_id) {
      return err("Presensi piket wajib memilih guru yang digantikan.");
    }
    if (guru_diganti_id === myTeacherId) {
      return err("Anda tidak bisa menggantikan diri sendiri — pilih guru lain yang berhalangan.", 422);
    }
    const target = await queryOne("SELECT id FROM users WHERE id = ?", [guru_diganti_id]);
    if (!target) return err("Guru yang digantikan tidak ditemukan.", 422);
    if (!alasan_piket) {
      return err("Presensi piket wajib mengisi alasan kenapa guru tersebut digantikan.");
    }
    if (alasan_piket.length > 500) {
      return err("Alasan menggantikan maksimal 500 karakter.");
    }
  }

  if (assignment_id) {
    if (jenis === "piket") {
      // Mapel sesi piket adalah mapel MILIK guru yang diganti. Jalan
      // cadangan (guru yang diganti belum punya mapel terdaftar):
      // mapel milik pengganti sendiri juga diterima. Mapel guru
      // ketiga mana pun ditolak.
      const asg = await queryOne(
        "SELECT id FROM teaching_assignments WHERE id = ? AND teacher_id IN (?, ?)",
        [assignment_id, guru_diganti_id as string, myTeacherId]
      );
      if (!asg) return err("Mapel ajar tidak ditemukan untuk guru yang digantikan.", 422);
    } else {
      const asg = await queryOne(
        "SELECT id FROM teaching_assignments WHERE id = ? AND teacher_id = ?",
        [assignment_id, myTeacherId]
      );
      if (!asg) return err("Mapel ajar tidak ditemukan untuk akun ini.", 422);
    }
  }
  const buf = Buffer.from(await photo.arrayBuffer());
  // Nama berkas dari klien sudah berbentuk baku "Bukti Presensi {Nama
  // Guru} {tanggal} {jam}.jpg" — pakai nama itu sebagai nama simpanan.
  // Sanitasi ulang di server: buang pemisah path & karakter ilegal,
  // rapatkan spasi, batasi panjang. Jatuh ke pola lama hanya bila nama
  // dari klien tidak layak pakai.
  const rawBase = (photo.name || "").split(/[\\/]/).pop() || "";
  const cleanName = rawBase.replace(/[/\\?%*:|"<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 180);
  const ext = (photo.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
  const filename =
    cleanName.length >= 5 && cleanName.toLowerCase().endsWith(`.${ext}`)
      ? cleanName
      : `${r.user.id}-${date}.${ext}`;
  const photo_url = await savePhoto(buf, filename, photo.type);
  const id = newId();
  await run(
    `INSERT INTO attendance (id, teacher_id, assignment_id, date, start_time, end_time, jp, material, room, photo_url, status, jenis, guru_diganti_id, alasan_piket)
     VALUES (?,?,?,?,?,?,?,?,?,?, 'menunggu', ?, ?, ?)`,
    [
      id,
      myTeacherId,
      assignment_id,
      date,
      start_time,
      end_time,
      jp,
      String(form.get("material") || "") || null,
      String(form.get("room") || "") || null,
      photo_url,
      jenis,
      guru_diganti_id,
      alasan_piket,
    ]
  );
  /* Notifikasi push ke semua admin: presensi baru menunggu
   * verifikasi. kirimPush tidak pernah melempar — kegagalan
   * notifikasi TIDAK boleh menggagalkan pengiriman presensi. */
  try {
    const asg = assignment_id
      ? await queryOne(
          "SELECT jenjang, subject FROM teaching_assignments WHERE id = ?",
          [assignment_id]
        )
      : null;
    const labelMapel = asg
      ? `${String(asg.subject)} — ${String(asg.jenjang)}`
      : jenis === "piket"
        ? "Piket"
        : "Mengajar";
    await kirimPush({
      kePeran: "admin",
      jenis: "presensi_menunggu",
      judul: "Presensi menunggu verifikasi",
      isi: `${r.user.full_name} mengirim presensi ${labelMapel} · ${jp} JP (${jamTitik(start_time)}–${jamTitik(end_time)}). Ketuk untuk memeriksa & menyetujui.`,
      url: "/admin/verifikasi",
    });
  } catch (e) {
    console.error("[notifikasi] pemicu presensi_menunggu gagal:", e);
  }
  return NextResponse.json({ ok: true, id });
}

/** Keputusan admin: ACC ('acc') / Tolak ('tolak').
 *  Tolak boleh membawa `alasan_tolak` tertulis (OPSIONAL — admin bisa
 *  menolak tanpa alasan): teks di-trim, spasi ganda dirapikan, dan
 *  divalidasi di server maksimal 500 karakter (lebih → 422). ACC
 *  selalu membersihkan alasan_tolak menjadi NULL. */
export async function PATCH(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  await ensureTolakColumns();
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const id = String(b.id || "");
  const status = String(b.status || "");
  if (!id || !["acc", "tolak"].includes(status)) return err("Keputusan tidak valid.");
  let alasanTolak: string | null = null;
  if (status === "tolak") {
    const mentah = typeof b.alasan_tolak === "string" ? b.alasan_tolak : "";
    const rapi = mentah.trim().replace(/\s+/g, " ");
    if (rapi.length > 500) {
      return err("Alasan penolakan maksimal 500 karakter.", 422);
    }
    alasanTolak = rapi || null;
  }
  await run(
    "UPDATE attendance SET status = ?, reviewed_by = ?, reviewed_at = datetime('now'), review_note = ?, alasan_tolak = ? WHERE id = ?",
    [status, r.user.id, b.note ? String(b.note) : null, alasanTolak, id]
  );
  /* Notifikasi push ke guru pemilik presensi atas keputusan ini.
   * kirimPush tidak pernah melempar — kegagalan notifikasi TIDAK
   * boleh menggagalkan penyimpanan keputusan. */
  try {
    await ensureSelesaiColumns();
    const row = await queryOne(
      `SELECT a.*, ta.jenjang AS asg_jenjang, ta.subject AS asg_subject
       FROM attendance a
       LEFT JOIN teaching_assignments ta ON ta.id = a.assignment_id
       WHERE a.id = ?`,
      [id]
    );
    if (row) {
      const labelMapel =
        row.asg_jenjang && row.asg_subject
          ? `${String(row.asg_subject)} — ${String(row.asg_jenjang)}`
          : row.jenis === "piket"
            ? "Piket"
            : "Mengajar";
      const penerima = await userIdsUntukTeacherRow(String(row.teacher_id));
      if (status === "acc") {
        const jpEf = jpEfektif(row);
        const settings = await loadSettings();
        await kirimPush({
          keUserIds: penerima,
          jenis: "presensi_acc",
          judul: "Presensi disetujui",
          isi: `Presensi ${labelMapel} · ${jpEf} JP hari ini telah di-ACC. Honor ${rp(jpEf * settings.tarif_jp)} tercatat pada periode berjalan.`,
          url: "/guru/riwayat",
        });
      } else {
        await kirimPush({
          keUserIds: penerima,
          jenis: "presensi_tolak",
          judul: "Presensi ditolak",
          isi: `Presensi ${labelMapel} hari ini ditolak admin. Alasan: ${alasanTolak || "tanpa alasan tertulis"}. Silakan kirim ulang presensinya.`,
          url: "/guru/riwayat",
        });
      }
    }
  } catch (e) {
    console.error("[notifikasi] pemicu keputusan verifikasi gagal:", e);
  }
  return NextResponse.json({ ok: true });
}
