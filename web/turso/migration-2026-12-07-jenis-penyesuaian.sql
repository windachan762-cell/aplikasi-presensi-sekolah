-- Migrasi 2026-12-07 — Katalog Jenis Penyesuaian (fitur jenis
-- penyesuaian bebas + alasan wajib + rincian per entri di slip).
--
-- DOKUMENTASI padanan migrasi runtime ensureAdjustmentKinds()
-- (src/lib/adjustments-server.ts) yang berjalan otomatis di
-- aplikasi. DB produksi TIDAK perlu menjalankan berkas ini manual.
--
-- 1) Tabel katalog jenis penyesuaian + tiga jenis bawaan terkunci.
CREATE TABLE IF NOT EXISTS adjustment_kinds (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('tambah','kurang')),
  is_builtin INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT OR IGNORE INTO adjustment_kinds (id, name, direction, is_builtin) VALUES
  ('builtin-bonus', 'Bonus', 'tambah', 1),
  ('builtin-potongan', 'Potongan', 'kurang', 1),
  ('builtin-tunjangan', 'Tunjangan Jabatan', 'tambah', 1);

-- 2) Kolom snapshot pada adjustments (nama & arah jenis saat entri
--    dibuat, agar sejarah tidak berubah bila katalog berubah).
ALTER TABLE adjustments ADD COLUMN kind_id TEXT;
ALTER TABLE adjustments ADD COLUMN kind_name TEXT;
ALTER TABLE adjustments ADD COLUMN direction TEXT;

-- 3) Backfill snapshot baris lama dari ember kind-nya.
UPDATE adjustments
   SET kind_name = CASE kind WHEN 'bonus' THEN 'Bonus' ELSE 'Potongan' END,
       direction = CASE kind WHEN 'bonus' THEN 'tambah' ELSE 'kurang' END
 WHERE kind_name IS NULL;
