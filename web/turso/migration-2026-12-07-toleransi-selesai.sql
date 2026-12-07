-- ============================================================
-- Migrasi 2026-12-07: LOGIKA PINTAR GAJI sesi selesai awal +
-- pengaturan toleransi.
-- Jalankan SEKALI pada database Turso produksi. Aman: hanya
-- menambah kolom baru yang semuanya boleh NULL; baris presensi
-- lama tetap berlaku (NULL = tidak ada fakta beku; Keterangan
-- Gaji baris lama tampil versi dasar dari jpEfektif tersimpan).
-- Catatan: aplikasi juga memeriksa & menambah kolom ini secara
-- otomatis saat runtime (ensureSelesaiColumns di
-- src/lib/selesai-server.ts), jadi migrasi manual ini bersifat
-- cadangan/dokumentasi.
-- ============================================================
ALTER TABLE attendance ADD COLUMN menit_awal INTEGER;      -- menit selesai sebelum akhir terencana (fakta beku)
ALTER TABLE attendance ADD COLUMN toleransi_menit INTEGER; -- toleransi efektif yang dipakai saat selesai (fakta beku)

-- Pengaturan baru (key-value, dibaca loadSettings; bawaan 10 menit
-- berlaku tanpa baris ini — INSERT hanya bila ingin menegaskan):
-- INSERT INTO settings (key, value) VALUES ('toleransi_selesai_menit', '10')
-- ON CONFLICT(key) DO UPDATE SET value = excluded.value;
