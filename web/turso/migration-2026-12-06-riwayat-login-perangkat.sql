-- ============================================================
-- Migrasi 2026-12-06 (kedua): RIWAYAT LOGIN — info perangkat
-- LENGKAP. Empat kolom baru di `login_history` hasil urai
-- user-agent di server (parseDeviceInfo di
-- src/lib/login-history-server.ts):
--   device_name — nama/model perangkat, mis. "Samsung SM-A546E",
--                 "Xiaomi 23129RA7EO", "iPhone", "PC Windows"
--   device_type — "Ponsel" | "Tablet" | "Komputer"
--   browser     — nama + versi mayor, mis. "Chrome 131",
--                 "Safari 17"; WebView APK → "Aplikasi Presensi"
--   os          — mis. "Android 14", "iOS 17", "Windows",
--                 "macOS 14"
-- Baris lama yang kolomnya masih NULL tidak masalah: tampilannya
-- dihitung server dari user_agent mentah saat daftar dibaca.
-- Jalankan SEKALI pada database Turso produksi. Catatan: aplikasi
-- juga menambahkan kolom ini secara otomatis saat runtime
-- (ensureLoginHistoryTable), jadi migrasi manual ini bersifat
-- cadangan/dokumentasi.
-- ============================================================
ALTER TABLE login_history ADD COLUMN device_name TEXT;
ALTER TABLE login_history ADD COLUMN device_type TEXT;
ALTER TABLE login_history ADD COLUMN browser TEXT;
ALTER TABLE login_history ADD COLUMN os TEXT;
