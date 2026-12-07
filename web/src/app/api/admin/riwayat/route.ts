import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, err } from "@/lib/api-server";
import { query, queryOne, run } from "@/lib/db";
import { ensureSelesaiColumns } from "@/lib/selesai-server";
import { ensurePiketColumns } from "@/lib/piket-server";
import { ensureTolakColumns } from "@/lib/tolak-server";
import { jpEfektif, selesaiEfektif, hariIniWIB } from "@/lib/selesai";
import { loadSettings } from "@/lib/honor-server";
import type { Attendance, SelesaiJenis } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * RIWAYAT PRESENSI GURU (admin) — riwayat SEUMUR per guru dengan
 * pagination SERVER-SIDE: klien tidak pernah menerima lebih dari
 * `per` baris (bawaan 25), total dihitung dengan COUNT di SQL dan
 * baris diambil dengan LIMIT/OFFSET, jadi aman untuk ribuan baris.
 *
 * Dua mode:
 * - TANPA ?teacher_id → direktori guru (baris users yang merupakan
 *   data guru: teacher_id menunjuk dirinya sendiri) + mapel ajar +
 *   jumlah total sesi per guru. Ringan — tidak memuat riwayat siapa pun.
 * - DENGAN ?teacher_id → ringkasan seumur guru itu (total sesi, total
 *   JP EFEKTIF sesi Di-ACC, estimasi gaji = JP × tarif — jalur hitung
 *   yang sama dengan honor-server: jpEfektif() + loadSettings()) dan
 *   satu halaman daftar sesi, terbaru → terlama. Saringan opsional
 *   ?bulan=1..12&tahun=yyyy membatasi daftar (ringkasan tetap seumur).
 *
 * Foto: yang dikirim hanya penanda ada/tidak + alasan kosongnya.
 * Foto terhapus otomatis oleh cron setelah 60 hari dari tanggal
 * presensi (photo_url menjadi NULL) — baris lama tanpa foto diberi
 * alasan 'terhapus'; baris ≤60 hari tanpa foto 'tidak-ada'.
 */

let indexReady: Promise<void> | null = null;

/** Indeks (teacher_id, date) — idempoten, pola migrasi runtime yang sama. */
function ensureRiwayatIndex(): Promise<void> {
  if (!indexReady) {
    indexReady = (async () => {
      try {
        await run(
          "CREATE INDEX IF NOT EXISTS attendance_teacher_date_idx ON attendance(teacher_id, date)"
        );
      } catch {
        indexReady = null;
      }
    })();
  }
  return indexReady;
}

/** Tanggal (yyyy-mm-dd) N hari sebelum hari ini WIB — batas 60 hari foto. */
function tanggalSebelumHariIniWIB(hari: number): string {
  const today = hariIniWIB();
  const [y, m, d] = today.split("-").map(Number);
  const ms = Date.UTC(y, m - 1, d) - hari * 86400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

type FotoHilang = "terhapus" | "tidak-ada" | null;

function mapRow(r: Record<string, unknown>, batasFoto: string) {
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
    jenis: r.jenis === "piket" ? ("piket" as const) : ("mengajar" as const),
    guru_diganti_id: (r.guru_diganti_id as string) || null,
    guru_diganti_nama: (r.guru_diganti_nama as string) || null,
    alasan_piket: (r.alasan_piket as string) || null,
    mapel_label:
      r.asg_jenjang && r.asg_subject ? `${r.asg_jenjang} — ${r.asg_subject}` : null,
  };
  const mapel =
    r.asg_jenjang && r.asg_subject ? `${r.asg_jenjang} — ${r.asg_subject}` : null;
  // Foto kosong: bedakan SUDAH terhapus otomatis (>60 hari dari tanggal
  // presensi) vs memang tidak tersedia (≤60 hari tapi photo_url kosong).
  const fotoHilang: FotoHilang = base.photo_url
    ? null
    : base.date < batasFoto
      ? "terhapus"
      : "tidak-ada";
  return {
    ...base,
    selesai_efektif: selesaiEfektif(base),
    jp_efektif: jpEfektif(base),
    mapel,
    has_photo: !!base.photo_url,
    foto_hilang: fotoHilang,
  };
}

