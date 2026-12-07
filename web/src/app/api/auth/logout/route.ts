import { NextResponse } from "next/server";
import { clearSessionCookies, revokeCurrentSession } from "@/lib/auth-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Keluar: cabut sesi (refresh token) di database + hapus cookie. */
export async function POST() {
  try {
    await revokeCurrentSession();
  } catch {
    // database belum dikonfigurasi — tetap hapus cookie
  }
  const res = NextResponse.json({ ok: true });
  clearSessionCookies(res);
  return res;
}
