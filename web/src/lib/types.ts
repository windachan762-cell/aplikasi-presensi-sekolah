export type Role = "admin" | "guru" | "admin_guru";

/** Akun login + profil guru menyatu (tabel users di Turso). */
export interface Profile {
  id: string;
  email: string | null;
  full_name: string;
  role: Role;
  teacher_id: string | null; // guru/admin_guru: id baris gurunya (biasanya = id)
  position_allowance: number; // tunjangan jabatan (Rp / bulan)
  totp_enabled: boolean;
  is_active: boolean;
  /** Pemilik sistem (users.is_owner): hanya akun ini yang boleh
   * mengelola peran admin; akunnya dilindungi dari admin lain.
   * Lihat lib/owner-server.ts. */
  is_owner: boolean;
  /** Daftar jabatan akun ini (nama teks dari teacher_positions milik
   * teacher_id akun, urut nama). Diisi /api/auth/me khusus untuk blok
   * identitas atas; endpoint profil lain tidak mengisinya. Kosong /
   * undefined bila akun tak tertaut data guru atau belum berjabatan. */
  positions?: string[];
  created_at: string;
}

export interface Assignment {
  id: string;
  teacher_id: string;
  jenjang: "SMP" | "SMA";
  subject: string;
  is_active: boolean;
}

/** Penugasan jabatan ke guru (tabel teacher_positions) — meniru
 * Assignment, tetapi tanpa jenjang: jabatan disimpan sebagai NAMA
 * teks (meniru teaching_assignments.subject). */
export interface TeacherPosition {
  id: string;
  teacher_id: string;
  position: string;
}

/** Baris katalog jabatan (data induk) dari /api/positions. */
export interface PositionRow {
  id: string;
  name: string;
  usedBy: number;
}

export type AttendanceStatus = "menunggu" | "acc" | "tolak";

/**
 * Jenis presensi:
 * - 'mengajar': presensi mengajar biasa (kelas & mapel sendiri);
 * - 'piket'   : guru PIKET — menggantikan guru lain yang berhalangan.
 *               Wajib guru_diganti_id + alasan_piket; honor masuk baris
 *               terpisah "Honor Guru Piket" di slip (lihat honor-server).
 */
export type JenisPresensi = "mengajar" | "piket";

/**
 * Cara sebuah sesi mengajar berakhir:
 * - 'manual'   : guru menekan tombol Selesai;
 * - 'dini'     : guru mengakhiri lewat tombol Tidak Selesai dengan
 *                alasan WAJIB — label "JP Tidak Selesai";
 * - 'otomatis' : tidak pernah ditandai, tetapi akhir terencana (tanggal +
 *                jam selesai mengajar WIB) sudah lewat — dihitung malas
 *                (lazy) di server/klien lewat selesaiEfektif() di lib/selesai.
 * null pada `selesai_jenis` = belum ditandai selesai.
 * Sejak logika pintar gaji (2026-12-07): penyelesaian manual/dini
 * SEBELUM jam rencana berakhir membekukan JP hasil hitungan durasi
 * nyata ke `jp_aktual` (lihat hitungJpSelesai di lib/selesai.ts);
 * penyelesaian di/setelah jam berakhir & 'otomatis' = JP penuh.
 */
export type SelesaiJenis = "manual" | "dini" | "otomatis";

