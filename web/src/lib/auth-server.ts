import { cookies } from "next/headers";
import bcrypt from "bcryptjs";
import { authenticator } from "otplib";
import { db, newId, query, queryOne, run } from "./db";
import {
  ACCESS_COOKIE,
  ACCESS_TTL_SEC,
  REFRESH_COOKIE,
  REFRESH_GRACE_SEC,
  REFRESH_TTL_DAYS,
  randomToken,
  sha256Hex,
  signToken,
  verifyToken,
} from "./auth-token";
import {
  accessLabel,
  isAdminRole,
  type EffectiveAccess,
  type Profile,
  type Role,
} from "./types";
import { recordLoginHistory } from "./login-history-server";

export const hashPassword = (plain: string) => bcrypt.hash(plain, 10);
export const checkPassword = (plain: string, hash: string) =>
  bcrypt.compare(plain, hash);

/* ---------------- TOTP (2FA) ---------------- */
export const totpGenerateSecret = () => authenticator.generateSecret();
export const totpKeyUri = (email: string, secret: string) =>
  authenticator.keyuri(email, "Presensi Guru YPP Iqomatur Risalah", secret);
// Toleransi jendela TOTP ±1 langkah (30 detik) untuk SEMUA verifikasi:
// jam HP guru bisa bergeser beberapa detik dari jam server; tanpa ini
// kode yang BENAR pun ditolak tepat di pergantian jendela 30 detik
// (terbukti pada audit 2026-12-06). otplib v12 menerima window lewat
// options instance, bukan lewat argumen verify().
authenticator.options = { ...authenticator.options, window: 1 };

export const totpVerify = (code: string, secret: string) => {
  try {
    return authenticator.verify({ token: code.replace(/\s/g, ""), secret });
  } catch {
    return false;
  }
};

/* ---------------- Pemetaan baris users -> Profile ---------------- */
export function rowToProfile(r: Record<string, unknown>): Profile {
  return {
    id: String(r.id),
    email: (r.email as string) || null,
    full_name: String(r.full_name),
    role: r.role as Role,
    teacher_id: (r.teacher_id as string) || null,
    position_allowance: Number(r.position_allowance) || 0,
    totp_enabled: Number(r.totp_enabled) === 1,
    is_active: Number(r.is_active) === 1,
    is_owner: Number(r.is_owner) === 1,
    created_at: String(r.created_at || ""),
  };
}

export async function getUserById(id: string): Promise<Profile | null> {
  const row = await queryOne("SELECT * FROM users WHERE id = ?", [id]);
  return row ? rowToProfile(row) : null;
}

export async function getUserByEmail(email: string) {
  const row = await queryOne("SELECT * FROM users WHERE email = ?", [
    email.trim().toLowerCase(),
  ]);
  return row;
}

/** Id guru untuk data absensi/honor: teacher_id bila ada, selain itu id sendiri. */
export const teacherIdOf = (p: Profile) => p.teacher_id || p.id;

/**
 * SUMBER KEBENARAN akses efektif — dideteksi OTOMATIS dari data akun:
 * - isAdmin  = role 'admin' atau warisan 'admin_guru'.
 * - canTeach = teacher_id terisi DAN baris guru yang ditunjuk benar ada
 *   di tabel users (akun tertaut ke data guru). Admin yang juga mengajar
 *   cukup DITAUTKAN ke data guru — tidak ada lagi peran manual
 *   "Admin+Guru": role lama 'admin_guru' diperlakukan sebagai admin,
 *   akses mengajarnya mengikuti tautan gurunya.
 * Semua guard server, klaim token, dan respons /api/auth/* memakai ini.
 */
export async function getEffectiveAccess(user: Profile): Promise<EffectiveAccess> {
  const isAdmin = isAdminRole(user.role);
  let teacherId: string | null = null;
  if (user.teacher_id) {
    const row = await queryOne("SELECT id FROM users WHERE id = ?", [user.teacher_id]);
    if (row) teacherId = user.teacher_id;
  }
  const canTeach = !!teacherId;
  return { isAdmin, canTeach, teacherId, label: accessLabel(isAdmin, canTeach) };
}

