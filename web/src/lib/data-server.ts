import { db, query, queryOne, run } from "./db";
import { checkPassword } from "./auth-server";
import { ensureSubjectsTable } from "./subjects-server";
import { ensurePositionsTable } from "./positions-server";
import { ensureSelesaiColumns } from "./selesai-server";
import { ensurePiketColumns } from "./piket-server";
import { ensureTolakColumns } from "./tolak-server";
import { ensureOwnerColumns } from "./owner-server";
import { ensureHolidaysTable } from "./holidays-server";

/**
 * BACKUP, RESTORE & HAPUS DATA (fitur admin 2026-12-06, halaman
 * /admin/backup). Semua logika berat ada di sini agar ketiga route
 * (/api/admin/backup, /api/admin/restore, /api/admin/data-purge)
 * berbagi SATU sumber kebenaran.
 *
 * Model data proyek yang menentukan isi backup:
 * - Data guru dan akun login MENYATU di tabel `users` (baris guru =
 *   baris yang teacher_id-nya menunjuk dirinya sendiri; akun = baris
 *   ber-email). Karena itu backup TIDAK punya tabel "teachers"
 *   terpisah — tabel users memulihkan keduanya sekaligus.
 * - Pengajuan ganti sandi hidup di `password_change_requests`.
 * - Tabel `sessions` SENGAJA tidak dibackup: sesi tidak pernah
 *   dipulihkan; restore & reset total mencabut semua sesi.
 * - Foto bukti hanya disimpan sebagai `photo_url` (pathname Vercel
 *   Blob). Berkas fotonya TIDAK ikut backup.
 */

export const BACKUP_APP = "presensi-gaji-guru";
export const BACKUP_KIND = "backup";
/** Versi skema berkas backup yang didukung aplikasi ini. */
export const BACKUP_SCHEMA_VERSION = 1;

/** Tabel data yang masuk backup, urutan SISIP saat restore (induk dulu). */
export const BACKUP_TABLES = [
  "users",
  "holidays",
  "subjects",
  "positions",
  "teaching_assignments",
  "teacher_positions",
  "attendance",
  "adjustments",
  "password_change_requests",
] as const;
export type BackupTable = (typeof BACKUP_TABLES)[number];

/**
 * Tabel OPSIONAL di berkas backup: berkas lama yang dibuat sebelum
 * tabel ini ada TIDAK ditolak — dianggap kosong saat restore. Hanya
 * "holidays" (fitur Libur 2026-12-07): backup pra-fitur belum
 * memuatnya dan harus tetap bisa dipulihkan.
 */
const OPTIONAL_BACKUP_TABLES = new Set<string>(["holidays"]);

/** Urutan HAPUS saat restore/reset: anak dulu, induk terakhir. */
const DELETE_ORDER: BackupTable[] = [
  "attendance",
  "adjustments",
  "password_change_requests",
  "teacher_positions",
  "teaching_assignments",
  "positions",
  "subjects",
  "holidays",
  "users",
];

const MAX_ROWS_PER_TABLE = 20000;
const MAX_ROWS_TOTAL = 60000;

export interface BackupFile {
  app: string;
  kind: string;
  schema_version: number;
  exported_at: string;
  tables: Record<BackupTable, Record<string, unknown>[]> & {
    settings: Record<string, string>;
  };
}

/* ---------------- Waktu WIB ----------------
 * Server Vercel berjalan UTC; semua cap waktu backup memakai WIB
 * (Asia/Jakarta) secara eksplisit lewat Intl, bukan jam server. */
function wibParts(d = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
  return {
    y: get("year"),
    mo: get("month"),
    d: get("day"),
    h: get("hour") === "24" ? "00" : get("hour"),
    mi: get("minute"),
    s: get("second"),
  };
}

/** "20261206-143022" untuk nama berkas (WIB). */
export function wibFileStamp(d = new Date()): string {
  const p = wibParts(d);
  return `${p.y}${p.mo}${p.d}-${p.h}${p.mi}${p.s}`;
}

/** ISO 8601 dengan offset +07:00, mis. "2026-12-06T14:30:22+07:00". */
export function wibIso(d = new Date()): string {
  const p = wibParts(d);
  return `${p.y}-${p.mo}-${p.d}T${p.h}:${p.mi}:${p.s}+07:00`;
}

export const backupFilename = (d = new Date()) =>
  `backup-presensi-${wibFileStamp(d)}.json`;
