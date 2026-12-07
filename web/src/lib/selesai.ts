import type { SelesaiJenis } from "./types";
import { rp } from "./format";

/**
 * Logika SELESAI SESI MENGAJAR — SATU sumber kebenaran, dipakai server
 * (API, honor, rekap, ekspor) dan klien (beranda, riwayat, verifikasi).
 *
 * Modelnya: kolom `selesai_jenis` di tabel attendance hanya terisi bila
 * guru MENANDAKAN selesai ('manual' / 'dini'). Sesi yang tidak pernah
 * ditandai tetapi akhir terencananya (tanggal presensi + jam selesai
 * mengajar, WIB) sudah lewat berstatus EFEKTIF 'otomatis' — dihitung
 * malas (lazy) di setiap pembacaan, tanpa cron.
 *
 * JP EFEKTIF untuk honor/rekap — LOGIKA PINTAR GAJI (keputusan user
 * 7 Des 2026): saat guru menandai selesai (tombol "Selesai" maupun
 * "Tidak Selesai") SEBELUM jam rencana berakhir, JP yang dibayar
 * dihitung dari DURASI NYATA (jam mulai tercatat → jam aktual selesai,
 * jam server WIB) memakai hitungJpSelesai(): JP tuntas dari durasi,
 * ditambah 1 JP bila kekurangan menuju JP penuh terakhir ≤ toleransi
 * efektif; hanya JP yang belum tuntas yang hangus. Hasil hitungan
 * DIBEKUKAN di baris sesi (`jp_aktual`, `menit_awal`,
 * `toleransi_menit`, `selesai_at`) — perubahan pengaturan belakangan
 * tidak menulis ulang sejarah. Sesi lama (sebelum fitur ini) yang
 * selesai 'dini' memakai `jp_aktual` isian guru seperti sebelumnya;
 * sesi 'manual'/'otomatis' lama tanpa `jp_aktual` tetap `jp` penuh.
 */

export type { SelesaiJenis };

/** JP yang benar-benar dihitung honor/rekap untuk satu baris presensi. */
export function jpEfektif(a: {
  jp?: unknown;
  selesai_jenis?: unknown;
  jp_aktual?: unknown;
}): number {
  const jp = Number(a.jp) || 0;
  // Hasil hitungan yang dibekukan saat sesi ditandai selesai berlaku
  // untuk 'dini' maupun 'manual' (penyelesaian awal lewat tombol
  // "Selesai" kini juga bisa terpotong). Baris lama 'manual' tidak
  // punya jp_aktual → jatuh ke jp penuh seperti sebelumnya.
  if (
    (a.selesai_jenis === "dini" || a.selesai_jenis === "manual") &&
    a.jp_aktual != null &&
    a.jp_aktual !== ""
  ) {
    const ja = Number(a.jp_aktual);
    if (Number.isFinite(ja)) return ja;
  }
  return jp;
}

/**
 * Akhir terencana sesi sebagai epoch ms: tanggal presensi (yyyy-mm-dd)
 * + jam selesai mengajar (HH:MM) dalam WIB. Asia/Jakarta = UTC+7 tetap
 * (tanpa DST), jadi konversinya eksak: UTC = WIB − 7 jam.
 */
export function akhirTerencanaMs(date: string, endTime: string): number {
  const [y, mo, d] = String(date).split("-").map(Number);
  const [hh, mm] = String(endTime).slice(0, 5).split(":").map(Number);
  if ([y, mo, d, hh, mm].some((n) => Number.isNaN(n))) return Number.NaN;
  return Date.UTC(y, mo - 1, d, hh, mm, 0) - 7 * 3600_000;
}

/**
 * Status selesai EFEKTIF satu sesi:
 * - `selesai_jenis` tersimpan menang ('manual' | 'dini' | 'otomatis');
 * - belum tersimpan & akhir terencana sudah lewat → 'otomatis';
 * - selain itu null = sesi masih berlangsung.
 */
export function selesaiEfektif(
  a: { date: string; end_time: string; selesai_jenis?: unknown },
  nowMs: number = Date.now()
): SelesaiJenis | null {
  const j = a.selesai_jenis;
  if (j === "manual" || j === "dini" || j === "otomatis") return j;
  const akhir = akhirTerencanaMs(a.date, a.end_time);
  if (!Number.isNaN(akhir) && nowMs >= akhir) return "otomatis";
  return null;
}

/** Bawaan toleransi selesai awal (menit) — sama dengan DEFAULT_SETTINGS. */
export const TOLERANSI_SELESAI_DEFAULT = 10;

/** Menit per JP yang sah (1–240) dari nilai mentah; jatuh ke 45. */
function menitPerJpSah(raw: unknown): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 240 ? n : 45;
}

