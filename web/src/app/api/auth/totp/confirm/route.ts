import { NextRequest, NextResponse } from "next/server";
import { requireUser, err } from "@/lib/api-server";
import { totpVerify } from "@/lib/auth-server";
import { queryOne, run } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Selesaikan enrollment 2FA: kode TOTP pertama yang sah mengaktifkan 2FA. */
export async function POST(req: NextRequest) {
  const r = await requireUser();
  if ("res" in r) return r.res;
  const { code } = (await req.json().catch(() => ({}))) as { code?: string };
  if (!code) return err("Kode autentikasi wajib diisi.");
  const row = await queryOne("SELECT totp_secret FROM users WHERE id = ?", [r.user.id]);
  if (!row?.totp_secret) return err("Enrollment 2FA belum dimulai.", 422);
  if (!totpVerify(code, String(row.totp_secret))) {
    return err("Kode salah. Periksa jam di HP & coba lagi.", 401);
  }
  await run("UPDATE users SET totp_enabled = 1 WHERE id = ?", [r.user.id]);
  return NextResponse.json({ ok: true });
}