export const safetyFilename = (d = new Date()) =>
  `backup-sebelum-restore-${wibFileStamp(d)}.json`;

/* ---------------- Skema runtime ----------------
 * Pastikan semua tabel/kolom hasil migrasi runtime benar-benar ada
 * sebelum membaca/menulis, agar backup memuat kolom terbaru
 * (alasan_tolak, kolom piket/selesai, tabel subjects). */
export async function ensureDataSchema(): Promise<void> {
  await ensureSubjectsTable();
  await ensurePositionsTable();
  await ensureSelesaiColumns();
  await ensurePiketColumns();
  await ensureTolakColumns();
  // Kolom pemilik ikut dipastikan agar berkas backup memuat is_owner
  // (restore berkas lama yang belum mengenalnya dipulihkan backfill
  // berbasis email di lib/owner-server).
  await ensureOwnerColumns();
  // Tabel libur (fitur 2026-12-07) ikut dipastikan agar backup
  // memuatnya dan restore bisa menyisipkannya.
  await ensureHolidaysTable();
}

interface ColumnInfo {
  name: string;
  notnull: boolean;
  hasDefault: boolean;
  pk: boolean;
}

async function tableColumns(table: string): Promise<ColumnInfo[]> {
  const rows = await query(`PRAGMA table_info(${table})`);
  return rows.map((r) => ({
    name: String(r.name),
    notnull: Number(r.notnull) === 1,
    hasDefault: r.dflt_value !== null && r.dflt_value !== undefined,
    pk: Number(r.pk) > 0,
  }));
}

/* ---------------- Statistik ---------------- */
export interface DataStats {
  teachers: number;
  teachersActive: number;
  accounts: number;
  subjects: number;
  assignments: number;
  positions: number;
  teacherPositions: number;
  attendanceTotal: number;
  attendanceMenunggu: number;
  attendanceAcc: number;
  attendanceTolak: number;
  passwordPending: number;
  adjustments: number;
  lastBackupAt: string | null;
}

export async function getDataStats(): Promise<DataStats> {
  await ensureDataSchema();
  const n = async (sql: string) => Number((await queryOne(sql))?.c) || 0;
  const [
    teachers,
    teachersActive,
    accounts,
    subjects,
    assignments,
    positionsCount,
    teacherPositionsCount,
    attTotal,
    attMenunggu,
    attAcc,
    attTolak,
    pwPending,
    adjustments,
    lastBackup,
  ] = await Promise.all([
    n("SELECT COUNT(*) AS c FROM users WHERE teacher_id = id"),
    n("SELECT COUNT(*) AS c FROM users WHERE teacher_id = id AND is_active = 1"),
    n("SELECT COUNT(*) AS c FROM users WHERE email IS NOT NULL AND email <> ''"),
    n("SELECT COUNT(*) AS c FROM subjects"),
    n("SELECT COUNT(*) AS c FROM teaching_assignments"),
    n("SELECT COUNT(*) AS c FROM positions"),
    n("SELECT COUNT(*) AS c FROM teacher_positions"),
    n("SELECT COUNT(*) AS c FROM attendance"),
    n("SELECT COUNT(*) AS c FROM attendance WHERE status = 'menunggu'"),
    n("SELECT COUNT(*) AS c FROM attendance WHERE status = 'acc'"),
    n("SELECT COUNT(*) AS c FROM attendance WHERE status = 'tolak'"),
    n("SELECT COUNT(*) AS c FROM password_change_requests WHERE status = 'pending'"),
    n("SELECT COUNT(*) AS c FROM adjustments"),
    queryOne("SELECT value FROM settings WHERE key = 'last_backup_at'"),
  ]);
  return {
    teachers,
    teachersActive,
    accounts,
    subjects,
    assignments,
    positions: positionsCount,
    teacherPositions: teacherPositionsCount,
    attendanceTotal: attTotal,
    attendanceMenunggu: attMenunggu,
    attendanceAcc: attAcc,
    attendanceTolak: attTolak,
    passwordPending: pwPending,
    adjustments,
    lastBackupAt: lastBackup ? String(lastBackup.value) : null,
  };
}

/* ---------------- Membangun backup ---------------- */
export async function buildBackup(): Promise<BackupFile> {
  await ensureDataSchema();
  const tables = {} as BackupFile["tables"];
  for (const t of BACKUP_TABLES) {
    tables[t] = await query(`SELECT * FROM ${t}`);
  }
  const settingRows = await query("SELECT key, value FROM settings ORDER BY key");
  const settings: Record<string, string> = {};
  for (const r of settingRows) settings[String(r.key)] = String(r.value);
  tables.settings = settings;
  return {
    app: BACKUP_APP,
    kind: BACKUP_KIND,
    schema_version: BACKUP_SCHEMA_VERSION,
    exported_at: wibIso(),
    tables,
  };
}

