import { randomBytes } from "node:crypto";
import { queryOne, run } from "./db";

/**
 * Konfigurasi CRON EKSTERNAL "Selesai Otomatis Presensi" (fitur
 * 2026-12-07): cron pihak ketiga (cron-job.org) memanggil
 * /api/cron/selesai-otomatis SETIAP MENIT agar sesi yang jam
 * selesainya sudah lewat segera DITULIS selesai_jenis='otomatis'
 * ke database — bukan lagi hanya diturunkan saat dibaca
 * (selesaiEfektif di lib/selesai.ts).
 *
 * KEAMANAN: kunci rahasia cron disimpan di tabel TERPISAH
 * `cron_otomatis_config` — BUKAN di tabel `settings`. GET
 * /api/settings mengembalikan SEMUA baris settings ke setiap
 * pengguna yang masuk, jadi kunci di sana akan bocor ke semua guru.
 * Tabel ini hanya dibaca server: endpoint cron itu sendiri dan
 * /api/admin/cron-otomatis (requireAdmin).
 *
 * Baris tunggal id = 1 (CHECK memaksa). Migrasi runtime idempoten —
 * pola yang sama dengan ensureLoginHistoryTable/ensureSelesaiColumns.
 */
export interface KonfigCronOtomatis {
  kunci: string | null;
  aktif: boolean;
  /** Cap jalan terakhir: "yyyy-mm-dd hh:mm:ss" WIB (jam dinding). */
  terakhir_jalan: string | null;
  /** Berapa sesi diselesaikan pada jalan terakhir itu. */
  terakhir_jumlah: number | null;
}

let tableReady: Promise<void> | null = null;

export function ensureCronOtomatis(): Promise<void> {
  if (!tableReady) {
    tableReady = (async () => {
      try {
        await run(
          `CREATE TABLE IF NOT EXISTS cron_otomatis_config (
             id INTEGER PRIMARY KEY CHECK (id = 1),
             kunci TEXT,
             aktif INTEGER NOT NULL DEFAULT 1,
             terakhir_jalan TEXT,
             terakhir_jumlah INTEGER
           )`
        );
      } catch {
        // Sama seperti migrasi runtime lain: kegagalan di sini tidak
        // boleh mematikan jalur lain; pemakai tabel akan gagal sendiri
        // dengan error yang terlihat.
        tableReady = null;
      }
    })();
  }
  return tableReady;
}

/** Baris konfigurasi tunggal, atau null bila belum pernah dibuat. */
export async function ambilKonfigCron(): Promise<KonfigCronOtomatis | null> {
  await ensureCronOtomatis();
  const row = await queryOne(
    "SELECT kunci, aktif, terakhir_jalan, terakhir_jumlah FROM cron_otomatis_config WHERE id = 1"
  );
  if (!row) return null;
  return {
    kunci: row.kunci ? String(row.kunci) : null,
    aktif: row.aktif == null ? true : Number(row.aktif) !== 0,
    terakhir_jalan: row.terakhir_jalan ? String(row.terakhir_jalan) : null,
    terakhir_jumlah:
      row.terakhir_jumlah == null ? null : Number(row.terakhir_jumlah),
  };
}

function kunciBaru(): string {
  return randomBytes(24).toString("hex");
}

async function simpanKunci(kunci: string): Promise<string> {
  await ensureCronOtomatis();
  await run(
    "INSERT INTO cron_otomatis_config (id, kunci) VALUES (1, ?) " +
      "ON CONFLICT(id) DO UPDATE SET kunci = excluded.kunci",
    [kunci]
  );
  return kunci;
}

/** Kunci yang ada; dibuatkan baru (dan disimpan) bila belum ada. */
export async function pastikanKunciCron(): Promise<string> {
  const konfig = await ambilKonfigCron();
  if (konfig?.kunci) return konfig.kunci;
  return simpanKunci(kunciBaru());
}

/** Selalu membuat kunci BARU — link cron lama langsung berhenti berlaku. */
export async function acakUlangKunciCron(): Promise<string> {
  return simpanKunci(kunciBaru());
}

export async function setAktifCron(aktif: boolean): Promise<void> {
  await ensureCronOtomatis();
  await run(
    "INSERT INTO cron_otomatis_config (id, aktif) VALUES (1, ?) " +
      "ON CONFLICT(id) DO UPDATE SET aktif = excluded.aktif",
    [aktif ? 1 : 0]
  );
}

/** Catat satu jalan cron: kapan (string WIB) & berapa sesi diselesaikan. */
export async function catatJalanCron(isoWib: string, jumlah: number): Promise<void> {
  await ensureCronOtomatis();
  await run(
    "INSERT INTO cron_otomatis_config (id, terakhir_jalan, terakhir_jumlah) VALUES (1, ?, ?) " +
      "ON CONFLICT(id) DO UPDATE SET terakhir_jalan = excluded.terakhir_jalan, " +
      "terakhir_jumlah = excluded.terakhir_jumlah",
    [isoWib, jumlah]
  );
}

/**
 * "2026-12-07 21:05:03" — jam dinding WIB saat ini. Server Vercel
 * berjalan UTC, jadi WIB dihitung eksplisit lewat Intl (pola wibParts
 * di lib/data-server.ts), bukan dari jam server.
 */
export function sekarangWibString(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
  const jam = get("hour") === "24" ? "00" : get("hour");
  return `${get("year")}-${get("month")}-${get("day")} ${jam}:${get("minute")}:${get("second")}`;
}