/* ---------------- Sesi ----------------
 * Rancangan sesi (diperbaiki 2026-12-05):
 * - "Ingat perangkat ini" (remember): refresh cookie PERSISTEN
 *   (Max-Age + Expires, 30 hari) dan masa berlakunya DIGESER maju
 *   setiap refresh berhasil — selama tidak logout dan tidak login di
 *   perangkat lain, user tidak pernah diminta login ulang.
 * - Tanpa ingat: refresh cookie = SESSION cookie (tanpa Max-Age/
 *   Expires) — menutup aplikasi/browser mengakhiri sesi.
 * - SESI TUNGGAL per akun: login baru mencabut semua sesi lain akun
 *   itu (revoke_reason='other-device'), sehingga perangkat lama
 *   menerima pesan yang jelas saat refresh berikutnya.
 * - ROTASI + masa tenggang: setiap refresh mengganti refresh token;
 *   hash token lama disimpan (prev_refresh_token_hash + rotated_at)
 *   dan tetap diterima selama REFRESH_GRACE_SEC agar request paralel
 *   tidak saling membatalkan (logout palsu).
 */
export interface SessionCookies {
  access: string;
  refresh: string;
  remember: boolean;
}

type CookieSetter = {
  cookies: { set: (name: string, value: string, opts: Record<string, unknown>) => void };
};

const SESSION_COLUMNS: Record<string, string> = {
  prev_refresh_token_hash: "TEXT",
  rotated_at: "TEXT",
  remember: "INTEGER NOT NULL DEFAULT 1",
  revoke_reason: "TEXT",
};

let columnsReady: Promise<void> | null = null;

/**
 * Pastikan kolom sesi baru ada (migrasi runtime yang idempoten).
 * Database produksi yang dibuat sebelum kolom ini ada tetap jalan
 * tanpa migrasi manual: kolom ditambahkan sekali saat pertama dipakai.
 */
export function ensureSessionColumns(): Promise<void> {
  if (!columnsReady) {
    columnsReady = (async () => {
      try {
        const cols = await query("PRAGMA table_info(sessions)");
        const have = new Set(cols.map((c) => String(c.name)));
        for (const [name, def] of Object.entries(SESSION_COLUMNS)) {
          if (!have.has(name)) {
            await run(`ALTER TABLE sessions ADD COLUMN ${name} ${def}`);
          }
        }
      } catch {
        // Gagal migrasi runtime tidak boleh mematikan login; query sesi
        // akan gagal sendiri dengan error yang terlihat bila memang rusak.
        columnsReady = null;
      }
    })();
  }
  return columnsReady;
}

const refreshExpiryIso = () =>
  new Date(Date.now() + REFRESH_TTL_DAYS * 86400_000).toISOString();

async function signAccess(
  user: Profile,
  sessionId: string
): Promise<{ access: string; eff: EffectiveAccess }> {
  // Akses efektif dihitung segar dari data akun terbaru — perubahan
  // tautan guru/peran oleh admin berlaku pada token berikutnya.
  const eff = await getEffectiveAccess(user);
  const access = await signToken(
    {
      sub: user.id,
      role: user.role,
      sid: sessionId,
      adm: eff.isAdmin,
      tch: eff.canTeach,
      purpose: "access",
    },
    ACCESS_TTL_SEC
  );
  return { access, eff };
}

/**
 * Buat sesi baru (baris sessions + sepasang token).
 * SESI TUNGGAL: semua sesi aktif lain milik user dicabut lebih dulu
 * dengan sebab 'other-device'.
 *
 * Fungsi ini adalah TITIK TUNGGAL pembuatan sesi — dipanggil tepat
 * sekali per login berhasil (jalur sandi langsung di /api/auth/login
 * maupun jalur selesai-2FA di /api/auth/verify-totp; refresh token
 * tidak lewat sini). Karena itu RIWAYAT LOGIN dicatat di sini:
 * setiap sesi baru = tepat satu baris riwayat, tanpa ganda antar
 * langkah login, dan login gagal tidak pernah tercatat.
 */
export async function createSession(
  user: Profile,
  userAgent: string | null,
  remember = true,
  ip: string | null = null
): Promise<SessionCookies> {
  await ensureSessionColumns();
  await run(
    `UPDATE sessions SET revoked_at = datetime('now'), revoke_reason = 'other-device'
     WHERE user_id = ? AND revoked_at IS NULL`,
    [user.id]
  );
  const refresh = randomToken(32);
  const refreshHash = await sha256Hex(refresh);
  const sessionId = newId();
  await run(
    "INSERT INTO sessions (id, user_id, refresh_token_hash, remember, user_agent, expires_at) VALUES (?,?,?,?,?,?)",
    [sessionId, user.id, refreshHash, remember ? 1 : 0, userAgent, refreshExpiryIso()]
  );
  await recordLoginHistory({ user, ip, userAgent, sessionId });
  const { access } = await signAccess(user, sessionId);
  return { access, refresh, remember };
}

