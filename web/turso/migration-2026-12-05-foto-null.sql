-- Migrasi 2026-12-05: photo_url boleh NULL.
-- NULL dipakai cron /api/cron/hapus-foto-lama untuk menandai foto bukti
-- yang sudah dihapus otomatis setelah lewat 60 hari (data absensi tetap).
-- SQLite tidak bisa mengubah NOT NULL langsung, jadi tabel dibangun ulang.
PRAGMA foreign_keys = OFF;
CREATE TABLE attendance_new (
  id TEXT PRIMARY KEY,
  teacher_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assignment_id TEXT REFERENCES teaching_assignments(id) ON DELETE SET NULL,
  date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  jp INTEGER NOT NULL CHECK (jp BETWEEN 1 AND 8),
  material TEXT,
  room TEXT,
  photo_url TEXT,
  submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
  status TEXT NOT NULL DEFAULT 'menunggu' CHECK (status IN ('menunggu','acc','tolak')),
  reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TEXT,
  review_note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (end_time > start_time)
);
INSERT INTO attendance_new (id, teacher_id, assignment_id, date, start_time, end_time, jp, material, room, photo_url, submitted_at, status, reviewed_by, reviewed_at, review_note, created_at)
  SELECT id, teacher_id, assignment_id, date, start_time, end_time, jp, material, room, photo_url, submitted_at, status, reviewed_by, reviewed_at, review_note, created_at FROM attendance;
DROP TABLE attendance;
ALTER TABLE attendance_new RENAME TO attendance;
CREATE INDEX IF NOT EXISTS attendance_teacher_date_idx ON attendance(teacher_id, date);
CREATE INDEX IF NOT EXISTS attendance_status_idx ON attendance(status);
PRAGMA foreign_keys = ON;
