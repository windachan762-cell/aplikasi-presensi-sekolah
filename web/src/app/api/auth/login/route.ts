import { NextRequest, NextResponse } from "next/server";
import {
  checkPassword,
  createSession,
  getEffectiveAccess,
  getUserByEmail,
  rowToProfile,
  setSessionCookies,
} from "@/lib/auth-server";
import { guardConfigured, err } from "@/lib/api-server";
import { ACCESS_TTL_SEC, signToken } from "@/lib/auth-token";
import { clientIpFromHeaders } from "@/lib/login-history-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Login langkah 1: email + sandi (bcrypt).
 * Bila akun sudah mengaktifkan 2FA TOTP, TIDAK langsung membuat sesi —
 * dikembalikan token penampung singkat; klien lanjut ke
 * /api/auth/verify-totp. Bila belum, sesi langsung dibuat (login sekali,
 * perangkat terpercaya lewat refresh token 30 hari).
 */
export async function POST(req: NextRequest) {
  const blocked = guardConfigured();
  if (blocked) return blocked;
  const { email, password, remember } = (await req.json().catch(() => ({}))) as {
    email?: string;
    password?: string;
    remember?: boolean;
  };
  if (!email || !password) return err("Email dan kata sandi wajib diisi.");
  // "Ingat perangkat ini" — bawaan tercentang (true) bila tidak dikirim.
  const rememberMe = remember !== false;

  const row = await getUserByEmail(email);
  if (!row || !row.password_hash || Number(row.is_active) !== 1) {
    return err(
      "Email atau kata sandi salah — yang berlaku adalah kata sandi terakhir yang di-ACC admin.",
      401
    );
  }
  const ok = await checkPassword(password, String(row.password_hash));
  if (!ok) {
    return err(
      "Email atau kata sandi salah — yang berlaku adalah kata sandi terakhir yang di-ACC admin.",
      401
    );
  }
  const user = rowToProfile(row);

  if (user.totp_enabled && row.totp_secret) {
    const pendingToken = await signToken(
      { sub: user.id, role: user.role, purpose: "totp-pending", rmb: rememberMe },
      5 * 60
    );
    return NextResponse.json({ needTotp: true, pendingToken });
  }

  const session = await createSession(
    user,
    req.headers.get("user-agent"),
    rememberMe,
    clientIpFromHeaders(req.headers)
  );
  const access = await getEffectiveAccess(user);
  const res = NextResponse.json({ ok: true, profile: user, access });
  setSessionCookies(res, session);
  void ACCESS_TTL_SEC;
  return res;
}