/** Toleransi (menit) yang sah: bilangan bulat 0–240; jatuh ke bawaan. */
export function toleransiSah(raw: unknown): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= 240 ? n : TOLERANSI_SELESAI_DEFAULT;
}

export interface HitunganSelesai {
  /** JP yang dibayar menurut aturan (sudah dibatasi jpRencana). */
  jpEfektif: number;
  /** Durasi nyata mulai → saat selesai ditekan, dalam menit (≥ 0). */
  durasiMenit: number;
  /** Menit selesai sebelum akhir terencana (0 bila tidak lebih awal). */
  menitAwal: number;
  /** Toleransi yang benar-benar dipakai: min(pengaturan, menitPerJp − 1). */
  toleransiEfektif: number;
  /** Menit yang sudah dijalani pada JP terakhir yang belum penuh
   *  (0 bila durasi pas kelipatan JP atau belum mulai sama sekali). */
  sisaMenit: number;
  /** Kekurangan menit menuju JP penuh terakhir; null bila tidak ada
   *  JP sebagian (durasi pas kelipatan lama 1 JP). */
  kekuranganMenit: number | null;
  /** true bila JP terakhir yang belum penuh dihitung penuh berkat toleransi. */
  bonusToleransi: boolean;
  /** true bila JP dibayar < JP rencana. */
  dikurangi: boolean;
  /** true bila saat selesai ditekan sudah ≥ akhir terencana. */
  lewatAkhir: boolean;
}

/**
 * HITUNGAN PINTAR JP saat sesi ditandai selesai — fungsi murni yang
 * sama dipakai server (membekukan hasil ke baris sesi) dan klien
 * (pratinjau langsung di lembar Selesai / Tidak Selesai).
 *
 * Aturan (keputusan user 7 Des 2026):
 * - jpTuntas = floor(durasiMenit / menitPerJp);
 * - bila ada sisa menit yang belum penuh satu JP dan kekurangan
 *   menuju JP penuh itu ≤ toleransiEfektif, sisa itu dihitung 1 JP;
 * - toleransiEfektif = min(pengaturan toleransi, menitPerJp − 1);
 * - jpEfektif = min(hasil, jpRencana). Hanya JP yang belum tuntas
 *   yang hangus — JP tuntas selalu dibayar.
 *
 * Contoh wajib: 2 JP × 30 menit, 08.30–09.30, toleransi 10 →
 * berhenti 09.00 = 1 JP; berhenti 09.24 = 2 JP; berhenti setelah
 * 10 menit saja = 0 JP.
 */
export function hitungJpSelesai(
  a: { date: string; start_time: string; end_time: string; jp: number },
  menitPerJpRaw: unknown,
  toleransiRaw: unknown,
  nowMs: number = Date.now()
): HitunganSelesai {
  const mpj = menitPerJpSah(menitPerJpRaw);
  const toleransiEfektif = Math.min(toleransiSah(toleransiRaw), Math.max(0, mpj - 1));
  const jpRencana = Math.max(0, Number(a.jp) || 0);
  const mulaiMs = akhirTerencanaMs(a.date, a.start_time);
  const akhirMs = akhirTerencanaMs(a.date, a.end_time);
  const durasiMenit = Number.isNaN(mulaiMs)
    ? 0
    : Math.max(0, Math.floor((nowMs - mulaiMs) / 60000));
  const menitAwal = Number.isNaN(akhirMs)
    ? 0
    : Math.max(0, Math.round((akhirMs - nowMs) / 60000));
  const lewatAkhir = !Number.isNaN(akhirMs) && nowMs >= akhirMs;

  let jpHasil = Math.floor(durasiMenit / mpj);
  const sisaMenit = durasiMenit - jpHasil * mpj;
  let kekuranganMenit: number | null = null;
  let bonusToleransi = false;
  if (sisaMenit > 0) {
    kekuranganMenit = mpj - sisaMenit;
    if (kekuranganMenit <= toleransiEfektif) {
      jpHasil += 1;
      bonusToleransi = true;
    }
  }
  const jpEf = Math.min(jpHasil, jpRencana);
  return {
    jpEfektif: jpEf,
    durasiMenit,
    menitAwal,
    toleransiEfektif,
    sisaMenit,
    kekuranganMenit,
    bonusToleransi,
    dikurangi: jpEf < jpRencana,
    lewatAkhir,
  };
}

