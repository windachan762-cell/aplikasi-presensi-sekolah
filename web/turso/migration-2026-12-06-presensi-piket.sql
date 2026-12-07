-- ============================================================
-- Migrasi 2026-12-06: fitur PRESENSI GURU PIKET (pengganti guru
-- yang berhalangan). Jalankan SEKALI pada database Turso produksi.
-- Aman: kolom `jenis` NOT NULL dengan bawaan 'mengajar' sehingga
-- semua baris presensi lama otomatis terbaca sebagai presensi
-- mengajar biasa; dua kolom lain boleh NULL.
-- Catatan: aplikasi juga memeriksa & menambah kolom ini secara
-- otomatis saat runtime (ensurePiketColumns di
-- src/lib/piket-server.ts), jadi migrasi manual ini bersifat
-- cadangan/dokumentasi.
-- ============================================================
ALTER TABLE attendance ADD COLUMN jenis TEXT NOT NULL DEFAULT 'mengajar'; -- 'mengajar' | 'piket'
ALTER TABLE attendance ADD COLUMN guru_diganti_id TEXT;  -- id guru yang digantikan; hanya terisi untuk 'piket'
ALTER TABLE attendance ADD COLUMN alasan_piket TEXT;     -- alasan kenapa guru itu digantikan; hanya terisi untuk 'piket'
