-- ============================================================
-- Migrasi 2026-12-06: KATALOG MAPEL (data induk) — tabel
-- `subjects`. Mapel tidak lagi diketik bebas saat diisikan ke
-- guru; admin mengatur katalog di halaman Setting Mapel
-- (/admin/mapel) dan Kelola Mapel guru memilih dari katalog.
-- Jalankan SEKALI pada database Turso produksi.
-- Catatan: aplikasi juga membuat tabel ini + backfill secara
-- otomatis saat runtime (ensureSubjectsTable di
-- src/lib/subjects-server.ts, dengan penanda settings
-- 'subjects_catalog_v1' agar backfill hanya sekali), jadi
-- migrasi manual ini bersifat cadangan/dokumentasi.
-- ============================================================
CREATE TABLE IF NOT EXISTS subjects (
  id TEXT PRIMARY KEY,
  jenjang TEXT NOT NULL CHECK (jenjang IN ('SMP','SMA')),
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Backfill: pasangan unik (jenjang, subject) dari mapel yang
-- sudah dipakai guru-guru (keunikan tidak peka huruf).
INSERT INTO subjects (id, jenjang, name)
SELECT lower(hex(randomblob(16))), jenjang, MIN(subject)
FROM teaching_assignments
GROUP BY jenjang, LOWER(TRIM(subject));