/** Penjelasan singkat hasil hitungan untuk pratinjau guru & toast. */
export function teksPratinjauSelesai(h: HitunganSelesai, jpRencana: number): string {
  if (h.lewatAkhir) {
    return `Jam pelajaran sudah berakhir — sesi dihitung penuh ${jpRencana} JP.`;
  }
  if (h.dikurangi) {
    if (h.kekuranganMenit == null) {
      return (
        `Selesai ${h.menitAwal} menit lebih awal — baru ${h.jpEfektif} JP yang ` +
        `tuntas dari ${jpRencana} JP rencana; sisanya tidak dihitung.`
      );
    }
    return (
      `Selesai ${h.menitAwal} menit lebih awal — JP terakhir kurang ` +
      `${h.kekuranganMenit} menit, melebihi toleransi ${h.toleransiEfektif} menit, ` +
      `jadi hanya ${h.jpEfektif} JP yang dihitung.`
    );
  }
  if (h.bonusToleransi) {
    return (
      `Sisa waktu ${h.kekuranganMenit ?? 0} menit masih dalam toleransi ` +
      `${h.toleransiEfektif} menit — dihitung penuh ${jpRencana} JP.`
    );
  }
  return `Durasi mengajar pas ${h.jpEfektif} JP penuh.`;
}

export interface KeteranganGaji {
  /** "Dihitung {jpEfektif} JP dari {jpRencana} JP × Rp{tarif} = Rp{total}" */
  barisUtama: string;
  /** Kalimat pengurangan dari fakta beku; null bila tuntas ATAU bila
   *  baris lama tidak punya fakta beku (tidak mengarang detail). */
  barisPengurangan: string | null;
  jpEfektif: number;
  jpRencana: number;
  total: number;
  /** jpEfektif < jpRencana. */
  dikurangi: boolean;
  /** jpEfektif ≥ jpRencana (tampil penanda "Tuntas"). */
  tuntas: boolean;
}

/**
 * KETERANGAN GAJI satu sesi — teks diturunkan dari FAKTA BEKU di
 * baris sesi (jp_aktual hasil hitungan, menit_awal, toleransi_menit),
 * dipakai blok Keterangan Gaji di riwayat/verifikasi dan kolom
 * Keterangan pada slip gaji. Mengembalikan null bila sesi belum
 * selesai secara efektif (masih berlangsung) — gajinya belum bisa
 * ditentukan. Baris lama tanpa fakta beku hanya menerima versi dasar
 * dari jpEfektif tersimpan, tanpa detail menit/toleransi.
 */
export function keteranganGaji(
  a: {
    date: string;
    end_time: string;
    jp?: unknown;
    selesai_jenis?: unknown;
    jp_aktual?: unknown;
    menit_awal?: unknown;
    toleransi_menit?: unknown;
  },
  tarif: number
): KeteranganGaji | null {
  if (selesaiEfektif(a) === null) return null;
  const jpRencana = Number(a.jp) || 0;
  const jpEf = jpEfektif(a);
  const total = jpEf * tarif;
  const dikurangi = jpEf < jpRencana;
  let barisPengurangan: string | null = null;
  if (
    dikurangi &&
    a.menit_awal != null &&
    a.menit_awal !== "" &&
    a.toleransi_menit != null &&
    a.toleransi_menit !== ""
  ) {
    barisPengurangan =
      `Selesai ${Number(a.menit_awal)} menit lebih awal — sisa waktu melebihi ` +
      `toleransi ${Number(a.toleransi_menit)} menit.`;
  }
  return {
    barisUtama: `Dihitung ${jpEf} JP dari ${jpRencana} JP × ${rp(tarif)} = ${rp(total)}`,
    barisPengurangan,
    jpEfektif: jpEf,
    jpRencana,
    total,
    dikurangi,
    tuntas: !dikurangi,
  };
}

/** Tanggal hari ini (yyyy-mm-dd) menurut WIB — bukan tanggal UTC perangkat/server. */
export function hariIniWIB(nowMs: number = Date.now()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(nowMs));
  const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** "08.30" dari "08:30" — gaya tampilan jam aplikasi. */
export const jamTitik = (hhmm: string) => String(hhmm).slice(0, 5).replace(":", ".");

/** Teks sisa waktu ramah: "tersisa ±25 menit" / "tersisa ±1 jam 5 menit". */
export function sisaWaktuText(date: string, endTime: string, nowMs: number = Date.now()): string {
  const akhir = akhirTerencanaMs(date, endTime);
  if (Number.isNaN(akhir)) return "";
  const diffMs = akhir - nowMs;
  if (diffMs <= 0) return "sudah berakhir";
  const menit = Math.ceil(diffMs / 60000);
  if (menit < 60) return `tersisa ±${menit} menit`;
  const jam = Math.floor(menit / 60);
  const sisa = menit % 60;
  return sisa ? `tersisa ±${jam} jam ${sisa} menit` : `tersisa ±${jam} jam`;
}