/**
 * Tulis sepasang cookie sesi.
 * - remember=true: cookie persisten (Max-Age + Expires eksplisit —
 *   Expires membantu WebView Android lama menyimpan cookie ke disk).
 * - remember=false: SESSION cookie (tanpa Max-Age/Expires) untuk
 *   kedua cookie — sesi berakhir saat aplikasi/browser ditutup.
 */
export function setSessionCookies(res: CookieSetter, s: SessionCookies) {
  const secure = process.env.NODE_ENV === "production";
  const base = { httpOnly: true, sameSite: "lax" as const, secure, path: "/" };
  if (s.remember) {
    res.cookies.set(ACCESS_COOKIE, s.access, {
      ...base,
      maxAge: ACCESS_TTL_SEC,
      expires: new Date(Date.now() + ACCESS_TTL_SEC * 1000),
    });
    res.cookies.set(REFRESH_COOKIE, s.refresh, {
      ...base,
      maxAge: REFRESH_TTL_DAYS * 86400,
      expires: new Date(Date.now() + REFRESH_TTL_DAYS * 86400_000),
    });
  } else {
    res.cookies.set(ACCESS_COOKIE, s.access, { ...base });
    res.cookies.set(REFRESH_COOKIE, s.refresh, { ...base });
  }
}

/** Tulis ulang HANYA cookie refresh (hasil rotasi saat refresh). */
export function setRefreshCookie(res: CookieSetter, refresh: string, remember: boolean) {
  const secure = process.env.NODE_ENV === "production";
  const base = { httpOnly: true, sameSite: "lax" as const, secure, path: "/" };
  if (remember) {
    res.cookies.set(REFRESH_COOKIE, refresh, {
      ...base,
      maxAge: REFRESH_TTL_DAYS * 86400,
      expires: new Date(Date.now() + REFRESH_TTL_DAYS * 86400_000),
    });
  } else {
    res.cookies.set(REFRESH_COOKIE, refresh, { ...base });
  }
}

export function setAccessCookie(res: CookieSetter, access: string, remember: boolean) {
  const secure = process.env.NODE_ENV === "production";
  const base = { httpOnly: true, sameSite: "lax" as const, secure, path: "/" };
  if (remember) {
    res.cookies.set(ACCESS_COOKIE, access, {
      ...base,
      maxAge: ACCESS_TTL_SEC,
      expires: new Date(Date.now() + ACCESS_TTL_SEC * 1000),
    });
  } else {
    res.cookies.set(ACCESS_COOKIE, access, { ...base });
  }
}

export function clearSessionCookies(res: CookieSetter) {
  const opts = { httpOnly: true, sameSite: "lax" as const, path: "/", maxAge: 0 };
  res.cookies.set(ACCESS_COOKIE, "", opts);
  res.cookies.set(REFRESH_COOKIE, "", opts);
}

export type RefreshResult =
  | {
      status: "ok";
      user: Profile;
      access: string;
      eff: EffectiveAccess;
      /** Token refresh BARU hasil rotasi; null = jalur masa tenggang (cookie lama jangan ditimpa). */
      newRefresh: string | null;
      remember: boolean;
    }
  | { status: "replaced" } // sesi dicabut karena login di perangkat lain
  | { status: "invalid" }; // tidak dikenal / kedaluwarsa / dicabut sebab lain

/**
 * Tukar refresh cookie menjadi access token baru + rotasi refresh
 * token (dengan masa tenggang) + perpanjangan geser masa berlaku.
 */
