import { db, newId, query, run } from "./db";
import type { Profile } from "./types";

/**
 * Tabel RIWAYAT LOGIN `login_history` (fitur 2026-12-06): setiap
 * login BERHASIL dicatat satu baris — perangkat apa yang dipakai,
 * dari IP mana, kapan — untuk kartu global "Login Terbaru
 * Semua Akun" + kartu personal "Riwayat Login Saya" di Beranda
 * admin, dan kartu personal yang sama di Beranda Guru. Baris
 * berumur lebih dari 60 hari dihapus otomatis (pembersihan malas
 * saat daftar dibaca + cron harian).
 *
 * Upgrade 2026-12-06 (kedua): info perangkat LENGKAP — kolom
 * device_name (nama/model perangkat, mis. "Samsung SM-A546E"),
 * device_type ("Ponsel" | "Tablet" | "Komputer"), browser (nama +
 * versi mayor, mis. "Chrome 131"), dan os (mis. "Android 14",
 * "iOS 17") diurai server dari user-agent lewat parseDeviceInfo()
 * dan disimpan sebagai kolom tersendiri. Baris lama yang kolom
 * barunya masih kosong dihitung tampilannya dari user_agent mentah
 * saat dibaca, jadi tidak pernah tampil kosong.
 *
 * Migrasi runtime idempoten — pola yang sama dengan
 * ensureSubjectsTable/ensureTolakColumns: database produksi yang
 * dibuat sebelum tabel/kolom ini ada tetap jalan tanpa migrasi
 * manual; berkas dokumentasi turso/migration-2026-12-06-riwayat-
 * login.sql + turso/migration-2026-12-06-riwayat-login-perangkat.sql
 * adalah padanannya.
 *
 * Pencatatan dipasang di createSession() (lib/auth-server) — titik
 * TUNGGAL pembuatan sesi, dipanggil tepat sekali per login berhasil
 * (jalur sandi langsung maupun jalur selesai-2FA). Refresh token
 * TIDAK membuat sesi baru, jadi tidak tercatat ganda; login gagal
 * tidak pernah sampai ke titik itu.
 */
const DEVICE_COLUMNS: Record<string, string> = {
  device_name: "TEXT",
  device_type: "TEXT",
  browser: "TEXT",
  os: "TEXT",
};

let tableReady: Promise<void> | null = null;

export function ensureLoginHistoryTable(): Promise<void> {
  if (!tableReady) {
    tableReady = (async () => {
      try {
        await run(
          `CREATE TABLE IF NOT EXISTS login_history (
             id TEXT PRIMARY KEY,
             user_id TEXT NOT NULL,
             name TEXT,
             email TEXT,
             ip TEXT,
             user_agent TEXT,
             device_label TEXT,
             device_name TEXT,
             device_type TEXT,
             browser TEXT,
             os TEXT,
             session_id TEXT,
             created_at TEXT NOT NULL DEFAULT (datetime('now'))
           )`
        );
        // Kolom perangkat lengkap untuk tabel lama (dibuat sebelum
        // upgrade ini): tambah hanya yang belum ada.
        const cols = await query("PRAGMA table_info(login_history)");
        const have = new Set(cols.map((c) => String(c.name)));
        for (const [name, def] of Object.entries(DEVICE_COLUMNS)) {
          if (!have.has(name)) {
            await run(`ALTER TABLE login_history ADD COLUMN ${name} ${def}`);
          }
        }
        await run(
          "CREATE INDEX IF NOT EXISTS login_history_created_idx ON login_history(created_at)"
        );
      } catch {
        // Sama seperti migrasi lain: kegagalan di sini tidak boleh
        // mematikan login; query yang memang butuh tabelnya akan
        // gagal sendiri dengan error yang terlihat.
        tableReady = null;
      }
    })();
  }
  return tableReady;
}

export interface DeviceInfo {
  /** Nama/model perangkat manusiawi, mis. "Samsung SM-A546E", "iPhone", "PC Windows". */
  deviceName: string;
  /** Jenis perangkat: "Ponsel" | "Tablet" | "Komputer". */
  deviceType: "Ponsel" | "Tablet" | "Komputer";
  /** Browser + versi mayor, mis. "Chrome 131"; WebView → "Aplikasi Presensi". */
  browser: string;
  /** Sistem operasi, mis. "Android 14", "iOS 17", "Windows", "macOS 14". */
  os: string;
  /** Label ringkas lama "{Browser} · {Platform}" — dipertahankan untuk device_label. */
  label: string;
  /** true bila login lewat WebView aplikasi (APK Presensi). */
  viaApp: boolean;
}