/** Catat waktu backup terakhir diunduh (dipanggil route backup). */
export async function recordBackupTime(iso: string): Promise<void> {
  await run(
    "INSERT INTO settings (key, value) VALUES ('last_backup_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [iso]
  );
}

/* ---------------- Verifikasi sandi admin ----------------
 * Aksi merusak selalu memverifikasi ULANG kata sandi akun admin yang
 * sedang login di server (bcrypt) — sesi saja tidak cukup. */
export async function verifyAdminPassword(
  userId: string,
  password: string
): Promise<boolean> {
  if (!password) return false;
  const row = await queryOne("SELECT password_hash FROM users WHERE id = ?", [userId]);
  const hash = row?.password_hash ? String(row.password_hash) : "";
  if (!hash) return false;
  try {
    return await checkPassword(password, hash);
  } catch {
    return false;
  }
}

/* ---------------- Validasi berkas restore ---------------- */
export type ValidationResult =
  | { ok: true; backup: BackupFile }
  | { ok: false; status: number; error: string };

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

type SqlValue = string | number | null;

/**
 * Validasi PENUH berkas backup di server (klien tidak dipercaya):
 * penanda aplikasi, versi skema, kelengkapan tabel, bentuk tiap baris
 * (hanya kolom yang dikenal skema live, nilai skalar, kolom NOT NULL
 * tanpa bawaan terisi, kunci primer unik), dan rujukan kunci asing
 * NOT NULL antar tabel di dalam berkas itu sendiri. Mengembalikan
 * salinan yang sudah dibersihkan (nilai boolean → 1/0) siap sisip.
 */
