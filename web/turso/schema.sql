-- ============================================================
-- Absensi & Gaji Guru — skema Turso (libSQL / SQLite)
-- Jalankan SEKALI pada database Turso.
-- Urutan: schema.sql dulu, baru seed.sql.
-- Cara menjalankan: tempel di Turso Dashboard → SQL Runner,
-- atau `turso db shell <nama-db> < turso/schema.sql` (CLI),
-- atau skrip node @libsql/client (lihat README).
-- ============================================================

-- ---------- Pengguna (akun login + profil guru digabung) ----------
-- Baris guru hasil seed belum punya email/password_hash (NULL) sampai
-- admin membuatkan akunnya dari menu Data Guru (isi email + sandi awal).
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,                       -- NULL sampai akun dibuat
  password_hash TEXT,                      -- bcrypt; NULL sampai akun dibuat
  full_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'guru' CHECK (role IN ('admin','guru','admin_guru')),
  teacher_id TEXT REFERENCES users(id),    -- guru/admin_guru: menunjuk barisnya sendiri
  position_allowance INTEGER NOT NULL DEFAULT 0, -- tunjangan jabatan Rp/bulan
  totp_secret TEXT,                        -- rahasia TOTP (terisi saat enrollment)
  totp_enabled INTEGER NOT NULL DEFAULT 0, -- 0/1 — aktif setelah kode pertama terverifikasi
  is_active INTEGER NOT NULL DEFAULT 1,
  is_owner INTEGER NOT NULL DEFAULT 0,     -- 1 = pemilik sistem (hanya dia yang mengelola peran admin)
  ttd_path TEXT,                           -- pathname berkas TTD Digital (Blob privat 'ttd/' / 'local:ttd/...'); NULL = belum punya TTD
  ttd_updated_at TEXT,                     -- kapan TTD terakhir disimpan (UTC, format datetime('now'))
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ---------- Mapel ajar ----------
CREATE TABLE IF NOT EXISTS teaching_assignments (
  id TEXT PRIMARY KEY,
  teacher_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  jenjang TEXT NOT NULL CHECK (jenjang IN ('SMP','SMA')),
  subject TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ---------- Absensi ----------
-- status: menunggu | acc | tolak (hanya 'acc' yang masuk hitungan honor)
-- photo_url: pathname Vercel Blob privat (prefix 'bukti/') atau
-- 'local:<path>' untuk fallback penyimpanan lokal saat dev.
CREATE TABLE IF NOT EXISTS attendance (
  id TEXT PRIMARY KEY,
  teacher_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assignment_id TEXT REFERENCES teaching_assignments(id) ON DELETE SET NULL,
  date TEXT NOT NULL,                      -- yyyy-mm-dd
  start_time TEXT NOT NULL,                -- HH:MM
  end_time TEXT NOT NULL,                  -- HH:MM
  jp INTEGER NOT NULL CHECK (jp BETWEEN 1 AND 8),
  material TEXT,
  room TEXT,
  photo_url TEXT,                          -- pathname blob; NULL = foto sudah dihapus otomatis (>60 hari)
  submitted_at TEXT NOT NULL DEFAULT (datetime('now')), -- jam absen tercatat otomatis
  status TEXT NOT NULL DEFAULT 'menunggu' CHECK (status IN ('menunggu','acc','tolak')),
  reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TEXT,
  review_note TEXT,
  -- Selesai sesi (2026-12-06): 'manual' | 'dini' | 'otomatis'; NULL = belum
  -- ditandai. status 'otomatis' tidak disimpan — dihitung malas dari
  -- date + end_time (WIB).
  selesai_jenis TEXT,
  selesai_at TEXT,
  jp_aktual INTEGER,
  alasan_dini TEXT,
  -- Logika pintar gaji (2026-12-07): fakta beku hitungan JP dari
  -- durasi nyata — jp_aktual membekukan JP efektif hasil hitungan
  -- untuk 'manual' maupun 'dini'; menit_awal = menit selesai sebelum
  -- akhir terencana; toleransi_menit = toleransi efektif yang dipakai.
  menit_awal INTEGER,
  toleransi_menit INTEGER,
  -- Presensi piket (2026-12-06): 'mengajar' (bawaan, semua presensi
  -- biasa) | 'piket' (menggantikan guru lain yang berhalangan).
  -- guru_diganti_id & alasan_piket hanya terisi untuk 'piket'.
  jenis TEXT NOT NULL DEFAULT 'mengajar' CHECK (jenis IN ('mengajar','piket')),
  guru_diganti_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  alasan_piket TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (end_time > start_time)
);
CREATE INDEX IF NOT EXISTS attendance_teacher_date_idx ON attendance(teacher_id, date);
CREATE INDEX IF NOT EXISTS attendance_status_idx ON attendance(status);

-- ---------- Penyesuaian honor (bonus / potongan) ----------
-- kind = ember agregasi lama menurut arah ('bonus' penambah,
-- 'potongan' pengurang) yang dibaca honor/rekap/Excel. Jenis
-- sesungguhnya dipilih dari katalog adjustment_kinds dan
-- DISNAPSHOT ke kind_id/kind_name/direction (fitur 2026-12-07);
-- kolom snapshot ditambahkan juga oleh migrasi runtime
-- ensureAdjustmentKinds() untuk DB lama.
CREATE TABLE IF NOT EXISTS adjustments (
  id TEXT PRIMARY KEY,
  teacher_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  period TEXT NOT NULL,                    -- tanggal 1 bulan berlaku (yyyy-mm-01)
  kind TEXT NOT NULL CHECK (kind IN ('bonus','potongan')),
  kind_id TEXT,                            -- id katalog jenis (NULL: baris lama)
  kind_name TEXT,                          -- snapshot nama jenis
  direction TEXT,                          -- snapshot arah: 'tambah' | 'kurang'
  amount INTEGER NOT NULL CHECK (amount >= 0),
  note TEXT,
  tanggal TEXT,                            -- tanggal efektif (yyyy-mm-dd); keanggotaan periode gajian dari sini (Mode Gajian 2026-12-07)
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS adjustments_teacher_period_idx ON adjustments(teacher_id, period);

-- ---------- Katalog jenis penyesuaian (data induk admin) ----------
-- Dikelola dari Honor & Penyesuaian → Kelola Jenis Penyesuaian.
-- Tiga baris bawaan (is_builtin=1, id tetap builtin-*): Bonus (+),
-- Potongan (−), Tunjangan Jabatan (+) — terkunci, tidak bisa dihapus.
CREATE TABLE IF NOT EXISTS adjustment_kinds (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('tambah','kurang')),
  is_builtin INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ---------- Pengaturan aplikasi (key-value) ----------
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- ---------- Pengajuan ganti sandi ----------
-- Sandi baru disimpan TERHASH (bcrypt) di new_password_hash, lalu kolom
-- itu DIKOSONGKAN (NULL) begitu admin memutuskan (ACC/Tolak). Saat ACC:
-- hash diterapkan ke users.password_hash dan semua sesi guru dibatalkan.
CREATE TABLE IF NOT EXISTS password_change_requests (
  id TEXT PRIMARY KEY,
  teacher_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  requester_name TEXT NOT NULL,
  email TEXT NOT NULL,
  new_password_hash TEXT,                  -- bcrypt; NULL setelah diproses
  note TEXT,
  via TEXT NOT NULL DEFAULT 'akun' CHECK (via IN ('akun','lupa_sandi')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  decided_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  decided_at TEXT,
  admin_note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ---------- Sesi login (perangkat terpercaya) ----------
-- Access token singkat = JWT bertanda tangan (tidak disimpan).
-- Refresh token panjang disimpan TERHASH (SHA-256) di sini.
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_token_hash TEXT NOT NULL UNIQUE,
  -- Hash token refresh SEBELUMNYA + waktu rotasi: token lama yang dipakai
  -- ulang dalam masa tenggang rotasi (30 dtk) tetap diterima, agar dua
  -- request paralel tidak saling membatalkan sesi (logout palsu).
  prev_refresh_token_hash TEXT,
  rotated_at TEXT,
  -- 1 = "Ingat perangkat ini" (cookie persisten 30 hari, geser);
  -- 0 = sesi hanya selama aplikasi/browser terbuka (session cookie).
  remember INTEGER NOT NULL DEFAULT 1,
  user_agent TEXT,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  -- Sebab pencabutan: 'other-device' (login di perangkat lain),
  -- 'logout', 'password-change'. Dipakai untuk pesan yang jelas ke user.
  revoke_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);

-- ---------- Riwayat login perangkat (2026-12-06) ----------
-- Satu baris per login BERHASIL (dicatat di createSession):
-- perangkat, IP, waktu — untuk kartu "Riwayat Login" di Beranda
-- admin. Retensi 60 hari: baris lebih tua dihapus otomatis
-- (pembersihan malas saat dibaca + cron harian).
CREATE TABLE IF NOT EXISTS login_history (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT,                         -- snapshot nama saat login
  email TEXT,                        -- snapshot email saat login
  ip TEXT,
  user_agent TEXT,
  device_label TEXT,                 -- mis. "Chrome · Windows" / "Aplikasi Presensi · Android"
  device_name TEXT,                  -- nama/model perangkat, mis. "Samsung SM-A546E" / "iPhone" / "PC Windows"
  device_type TEXT,                  -- "Ponsel" | "Tablet" | "Komputer"
  browser TEXT,                      -- nama + versi mayor, mis. "Chrome 131"
  os TEXT,                           -- mis. "Android 14" / "iOS 17" / "Windows" / "macOS 14"
  session_id TEXT,                   -- id baris sessions yang dibuat login ini
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS login_history_created_idx ON login_history(created_at);

-- ---------- Periode LIBUR (2026-12-07) ----------
-- Rentang tanggal libur yang ditetapkan admin (menu Libur). Selama
-- tanggal WIB hari ini berada dalam rentang mana pun, presensi BARU
-- (mengajar & piket) ditolak server; menyelesaikan sesi berjalan
-- tetap boleh. Tabel juga dibuat idempoten saat runtime
-- (lib/holidays-server.ts ensureHolidaysTable).
CREATE TABLE IF NOT EXISTS holidays (
  id TEXT PRIMARY KEY,
  tanggal_mulai TEXT NOT NULL,       -- yyyy-mm-dd, inklusif
  tanggal_selesai TEXT NOT NULL,     -- yyyy-mm-dd, inklusif
  keterangan TEXT NOT NULL,          -- teks bebas admin, tampil ke guru
  dibuat_oleh TEXT,                  -- id akun admin pembuat
  dibuat_pada TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS holidays_rentang_idx ON holidays(tanggal_mulai, tanggal_selesai);

-- Pengaturan bawaan (persis file DH_NOV-DES.xlsx)
INSERT OR IGNORE INTO settings (key, value) VALUES
  ('tarif_jp', '10000'),
  ('judul_rekap', 'DAFTAR HADIR DAN KESEJAHATERAAN GURU'),
  ('nama_yayasan', 'YAYASAN PESANTERN IQOMATUR RISALAH DARINGAN'),
  ('kota_ttd', 'Grujugan'),
  ('jabatan_ttd', 'Pengasuh YPP IQOMATUR RISALAH'),
  ('nama_ttd', 'K. BAIHAQI ZAINI');
