-- ============================================================
-- Migrasi 2026-12-06: RIWAYAT LOGIN — tabel `login_history`.
-- Setiap login berhasil dicatat satu baris (perangkat, IP,
-- waktu) untuk kartu "Riwayat Login" di Beranda admin; baris
-- berumur > 60 hari dihapus otomatis (pembersihan malas saat
-- daftar dibaca + cron harian hapus-foto-lama).
-- Jalankan SEKALI pada database Turso produksi.
-- Catatan: aplikasi juga membuat tabel ini secara otomatis saat
-- runtime (ensureLoginHistoryTable di
-- src/lib/login-history-server.ts), jadi migrasi manual ini
-- bersifat cadangan/dokumentasi.
-- ============================================================
CREATE TABLE IF NOT EXISTS login_history (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,             -- id akun yang login (snapshot di bawah tetap terbaca walau akun berubah)
  name TEXT,                         -- snapshot nama saat login
  email TEXT,                        -- snapshot email saat login
  ip TEXT,                           -- IP klien (x-forwarded-for pertama / x-real-ip)
  user_agent TEXT,                   -- user-agent mentah
  device_label TEXT,                 -- label ramah hasil urai server, mis. "Chrome · Windows"
  session_id TEXT,                   -- id baris sessions yang dibuat login ini
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS login_history_created_idx ON login_history(created_at);
