import { query, run } from "./db";

/**
 * Kolom ALASAN PENOLAKAN di tabel attendance (fitur 2026-12-06).
 * Migrasi runtime idempoten — pola yang sama dengan
 * ensureSelesaiColumns/ensurePiketColumns: database produksi yang
 * dibuat sebelum kolom ini ada tetap jalan tanpa migrasi manual;
 * berkas dokumentasi turso/migration-2026-12-06-alasan-penolakan.sql
 * adalah padanannya.
 *
 * - alasan_tolak: alasan tertulis admin saat menolak presensi
 *   (opsional — NULL bila admin menolak tanpa menulis alasan, dan
 *   selalu NULL untuk presensi yang di-ACC / masih menunggu).
 */
const TOLAK_COLUMNS: Record<string, string> = {
  alasan_tolak: "TEXT",
};

let columnsReady: Promise<void> | null = null;

export function ensureTolakColumns(): Promise<void> {
  if (!columnsReady) {
    columnsReady = (async () => {
      try {
        const cols = await query("PRAGMA table_info(attendance)");
        const have = new Set(cols.map((c) => String(c.name)));
        for (const [name, def] of Object.entries(TOLAK_COLUMNS)) {
          if (!have.has(name)) {
            await run(`ALTER TABLE attendance ADD COLUMN ${name} ${def}`);
          }
        }
      } catch {
        // Sama seperti migrasi lain: kegagalan di sini tidak boleh
        // mematikan pembacaan lain; query yang memang butuh kolomnya
        // akan gagal sendiri dengan error yang terlihat.
        columnsReady = null;
      }
    })();
  }
  return columnsReady;
}
