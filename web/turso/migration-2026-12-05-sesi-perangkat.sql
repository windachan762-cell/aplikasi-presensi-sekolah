-- ============================================================
-- Migrasi 2026-12-05: logika sesi perangkat (ingat perangkat,
-- sesi tunggal per akun, rotasi refresh token + masa tenggang).
-- Jalankan SEKALI pada database Turso produksi. Aman: hanya
-- menambah kolom baru; baris sesi lama tetap berlaku (remember
-- bawaan 1 = persisten seperti perilaku sebelumnya).
-- Catatan: aplikasi juga memeriksa & menambah kolom ini secara
-- otomatis saat runtime (ensureSessionColumns di auth-server),
-- jadi migrasi manual ini bersifat cadangan/dokumentasi.
-- ============================================================
ALTER TABLE sessions ADD COLUMN prev_refresh_token_hash TEXT;
ALTER TABLE sessions ADD COLUMN rotated_at TEXT;
ALTER TABLE sessions ADD COLUMN remember INTEGER NOT NULL DEFAULT 1;
ALTER TABLE sessions ADD COLUMN revoke_reason TEXT;
