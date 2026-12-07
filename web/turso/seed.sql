-- ============================================================
-- Seed: 17 guru + 33 mapel ajar persis file DH_NOV-DES.xlsx
-- Jalankan SETELAH turso/schema.sql.
-- Idempoten: INSERT OR IGNORE dengan id tetap — aman dijalankan ulang.
-- Catatan file: baris ke-3 MUSLIHATUL IMANIAH di file tidak berisi
-- jenjang/mapel (sel kosong), jadi hanya 2 mapel untuk beliau.
-- Baris guru belum punya email & password_hash: admin membuatkan akun
-- dari menu Admin → Data Guru (isi email + sandi awal guru ybs).
-- teacher_id menunjuk barisnya sendiri (akun & profil menyatu).
-- ============================================================

INSERT OR IGNORE INTO users (id, full_name, role, teacher_id) VALUES ('guru-01', 'ALI WAFI S.Pd', 'guru', 'guru-01');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-01', 'guru-01', 'SMP', 'Bhs Inggris');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-02', 'guru-01', 'SMA', '.');

INSERT OR IGNORE INTO users (id, full_name, role, teacher_id) VALUES ('guru-02', 'KH. MUSTAFA S.Pd', 'guru', 'guru-02');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-03', 'guru-02', 'SMP', 'Fathul Qorib');

INSERT OR IGNORE INTO users (id, full_name, role, teacher_id) VALUES ('guru-03', 'MOCH IMRON ROSYIDI', 'guru', 'guru-03');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-04', 'guru-03', 'SMP', 'IPS');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-05', 'guru-03', 'SMA', 'Sejarah Indonesia');

INSERT OR IGNORE INTO users (id, full_name, role, teacher_id) VALUES ('guru-04', 'MAHRUS ALI, S.Pd', 'guru', 'guru-04');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-06', 'guru-04', 'SMA', 'Ta''limul Muta''allim');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-07', 'guru-04', 'SMA', 'Waroqot');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-08', 'guru-04', 'SMA', 'Bhs Arab');

INSERT OR IGNORE INTO users (id, full_name, role, teacher_id) VALUES ('guru-05', 'MUHAMMAD A.FOUR GUSTY', 'guru', 'guru-05');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-09', 'guru-05', 'SMP', 'Matematika');

INSERT OR IGNORE INTO users (id, full_name, role, teacher_id) VALUES ('guru-06', 'FENTI NUR LAILI', 'guru', 'guru-06');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-10', 'guru-06', 'SMP', 'Bhs Indonesia');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-11', 'guru-06', 'SMA', 'Geografi');

INSERT OR IGNORE INTO users (id, full_name, role, teacher_id) VALUES ('guru-07', 'ZAKIYAH AGUSTIN S.Pd', 'guru', 'guru-07');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-12', 'guru-07', 'SMP', 'PAI');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-13', 'guru-07', 'SMA', 'PAI');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-14', 'guru-07', 'SMP', 'Bhs Indonesia');

INSERT OR IGNORE INTO users (id, full_name, role, teacher_id) VALUES ('guru-08', 'ABDUL KAVI KAMAL', 'guru', 'guru-08');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-15', 'guru-08', 'SMP', 'TIK');

INSERT OR IGNORE INTO users (id, full_name, role, teacher_id) VALUES ('guru-09', 'MUSLIHATUL IMANIAH S.Ag', 'guru', 'guru-09');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-16', 'guru-09', 'SMP', 'BTQ');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-17', 'guru-09', 'SMP', 'Ta''limul Muta''allim');

INSERT OR IGNORE INTO users (id, full_name, role, teacher_id) VALUES ('guru-10', 'M. IRHAMNI MAULANA, S.Pd.', 'guru', 'guru-10');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-18', 'guru-10', 'SMA', 'PJOK');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-19', 'guru-10', 'SMP', 'PJOK');

INSERT OR IGNORE INTO users (id, full_name, role, teacher_id) VALUES ('guru-11', 'NUR WINDASARI S.Pd', 'guru', 'guru-11');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-20', 'guru-11', 'SMP', 'Matematika');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-21', 'guru-11', 'SMA', 'Matematika');

INSERT OR IGNORE INTO users (id, full_name, role, teacher_id) VALUES ('guru-12', 'IIBTA USNATUL HASANAH S.H', 'guru', 'guru-12');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-22', 'guru-12', 'SMP', 'PKN');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-23', 'guru-12', 'SMA', 'PKN');

INSERT OR IGNORE INTO users (id, full_name, role, teacher_id) VALUES ('guru-13', 'MOCH RAMSEH S.Pd', 'guru', 'guru-13');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-24', 'guru-13', 'SMP', 'Bhs Madura');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-25', 'guru-13', 'SMA', 'Sosiologi');

INSERT OR IGNORE INTO users (id, full_name, role, teacher_id) VALUES ('guru-14', 'RATIH KARIM MAULIDA PUTRI', 'guru', 'guru-14');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-26', 'guru-14', 'SMP', 'IPA');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-27', 'guru-14', 'SMA', 'Biologi');

INSERT OR IGNORE INTO users (id, full_name, role, teacher_id) VALUES ('guru-15', 'NAUFAL UBAIDILLAH', 'guru', 'guru-15');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-28', 'guru-15', 'SMP', 'Seni Budaya');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-29', 'guru-15', 'SMA', 'Seni Budaya');

INSERT OR IGNORE INTO users (id, full_name, role, teacher_id) VALUES ('guru-16', 'M FAIZAL HAFIDZ', 'guru', 'guru-16');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-30', 'guru-16', 'SMP', 'Prakarya');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-31', 'guru-16', 'SMA', 'Prakarya');

INSERT OR IGNORE INTO users (id, full_name, role, teacher_id) VALUES ('guru-17', 'BAHJATUL FATAYAH', 'guru', 'guru-17');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-32', 'guru-17', 'SMA', 'Ekonomi');
INSERT OR IGNORE INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES ('ajar-33', 'guru-17', 'SMA', 'Sejarah Peminatan');
