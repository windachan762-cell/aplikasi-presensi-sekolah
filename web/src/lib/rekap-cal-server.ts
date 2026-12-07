import { queryOne, run } from "./db";
import {
  defaultRecapCal,
  recapCalKey,
  validateRecapCal,
  type RecapCal,
} from "./rekap-cal";

export interface RecapCalLoaded {
  cal: RecapCal;
  /** true bila bulan ini punya pengaturan khusus tersimpan. */
  isCustom: boolean;
  defaults: RecapCal;
}

/**
 * Baca pengaturan kalender rekap satu bulan dari tabel settings
 * (kunci `rekap_cal:YYYY-MM`, nilai JSON {"days":..,"red":[..]}).
 * Belum ada baris / JSON rusak / nilai tak sah → bawaan kalender.
 * Tidak perlu tabel/migrasi baru: tabel settings (key-value) sudah ada
 * di SQLite file maupun Turso dan pola upsert-nya sama dengan
 * /api/settings.
 */
export async function loadRecapCal(
  year: number,
  monthIdx0: number
): Promise<RecapCalLoaded> {
  const defaults = defaultRecapCal(year, monthIdx0);
  const row = await queryOne("SELECT value FROM settings WHERE key = ?", [
    recapCalKey(year, monthIdx0),
  ]);
  if (!row) return { cal: defaults, isCustom: false, defaults };
  try {
    const parsed = JSON.parse(String(row.value)) as {
      days?: unknown;
      red?: unknown;
    };
    const v = validateRecapCal(parsed);
    if ("value" in v) return { cal: v.value, isCustom: true, defaults };
  } catch {
    /* JSON rusak → pakai bawaan */
  }
  return { cal: defaults, isCustom: false, defaults };
}

/** Simpan (upsert) pengaturan kalender rekap satu bulan. */
export async function saveRecapCal(
  year: number,
  monthIdx0: number,
  cal: RecapCal
): Promise<void> {
  await run(
    "INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [recapCalKey(year, monthIdx0), JSON.stringify(cal)]
  );
}

/** Hapus pengaturan khusus → bulan kembali ke bawaan kalender. */
export async function deleteRecapCal(
  year: number,
  monthIdx0: number
): Promise<void> {
  await run("DELETE FROM settings WHERE key = ?", [
    recapCalKey(year, monthIdx0),
  ]);
}
