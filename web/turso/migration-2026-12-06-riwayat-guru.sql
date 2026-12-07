-- ============================================================
-- Migrasi 2026-12-06 — Halaman admin "Riwayat Guru"
-- Indeks untuk pagination server-side riwayat presensi per guru
-- (GET /api/admin/riwayat memakai COUNT + LIMIT/OFFSET atas
-- teacher_id + rentang tanggal). Indeks ini juga sudah ada di
-- turso/schema.sql; jalankan berkas ini hanya sebagai dokumentasi /
-- untuk database lama yang dibuat sebelum indeksnya ada.
-- Idempoten: aman dijalankan berulang.
-- Padanan runtime: ensureRiwayatIndex() di
-- src/app/api/admin/riwayat/route.ts membuat indeks yang sama
-- secara otomatis, jadi migrasi manual TIDAK wajib.
-- ============================================================

CREATE INDEX IF NOT EXISTS attendance_teacher_date_idx
  ON attendance(teacher_id, date);
