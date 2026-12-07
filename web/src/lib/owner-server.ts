import { query, queryOne, run } from "./db";

/**
 * PEMILIK SISTEM (aturan kepemilikan admin, 2026-12-06).
 *
 * Tepat SATU akun ditetapkan sebagai pemilik: Nur Windasari S.Pd —
 * admin pertama sistem ini. Hanya pemilik yang boleh mengelola peran
 * admin (membuat akun admin, promosi, demosi) dan akun pemilik
 * dilindungi dari admin lain (peran, status aktif, tautan guru, nama,
 * email, dan sandi akunnya tidak bisa diubah admin lain). Perubahan
 * nama/email akun pemilik — termasuk oleh pemilik sendiri — wajib
 * dikonfirmasi kata sandi akun pemilik saat itu juga (diperiksa di
 * PATCH /api/profiles).
 *
 * Penanda disimpan di kolom users.is_owner (1 = pemilik). Migrasi
 * runtime idempoten meniru pola ensure*Columns proyek lain; berkas
 * dokumentasi pasangannya turso/migration-2026-12-06-pemilik-sistem.sql.
 *
 * Backfill: bila belum ada baris is_owner = 1, tetapkan pada akun admin
 * ber-email OWNER_EMAIL; bila akun itu tidak ada, pada akun admin
 * tertua (created_at, lalu id). Backfill berjalan SETIAP ensureOwner()
 * dipanggil (bukan sekali seumur proses) agar keadaan pulih sendiri
 * setelah restore dari berkas backup lama yang belum mengenal kolom
 * ini: baris hasil restore kehilangan penanda, lalu backfill berbasis
 * email menetapkannya lagi pada akun Nur.
 */
export const OWNER_EMAIL = "nwindasari33@gmail.com";
export const OWNER_NAME = "Nur Windasari";

const OWNER_COLUMNS: Record<string, string> = {
  is_owner: "INTEGER NOT NULL DEFAULT 0",
};

let columnsReady: Promise<void> | null = null;

export function ensureOwnerColumns(): Promise<void> {
  if (!columnsReady) {
    columnsReady = (async () => {
      try {
        const cols = await query("PRAGMA table_info(users)");
        const have = new Set(cols.map((c) => String(c.name)));
        for (const [name, def] of Object.entries(OWNER_COLUMNS)) {
          if (!have.has(name)) {
            await run(`ALTER TABLE users ADD COLUMN ${name} ${def}`);
          }
        }
      } catch {
        // Sama seperti migrasi runtime lain: kegagalan di sini tidak
        // boleh mematikan jalur lain; query yang butuh kolomnya akan
        // gagal sendiri dengan error yang terlihat.
        columnsReady = null;
      }
    })();
  }
  return columnsReady;
}

/**
 * Pastikan kolom ada DAN tepat satu pemilik ditetapkan. Mengembalikan
 * id akun pemilik, atau null bila belum ada akun admin sama sekali.
 */
export async function ensureOwner(): Promise<string | null> {
  await ensureOwnerColumns();
  const existing = await queryOne("SELECT id FROM users WHERE is_owner = 1 LIMIT 1");
  if (existing) return String(existing.id);
  const byEmail = await queryOne(
    "SELECT id FROM users WHERE lower(email) = ? AND role IN ('admin','admin_guru') LIMIT 1",
    [OWNER_EMAIL]
  );
  const pick =
    byEmail ||
    (await queryOne(
      "SELECT id FROM users WHERE role IN ('admin','admin_guru') ORDER BY created_at ASC, id ASC LIMIT 1"
    ));
  if (!pick) return null;
  await run("UPDATE users SET is_owner = 1 WHERE id = ?", [String(pick.id)]);
  return String(pick.id);
}

/** Id akun pemilik saat ini (menjalankan backfill lebih dulu). */
export const getOwnerId = ensureOwner;

/** Apakah baris akun `id` adalah akun pemilik? */
export async function isOwnerRow(id: string): Promise<boolean> {
  const ownerId = await ensureOwner();
  return !!ownerId && ownerId === id;
}
