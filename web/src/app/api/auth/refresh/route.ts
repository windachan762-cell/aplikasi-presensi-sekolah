import { NextRequest, NextResponse } from "next/server";
import {
  clearSessionCookies,
  refreshSession,
  setAccessCookie,
  setRefreshCookie,
} from "@/lib/auth-server";
import { guardConfigured } from "@/lib/api-server";
import { REFRESH_COOKIE } from "@/lib/auth-token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Tukar refresh cookie menjadi access cookie baru. Refresh token
 * DIROTASI (token lama masuk masa tenggang 30 dtk) dan masa berlaku
 * sesi DIGESER +30 hari — inilah yang membuat user yang mencentang
 * "Ingat perangkat ini" cukup login 1 kali.
 * Kegagalan dibedakan: sesi tergantikan perangkat lain (pesan khusus)
 * vs sesi berakhir biasa.
 */
export async function POST(req: NextRequest) {
  const blocked = guardConfigured();
  if (blocked) return blocked;
  const refresh = req.cookies.get(REFRESH_COOKIE)?.value || "";
  const result = await refreshSession(refresh);

  if (result.status === "replaced") {
    const res = NextResponse.json(
      {
        error: "Sesi berakhir karena akun masuk di perangkat lain.",
        code: "session-replaced",
      },
      { status: 401 }
    );
    clearSessionCookies(res);
    return res;
  }
  if (result.status !== "ok") {
    const res = NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk ulang.", code: "session-invalid" },
      { status: 401 }
    );
    clearSessionCookies(res);
    return res;
  }

  const res = NextResponse.json({ ok: true, profile: result.user, access: result.eff });
  setAccessCookie(res, result.access, result.remember);
  // Rotasi: tulis token refresh baru. Jalur masa tenggang (newRefresh
  // null) TIDAK menimpa cookie — perangkat sudah memegang token baru.
  if (result.newRefresh) setRefreshCookie(res, result.newRefresh, result.remember);
  return res;
}