export async function refreshSession(refreshToken: string): Promise<RefreshResult> {
  if (!refreshToken) return { status: "invalid" };
  await ensureSessionColumns();
  const hash = await sha256Hex(refreshToken);

  // Cari sesi dari hash token SAAT INI maupun token SEBELUMNYA,
  // termasuk yang sudah dicabut (untuk membedakan pesan kesalahannya).
  const row =
    (await queryOne(
      "SELECT *, 0 AS via_prev FROM sessions WHERE refresh_token_hash = ?",
      [hash]
    )) ||
    (await queryOne(
      "SELECT *, 1 AS via_prev FROM sessions WHERE prev_refresh_token_hash = ?",
      [hash]
    ));
  if (!row) return { status: "invalid" };

  if (row.revoked_at) {
    return row.revoke_reason === "other-device"
      ? { status: "replaced" }
      : { status: "invalid" };
  }
  // Kedaluwarsa diperiksa di JS (expires_at format ISO) — bukan
  // perbandingan string SQL yang rapuh beda format tanggal.
  if (Date.parse(String(row.expires_at)) <= Date.now()) return { status: "invalid" };

  const user = await getUserById(String(row.user_id));
  if (!user || !user.is_active) return { status: "invalid" };
  const { access, eff } = await signAccess(user, String(row.id));
  const remember = Number(row.remember ?? 1) === 1;
  const withinGrace = () => {
    const rotatedAt = row.rotated_at ? Date.parse(String(row.rotated_at)) : 0;
    return Date.now() - rotatedAt <= REFRESH_GRACE_SEC * 1000;
  };

  if (Number(row.via_prev) === 1) {
    // Jalur masa tenggang: token lama dipakai ulang tak lama setelah
    // rotasi (request paralel). Terima TANPA rotasi ulang dan TANPA
    // menimpa cookie — cookie di perangkat sudah memegang token baru
    // dari respons pemenang. Di luar masa tenggang: tolak.
    if (!withinGrace()) return { status: "invalid" };
    return { status: "ok", user, access, eff, newRefresh: null, remember };
  }

  // Jalur normal: ROTASI token + geser masa berlaku 30 hari dari
  // sekarang. UPDATE memakai compare-and-swap pada hash lama: bila
  // request paralel lain sudah merotasi lebih dulu (0 baris berubah),
  // perlakukan request ini sebagai jalur masa tenggang — JANGAN
  // kembalikan token yang hash-nya tidak tersimpan (logout palsu).
  const next = randomToken(32);
  const nextHash = await sha256Hex(next);
  const upd = await db().execute({
    sql: `UPDATE sessions
     SET prev_refresh_token_hash = refresh_token_hash,
         refresh_token_hash = ?,
         rotated_at = ?,
         expires_at = ?
     WHERE id = ? AND refresh_token_hash = ? AND revoked_at IS NULL`,
    args: [nextHash, new Date().toISOString(), refreshExpiryIso(), String(row.id), hash],
  });
  if (upd.rowsAffected === 0) {
    const fresh = await queryOne("SELECT rotated_at, revoked_at FROM sessions WHERE id = ?", [
      String(row.id),
    ]);
    if (!fresh || fresh.revoked_at) return { status: "invalid" };
    const rotatedAt = fresh.rotated_at ? Date.parse(String(fresh.rotated_at)) : 0;
    if (Date.now() - rotatedAt > REFRESH_GRACE_SEC * 1000) return { status: "invalid" };
    return { status: "ok", user, access, eff, newRefresh: null, remember };
  }
  return { status: "ok", user, access, eff, newRefresh: next, remember };
}

/** Id sesi (klaim sid) dari access cookie pemanggil; null bila tak sah. */
export async function currentSessionId(): Promise<string | null> {
  const token = cookies().get(ACCESS_COOKIE)?.value;
  if (!token) return null;
  const payload = await verifyToken(token);
  if (!payload || payload.purpose !== "access") return null;
  return payload.sid ? String(payload.sid) : null;
}

/** User dari access cookie (untuk route handler). Null bila tidak sah. */
export async function currentUser(): Promise<Profile | null> {
  const token = cookies().get(ACCESS_COOKIE)?.value;
  if (!token) return null;
  const payload = await verifyToken(token);
  if (!payload || payload.purpose !== "access") return null;
  // Sesi yang dicabut (logout / ganti sandi di-ACC) langsung tidak berlaku,
  // tidak menunggu access token kedaluwarsa.
  if (payload.sid) {
    const s = await queryOne("SELECT revoked_at FROM sessions WHERE id = ?", [payload.sid]);
    if (!s || s.revoked_at) return null;
  }
  const user = await getUserById(payload.sub);
  if (!user || !user.is_active) return null;
  return user;
}

/**
 * Cabut sesi dari refresh cookie saat ini (logout) — hanya sesi
 * perangkat INI. Cookie bisa memegang token saat ini atau token
 * sebelumnya (masa tenggang rotasi); keduanya dicocokkan.
 */
export async function revokeCurrentSession(): Promise<void> {
  const refresh = cookies().get(REFRESH_COOKIE)?.value;
  if (!refresh) return;
  await ensureSessionColumns();
  const hash = await sha256Hex(refresh);
  await run(
    `UPDATE sessions SET revoked_at = datetime('now'), revoke_reason = 'logout'
     WHERE (refresh_token_hash = ? OR prev_refresh_token_hash = ?) AND revoked_at IS NULL`,
    [hash, hash]
  );
}

/** Cabut SEMUA sesi seorang user (dipakai setelah ganti sandi di-ACC). */
export async function revokeAllSessions(userId: string): Promise<void> {
  await ensureSessionColumns();
  await run(
    `UPDATE sessions SET revoked_at = datetime('now'), revoke_reason = 'password-change'
     WHERE user_id = ? AND revoked_at IS NULL`,
    [userId]
  );
}

export { db };
