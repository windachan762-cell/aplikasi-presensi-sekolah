import { query, queryOne, run } from "./db";
import { deleteSignature, readSignature, saveSignature } from "./blob";

/**
 * TTD DIGITAL — helper server TERPUSAT untuk gambar tanda tangan akun.
 *
 * Satu-satunya sumber kebenaran TTD untuk SEMUA dokumen: gambar dibuat
 * sekali oleh pemilik akun (digambar di papan gambar Pengaturan,
 * TIDAK ada jalur unggah), tersimpan sebagai berkas PNG privat
 * (Vercel Blob / fallback lokal — lihat lib/blob.ts) dengan rujukannya
 * di kolom users.ttd_path + users.ttd_updated_at.
 *
 * Pembangkit dokumen (hari ini slip gaji di lib/slip-pdf.ts; kelak
 * dokumen lain) TIDAK menulis logika TTD sendiri — cukup memanggil:
 *   gambarTtdUntukGuru(teacherRowId) → Buffer gambar | null
 * lalu menggambarnya ke kotak baku KOTAK_TTD dengan rasio terjaga &
 * rata bawah (lihat cara pakai di slip-pdf.ts). Resolusi "TTD milik
 * baris guru mana" juga tinggal di sini (rantai akun di bawah).
 *
 * Ini tanda tangan GAMBAR untuk dicetak di dokumen — bukan tanda
 * tangan elektronik kriptografis/PKI; jangan pernah mengklaim itu.
 */

/** Kotak tanda tangan baku dokumen (satuan pt PDF): gambar TTD apa
 *  pun bentuknya diskalakan MASUK ke kotak ini (≈38 × 15 mm), rasio
 *  dijaga, tidak meluber, rata bawah tepat di atas garis nama. */
export const KOTAK_TTD = { lebar: 110, tinggi: 42 };

const TTD_COLUMNS: Record<string, string> = {
  ttd_path: "TEXT",
  ttd_updated_at: "TEXT",
};

let columnsReady: Promise<void> | null = null;

/** Migrasi runtime idempoten (pola ensureSelesaiColumns): database
 *  lama tanpa kolom TTD tetap jalan tanpa migrasi manual; padanan
 *  dokumentasinya turso/migration-2026-12-07-ttd-digital.sql. */
export function ensureTtdColumns(): Promise<void> {
  if (!columnsReady) {
    columnsReady = (async () => {
      try {
        const cols = await query("PRAGMA table_info(users)");
        const have = new Set(cols.map((c) => String(c.name)));
        for (const [name, def] of Object.entries(TTD_COLUMNS)) {
          if (!have.has(name)) {
            await run(`ALTER TABLE users ADD COLUMN ${name} ${def}`);
          }
        }
      } catch {
        columnsReady = null;
      }
    })();
  }
  return columnsReady;
}

export interface TtdTersimpan {
  path: string;
  updatedAt: string | null;
}

/** TTD milik satu AKUN (baris users), atau null bila belum punya. */
export async function ambilTtdUser(
  userId: string
): Promise<TtdTersimpan | null> {
  await ensureTtdColumns();
  const row = await queryOne(
    "SELECT ttd_path, ttd_updated_at FROM users WHERE id = ?",
    [userId]
  );
  if (!row?.ttd_path) return null;
  return {
    path: String(row.ttd_path),
    updatedAt: row.ttd_updated_at ? String(row.ttd_updated_at) : null,
  };
}

/** Simpan TTD baru untuk akun; berkas lama dihapus. Mengembalikan cap
 *  waktu tersimpan (format DB, UTC naif) untuk ditampilkan ke pemilik. */
export async function simpanTtdUser(
  userId: string,
  data: Buffer
): Promise<string | null> {
  await ensureTtdColumns();
  const lama = await ambilTtdUser(userId);
  const saved = await saveSignature(data, `${userId}-${Date.now()}.png`);
  await run(
    "UPDATE users SET ttd_path = ?, ttd_updated_at = datetime('now') WHERE id = ?",
    [saved, userId]
  );
  if (lama && lama.path !== saved) await deleteSignature(lama.path);
  const row = await queryOne(
    "SELECT ttd_updated_at FROM users WHERE id = ?",
    [userId]
  );
  return row?.ttd_updated_at ? String(row.ttd_updated_at) : null;
}

/** Hapus TTD akun (kolom dikosongkan + berkas dibuang). */
export async function hapusTtdUser(userId: string): Promise<void> {
  await ensureTtdColumns();
  const lama = await ambilTtdUser(userId);
  if (!lama) return;
  await run(
    "UPDATE users SET ttd_path = NULL, ttd_updated_at = NULL WHERE id = ?",
    [userId]
  );
  await deleteSignature(lama.path);
}

/**
 * Resolusi TTD untuk satu BARIS GURU (teacher row id — id yang dipakai
 * teaching_assignments/teacher_positions/attendance):
 * 1. TTD yang tersimpan di baris akun guru itu sendiri;
 * 2. bila kosong, TTD di akun mana pun yang teacher_id-nya menunjuk
 *    baris guru ini (kasus akun admin rangkap yang datanya terpisah) —
 *    akun ber-email didahulukan, lalu yang paling dulu dibuat.
 */
export async function ttdPathUntukGuru(
  teacherRowId: string
): Promise<string | null> {
  await ensureTtdColumns();
  const own = await queryOne("SELECT ttd_path FROM users WHERE id = ?", [
    teacherRowId,
  ]);
  if (own?.ttd_path) return String(own.ttd_path);
  const linked = await queryOne(
    `SELECT ttd_path FROM users
      WHERE teacher_id = ? AND ttd_path IS NOT NULL
      ORDER BY (email IS NULL) ASC, created_at ASC
      LIMIT 1`,
    [teacherRowId]
  );
  return linked?.ttd_path ? String(linked.ttd_path) : null;
}

/** Gambar TTD (PNG/JPEG) milik satu akun — untuk pratinjau pemilik. */
export async function gambarTtdUser(userId: string): Promise<Buffer | null> {
  const ttd = await ambilTtdUser(userId);
  if (!ttd) return null;
  const berkas = await readSignature(ttd.path);
  return berkas ? berkas.data : null;
}

/**
 * Gambar TTD untuk dicetak di dokumen atas nama satu baris guru
 * (penerima slip, penanda tangan, dst.) — null bila guru itu belum
 * punya TTD (dokumen membiarkan ruang tanda tangan kosong seperti
 * biasa). Hanya PNG/JPEG yang dikembalikan (format yang bisa disemat
 * pembangkit PDF); berkas rusak/format lain → null, dokumen tetap
 * terbit.
 */
export async function gambarTtdUntukGuru(
  teacherRowId: string
): Promise<Buffer | null> {
  const path = await ttdPathUntukGuru(teacherRowId);
  if (!path) return null;
  const berkas = await readSignature(path);
  if (!berkas) return null;
  if (berkas.contentType !== "image/png" && berkas.contentType !== "image/jpeg")
    return null;
  return berkas.data;
}
