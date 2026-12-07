-- ============================================================
-- Migrasi: PEMILIK SISTEM (aturan kepemilikan admin, 2026-12-06)
-- Padanan dokumentasi dari migrasi runtime ensureOwnerColumns()
-- di src/lib/owner-server.ts — aplikasi menerapkannya sendiri
-- secara idempoten, berkas ini untuk pemasangan manual / audit.
--
-- users.is_owner = 1 menandai SATU akun pemilik (Nur Windasari,
-- admin pertama). Hanya pemilik yang boleh mengelola peran admin;
-- akun pemilik dilindungi dari admin lain; perubahan nama/email
-- akun pemilik wajib konfirmasi kata sandi akun tersebut.
-- ============================================================

ALTER TABLE users ADD COLUMN is_owner INTEGER NOT NULL DEFAULT 0;

-- Backfill: tetapkan pemilik pada akun admin Nur Windasari bila
-- belum ada pemilik sama sekali.
UPDATE users SET is_owner = 1
WHERE id = (
  SELECT id FROM users
  WHERE lower(email) = 'nwindasari33@gmail.com'
    AND role IN ('admin', 'admin_guru')
  LIMIT 1
)
AND NOT EXISTS (SELECT 1 FROM users WHERE is_owner = 1);
