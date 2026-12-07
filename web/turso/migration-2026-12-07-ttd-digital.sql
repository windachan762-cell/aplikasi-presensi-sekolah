-- ============================================================
-- Migrasi 2026-12-07 — TTD Digital (gambar tanda tangan per akun)
-- ============================================================
-- Kolom baru di tabel users:
--   ttd_path       TEXT  pathname berkas gambar TTD (Vercel Blob
--                        privat prefix 'ttd/', atau 'local:ttd/...'
--                        pada fallback penyimpanan lokal); NULL =
--                        akun belum punya TTD.
--   ttd_updated_at TEXT  cap waktu TTD terakhir disimpan
--                        (UTC, format datetime('now')).
--
-- TTD HANYA dibuat dengan menggambar di papan gambar Pengaturan
-- (API /api/ttd menerima data URL PNG hasil canvas — tidak ada
-- jalur unggah berkas). Helper server terpusat: src/lib/ttd-server.ts
-- (ensureTtdColumns menjalankan padanan ALTER ini secara runtime &
-- idempoten, jadi migrasi manual TIDAK wajib — berkas ini dokumentasi).
-- ============================================================

ALTER TABLE users ADD COLUMN ttd_path TEXT;
ALTER TABLE users ADD COLUMN ttd_updated_at TEXT;
