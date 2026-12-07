import { NAMA_BULAN, NAMA_BULAN_SINGKAT, periodKey } from "./format";

/**
 * PENYELESAI PERIODE GAJIAN TERPUSAT (fitur Mode Gajian 2026-12-07).
 *
 * SATU-SATUNYA tempat logika periode gajian tinggal: Honor (admin &
 * guru), Slip Gaji (JSON, PDF, pratinjau), Rekap layar, dan export
 * Excel SEMUA menurunkan rentang tanggal, label, dan daftar periode
 * dari berkas ini — dilarang menulis ulang logika periode di tempat
 * lain. Berkas ini MURNI (tanpa akses DB / server) agar bisa dipakai
 * klien & server dan diuji satuan secara terpisah.
 *
 * Dua mode (pengaturan admin `mode_gajian`):
 * - 'bulanan'      : periode = bulan kalender (perilaku lama persis).
 * - 'dua_mingguan' : periode = blok 14 hari berurutan yang dijangkar
 *   pada `gajian_siklus_mulai` (tanggal mulai periode gajian PERTAMA): periode ke-k
 *   adalah [jangkar + 14k, jangkar + 14k + 13] untuk k ≥ 0. Domain
 *   periode MULAI di jangkar — tanggal sebelum jangkar tidak masuk
 *   periode mana pun; blok boleh melintasi bulan & tahun.
 *
 * Semua hitungan memakai aritmetika tanggal kalender UTC atas string
 * "yyyy-mm-dd" — tidak ada konversi zona waktu di sini.
 */

export type ModeGajian = "bulanan" | "dua_mingguan";

/** Status sebuah periode relatif terhadap hari ini (kalender WIB):
 *  sudah lewat → "arsip"; memuat hari ini → "berjalan"; belum mulai
 *  → "akan_datang". Dipakai chip status di pemilih periode & kepala
 *  halaman Honor/Slip/Rekap — satu-satunya tempat status diturunkan. */
export type StatusPeriode = "arsip" | "berjalan" | "akan_datang";

export function statusPeriode(p: PeriodeGajian, hariIni: string): StatusPeriode {
  if (hariIni < p.dari) return "akan_datang";
  if (hariIni >= p.sampai) return "arsip";
  return "berjalan";
}

/** Teks chip untuk statusPeriode(). */
export const LABEL_STATUS_PERIODE: Record<StatusPeriode, string> = {
  arsip: "Arsip",
  berjalan: "Sedang Berjalan",
  akan_datang: "Akan Datang",
};

export interface PeriodeGajian {
  mode: ModeGajian;
  /** Tanggal mulai periode, inklusif ("yyyy-mm-dd"). */
  dari: string;
  /** Tanggal akhir periode, EKSKLUSIF ("yyyy-mm-dd"). */
  sampai: string;
  /** Label manusiawi: "Desember 2026" / "8 – 21 Des 2026". */
  label: string;
  /**
   * Kunci stabil periode untuk URL & state: mode bulanan memakai
   * "yyyy-mm"; mode 2 minggu memakai tanggal mulainya ("yyyy-mm-dd").
   */
  kunci: string;
}

const HARI_MS = 86400_000;

export function ymdValid(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
  );
}