export async function GET(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  await ensureSelesaiColumns();
  await ensurePiketColumns();
  await ensureTolakColumns();
  await ensureRiwayatIndex();
  const sp = req.nextUrl.searchParams;
  const teacherId = sp.get("teacher_id");

  /* ---------- Mode direktori: daftar guru + jumlah sesi ---------- */
  if (!teacherId) {
    const [teachers, asg] = await Promise.all([
      query(
        `SELECT u.id, u.full_name, u.is_active,
           (SELECT COUNT(*) FROM attendance a WHERE a.teacher_id = u.id) AS total_sesi
         FROM users u
         WHERE u.teacher_id = u.id
         ORDER BY u.full_name`
      ),
      query(
        "SELECT teacher_id, jenjang, subject FROM teaching_assignments WHERE is_active = 1 ORDER BY jenjang, subject"
      ),
    ]);
    const mapelByTeacher = new Map<string, string[]>();
    asg.forEach((a) => {
      const key = String(a.teacher_id);
      const label = `${a.jenjang} — ${a.subject}`;
      const arr = mapelByTeacher.get(key) || [];
      if (!arr.includes(label)) arr.push(label);
      mapelByTeacher.set(key, arr);
    });
    return NextResponse.json({
      teachers: teachers.map((t) => ({
        id: String(t.id),
        full_name: String(t.full_name),
        is_active: Number(t.is_active) !== 0,
        mapel: mapelByTeacher.get(String(t.id)) || [],
        total_sesi: Number(t.total_sesi) || 0,
      })),
    });
  }

  /* ---------- Mode riwayat satu guru (pagination server-side) ---------- */
  const teacher = await queryOne(
    "SELECT id, full_name FROM users WHERE id = ?",
    [teacherId]
  );
  if (!teacher) return err("Guru tidak ditemukan.", 404);

  const page = Math.max(1, Number.parseInt(sp.get("page") || "1", 10) || 1);
  const per = Math.min(50, Math.max(1, Number.parseInt(sp.get("per") || "25", 10) || 25));

  // Saringan bulan/tahun (opsional): aktif hanya bila bulan sah 1–12.
  const bulanRaw = Number.parseInt(sp.get("bulan") || "", 10);
  const tahunRaw = Number.parseInt(sp.get("tahun") || "", 10);
  const bulan = bulanRaw >= 1 && bulanRaw <= 12 ? bulanRaw : null;
  const tahun =
    tahunRaw >= 2000 && tahunRaw <= 2100
      ? tahunRaw
      : Number(hariIniWIB().slice(0, 4));
  const conds = ["a.teacher_id = ?"];
  const args: (string | number)[] = [teacherId];
  if (bulan) {
    const from = `${tahun}-${String(bulan).padStart(2, "0")}-01`;
    const to =
      bulan === 12
        ? `${tahun + 1}-01-01`
        : `${tahun}-${String(bulan + 1).padStart(2, "0")}-01`;
    conds.push("a.date >= ?", "a.date < ?");
    args.push(from, to);
  }
  const where = `WHERE ${conds.join(" AND ")}`;

  const batasFoto = tanggalSebelumHariIniWIB(60);
  const [countRow, rows, asgRows, totalRow, accRows, settings] = await Promise.all([
    queryOne(`SELECT COUNT(*) AS n FROM attendance a ${where}`, args),
    query(
      `SELECT a.*, ta.jenjang AS asg_jenjang, ta.subject AS asg_subject,
              dg.full_name AS guru_diganti_nama
       FROM attendance a
       LEFT JOIN teaching_assignments ta ON ta.id = a.assignment_id
       LEFT JOIN users dg ON dg.id = a.guru_diganti_id
       ${where}
       ORDER BY a.date DESC, a.submitted_at DESC, a.id DESC
       LIMIT ? OFFSET ?`,
      [...args, per, (page - 1) * per]
    ),
    query(
      "SELECT jenjang, subject FROM teaching_assignments WHERE teacher_id = ? AND is_active = 1 ORDER BY jenjang, subject",
      [teacherId]
    ),
    queryOne("SELECT COUNT(*) AS n FROM attendance WHERE teacher_id = ?", [teacherId]),
    // JP efektif seumur dari sesi Di-ACC — fungsi yang sama persis
    // dengan computeHonorServer (jpEfektif), bukan rumus duplikat.
    query(
      "SELECT jp, selesai_jenis, jp_aktual FROM attendance WHERE teacher_id = ? AND status = 'acc'",
      [teacherId]
    ),
    loadSettings(),
  ]);

  const total = Number(countRow?.n) || 0;
  const totalJpAcc = accRows.reduce((s, x) => s + jpEfektif(x), 0);
  return NextResponse.json({
    teacher: {
      id: String(teacher.id),
      full_name: String(teacher.full_name),
      mapel: asgRows.map((a) => `${a.jenjang} — ${a.subject}`),
    },
    summary: {
      total_sesi: Number(totalRow?.n) || 0,
      total_jp_acc: totalJpAcc,
      tarif_jp: settings.tarif_jp,
      estimasi_gaji_jp: totalJpAcc * settings.tarif_jp,
    },
    filter: bulan ? { bulan, tahun } : null,
    total,
    page,
    per,
    total_pages: Math.max(1, Math.ceil(total / per)),
    items: rows.map((x) => mapRow(x, batasFoto)),
  });
}
