import { newId, query, queryOne, run } from "./db";
import { hariIniWIB } from "./selesai";
import type { Holiday, HolidayStatus } from "./types";

/**
 * LIBUR (fitur admin 2026-12-07): periode libur yang dijadwalkan
 * admin. Selama tanggal WIB hari ini berada dalam rentang libur
 * mana pun, server MENOLAK presensi BARU (mengajar & piket) —
 * menyelesaikan sesi yang sudah berjalan tetap boleh.
 *
 * Tabel dibuat lewat migrasi runtime idempoten (pola
 * ensureSubjectsTable): CREATE TABLE IF NOT EXISTS dalam janji
 * yang di-cache; database lama langsung jalan. Padanan dokumentasi:
 * turso/migration-2026-12-07-libur.sql.
 */
let holidaysReady: Promise<void> | null = null;

export function ensureHolidaysTable(): Promise<void> {
  if (!holidaysReady) {
    holidaysReady = (async () => {
      try {
        await run(
          `CREATE TABLE IF NOT EXISTS holidays (
             id TEXT PRIMARY KEY,
             tanggal_mulai TEXT NOT NULL,
             tanggal_selesai TEXT NOT NULL,
             keterangan TEXT NOT NULL,
             dibuat_oleh TEXT,
             dibuat_pada TEXT NOT NULL DEFAULT (datetime('now'))
           )`
        );
      } catch (e) {
        holidaysReady = null;
        throw e;
      }
    })();
  }
  return holidaysReady;
}

/** Status libur relatif terhadap sebuah tanggal kalender (ymd). */
export function statusLibur(
  h: Pick<Holiday, "tanggal_mulai" | "tanggal_selesai">,
  ymd: string
): HolidayStatus {
  if (ymd < h.tanggal_mulai) return "akan_datang";
  if (ymd > h.tanggal_selesai) return "selesai";
  return "berlangsung";
}

function mapRow(r: Record<string, unknown>): Holiday {
  return {
    id: String(r.id),
    tanggal_mulai: String(r.tanggal_mulai),
    tanggal_selesai: String(r.tanggal_selesai),
    keterangan: String(r.keterangan),
    dibuat_oleh: (r.dibuat_oleh as string) || null,
    dibuat_pada: String(r.dibuat_pada),
  };
}

/** Semua periode libur, terurut menurut tanggal mulai menaik. */
export async function listHolidays(): Promise<Holiday[]> {
  await ensureHolidaysTable();
  const rows = await query(
    "SELECT * FROM holidays ORDER BY tanggal_mulai ASC, dibuat_pada ASC"
  );
  return rows.map(mapRow);
}

/**
 * Libur yang SEDANG BERLANGSUNG pada tanggal `ymd` (bila beberapa
 * rentang tumpang tindih: yang paling awal mulai, lalu yang paling
 * dulu dibuat) — atau null bila hari itu bukan libur.
 */
export async function liburAktifPada(ymd: string): Promise<Holiday | null> {
  await ensureHolidaysTable();
  const row = await queryOne(
    `SELECT * FROM holidays
     WHERE tanggal_mulai <= ? AND tanggal_selesai >= ?
     ORDER BY tanggal_mulai ASC, dibuat_pada ASC LIMIT 1`,
    [ymd, ymd]
  );
  return row ? mapRow(row) : null;
}

/** Libur yang sedang berlangsung HARI INI (tanggal WIB). */
export async function liburAktifHariIni(): Promise<Holiday | null> {
  return liburAktifPada(hariIniWIB());
}

export async function createHoliday(input: {
  tanggal_mulai: string;
  tanggal_selesai: string;
  keterangan: string;
  dibuat_oleh: string | null;
}): Promise<Holiday> {
  await ensureHolidaysTable();
  const id = newId();
  await run(
    `INSERT INTO holidays (id, tanggal_mulai, tanggal_selesai, keterangan, dibuat_oleh)
     VALUES (?,?,?,?,?)`,
    [id, input.tanggal_mulai, input.tanggal_selesai, input.keterangan, input.dibuat_oleh]
  );
  const row = await queryOne("SELECT * FROM holidays WHERE id = ?", [id]);
  return mapRow(row as Record<string, unknown>);
}

/** Hapus satu periode libur; true bila ada baris yang terhapus. */
export async function deleteHoliday(id: string): Promise<boolean> {
  await ensureHolidaysTable();
  const before = await queryOne("SELECT id FROM holidays WHERE id = ?", [id]);
  if (!before) return false;
  await run("DELETE FROM holidays WHERE id = ?", [id]);
  return true;
}
