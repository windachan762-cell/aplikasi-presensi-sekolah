import { daysInMonth, sundayDates } from "./format";

/**
 * Pengaturan kalender rekap PER BULAN (permintaan user 5 Des 2026):
 * - days: jumlah hari/kolom tanggal yang tampil di rekap bulan itu.
 * - red: daftar nomor tanggal yang diblok merah.
 * Bawaan (bulan belum pernah diatur) = kalender sebenarnya: jumlah hari
 * asli bulan itu dan semua hari Minggu diblok merah (perilaku lama).
 * Admin bebas mengubah keduanya per bulan; tersimpan di tabel settings
 * dengan kunci `rekap_cal:YYYY-MM` (lihat rekap-cal-server.ts).
 */
export interface RecapCal {
  days: number;
  red: number[];
}

export function recapCalKey(year: number, monthIdx0: number): string {
  return `rekap_cal:${year}-${String(monthIdx0 + 1).padStart(2, "0")}`;
}

export function defaultRecapCal(year: number, monthIdx0: number): RecapCal {
  return {
    days: daysInMonth(year, monthIdx0),
    red: [...sundayDates(year, monthIdx0)].sort((a, b) => a - b),
  };
}

/**
 * Validasi + normalisasi pengaturan dari input tak tepercaya.
 * days: bilangan bulat 1–31. red: bilangan bulat unik dalam 1..days,
 * otomatis terurut menaik. Mengembalikan pesan error Bahasa Indonesia
 * bila tidak sah.
 */
export function validateRecapCal(input: {
  days?: unknown;
  red?: unknown;
}): { value: RecapCal } | { error: string } {
  const days = Number(input.days);
  if (!Number.isInteger(days) || days < 1 || days > 31)
    return { error: "Jumlah hari harus bilangan bulat antara 1 dan 31." };
  const raw = Array.isArray(input.red) ? input.red : [];
  const set = new Set<number>();
  for (const v of raw) {
    const n = Number(v);
    if (!Number.isInteger(n))
      return { error: "Tanggal merah harus berupa nomor tanggal (bilangan bulat)." };
    if (n < 1 || n > days)
      return {
        error: `Tanggal merah ${n} di luar rentang 1–${days} (jumlah hari bulan ini). Kecilkan dulu jumlah hari atau hapus tanggal itu.`,
      };
    set.add(n);
  }
  return { value: { days, red: [...set].sort((a, b) => a - b) } };
}

/**
 * Urai teks isian tanggal merah ("1, 7, 14 21;25") menjadi daftar nomor.
 * Token tak valid dikumpulkan terpisah agar UI bisa menandainya.
 */
export function parseRedDatesText(
  text: string
): { values: number[]; invalid: string[] } {
  const tokens = text.split(/[\s,;]+/).filter(Boolean);
  const values: number[] = [];
  const invalid: string[] = [];
  for (const t of tokens) {
    const n = Number(t);
    if (/^\d+$/.test(t) && Number.isInteger(n)) values.push(n);
    else invalid.push(t);
  }
  return { values: [...new Set(values)].sort((a, b) => a - b), invalid };
}