export function ymdKeMs(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

export function msKeYmd(ms: number): string {
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** ymd + n hari (n boleh negatif). */
export function tambahHari(ymd: string, n: number): string {
  return msKeYmd(ymdKeMs(ymd) + n * HARI_MS);
}

/** Selisih hari dari a ke b (b − a); positif bila b sesudah a. */
export function selisihHari(a: string, b: string): number {
  return Math.round((ymdKeMs(b) - ymdKeMs(a)) / HARI_MS);
}

/** Semua tanggal dalam rentang [dari, sampai) sebagai daftar ymd. */
export function daftarTanggal(dari: string, sampai: string): string[] {
  const out: string[] = [];
  let cur = dari;
  while (cur < sampai) {
    out.push(cur);
    cur = tambahHari(cur, 1);
  }
  return out;
}

/** Label rentang tanggal inklusif [dari, akhirInklusif]. */
export function labelRentang(dari: string, akhirInklusif: string): string {
  const [y1, m1, d1] = dari.split("-").map(Number);
  const [y2, m2, d2] = akhirInklusif.split("-").map(Number);
  if (y1 === y2 && m1 === m2) {
    return `${d1} – ${d2} ${NAMA_BULAN_SINGKAT[m1 - 1]} ${y1}`;
  }
  if (y1 === y2) {
    return `${d1} ${NAMA_BULAN_SINGKAT[m1 - 1]} – ${d2} ${NAMA_BULAN_SINGKAT[m2 - 1]} ${y2}`;
  }
  return `${d1} ${NAMA_BULAN_SINGKAT[m1 - 1]} ${y1} – ${d2} ${NAMA_BULAN_SINGKAT[m2 - 1]} ${y2}`;
}

/* ---------------- Mode bulanan ---------------- */

export function periodeBulanan(year: number, monthIdx0: number): PeriodeGajian {
  const dari = periodKey(year, monthIdx0);
  const sampai = periodKey(
    monthIdx0 === 11 ? year + 1 : year,
    (monthIdx0 + 1) % 12
  );
  return {
    mode: "bulanan",
    dari,
    sampai,
    label: `${NAMA_BULAN[monthIdx0]} ${year}`,
    kunci: `${year}-${String(monthIdx0 + 1).padStart(2, "0")}`,
  };
}

export function periodeBulananUntukTanggal(ymd: string): PeriodeGajian {
  const [y, m] = ymd.split("-").map(Number);
  return periodeBulanan(y, m - 1);
}

/* ---------------- Mode 2 minggu ---------------- */

/**
 * Jangkar bawaan bila admin belum mengisi tanggal mulai periode pertama:
 * Senin pada pekan yang memuat tanggal 1 bulan berjalan (relatif
 * terhadap `hariIni`). Dipakai saat mode 2 minggu pertama diaktifkan
 * & sebagai jangkar efektif selama pengaturan belum disimpan.
 */
export function anchorBawaan(hariIni: string): string {
  const [y, m] = hariIni.split("-").map(Number);
  const tgl1 = periodKey(y, m - 1);
  const dow = new Date(ymdKeMs(tgl1)).getUTCDay(); // 0=Minggu … 6=Sabtu
  const mundur = (dow + 6) % 7; // jarak ke Senin pekan itu
  return tambahHari(tgl1, -mundur);
}

/** Jangkar efektif: tersimpan bila sah, selain itu bawaan terhitung. */
export function anchorEfektif(
  tersimpan: string | null | undefined,
  hariIni: string
): string {
  return ymdValid(tersimpan) ? tersimpan : anchorBawaan(hariIni);
}

/** Periode gajian PERTAMA (blok ke-0) — mulai tepat pada jangkar. */
export function periodePertamaDuaMingguan(anchor: string): PeriodeGajian {
  const sampai = tambahHari(anchor, 14);
  return {
    mode: "dua_mingguan",
    dari: anchor,
    sampai,
    label: labelRentang(anchor, tambahHari(sampai, -1)),
    kunci: anchor,
  };
}

/**
 * Periode 2 minggu (blok 14 hari) yang MEMUAT tanggal `ymd`.
 * DOMAIN PERIODE MULAI DI JANGKAR (keputusan user 2026-12-07 15:01):
 * tanggal SEBELUM periode pertama TIDAK masuk periode mana pun —
 * fungsi ini mengembalikan null untuknya (BUKAN blok hitung-mundur),
 * dan setiap pemanggil wajib menangani null dengan anggun.
 */
export function periodeDuaMingguanUntukTanggal(
  anchor: string,
  ymd: string
): PeriodeGajian | null {
  if (ymd < anchor) return null;
  const k = Math.floor(selisihHari(anchor, ymd) / 14);
  const dari = tambahHari(anchor, k * 14);
  const sampai = tambahHari(dari, 14);
  return {
    mode: "dua_mingguan",
    dari,
    sampai,
    label: labelRentang(dari, tambahHari(sampai, -1)),
    kunci: dari,
  };
}

/** Periode 2 minggu yang MULAI tepat pada `dari` (harus sejajar
 *  jangkar DAN tidak sebelum jangkar — domain mulai di jangkar). */
export function periodeDuaMingguanDariMulai(
  anchor: string,
  dari: string
): PeriodeGajian | null {
  if (!ymdValid(dari)) return null;
  if (dari < anchor) return null;
  if (selisihHari(anchor, dari) % 14 !== 0) return null;
  const p = periodeDuaMingguanUntukTanggal(anchor, dari);
  return p && p.dari === dari ? p : null;
}

/* ---------------- Umum ---------------- */

/**
 * Periode aktif (yang memuat `hariIni`) menurut mode & jangkar.
 * Mode Bulanan selalu punya periode aktif. Mode 2 Minggu
 * mengembalikan null bila hari ini SEBELUM periode pertama —
 * keadaan sah "periode gajian belum dimulai", bukan error;
 * pemanggil menampilkan periode pertama sebagai pilihan bawaan.
 */
export function periodeAktif(
  mode: ModeGajian,
  anchor: string,
  hariIni: string
): PeriodeGajian | null {
  return mode === "dua_mingguan"
    ? periodeDuaMingguanUntukTanggal(anchor, hariIni)
    : periodeBulananUntukTanggal(hariIni);
}

/**
 * Turunkan periode dari kunci URL/state. Mengembalikan null bila
 * kunci tidak sah untuk mode itu (mis. tanggal mulai blok yang tidak
 * sejajar jangkar).
 */
export function periodeDariKunci(
  mode: ModeGajian,
  anchor: string,
  kunci: string
): PeriodeGajian | null {
  if (mode === "dua_mingguan") {
    return periodeDuaMingguanDariMulai(anchor, kunci);
  }
  const m = /^(\d{4})-(\d{2})(?:-01)?$/.exec(kunci || "");
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (year < 2000 || year > 2100 || month < 1 || month > 12) return null;
  return periodeBulanan(year, month - 1);
}

/**
 * Daftar periode untuk pemilih (urut menaik menurut tanggal mulai):
 * - bulanan: `bulanSebelum` bulan sebelum bulan berjalan s.d. 1 bulan
 *   sesudahnya (perilaku lama, tidak berubah);
 * - dua_mingguan: dari PERIODE PERTAMA (jangkar) s.d. periode yang
 *   sedang berjalan — tidak ada periode sebelum jangkar dan tidak
 *   ada periode masa depan sesudah yang berjalan.
 */
export function daftarPeriode(
  mode: ModeGajian,
  anchor: string,
  hariIni: string,
  opts?: { bulanSebelum?: number; blokSebelum?: number; blokSesudah?: number }
): PeriodeGajian[] {
  const out: PeriodeGajian[] = [];
  if (mode === "dua_mingguan") {
    // Daftar pemilih TERBATAS [periode pertama .. periode berjalan]
    // (keputusan user 2026-12-07 15:01): periode masa depan sesudah
    // yang berjalan TIDAK ditampilkan — periode berikutnya muncul
    // sendiri otomatis saat waktunya tiba. Bila periode pertama pun
    // belum mulai, daftar hanya memuat periode pertama itu.
    const aktif = periodeAktif(mode, anchor, hariIni);
    const kMax = aktif ? selisihHari(anchor, aktif.dari) / 14 : 0;
    for (let k = 0; k <= kMax; k++) {
      const p = periodeDuaMingguanDariMulai(anchor, tambahHari(anchor, k * 14));
      if (p) out.push(p);
    }
    return out;
  }
  const aktif = periodeBulananUntukTanggal(hariIni);
  const sebelum = opts?.bulanSebelum ?? 11;
  const [y, m] = aktif.dari.split("-").map(Number);
  for (let k = -sebelum; k <= 1; k++) {
    const idx = m - 1 + k;
    const yy = y + Math.floor(idx / 12);
    const mm = ((idx % 12) + 12) % 12;
    out.push(periodeBulanan(yy, mm));
  }
  return out;
}