export async function validateBackup(input: unknown): Promise<ValidationResult> {
  const fail = (status: number, error: string): ValidationResult => ({
    ok: false,
    status,
    error,
  });

  if (!isPlainObject(input)) return fail(400, "Berkas backup tidak terbaca sebagai data JSON yang sah.");
  if (input.app !== BACKUP_APP || input.kind !== BACKUP_KIND)
    return fail(422, "Berkas ini bukan backup aplikasi Presensi & Gaji Guru.");
  const version = input.schema_version;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1)
    return fail(422, "Versi skema pada berkas backup tidak dikenal.");
  if (version > BACKUP_SCHEMA_VERSION)
    return fail(
      422,
      `Berkas backup ini dibuat oleh versi aplikasi yang lebih baru (skema ${version}); aplikasi ini hanya mendukung sampai skema ${BACKUP_SCHEMA_VERSION}. Perbarui aplikasi terlebih dahulu.`
    );
  if (!isPlainObject(input.tables))
    return fail(422, "Berkas backup tidak memuat bagian tabel data.");

  await ensureDataSchema();
  const cleaned = {} as BackupFile["tables"];
  let total = 0;

  for (const table of BACKUP_TABLES) {
    const rawUnknown = (input.tables as Record<string, unknown>)[table];
    let rawRows: unknown[];
    if (!Array.isArray(rawUnknown)) {
      // Tabel opsional: berkas backup lama yang belum mengenalnya
      // dianggap kosong, BUKAN ditolak.
      if (OPTIONAL_BACKUP_TABLES.has(table)) {
        rawRows = [];
      } else {
        return fail(422, `Tabel wajib "${table}" tidak ditemukan di berkas backup.`);
      }
    } else {
      rawRows = rawUnknown;
    }
    if (rawRows.length > MAX_ROWS_PER_TABLE)
      return fail(422, `Tabel "${table}" memuat terlalu banyak baris (${rawRows.length}).`);
    total += rawRows.length;
    if (total > MAX_ROWS_TOTAL)
      return fail(422, "Berkas backup memuat terlalu banyak baris secara keseluruhan.");

    const cols = await tableColumns(table);
    const known = new Map(cols.map((c) => [c.name, c]));
    const pkCols = cols.filter((c) => c.pk).map((c) => c.name);
    const required = cols.filter(
      (c) => (c.notnull && !c.hasDefault) || c.pk
    );
    const seenPk = new Set<string>();
    const outRows: Record<string, unknown>[] = [];

    for (let i = 0; i < rawRows.length; i++) {
      const raw = rawRows[i];
      const where = `tabel "${table}" baris ke-${i + 1}`;
      if (!isPlainObject(raw)) return fail(422, `Bentuk data rusak pada ${where}.`);
      const row: Record<string, SqlValue> = {};
      for (const [key, value] of Object.entries(raw)) {
        if (!known.has(key))
          return fail(422, `Kolom tidak dikenal "${key}" pada ${where}.`);
        if (value === null || typeof value === "string") row[key] = value;
        else if (typeof value === "number" && Number.isFinite(value)) row[key] = value;
        else if (typeof value === "boolean") row[key] = value ? 1 : 0;
        else return fail(422, `Nilai tidak wajar pada kolom "${key}" di ${where}.`);
      }
      for (const col of required) {
        const v = row[col.name];
        if (v === undefined || v === null || (col.pk && v === ""))
          return fail(422, `Kolom wajib "${col.name}" kosong pada ${where}.`);
      }
      if (pkCols.length === 1) {
        const pkVal = String(row[pkCols[0]]);
        if (seenPk.has(pkVal))
          return fail(422, `Kunci ganda "${pkVal}" pada tabel "${table}".`);
        seenPk.add(pkVal);
      }
      outRows.push(row);
    }
    cleaned[table] = outRows;
  }

  // settings: objek key → string.
  const rawSettings = (input.tables as Record<string, unknown>).settings;
  if (!isPlainObject(rawSettings))
    return fail(422, `Bagian "settings" tidak ditemukan atau rusak di berkas backup.`);
  const settings: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawSettings)) {
    if (typeof v === "string") settings[k] = v;
    else if (typeof v === "number" && Number.isFinite(v)) settings[k] = String(v);
    else return fail(422, `Nilai pengaturan "${k}" tidak wajar di berkas backup.`);
  }
  cleaned.settings = settings;

  // Rujukan NOT NULL antar tabel harus menunjuk baris yang ada di
  // berkas yang sama (berkas yang dirusak di tengah tertangkap di sini
  // atau pada pemeriksaan bentuk di atas).
  const userIds = new Set(cleaned.users.map((r) => String(r.id)));
  const refChecks: { table: BackupTable; column: string }[] = [
    { table: "teaching_assignments", column: "teacher_id" },
    { table: "teacher_positions", column: "teacher_id" },
    { table: "attendance", column: "teacher_id" },
    { table: "adjustments", column: "teacher_id" },
  ];
  for (const { table, column } of refChecks) {
    for (const row of cleaned[table]) {
      if (!userIds.has(String(row[column])))
        return fail(
          422,
          `Baris pada tabel "${table}" merujuk guru/akun yang tidak ada di berkas backup (kolom ${column}). Berkas mungkin rusak atau tidak lengkap.`
        );
    }
  }

  return {
    ok: true,
    backup: {
      app: BACKUP_APP,
      kind: BACKUP_KIND,
      schema_version: version,
      exported_at: typeof input.exported_at === "string" ? input.exported_at : "",
      tables: cleaned,
    },
  };
}

/* ---------------- Eksekusi restore (atomik) ---------------- */
type Stmt = { sql: string; args: SqlValue[] };