/** Versi mayor dari token UA, mis. ambil "131" dari "Chrome/131.0.0.0". */
function majorOf(ua: string, re: RegExp): string | null {
  const m = ua.match(re);
  return m ? m[1] : null;
}

/**
 * Merek dari kode model Android agar terbaca manusiawi. Model yang
 * sudah memuat nama mereknya sendiri (mis. "Redmi Note 11",
 * "Nokia G22") dipakai apa adanya.
 */
function brandForModel(model: string): string | null {
  if (/^SM-/i.test(model)) return "Samsung";
  if (/^CPH/i.test(model)) return "OPPO";
  if (/^RMX/i.test(model)) return "realme";
  if (/^V2\d/i.test(model) || /^PD2?\d/i.test(model)) return "vivo";
  if (/^X\d{3}/i.test(model)) return "Infinix";
  // Kode model Xiaomi/Redmi/POCO: diawali angka tahun (220…, 231…)
  // atau kode lama M2… (mis. M2007J20CG).
  if (/^2\d{4}/.test(model) || /^M2\d{3}/i.test(model)) return "Xiaomi";
  return null;
}

const BRAND_WORDS =
  /samsung|redmi|xiaomi|poco|oppo|vivo|realme|infinix|tecno|itel|nokia|huawei|honor|asus|sony|oneplus|google|pixel|motorola|lenovo|itel/i;

/** Nama perangkat manusiawi dari token model Android mentah. */
function androidDeviceName(model: string | null): string {
  if (!model) return "Perangkat Android";
  if (/pixel/i.test(model)) {
    return /^google/i.test(model) ? model : `Google ${model}`;
  }
  if (BRAND_WORDS.test(model)) return model;
  const brand = brandForModel(model);
  return brand ? `${brand} ${model}` : model;
}

/** Token model Android dari segmen kurung UA, atau null bila tak terbaca. */
function androidModel(ua: string): string | null {
  const paren = ua.match(/\(([^)]*)\)/);
  if (!paren) return null;
  const parts = paren[1].split(";").map((p) => p.trim());
  const idx = parts.findIndex((p) => /^Android\b/i.test(p));
  if (idx < 0) return null;
  for (let i = idx + 1; i < parts.length; i++) {
    const raw = parts[i].split(/\s+Build\//i)[0].trim();
    if (!raw) continue;
    if (/^(Linux|U|wv)$/i.test(raw)) continue;
    // Token sisa bahasa/daerah (mis. "id-id") bukan model.
    if (/^[a-z]{2}-[a-z]{2}$/i.test(raw)) continue;
    // Model sah minimal 3 karakter (UA tereduksi kadang hanya "K").
    if (raw.length < 3) return null;
    return raw;
  }
  return null;
}

/**
 * Urai user-agent menjadi info perangkat lengkap, di server TANPA
 * dependensi tambahan. UA tidak selalu jujur/lengkap (iPhone/iPad
 * memang tidak pernah menyebut model; desktop hanya menyebut OS) —
 * kolom diisi sebaik yang terbaca, tidak dikarang.
 */