export interface Attendance {
  id: string;
  teacher_id: string;
  assignment_id: string | null;
  date: string; // yyyy-mm-dd
  start_time: string; // HH:MM
  end_time: string;
  jp: number;
  material: string | null;
  room: string | null;
  photo_url: string | null; // pathname blob privat / 'local:...' — tidak pernah URL publik; null = foto sudah dihapus otomatis (>60 hari)
  submitted_at: string; // jam absen tercatat otomatis
  status: AttendanceStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  /** Alasan tertulis admin saat menolak presensi (fitur 2026-12-06,
   *  lib/tolak-server.ts). Opsional: NULL bila ditolak tanpa alasan. */
  alasan_tolak: string | null;
  // --- Selesai sesi (fitur 2026-12-06; logika di lib/selesai.ts) ---
  selesai_jenis: SelesaiJenis | null; // tersimpan di DB; null = belum ditandai
  selesai_at: string | null; // ISO saat ditandai selesai
  jp_aktual: number | null; // JP efektif HASIL HITUNGAN yang dibekukan saat ditandai selesai (dini & manual sejak logika pintar 2026-12-07; baris lama: hanya 'dini', isian guru)
  alasan_dini: string | null; // alasan mengakhiri lebih awal (hanya 'dini')
  /** Fakta beku logika pintar gaji (2026-12-07): menit selesai
   *  sebelum akhir terencana & toleransi efektif yang dipakai.
   *  null pada baris lama / sesi yang belum ditandai selesai. */
  menit_awal: number | null;
  toleransi_menit: number | null;
  /** Status selesai EFEKTIF dari server — termasuk 'otomatis' hasil hitung malas. */
  selesai_efektif: SelesaiJenis | null;
  // --- Presensi piket (fitur 2026-12-06) ---
  jenis: JenisPresensi; // 'mengajar' | 'piket'
  guru_diganti_id: string | null; // id guru yang digantikan (hanya 'piket')
  guru_diganti_nama: string | null; // nama guru yang digantikan (join server; hanya 'piket')
  alasan_piket: string | null; // alasan kenapa digantikan (hanya 'piket')
  /** Label mapel ajar sesi ini dari join server ("SMA — Matematika");
   *  penting untuk sesi piket yang mapelnya milik guru yang diganti. */
  mapel_label: string | null;
}

export interface Adjustment {
  id: string;
  teacher_id: string;
  period: string; // tanggal 1 pada bulan berlaku (yyyy-mm-01)
  /** Tanggal efektif penyesuaian (yyyy-mm-dd) — keanggotaan PERIODE
   *  gajian selalu ditentukan dari tanggal ini lewat penyelesai
   *  terpusat (lib/periode.ts): pada mode Bulanan jatuh di bulan
   *  kolom period; pada mode 2 Minggu menentukan blok 14 harinya.
   *  Baris lama ter-backfill tanggal = period-nya oleh migrasi
   *  runtime (deterministik). */
  tanggal: string;
  /** Ember agregasi lama menurut arah: 'bonus' = penambah,
   *  'potongan' = pengurang. Semua agregasi (honor, rekap, Excel)
   *  membaca kolom ini — jenis khusus teragregasi menurut arahnya. */
  kind: "bonus" | "potongan";
  /** Katalog jenis penyesuaian (fitur 2026-12-07): id katalog +
   *  snapshot nama & arah saat entri dibuat. kind_id null pada
   *  baris lama; kind_name/direction baris lama terisi dari backfill
   *  migrasi ("Bonus"/"Potongan"). */
  kind_id: string | null;
  kind_name: string;
  direction: "tambah" | "kurang";
  amount: number;
  /** Alasan penyesuaian — WAJIB untuk entri baru; baris lama bisa null. */
  note: string | null;
  created_at: string;
}

/** Satu jenis pada katalog jenis penyesuaian (data induk admin). */
export interface AdjustmentKind {
  id: string;
  name: string;
  direction: "tambah" | "kurang";
  /** Jenis bawaan (Bonus, Potongan, Tunjangan Jabatan) — terkunci. */
  is_builtin: boolean;
  usedBy: number;
}

/** Satu periode LIBUR (fitur admin 2026-12-07): rentang tanggal
 *  kalender inklusif [tanggal_mulai, tanggal_selesai]; selama hari
 *  ini (WIB) berada di dalamnya, presensi BARU ditutup server. */
export interface Holiday {
  id: string;
  tanggal_mulai: string;
  tanggal_selesai: string;
  keterangan: string;
  dibuat_oleh: string | null;
  dibuat_pada: string;
}

/** Status libur relatif terhadap hari ini: di dalam rentang →
 *  "berlangsung"; belum mulai → "akan_datang"; sudah lewat →
 *  "selesai". */
