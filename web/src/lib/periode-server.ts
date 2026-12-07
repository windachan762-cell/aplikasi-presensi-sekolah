import { loadSettings } from "./honor-server";
import { hariIniWIB } from "./selesai";
import {
  anchorEfektif,
  daftarPeriode,
  periodeAktif,
  periodeBulanan,
  periodeBulananUntukTanggal,
  periodeDariKunci,
  periodePertamaDuaMingguan,
  ymdValid,
  type ModeGajian,
  type PeriodeGajian,
} from "./periode";

/**
 * Sisi server penyelesai periode gajian (lib/periode.ts): membaca
 * mode & tanggal mulai periode pertama dari settings, dan menyediakan
 * penurunan periode dari parameter URL untuk semua endpoint
 * (honor, slip, rekap, export). TIDAK ada logika periode lain di
 * endpoint — semua lewat sini.
 */

export interface ModeGajianState {
  mode: ModeGajian;
  /** Tanggal mulai periode pertama TERSIMPAN ("" bila admin belum mengisi). */
  siklusMulaiTersimpan: string;
  /** Jangkar efektif (tersimpan, atau bawaan terhitung). */
  anchor: string;
}

export async function muatModeGajian(): Promise<ModeGajianState> {
  const settings = await loadSettings();
  const tersimpan = ymdValid(settings.gajian_siklus_mulai)
    ? settings.gajian_siklus_mulai
    : "";
  return {
    mode: settings.mode_gajian,
    siklusMulaiTersimpan: tersimpan,
    anchor: anchorEfektif(tersimpan || null, hariIniWIB()),
  };
}

export interface KonteksPeriode {
  state: ModeGajianState;
  /** Periode yang sedang berjalan; null HANYA pada mode 2 Minggu
   *  bila hari ini sebelum periode pertama ("belum dimulai"). */
  aktif: PeriodeGajian | null;
  /** Periode gajian pertama (mode 2 Minggu: blok jangkar; mode
   *  Bulanan: sama dengan periode aktif). Pilihan bawaan saat
   *  periode berjalan belum ada. */
  pertama: PeriodeGajian;
  daftar: PeriodeGajian[];
}

/** Mode + periode berjalan + daftar pemilih, untuk endpoint & UI. */
export async function konteksPeriode(): Promise<KonteksPeriode> {
  const state = await muatModeGajian();
  const today = hariIniWIB();
  const aktif = periodeAktif(state.mode, state.anchor, today);
  return {
    state,
    aktif,
    pertama:
      state.mode === "dua_mingguan"
        ? periodePertamaDuaMingguan(state.anchor)
        : (aktif as PeriodeGajian),
    daftar: daftarPeriode(state.mode, state.anchor, today),
  };
}

/**
 * Periode dari parameter URL: `periode` (kunci) diutamakan; tanpa
 * kunci, parameter lama `year`+`month` diturunkan sebagai periode
 * BULANAN bulan itu (kompat mundur — pada mode Bulanan identik
 * dengan periode aktif bulan tsb.); tanpa keduanya, periode aktif.
 * Mengembalikan null hanya bila kunci disebut tetapi tidak sah.
 *
 * `belumMulai`: mode 2 Minggu & hari ini sebelum periode pertama —
 * periode bawaan (tanpa kunci) jatuh ke PERIODE PERTAMA dan halaman
 * menampilkan keadaan "Periode gajian belum dimulai", bukan error.
 */
export async function periodeDariParams(
  sp: URLSearchParams
): Promise<{
  periode: PeriodeGajian;
  state: ModeGajianState;
  belumMulai: boolean;
} | null> {
  const state = await muatModeGajian();
  const aktif = periodeAktif(state.mode, state.anchor, hariIniWIB());
  const belumMulai = state.mode === "dua_mingguan" && aktif === null;
  const kunci = sp.get("periode");
  if (kunci) {
    const p = periodeDariKunci(state.mode, state.anchor, kunci);
    return p ? { periode: p, state, belumMulai } : null;
  }
  const year = Number(sp.get("year"));
  const month = Number(sp.get("month"));
  if (Number.isInteger(year) && Number.isInteger(month) && month >= 1 && month <= 12) {
    // Kompat mundur year/month HANYA pada mode Bulanan. Pada mode
    // Per 2 Minggu pasangan ini DITOLAK (null → 400): menerjemahkannya
    // diam-diam menjadi bulan kalender menghasilkan angka yang tampak
    // sah tetapi salah periode — lebih berbahaya daripada error
    // (temuan audit 2026-12-07). Slip bulan kalender punya mode
    // eksplisit sendiri (mode=bulanan di rute slip), bukan jalur ini.
    if (state.mode === "dua_mingguan") return null;
    return { periode: periodeBulanan(year, month - 1), state, belumMulai };
  }
  return {
    periode:
      aktif ??
      (state.mode === "dua_mingguan"
        ? periodePertamaDuaMingguan(state.anchor)
        : periodeBulananUntukTanggal(hariIniWIB())),
    state,
    belumMulai,
  };
}
