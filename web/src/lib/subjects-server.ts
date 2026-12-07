import { newId, query, queryOne, run } from "./db";

/**
 * Tabel KATALOG MAPEL `subjects` (fitur 2026-12-06): mapel menjadi
 * DATA INDUK yang diatur admin di halaman Setting Mapel
 * (/admin/mapel); pengisian mapel ke guru di Kelola Mapel berubah
 * dari mengetik bebas menjadi memilih dari katalog ini.
 *
 * Migrasi runtime idempoten — pola yang sama dengan
 * ensurePiketColumns / ensureSelesaiColumns: database produksi yang
 * dibuat sebelum tabel ini ada tetap jalan tanpa migrasi manual;
 * berkas dokumentasi turso/migration-2026-12-06-subjects.sql adalah
 * padanannya.
 *
 * BACKFILL satu kali saat migrasi pertama: semua pasangan unik
 * (jenjang, subject) dari teaching_assignments yang sudah ada
 * dimasukkan ke katalog (keunikan tidak peka huruf; nama dibersihkan
 * trim + spasi ganda dirapikan), agar katalog langsung berisi mapel
 * yang sudah dipakai guru-guru. Penanda di tabel settings
 * ('subjects_catalog_v1') memastikan backfill TIDAK terulang —
 * mapel yang sengaja dihapus admin dari katalog tidak hidup lagi.
 */
let subjectsReady: Promise<void> | null = null;

const cleanName = (s: string) => s.trim().replace(/\s+/g, " ");

export function ensureSubjectsTable(): Promise<void> {
  if (!subjectsReady) {
    subjectsReady = (async () => {
      try {
        await run(
          `CREATE TABLE IF NOT EXISTS subjects (
             id TEXT PRIMARY KEY,
             jenjang TEXT NOT NULL CHECK (jenjang IN ('SMP','SMA')),
             name TEXT NOT NULL,
             created_at TEXT NOT NULL DEFAULT (datetime('now'))
           )`
        );
        const marker = await queryOne(
          "SELECT value FROM settings WHERE key = 'subjects_catalog_v1'"
        );
        if (!marker) {
          const rows = await query(
            "SELECT jenjang, subject FROM teaching_assignments ORDER BY jenjang, subject"
          );
          const seen = new Set<string>();
          for (const r of rows) {
            const jenjang = String(r.jenjang || "");
            const name = cleanName(String(r.subject || ""));
            if (!["SMP", "SMA"].includes(jenjang) || !name) continue;
            // Lewati nama wadah/placeholder dari data sumber lama (mis.
            // "." atau "-" pada file DH) — bukan mapel sungguhan, jadi
            // tidak boleh masuk katalog (audit 2026-12-06).
            if (!/[\p{L}\p{N}]/u.test(name)) continue;
            const key = `${jenjang}|${name.toLowerCase()}`;
            if (seen.has(key)) continue;
            seen.add(key);
            await run(
              "INSERT INTO subjects (id, jenjang, name) VALUES (?,?,?)",
              [newId(), jenjang, name]
            );
          }
          await run(
            "INSERT OR REPLACE INTO settings (key, value) VALUES ('subjects_catalog_v1', '1')"
          );
        }
      } catch {
        // Sama seperti migrasi lain: kegagalan di sini tidak boleh
        // mematikan pembacaan lain; query yang memang butuh tabelnya
        // akan gagal sendiri dengan error yang terlihat.
        subjectsReady = null;
      }
    })();
  }
  return subjectsReady;
}

/** Jumlah guru yang memiliki mapel katalog ini (jenjang + nama,
 * tidak peka huruf) — dasar aturan hapus katalog. */
export async function subjectUsedBy(jenjang: string, name: string): Promise<number> {
  const row = await queryOne(
    `SELECT COUNT(*) AS n FROM teaching_assignments
      WHERE jenjang = ? AND LOWER(subject) = LOWER(?) AND is_active = 1`,
    [jenjang, name]
  );
  return Number(row?.n ?? 0);
}