export type HolidayStatus = "berlangsung" | "akan_datang" | "selesai";

export interface PasswordChangeRequest {
  id: string;
  teacher_id: string | null;
  requester_name: string;
  email: string;
  status: "pending" | "approved" | "rejected";
  via: "akun" | "lupa_sandi";
  created_at: string;
  decided_at: string | null;
  admin_note: string | null;
}

export interface AppSettings {
  tarif_jp: number;
  menit_per_jp: number; // lama 1 JP dalam menit (bawaan 45, sah 1–240)
  toleransi_selesai_menit: number; // toleransi selesai awal (menit, bawaan 10, sah 0–240) — logika pintar gaji 2026-12-07
  /** Mode gajian (fitur 2026-12-07): 'bulanan' (bulan kalender,
   *  bawaan) atau 'dua_mingguan' (blok 14 hari dari tanggal mulai
   *  siklus). Penyelesai periode terpusat: lib/periode.ts. */
  mode_gajian: "bulanan" | "dua_mingguan";
  /** Tanggal mulai PERIODE GAJIAN PERTAMA (yyyy-mm-dd) untuk mode
   *  2 minggu; "" = belum diisi admin — jangkar efektif adalah
   *  bawaan terhitung (Senin pekan tanggal 1 bulan berjalan, lihat
   *  lib/periode.ts). Semua blok 14 hari dihitung maju & mundur
   *  dari tanggal ini; tidak ada periode yang disimpan. */
  gajian_siklus_mulai: string;
  judul_rekap: string;
  nama_yayasan: string;
  kota_ttd: string;
  jabatan_ttd: string;
  nama_ttd: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  tarif_jp: 10000,
  menit_per_jp: 45,
  toleransi_selesai_menit: 10,
  mode_gajian: "bulanan",
  gajian_siklus_mulai: "",
  judul_rekap: "DAFTAR HADIR DAN KESEJAHATERAAN GURU",
  nama_yayasan: "YAYASAN PESANTERN IQOMATUR RISALAH DARINGAN",
  kota_ttd: "Grujugan",
  jabatan_ttd: "Pengasuh YPP IQOMATUR RISALAH",
  nama_ttd: "K. BAIHAQI ZAINI",
};

export const isAdminRole = (r?: Role | null) => r === "admin" || r === "admin_guru";

/**
 * Akses efektif — TERDETEKSI OTOMATIS dari data akun, bukan pilihan manual:
 * - isAdmin: peran akun admin (role 'admin' atau warisan 'admin_guru').
 * - canTeach: akun TERTAUT ke data guru (teacher_id terisi dan baris guru
 *   itu ada) — admin yang tertaut otomatis bisa absen mengajar, admin
 *   tanpa tautan tidak.
 * Sumber kebenaran di server: getEffectiveAccess() di lib/auth-server.ts
 * (memeriksa keberadaan baris guru di database). Fungsi estimateAccess()
 * di bawah adalah padanan murni (client/UI/middleware) tanpa cek database.
 */
export interface EffectiveAccess {
  isAdmin: boolean;
  canTeach: boolean;
  teacherId: string | null; // id baris guru untuk absensi/honor pribadi
  label: "Admin + Mengajar" | "Admin" | "Guru" | "Tanpa akses";
}

export function accessLabel(isAdmin: boolean, canTeach: boolean): EffectiveAccess["label"] {
  if (isAdmin && canTeach) return "Admin + Mengajar";
  if (isAdmin) return "Admin";
  if (canTeach) return "Guru";
  return "Tanpa akses";
}

export function estimateAccess(
  p?: { role?: Role | null; teacher_id?: string | null } | null
): EffectiveAccess {
  const isAdmin = isAdminRole(p?.role);
  const teacherId = p?.teacher_id || null;
  const canTeach = !!teacherId;
  return { isAdmin, canTeach, teacherId: canTeach ? teacherId : null, label: accessLabel(isAdmin, canTeach) };
}
