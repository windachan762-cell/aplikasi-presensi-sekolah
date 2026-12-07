import { newId, query, queryOne, run } from "./db";
import { deleteJadwalPdf } from "./blob";

/**
 * JADWAL PELAJARAN (fitur 2026-12-07): admin mengunggah berkas PDF
 * jadwal pelajaran; semua guru yang masuk bisa melihatnya dari menu
 * Jadwal Pelajaran. Metadata di tabel `jadwal_pdf`; isi berkas di
 * Vercel Blob PRIVAT dengan pathname 'jadwal/<id>.pdf' (diunggah
 * langsung dari browser admin — lihat /api/admin/jadwal/upload).
 * blob_path TIDAK PERNAH dikirim ke klien: daftar publik hanya
 * memuat metadata, dan isi berkas disajikan server lewat
 * /api/jadwal/[id]/file (pola yang sama dengan foto bukti).
 * Migrasi runtime idempoten — pola ensure* yang sama dengan
 * lib/cron-otomatis-server.ts.
 */
export interface JadwalPublik {
  id: string;
  judul: string;
  nama_file: string | null;
  ukuran: number | null;
  created_at: string;
}

interface JadwalRow extends JadwalPublik {
  blob_path: string;
}

let tableReady: Promise<void> | null = null;

export function ensureJadwalTable(): Promise<void> {
  if (!tableReady) {
    tableReady = (async () => {
      try {
        await run(
          `CREATE TABLE IF NOT EXISTS jadwal_pdf (
             id TEXT PRIMARY KEY,
             judul TEXT NOT NULL,
             blob_path TEXT NOT NULL,
             nama_file TEXT,
             ukuran INTEGER,
             dibuat_oleh TEXT,
             created_at TEXT
           )`
        );
      } catch {
        // Sama seperti migrasi runtime lain: kegagalan di sini tidak
        // boleh mematikan jalur lain; pemakai tabel akan gagal sendiri
        // dengan error yang terlihat.
        tableReady = null;
      }
    })();
  }
  return tableReady;
}

function kePublik(row: Record<string, unknown>): JadwalPublik {
  return {
    id: String(row.id),
    judul: String(row.judul),
    nama_file: row.nama_file ? String(row.nama_file) : null,
    ukuran: row.ukuran == null ? null : Number(row.ukuran),
    created_at: row.created_at ? String(row.created_at) : "",
  };
}

/** Daftar jadwal untuk semua pengguna masuk — metadata saja. */
export async function listJadwal(): Promise<JadwalPublik[]> {
  await ensureJadwalTable();
  const rows = await query(
    "SELECT id, judul, nama_file, ukuran, created_at FROM jadwal_pdf " +
      "ORDER BY created_at DESC, rowid DESC"
  );
  return rows.map(kePublik);
}

/** Baris lengkap termasuk blob_path — HANYA untuk server. */
export async function getJadwalRow(id: string): Promise<JadwalRow | null> {
  await ensureJadwalTable();
  const row = await queryOne(
    "SELECT id, judul, blob_path, nama_file, ukuran, created_at FROM jadwal_pdf WHERE id = ?",
    [id]
  );
  if (!row) return null;
  return { ...kePublik(row), blob_path: String(row.blob_path) };
}

export async function createJadwal(input: {
  judul: string;
  blob_path: string;
  nama_file: string | null;
  ukuran: number | null;
  dibuat_oleh: string | null;
}): Promise<JadwalPublik> {
  await ensureJadwalTable();
  const row: JadwalPublik = {
    id: newId(),
    judul: input.judul,
    nama_file: input.nama_file,
    ukuran: input.ukuran,
    created_at: new Date().toISOString(),
  };
  await run(
    "INSERT INTO jadwal_pdf (id, judul, blob_path, nama_file, ukuran, dibuat_oleh, created_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?)",
    [
      row.id,
      row.judul,
      input.blob_path,
      row.nama_file,
      row.ukuran,
      input.dibuat_oleh,
      row.created_at,
    ]
  );
  return row;
}

/** Hapus berkas blob dulu, lalu barisnya. False bila id tidak ada. */
export async function deleteJadwal(id: string): Promise<boolean> {
  const row = await getJadwalRow(id);
  if (!row) return false;
  await deleteJadwalPdf(row.blob_path);
  await run("DELETE FROM jadwal_pdf WHERE id = ?", [id]);
  return true;
}
