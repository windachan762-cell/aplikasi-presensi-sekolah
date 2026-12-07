-- ============================================================
-- Migrasi 2026-12-06: fitur SELESAI SESI MENGAJAR (manual /
-- selesai dini beralasan / otomatis saat jam JP berakhir).
-- Jalankan SEKALI pada database Turso produksi. Aman: hanya
-- menambah kolom baru yang semuanya boleh NULL; baris presensi
-- lama tetap berlaku (NULL = belum pernah ditandai selesai;
-- status efektif 'otomatis' dihitung malas dari tanggal + jam
-- selesai mengajar, lihat src/lib/selesai.ts).
-- Catatan: aplikasi juga memeriksa & menambah kolom ini secara
-- otomatis saat runtime (ensureSelesaiColumns di
-- src/lib/selesai-server.ts), jadi migrasi manual ini bersifat
-- cadangan/dokumentasi.
-- ============================================================
ALTER TABLE attendance ADD COLUMN selesai_jenis TEXT;  -- 'manual' | 'dini' | 'otomatis'; NULL = belum ditandai
ALTER TABLE attendance ADD COLUMN selesai_at TEXT;     -- stempel waktu (ISO) saat sesi ditandai selesai
ALTER TABLE attendance ADD COLUMN jp_aktual INTEGER;   -- JP yang benar-benar dijalankan; hanya terisi untuk 'dini'
ALTER TABLE attendance ADD COLUMN alasan_dini TEXT;    -- alasan guru mengakhiri sesi lebih awal
