import { query, queryOne, run } from "./db";

/**
 * KATALOG JENIS PENYESUAIAN honor (fitur 2026-12-07) — meniru pola
 * katalog mapel/jabatan: jenis penyesuaian menjadi DATA INDUK yang
 * dikelola admin dari halaman Honor & Penyesuaian (seksi "Kelola
 * Jenis Penyesuaian"), bukan lagi pilihan tetap Bonus/Potongan.
 *
 * Setiap jenis punya ARAH: 'tambah' (menambah gaji) atau 'kurang'
 * (mengurangi gaji). Tiga jenis BAWAAN selalu ada dan TERKUNCI
 * (tidak bisa dihapus): Bonus (+), Potongan (−), Tunjangan
 * Jabatan (+).
 *
 * SNAPSHOT pada baris penyesuaian: tabel adjustments mendapat kolom
 * kind_id (id katalog), kind_name (nama jenis saat entri dibuat),
 * dan direction (arah saat entri dibuat). Slip & riwayat membaca
 * snapshot ini — mengganti/menghapus jenis di katalog TIDAK
 * mengubah tampilan & hitungan entri lama.
 *
 * EMBER LAMA `kind` tetap diisi pada setiap insert baru:
 * 'bonus' untuk arah tambah, 'potongan' untuk arah kurang. Semua
 * agregasi lama yang membaca kolom kind (honor server, rekap,
 * export Excel DH) karenanya bekerja PERSIS seperti sebelumnya —
 * jenis khusus teragregasi menurut arahnya, dan tunjangan jabatan
 * dari users.position_allowance tidak disentuh sama sekali.
 *
 * Migrasi runtime idempoten — pola yang sama dengan
 * ensureSubjectsTable/ensureSelesaiColumns; berkas dokumentasi
 * turso/migration-2026-12-07-jenis-penyesuaian.sql adalah
 * padanannya.
 */

export type AdjDirection = "tambah" | "kurang";

export interface AdjustmentKindRow {
  id: string;
  name: string;
  direction: AdjDirection;
  is_builtin: boolean;
  usedBy: number;
}

/** Jenis bawaan: id TETAP agar seed idempoten di semua lingkungan. */
export const BUILTIN_KINDS: { id: string; name: string; direction: AdjDirection }[] = [
  { id: "builtin-bonus", name: "Bonus", direction: "tambah" },
  { id: "builtin-potongan", name: "Potongan", direction: "kurang" },
  { id: "builtin-tunjangan", name: "Tunjangan Jabatan", direction: "tambah" },
];

const ADJ_COLUMNS: Record<string, string> = {
  kind_id: "TEXT",
  kind_name: "TEXT",
  direction: "TEXT",
  // Tanggal efektif penyesuaian (Mode Gajian 2026-12-07): keanggotaan
  // periode gajian SELALU dari tanggal ini (penyelesai lib/periode.ts).
  tanggal: "TEXT",
};

let kindsReady: Promise<void> | null = null;

export function ensureAdjustmentKinds(): Promise<void> {
  if (!kindsReady) {
    kindsReady = (async () => {
      try {
        await run(
          `CREATE TABLE IF NOT EXISTS adjustment_kinds (
             id TEXT PRIMARY KEY,
             name TEXT NOT NULL,
             direction TEXT NOT NULL CHECK (direction IN ('tambah','kurang')),
             is_builtin INTEGER NOT NULL DEFAULT 0,
             created_at TEXT NOT NULL DEFAULT (datetime('now'))
           )`
        );
        for (const b of BUILTIN_KINDS) {
          await run(
            "INSERT OR IGNORE INTO adjustment_kinds (id, name, direction, is_builtin) VALUES (?,?,?,1)",
            [b.id, b.name, b.direction]
          );
        }
        // Kolom snapshot di adjustments (pola ensureSelesaiColumns).
        const cols = await query("PRAGMA table_info(adjustments)");
        const have = new Set(cols.map((c) => String(c.name)));
        for (const [name, def] of Object.entries(ADJ_COLUMNS)) {
          if (!have.has(name)) {
            await run(`ALTER TABLE adjustments ADD COLUMN ${name} ${def}`);
          }
        }
        // Backfill snapshot baris LAMA dari ember kind-nya. Hanya
        // menyentuh baris yang snapshotnya masih NULL, jadi aman
        // dijalankan berulang.
        await run(
          `UPDATE adjustments
              SET kind_name = CASE kind WHEN 'bonus' THEN 'Bonus' ELSE 'Potongan' END,
                  direction = CASE kind WHEN 'bonus' THEN 'tambah' ELSE 'kurang' END
            WHERE kind_name IS NULL`
        );
        // Backfill TANGGAL EFEKTIF baris lama: tanggal = tanggal 1
        // bulan pada kolom period-nya — deterministik, dan tepat
        // satu periode di kedua mode gajian (bulan itu sendiri pada
        // mode Bulanan; blok 14 hari yang memuat tanggal 1 itu pada
        // mode 2 Minggu). Total bulanan lama tidak berubah.
        await run(
          `UPDATE adjustments SET tanggal = period WHERE tanggal IS NULL OR tanggal = ''`
        );
      } catch {
        // Sama seperti migrasi lain: kegagalan di sini tidak boleh
        // mematikan pembacaan lain; query yang memang butuh tabel/
        // kolomnya akan gagal sendiri dengan error yang terlihat.
        kindsReady = null;
      }
    })();
  }
  return kindsReady;
}

