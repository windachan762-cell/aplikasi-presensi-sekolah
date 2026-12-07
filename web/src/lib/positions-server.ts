import { query, queryOne, run } from "./db";

/**
 * Tabel KATALOG JABATAN `positions` + penugasan `teacher_positions`
 * (fitur Jabatan): jabatan menjadi DATA INDUK yang diatur admin di
 * halaman Setting Jabatan (/admin/jabatan); pengisian jabatan ke guru
 * di Kelola Jabatan (Data Guru) memilih dari katalog ini.
 *
 * Meniru PERSIS pola katalog mapel di lib/subjects-server.ts
 * (ensureSubjectsTable), dengan perbedaan yang disengaja:
 * - TANPA jenjang — jabatan tidak mengenal SMP/SMA.
 * - Penugasan menyimpan NAMA jabatan sebagai teks di
 *   teacher_positions.position (meniru teaching_assignments.subject),
 *   jadi mengganti/menghapus katalog tidak mengubah data guru.
 * - TANPA backfill — fitur baru, belum ada data jabatan lama yang
 *   perlu diangkat ke katalog.
 *
 * Migrasi runtime idempoten — pola yang sama dengan
 * ensureSubjectsTable: database produksi yang dibuat sebelum tabel
 * ini ada tetap jalan tanpa migrasi manual.
 */
let positionsReady: Promise<void> | null = null;

export function ensurePositionsTable(): Promise<void> {
  if (!positionsReady) {
    positionsReady = (async () => {
      try {
        await run(
          `CREATE TABLE IF NOT EXISTS positions (
             id TEXT PRIMARY KEY,
             name TEXT NOT NULL,
             created_at TEXT NOT NULL DEFAULT (datetime('now'))
           )`
        );
        await run(
          `CREATE TABLE IF NOT EXISTS teacher_positions (
             id TEXT PRIMARY KEY,
             teacher_id TEXT NOT NULL,
             position TEXT NOT NULL,
             created_at TEXT NOT NULL DEFAULT (datetime('now'))
           )`
        );
      } catch {
        // Sama seperti migrasi lain: kegagalan di sini tidak boleh
        // mematikan pembacaan lain; query yang memang butuh tabelnya
        // akan gagal sendiri dengan error yang terlihat.
        positionsReady = null;
      }
    })();
  }
  return positionsReady;
}

/** Nama-nama jabatan milik satu guru (urut nama) — dipakai blok
 * identitas atas lewat /api/auth/me. teacherId null (akun tak tertaut
 * data guru) selalu menghasilkan daftar kosong. */
export async function teacherPositionNames(
  teacherId: string | null | undefined
): Promise<string[]> {
  if (!teacherId) return [];
  await ensurePositionsTable();
  const rows = await query(
    "SELECT position FROM teacher_positions WHERE teacher_id = ? ORDER BY position",
    [teacherId]
  );
  return rows.map((r) => String(r.position));
}

/** Jumlah guru yang memiliki jabatan katalog ini (nama, tidak peka
 * huruf) — dasar aturan hapus katalog. */
export async function positionUsedBy(name: string): Promise<number> {
  const row = await queryOne(
    `SELECT COUNT(*) AS n FROM teacher_positions
      WHERE LOWER(position) = LOWER(?)`,
    [name]
  );
  return Number(row?.n ?? 0);
}
