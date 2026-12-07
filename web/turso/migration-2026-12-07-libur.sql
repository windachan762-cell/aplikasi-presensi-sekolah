-- Migrasi 2026-12-07 — Fitur LIBUR (menu admin).
-- Tabel periode libur: selama tanggal WIB hari ini berada dalam
-- rentang mana pun, POST presensi baru (mengajar & piket) ditolak
-- server dengan pesan berisi keterangan libur; menyelesaikan sesi
-- yang sudah berjalan tetap boleh. Tabel yang sama juga dibuat
-- idempoten saat runtime oleh lib/holidays-server.ts
-- (ensureHolidaysTable), jadi migrasi ini dokumentatif — aman
-- dijalankan berulang.
CREATE TABLE IF NOT EXISTS holidays (
  id TEXT PRIMARY KEY,
  tanggal_mulai TEXT NOT NULL,       -- yyyy-mm-dd, inklusif
  tanggal_selesai TEXT NOT NULL,     -- yyyy-mm-dd, inklusif
  keterangan TEXT NOT NULL,          -- teks bebas admin, tampil ke guru
  dibuat_oleh TEXT,                  -- id akun admin pembuat
  dibuat_pada TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS holidays_rentang_idx ON holidays(tanggal_mulai, tanggal_selesai);
