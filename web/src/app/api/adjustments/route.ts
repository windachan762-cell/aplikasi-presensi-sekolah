import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, requireUser, err } from "@/lib/api-server";
import { type Adjustment } from "@/lib/types";
import { db, newId, query, run } from "@/lib/db";
import {
  adjSnapshot,
  bucketOf,
  ensureAdjustmentKinds,
  getAdjustmentKind,
} from "@/lib/adjustments-server";
import { muatModeGajian } from "@/lib/periode-server";
import {
  periodeBulananUntukTanggal,
  periodeDariKunci,
  periodeDuaMingguanUntukTanggal,
  ymdValid,
} from "@/lib/periode";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function mapRow(r: Record<string, unknown>): Adjustment {
  const snap = adjSnapshot(r);
  return {
    id: String(r.id),
    teacher_id: String(r.teacher_id),
    period: String(r.period),
    tanggal: String(r.tanggal || r.period || ""),
    kind: r.kind as Adjustment["kind"],
    kind_id: r.kind_id ? String(r.kind_id) : null,
    kind_name: snap.kind_name,
    direction: snap.direction,
    amount: Number(r.amount) || 0,
    note: (r.note as string) || null,
    created_at: String(r.created_at || ""),
  };
}

/**
 * Penyesuaian honor. Admin (akses efektif): semua; akun mengajar:
 * milik data guru tautannya. Penyaringan: ?period= (kunci bulan /
 * tanggal mulai blok, kompat lama) ATAU rentang tanggal efektif
 * ?dari=&sampai= (dipakai pemilih periode gajian). Admin boleh
 * menyaring ?teacher_id=.
 */
export async function GET(req: NextRequest) {
  const r = await requireUser();
  if ("res" in r) return r.res;
  await ensureAdjustmentKinds();
  const sp = req.nextUrl.searchParams;
  const period = sp.get("period");
  const dari = sp.get("dari");
  const sampai = sp.get("sampai");
  const conds: string[] = [];
  const args: (string | number | null)[] = [];
  if (dari && sampai && ymdValid(dari) && ymdValid(sampai)) {
    conds.push("tanggal >= ? AND tanggal < ?");
    args.push(dari, sampai);
  } else if (period) {
    conds.push("period = ?");
    args.push(period);
  }
  let rows: Record<string, unknown>[];
  const where = conds.length ? ` WHERE ${conds.join(" AND ")}` : "";
  if (r.access.isAdmin) {
    const tid = sp.get("teacher_id");
    if (tid) {
      rows = await query(
        `SELECT * FROM adjustments${where ? `${where} AND teacher_id = ?` : " WHERE teacher_id = ?"} ORDER BY created_at DESC`,
        [...args, tid]
      );
    } else {
      rows = await query(
        `SELECT * FROM adjustments${where} ORDER BY created_at DESC LIMIT 500`,
        args
      );
    }
  } else if (r.access.canTeach) {
    const myId = r.access.teacherId as string;
    rows = await query(
      `SELECT * FROM adjustments${where ? `${where} AND teacher_id = ?` : " WHERE teacher_id = ?"} ORDER BY created_at DESC`,
      [...args, myId]
    );
  } else {
    return err("Akun ini tidak tertaut ke data guru.", 403);
  }
  return NextResponse.json({ adjustments: rows.map(mapRow) });
}

/**
 * Kunci `period` (pengelompokan lama) untuk satu tanggal efektif
 * menurut mode gajian aktif: mode Bulanan → tanggal 1 bulan tanggal
 * itu; mode 2 Minggu → tanggal mulai blok yang memuatnya. Keanggotaan
 * periode yang sebenarnya selalu dari `tanggal` lewat penyelesai
 * terpusat; kolom period hanya warisan pengelompokan.
 */
async function periodKeyUntuk(tanggal: string): Promise<string | null> {
  const st = await muatModeGajian();
  if (st.mode === "dua_mingguan") {
    // Domain periode mulai di jangkar: tanggal sebelum periode
    // pertama tidak masuk periode mana pun → null (pemanggil
    // menolak dengan pesan jelas, bukan error server).
    return periodeDuaMingguanUntukTanggal(st.anchor, tanggal)?.dari ?? null;
  }
  return periodeBulananUntukTanggal(tanggal).dari;
}

/**
 * Tambah penyesuaian — jenis dipilih dari KATALOG (kind_id); nama &
 * arah jenis DISNAPSHOT ke baris ini, dan kolom ember lama `kind`
 * diisi menurut arahnya ('bonus'/'potongan') agar agregasi honor,
 * rekap & Excel tetap persis seperti sebelumnya. ALASAN (note)
 * WAJIB diisi: setiap penyesuaian punya alasannya sendiri.
 * Kompat mundur: klien lama yang mengirim kind 'bonus'/'potongan'
 * tanpa kind_id dipetakan ke jenis bawaan yang sesuai.
 */
