-- =====================================================================
-- Migrasi DOKUMENTASI — Mode Gajian & tanggal efektif penyesuaian
-- (2026-12-07). TIDAK wajib dijalankan manual: penambahan kolom &
-- backfill berjalan OTOMATIS dan IDEMPOTEN saat runtime lewat
-- ensureAdjustmentKinds() di src/lib/adjustments-server.ts (pola yang
-- sama dengan migrasi kolom penyesuaian & toleransi sebelumnya).
-- Berkas ini dokumentasi skema untuk pemasangan DB baru / audit.
-- =====================================================================

-- 1) Kolom tanggal efektif pada penyesuaian. Keanggotaan PERIODE
--    GAJIAN sebuah penyesuaian selalu ditentukan dari tanggal ini
--    lewat penyelesai terpusat src/lib/periode.ts:
--    - mode Bulanan      → bulan kalender yang memuat tanggalnya;
--    - mode Per 2 Minggu → blok 14 hari (dari settings
--      gajian_siklus_mulai) yang memuat tanggalnya.
ALTER TABLE adjustments ADD COLUMN tanggal TEXT;

-- 2) Backfill baris lama (deterministik): tanggal = kolom period
--    (tanggal 1 bulannya) — tepat satu periode di kedua mode, dan
--    total bulanan lama tidak berubah.
UPDATE adjustments SET tanggal = period
 WHERE tanggal IS NULL OR tanggal = '';

-- 3) Pengaturan mode gajian (tabel settings, key-value):
--    mode_gajian          : 'bulanan' (bawaan) | 'dua_mingguan'
--    gajian_siklus_mulai  : 'yyyy-mm-dd' tanggal mulai siklus mode
--                           2 minggu; kosong = jangkar bawaan
--                           terhitung (Senin pekan tanggal 1 bulan
--                           berjalan) — lihat anchorBawaan() di
--                           src/lib/periode.ts.
-- Pengelolaan resmi: PUT /api/admin/mode-gajian (khusus admin).
