import { query, run } from "./db";

/**
 * Kolom PRESENSI PIKET (guru pengganti) di tabel attendance
 * (fitur 2026-12-06). Migrasi runtime idempoten — pola yang sama
 * dengan ensureSelesaiColumns: database produksi yang dibuat sebelum
 * kolom ini ada tetap jalan tanpa migrasi manual; berkas dokumentasi
 * turso/migration-2026-12-06-presensi-piket.sql adalah padanannya.
 *
 * - jenis: 'mengajar' (bawaan, semua baris lama) | 'piket'.
 * - guru_diganti_id: id baris guru yang DIGANTIKAN (hanya 'piket').
 * - alasan_piket: alasan kenapa guru itu digantikan (hanya 'piket').
 */
const PIKET_COLUMNS: Record<string, string> = {
  jenis: "TEXT NOT NULL DEFAULT 'mengajar'",
  guru_diganti_id: "TEXT",
  alasan_piket: "TEXT",
};

let columnsReady: Promise<void> | null = null;

export function ensurePiketColumns(): Promise<void> {
  if (!columnsReady) {
    columnsReady = (async () => {
      try {
        const cols = await query("PRAGMA table_info(attendance)");
        const have = new Set(cols.map((c) => String(c.name)));
        for (const [name, def] of Object.entries(PIKET_COLUMNS)) {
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