export function parseDeviceInfo(uaRaw: string | null | undefined): DeviceInfo {
  const ua = uaRaw || "";
  if (!ua) {
    return {
      deviceName: "Perangkat tidak dikenal",
      deviceType: "Ponsel",
      browser: "Browser",
      os: "Tidak dikenal",
      label: "Perangkat tidak dikenal",
      viaApp: false,
    };
  }

  const isIPhone = /iPhone/i.test(ua);
  const isIPad = /iPad/i.test(ua);
  const isAndroid = /Android/i.test(ua);
  const isWindows = /Windows/i.test(ua);
  const isMac = /Macintosh|Mac OS X/i.test(ua) && !isIPhone && !isIPad;
  const isLinux = /Linux/i.test(ua) && !isAndroid;

  // Nama platform untuk label ringkas (sama seperti versi awal).
  let platform = "Perangkat lain";
  if (isIPhone) platform = "iPhone";
  else if (isIPad) platform = "iPad";
  else if (isAndroid) platform = "Android";
  else if (isWindows) platform = "Windows";
  else if (isMac) platform = "macOS";
  else if (isLinux) platform = "Linux";

  // --- Sistem operasi (dengan versi mayor bila terbaca) ---
  let os = platform;
  if (isAndroid) {
    const v = majorOf(ua, /Android (\d+)/i);
    os = v ? `Android ${v}` : "Android";
  } else if (isIPhone || isIPad) {
    const v = majorOf(ua, /\bOS (\d+)[_.]/i);
    os = v ? `iOS ${v}` : "iOS";
  } else if (isMac) {
    const v = majorOf(ua, /Mac OS X (\d+)[_.]/i);
    os = v ? `macOS ${v}` : "macOS";
  } else if (isWindows) {
    os = "Windows";
  } else if (isLinux) {
    os = "Linux";
  }

  // --- Jenis perangkat ---
  let deviceType: DeviceInfo["deviceType"] = "Ponsel";
  if (isIPad || /\bTablet\b/i.test(ua)) deviceType = "Tablet";
  else if (isAndroid) deviceType = /Mobile/i.test(ua) ? "Ponsel" : "Tablet";
  else if (isWindows || isMac || isLinux) deviceType = "Komputer";
  else if (/Mobile/i.test(ua)) deviceType = "Ponsel";

  // --- Nama perangkat ---
  let deviceName: string;
  if (isIPhone) deviceName = "iPhone";
  else if (isIPad) deviceName = "iPad";
  else if (isAndroid) deviceName = androidDeviceName(androidModel(ua));
  else if (isWindows) deviceName = "PC Windows";
  else if (isMac) deviceName = "Mac";
  else if (isLinux) deviceName = "PC Linux";
  else deviceName = "Perangkat tidak dikenal";

  // --- Browser (nama + versi mayor) ---
  // WebView Android menandai UA-nya dengan "; wv)" — itulah aplikasi
  // Presensi (WebView APK) maupun WebView Android lain.
  const viaApp =
    /;\s*wv[);]/.test(ua) || /\bwv\b/.test(ua) || /WebView/i.test(ua);
  let browserName = "Browser";
  let browser = "Browser";
  if (viaApp) {
    browserName = "Aplikasi Presensi";
    browser = "Aplikasi Presensi";
  } else if (/SamsungBrowser/i.test(ua)) {
    browserName = "Samsung Internet";
    const v = majorOf(ua, /SamsungBrowser\/(\d+)/i);
    browser = v ? `Samsung Internet ${v}` : browserName;
  } else if (/Edg(A|iOS)?\//i.test(ua)) {
    browserName = "Edge";
    const v = majorOf(ua, /Edg(?:A|iOS)?\/(\d+)/i);
    browser = v ? `Edge ${v}` : browserName;
  } else if (/Firefox|FxiOS/i.test(ua)) {
    browserName = "Firefox";
    const v = majorOf(ua, /(?:Firefox|FxiOS)\/(\d+)/i);
    browser = v ? `Firefox ${v}` : browserName;
  } else if (/Chrome|CriOS/i.test(ua)) {
    browserName = "Chrome";
    const v = majorOf(ua, /(?:Chrome|CriOS)\/(\d+)/i);
    browser = v ? `Chrome ${v}` : browserName;
  } else if (/Safari/i.test(ua)) {
    browserName = "Safari";
    const v = majorOf(ua, /Version\/(\d+)/i);
    browser = v ? `Safari ${v}` : browserName;
  }

  const label = viaApp
    ? `Aplikasi Presensi · ${platform}`
    : `${browserName} · ${platform}`;

  return { deviceName, deviceType, browser, os, label, viaApp };
}

/**
 * Label perangkat ramah dari user-agent mentah (pola lama
 * "{Browser} · {OS}") — kini diturunkan dari parseDeviceInfo agar
 * selalu konsisten.
 */
export function parseDeviceLabel(uaRaw: string | null | undefined): string {
  return parseDeviceInfo(uaRaw).label;
}

/** IP klien: entri pertama x-forwarded-for, cadangan x-real-ip. */
export function clientIpFromHeaders(headers: Headers): string | null {
  const xff = headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  const real = headers.get("x-real-ip")?.trim();
  return real || null;
}

/**
 * Catat satu login berhasil. TIDAK PERNAH melempar: kegagalan
 * pencatatan tidak boleh menggagalkan login yang sah.
 */