export async function POST(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  await ensureAdjustmentKinds();
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const teacher_id = String(b.teacher_id || "");
  // TANGGAL EFEKTIF: entri baru menyimpan tanggal (bawaan dari
  // pemilih form; klien lama tanpa tanggal → tanggal = period yang
  // dikirim, perilaku lama persis). Kolom period diturunkan server
  // dari tanggal menurut mode gajian aktif.
  const tanggalRaw = String(b.tanggal || "").trim();
  const periodRaw = String(b.period || "");
  let tanggal: string;
  if (tanggalRaw) {
    if (!ymdValid(tanggalRaw)) {
      return err("Tanggal penyesuaian tidak valid (format yyyy-mm-dd).");
    }
    tanggal = tanggalRaw;
  } else if (ymdValid(periodRaw)) {
    tanggal = periodRaw;
  } else {
    return err("Data penyesuaian tidak valid.");
  }
  const period = await periodKeyUntuk(tanggal);
  if (period === null) {
    return err(
      "Tanggal penyesuaian berada sebelum periode gajian pertama dimulai — pada mode Per 2 Minggu tanggal itu belum masuk periode mana pun. Pilih tanggal pada atau sesudah tanggal mulai periode pertama."
    );
  }
  // Bila klien juga mengklaim periode (kunci pada body), tanggal
  // efektif WAJIB jatuh di dalam periode itu. Tanpa pemeriksaan ini
  // tanggal yang terpeleset tersimpan diam-diam di periode lain dan
  // tampak hilang dari daftar periode yang sedang dibuka admin
  // (temuan audit 2026-12-07). Klaim yang tidak dapat diselesaikan
  // diabaikan (kompat klien lama).
  if (periodRaw) {
    const st = await muatModeGajian();
    const klaim = periodeDariKunci(st.mode, st.anchor, periodRaw);
    if (klaim && (tanggal < klaim.dari || tanggal >= klaim.sampai)) {
      return err(
        "Tanggal penyesuaian berada di luar periode yang dipilih — sesuaikan tanggalnya dengan periode terpilih."
      );
    }
  }

  // Jalur BATCH: body berisi `items` (array kartu penyesuaian).
  // SEMUA item divalidasi dulu; satu saja tidak valid → seluruh
  // batch ditolak tanpa menulis apa pun. Bila semua valid, semua
  // baris ditulis dalam SATU transaksi atomik db().batch().
  if (Array.isArray(b.items)) {
    if (!teacher_id || !period) {
      return err("Data penyesuaian tidak valid.");
    }
    if (b.items.length === 0) {
      return err("Batch penyesuaian kosong — tidak ada kartu untuk disimpan.");
    }
    type BatchRow = {
      kind_id: string | null;
      kind_name: string;
      direction: "tambah" | "kurang";
      amount: number;
      note: string;
    };
    const rows: BatchRow[] = [];
    for (let i = 0; i < b.items.length; i++) {
      const kartu = `Kartu ke-${i + 1}`;
      const it = (b.items[i] ?? {}) as Record<string, unknown>;
      const direction = String(it.direction || "");
      if (direction !== "tambah" && direction !== "kurang") {
        return err(`${kartu}: arah penyesuaian tidak valid.`);
      }
      const itemAmount = Number(it.amount);
      if (!Number.isInteger(itemAmount) || itemAmount <= 0) {
        return err(`${kartu}: nominal harus bilangan bulat lebih dari 0.`);
      }
      const kindIdRaw = it.kind_id;
      const kindId =
        typeof kindIdRaw === "string" && kindIdRaw.trim() ? kindIdRaw : null;
      const alasanBebas = String(it.alasan || "").trim();
      let alasanEfektif: string;
      if (kindId) {
        const kind = await getAdjustmentKind(kindId);
        if (!kind) {
          return err(`${kartu}: jenis penyesuaian tidak ditemukan di katalog.`);
        }
        if (kind.is_builtin) {
          return err(`${kartu}: jenis bawaan tidak bisa dipakai untuk kartu ini.`);
        }
        if (kind.direction !== direction) {
          return err(`${kartu}: arah tidak sesuai dengan jenis yang dipilih.`);
        }
        alasanEfektif = kind.name;
      } else {
        if (!alasanBebas) {
          return err(`${kartu}: alasan wajib diisi.`);
        }
        alasanEfektif = alasanBebas;
      }
      rows.push({
        kind_id: kindId,
        kind_name: alasanEfektif,
        direction,
        amount: itemAmount,
        note: alasanEfektif,
      });
    }
    const ids = rows.map(() => newId());
    await db().batch(
      rows.map((row, i) => ({
        sql: "INSERT INTO adjustments (id, teacher_id, period, kind, kind_id, kind_name, direction, amount, note, tanggal) VALUES (?,?,?,?,?,?,?,?,?,?)",
        args: [
          ids[i],
          teacher_id,
          period,
          bucketOf(row.direction),
          row.kind_id,
          row.kind_name,
          row.direction,
          row.amount,
          row.note,
          tanggal,
        ],
      })),
      "write"
    );
    return NextResponse.json({ ok: true, ids });
  }

  const amount = Number(b.amount) || 0;
  const note = String(b.note || "").trim();
  if (!teacher_id || !period || amount < 0) {
    return err("Data penyesuaian tidak valid.");
  }
  if (!note) {
    return err("Alasan penyesuaian wajib diisi.");
  }
  let kindId = String(b.kind_id || "");
  if (!kindId) {
    // Jalur kompat lama: petakan ember kind ke jenis bawaan.
    if (b.kind === "bonus") kindId = "builtin-bonus";
    else if (b.kind === "potongan") kindId = "builtin-potongan";
  }
  const kind = kindId ? await getAdjustmentKind(kindId) : null;
  if (!kind) {
    return err("Jenis penyesuaian wajib dipilih dari katalog.");
  }
  const id = newId();
  await run(
    "INSERT INTO adjustments (id, teacher_id, period, kind, kind_id, kind_name, direction, amount, note, tanggal) VALUES (?,?,?,?,?,?,?,?,?,?)",
    [id, teacher_id, period, bucketOf(kind.direction), kind.id, kind.name, kind.direction, amount, note, tanggal]
  );
  return NextResponse.json({ ok: true, id });
}

export async function DELETE(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  const { id } = (await req.json().catch(() => ({}))) as { id?: string };
  if (!id) return err("ID wajib ada.");
  await run("DELETE FROM adjustments WHERE id = ?", [id]);
  return NextResponse.json({ ok: true });
}