function insertStatements(table: string, rows: Record<string, unknown>[]): Stmt[] {
  return rows.map((row) => {
    const cols = Object.keys(row);
    return {
      sql: `INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
      args: cols.map((c) => row[c] as SqlValue),
    };
  });
}

/**
 * Ganti SELURUH isi database dengan isi backup dalam SATU transaksi
 * tulis libSQL (batch mode "write"): bila satu pernyataan pun gagal,
 * seluruh transaksi dibatalkan dan database tidak berubah sama
 * sekali. Semua sesi ikut dihapus — setelah restore, semua orang
 * (termasuk admin yang menjalankan) harus masuk lagi.
 */
export async function applyRestore(backup: BackupFile): Promise<Record<string, number>> {
  const stmts: Stmt[] = [];
  stmts.push({ sql: "DELETE FROM sessions", args: [] });
  for (const t of DELETE_ORDER) stmts.push({ sql: `DELETE FROM ${t}`, args: [] });
  stmts.push({ sql: "DELETE FROM settings", args: [] });
  for (const t of BACKUP_TABLES) stmts.push(...insertStatements(t, backup.tables[t]));
  const settingRows = Object.entries(backup.tables.settings).map(([key, value]) => ({
    key,
    value,
  }));
  stmts.push(...insertStatements("settings", settingRows));
  await db().batch(stmts, "write");
  const counts: Record<string, number> = {};
  for (const t of BACKUP_TABLES) counts[t] = backup.tables[t].length;
  counts.settings = settingRows.length;
  return counts;
}

/* ---------------- Hapus data ---------------- */
export interface PurgeCounts {
  attendance: number;
  assignments: number;
  subjects: number;
  positions: number;
  teacherPositions: number;
  teachers: number;
  accounts: number;
  passwordRequests: number;
  adjustments: number;
}

/** Kumpulkan photo_url presensi (untuk penghapusan blob best-effort). */
export async function attendancePhotoUrls(): Promise<string[]> {
  const rows = await query(
    "SELECT photo_url FROM attendance WHERE photo_url IS NOT NULL AND photo_url <> ''"
  );
  return rows.map((r) => String(r.photo_url));
}

/** Hapus SEMUA data presensi saja (tabel lain utuh, sesi utuh). */
export async function purgeAttendance(): Promise<number> {
  const row = await queryOne("SELECT COUNT(*) AS c FROM attendance");
  const n = Number(row?.c) || 0;
  await run("DELETE FROM attendance");
  return n;
}

/**
 * RESET TOTAL: kosongkan presensi, penugasan, katalog mapel, data
 * guru, pengajuan ganti sandi, penyesuaian honor, dan semua akun
 * SELAIN admin yang sedang login. Akun admin yang login dipertahankan
 * dengan tautan gurunya dikosongkan (teacher_id = NULL) agar tidak
 * terkunci di luar; tabel settings dipertahankan apa adanya; semua
 * sesi dicabut (admin masuk lagi dengan akun yang sama).
 * Seluruhnya dalam satu transaksi tulis.
 *
 * Akun PEMILIK ikut dipertahankan (tautan gurunya juga dikosongkan)
 * bila pelaku reset BUKAN pemilik — admin lain tidak boleh menghapus
 * akun pemilik lewat jalur mana pun (aturan kepemilikan 2026-12-06).
 * Id pemilik diteruskan pemanggil lewat keepIds.
 */
export async function purgeReset(
  adminId: string,
  keepIds: string[] = []
): Promise<PurgeCounts> {
  await ensureDataSchema();
  const keep = [...new Set([adminId, ...keepIds])];
  const keepPlaceholders = keep.map(() => "?").join(", ");
  const cnt = async (sql: string, args: SqlValue[] = []) =>
    Number((await queryOne(sql, args))?.c) || 0;
  const counts: PurgeCounts = {
    attendance: await cnt("SELECT COUNT(*) AS c FROM attendance"),
    assignments: await cnt("SELECT COUNT(*) AS c FROM teaching_assignments"),
    subjects: await cnt("SELECT COUNT(*) AS c FROM subjects"),
    positions: await cnt("SELECT COUNT(*) AS c FROM positions"),
    teacherPositions: await cnt("SELECT COUNT(*) AS c FROM teacher_positions"),
    teachers: await cnt(
      `SELECT COUNT(*) AS c FROM users WHERE teacher_id = id AND id NOT IN (${keepPlaceholders})`,
      keep
    ),
    accounts: await cnt(
      `SELECT COUNT(*) AS c FROM users WHERE id NOT IN (${keepPlaceholders}) AND email IS NOT NULL AND email <> ''`,
      keep
    ),
    passwordRequests: await cnt("SELECT COUNT(*) AS c FROM password_change_requests"),
    adjustments: await cnt("SELECT COUNT(*) AS c FROM adjustments"),
  };
  const stmts: Stmt[] = [
    { sql: "DELETE FROM attendance", args: [] },
    { sql: "DELETE FROM adjustments", args: [] },
    { sql: "DELETE FROM password_change_requests", args: [] },
    { sql: "DELETE FROM holidays", args: [] },
    { sql: "DELETE FROM teaching_assignments", args: [] },
    { sql: "DELETE FROM subjects", args: [] },
    { sql: "DELETE FROM teacher_positions", args: [] },
    { sql: "DELETE FROM positions", args: [] },
    { sql: `DELETE FROM users WHERE id NOT IN (${keepPlaceholders})`, args: keep },
    {
      sql: `UPDATE users SET teacher_id = NULL WHERE id IN (${keepPlaceholders})`,
      args: keep,
    },
    { sql: "DELETE FROM sessions", args: [] },
  ];
  await db().batch(stmts, "write");
  return counts;
}