export async function recordLoginHistory(args: {
  user: Profile;
  ip: string | null;
  userAgent: string | null;
  sessionId: string;
}): Promise<void> {
  try {
    await ensureLoginHistoryTable();
    const info = parseDeviceInfo(args.userAgent);
    await run(
      `INSERT INTO login_history
         (id, user_id, name, email, ip, user_agent, device_label,
          device_name, device_type, browser, os, session_id, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        newId(),
        args.user.id,
        args.user.full_name,
        args.user.email,
        args.ip,
        args.userAgent,
        info.label,
        info.deviceName,
        info.deviceType,
        info.browser,
        info.os,
        args.sessionId,
        new Date().toISOString(),
      ]
    );
  } catch {
    /* abaikan — lihat catatan di atas */
  }
}

/**
 * Hapus baris riwayat berumur > 60 hari. Perbandingan memakai
 * julianday atas nilai yang dinormalkan (buang pemisah 'T' dan
 * akhiran 'Z') agar format ISO maupun format datetime SQLite
 * sama-sama terbaca benar. Mengembalikan jumlah baris terhapus.
 */
export async function purgeOldLoginHistory(): Promise<number> {
  await ensureLoginHistoryTable();
  const rs = await db().execute(
    `DELETE FROM login_history
     WHERE julianday(REPLACE(REPLACE(created_at, 'T', ' '), 'Z', ''))
           < julianday('now', '-60 days')`
  );
  return rs.rowsAffected;
}

export interface LoginHistoryRow {
  id: string;
  user_id: string;
  name: string | null;
  email: string | null;
  ip: string | null;
  device_label: string | null;
  device_name: string | null;
  device_type: string | null;
  browser: string | null;
  os: string | null;
  via_app: boolean;
  session_id: string | null;
  created_at: string;
}

interface RawLoginRow extends Omit<LoginHistoryRow, "via_app"> {
  user_agent: string | null;
}

/**
 * Lengkapi baris mentah dengan info perangkat: kolom tersimpan
 * dipakai bila ada; yang masih kosong (baris lama sebelum upgrade)
 * dihitung dari user_agent mentah. via_app selalu dari urai UA.
 */
function enrichRow(r: RawLoginRow): LoginHistoryRow {
  const info = parseDeviceInfo(r.user_agent);
  return {
    id: r.id,
    user_id: r.user_id,
    name: r.name,
    email: r.email,
    ip: r.ip,
    device_label: r.device_label || info.label,
    device_name: r.device_name || info.deviceName,
    device_type: r.device_type || info.deviceType,
    browser: r.browser || info.browser,
    os: r.os || info.os,
    via_app: info.viaApp,
    session_id: r.session_id,
    created_at: r.created_at,
  };
}

const SELECT_COLS =
  "id, user_id, name, email, ip, user_agent, device_label, device_name, device_type, browser, os, session_id, created_at";

/** 50 login terakhir (terbaru dulu) + total baris tersimpan. */
export async function listLoginHistory(limit = 50): Promise<{
  rows: LoginHistoryRow[];
  total: number;
}> {
  await ensureLoginHistoryTable();
  const raw = (await query(
    `SELECT ${SELECT_COLS}
     FROM login_history ORDER BY created_at DESC LIMIT ?`,
    [limit]
  )) as unknown as RawLoginRow[];
  const count = await query("SELECT COUNT(*) AS n FROM login_history");
  return { rows: raw.map(enrichRow), total: Number(count[0]?.n ?? 0) };
}

/**
 * 50 login terakhir MILIK SATU pengguna + total miliknya — untuk
 * kartu personal "Riwayat Login Saya" di Beranda Guru & Beranda
 * Admin. Selalu disaring user_id pemanggil di server; tidak ada
 * jalan meminta milik orang lain dari fungsi ini.
 */
export async function listLoginHistoryForUser(
  userId: string,
  limit = 50
): Promise<{ rows: LoginHistoryRow[]; total: number }> {
  await ensureLoginHistoryTable();
  const raw = (await query(
    `SELECT ${SELECT_COLS}
     FROM login_history WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`,
    [userId, limit]
  )) as unknown as RawLoginRow[];
  const count = await query(
    "SELECT COUNT(*) AS n FROM login_history WHERE user_id = ?",
    [userId]
  );
  return { rows: raw.map(enrichRow), total: Number(count[0]?.n ?? 0) };
}
