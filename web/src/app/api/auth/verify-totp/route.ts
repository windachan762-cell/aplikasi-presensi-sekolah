import { NextRequest, NextResponse } from "next/server";
import {
  createSession,
  getEffectiveAccess,
  getUserById,
  setSessionCookies,
  totpVerify,
} from "@/lib/auth-server";
import { guardConfigured, err } from "@/lib/api-server";
import { verifyToken } from "@/lib/auth-token";
import { queryOne } from "@/lib/db";
import { clientIpFromHeaders } from "@/lib/login-history-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Login langkah 2: verifikasi kode TOTP, lalu buat sesi. */
export async function POST(req: NextRequest) {
  const blocked = guardConfigured();
  if (blocked) return blocked;
  const { pendingToken, code } = (await req.json().catch(() => ({}))) as {
    pendingToken?: string;
    code?: string;
  };
  if (!pendingToken || !code) return err("Kode autentikasi wajib diisi.");
  const payload = await verifyToken(pendingToken);
  if (!payload || payload.purpose !== "totp-pending") {
    return err("Sesi verifikasi kedaluwarsa. Silakan masuk ulang.", 401);
  }
  const row = await queryOne("SELECT totp_secret FROM users WHERE id = ?", [payload.sub]);
  if (!row?.totp_secret || !totpVerify(code, String(row.totp_secret))) {
    return err("Kode autentikasi salah atau kedaluwarsa. Coba lagi.", 401);
  }
  const user = await getUserById(payload.sub);
  if (!user || !user.is_active) return err("Akun tidak aktif.", 403);
  // Pilihan "Ingat perangkat ini" dibawa dari langkah 1 lewat klaim rmb.
  const session = await createSession(
    user,
    req.headers.get("user-agent"),
    payload.rmb !== false,
    clientIpFromHeaders(req.headers)
  );
  const access = await getEffectiveAccess(user);
  const res = NextResponse.json({ ok: true, profile: user, access });
  setSessionCookies(res, session);
  return res;
}