/** Semua jenis katalog + usedBy (jumlah entri penyesuaian pemakai). */
export async function listAdjustmentKinds(): Promise<AdjustmentKindRow[]> {
  await ensureAdjustmentKinds();
  const rows = await query(
    `SELECT k.id, k.name, k.direction, k.is_builtin,
       (SELECT COUNT(*) FROM adjustments a WHERE a.kind_id = k.id) AS used_by
     FROM adjustment_kinds k
     ORDER BY CASE k.direction WHEN 'tambah' THEN 0 ELSE 1 END, k.is_builtin DESC, k.name`
  );
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    direction: (r.direction === "kurang" ? "kurang" : "tambah") as AdjDirection,
    is_builtin: Number(r.is_builtin) === 1,
    usedBy: Number(r.used_by ?? 0),
  }));
}

export async function getAdjustmentKind(
  id: string
): Promise<{ id: string; name: string; direction: AdjDirection; is_builtin: boolean } | null> {
  await ensureAdjustmentKinds();
  const r = await queryOne(
    "SELECT id, name, direction, is_builtin FROM adjustment_kinds WHERE id = ?",
    [id]
  );
  if (!r) return null;
  return {
    id: String(r.id),
    name: String(r.name),
    direction: r.direction === "kurang" ? "kurang" : "tambah",
    is_builtin: Number(r.is_builtin) === 1,
  };
}

/** Jumlah entri penyesuaian yang memakai jenis katalog ini. */
export async function adjustmentKindUsedBy(id: string): Promise<number> {
  const row = await queryOne(
    "SELECT COUNT(*) AS n FROM adjustments WHERE kind_id = ?",
    [id]
  );
  return Number(row?.n ?? 0);
}

/** Nama & arah efektif satu baris penyesuaian (snapshot; baris lama
 *  yang belum ter-backfill diturunkan dari ember kind-nya). */
export function adjSnapshot(r: Record<string, unknown>): {
  kind_name: string;
  direction: AdjDirection;
} {
  const name = String(r.kind_name || "").trim();
  const dir = String(r.direction || "");
  if (name && (dir === "tambah" || dir === "kurang")) {
    return { kind_name: name, direction: dir };
  }
  return r.kind === "potongan"
    ? { kind_name: name || "Potongan", direction: "kurang" }
    : { kind_name: name || "Bonus", direction: "tambah" };
}

/** Ember agregasi lama dari arah: '+' → 'bonus', '−' → 'potongan'. */
export function bucketOf(direction: AdjDirection): "bonus" | "potongan" {
  return direction === "kurang" ? "potongan" : "bonus";
}

/**
 * Label ringkasan siap tampil SATU baris penyesuaian — SATU sumber
 * untuk slip gaji, rincian Honor, dan daftar penyesuaian:
 * "{Bonus|Pengurangan Gaji}" bila alasan efektif sama dengan label
 * arahnya, selain itu "{label arah} — {alasan efektif}". Alasan
 * efektif = note bila terisi, selain itu nama jenis snapshot.
 */
export function labelPenyesuaian(r: Record<string, unknown>): string {
  const snap = adjSnapshot(r);
  const labelArah = snap.direction === "kurang" ? "Pengurangan Gaji" : "Bonus";
  const alasanEfektif = (r.note ? String(r.note) : "").trim() || snap.kind_name;
  return alasanEfektif === labelArah ? labelArah : `${labelArah} — ${alasanEfektif}`;
}
