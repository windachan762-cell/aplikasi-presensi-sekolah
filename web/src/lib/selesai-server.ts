import { query, run } from "./db";

/**
 * Kolom selesai-sesi di tabel attendance (fitur 2026-12-06).
 * Migrasi runtime idempoten — pola yang sama dengan
 * ensureSessionColumns: database produksi yang dibuat sebelum kolom
 * ini ada tetap jalan tanpa migrasi manual; berkas dokumentasi
 * turso/migration-2026-12-06-selesai-sesi.sql adalah padanannya.
 */
const SELESAI_COLUMNS: Record<string, string> = {
  selesai_jenis: "TEXT",
  selesai_at: "TEXT",
  jp_aktual: "INTEGER",
  alasan_dini: "TEXT",
  // Logika pintar gaji (2026-12-07): fakta beku hasil hitungan JP
  // dari durasi nyata — menit selesai sebelum akhir terencana dan
  // toleransi efektif yang dipakai saat sesi ditandai selesai.
  // jp_aktual kini membekukan jpEfektif hasil hitungan untuk 'dini'
  // MAUPUN 'manual'. NULL pada baris lama = tidak ada fakta beku.
  menit_awal: "INTEGER",
  toleransi_menit: "INTEGER",
  // Pengingat sesi (notifikasi push 2026-12-07): 1 = pengingat
  // "sesi hampir berakhir" sudah dikirim oleh cron eksternal untuk
  // sesi ini, agar tidak dikirim berulang setiap menit.
  pengingat_terkirim: "INTEGER",
};

let columnsReady: Promise<void> | null = null;

export function ensureSelesaiColumns(): Promise<void> {
  if (!columnsReady) {
    columnsReady = (async () => {
      try {
        const cols = await query("PRAGMA table_info(attendance)");
        const have = new Set(cols.map((c) => String(c.name)));
        for (const [name, def] of Object.entries(SELESAI_COLUMNS)) {
          if (!have.has(name)) {
            await run(`ALTER TABLE attendance ADD COLUMN ${name} ${def}`);
          }
        }
      } catch {
        // Sama seperti migrasi sesi: kegagalan di sini tidak boleh
        // mematikan pembacaan lain; query yang memang butuh kolomnya
        // akan gagal sendiri dengan error yang terlihat.
        columnsReady = null;
      }
    })();
  }
  return columnsReady;
}
