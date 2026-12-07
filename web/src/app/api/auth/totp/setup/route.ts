import { NextResponse } from "next/server";
import { requireUser, err } from "@/lib/api-server";
import { totpGenerateSecret, totpKeyUri } from "@/lib/auth-server";
import { run } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Mulai enrollment 2FA: buat rahasia TOTP baru untuk user yang masuk.
 * Rahasia disimpan (totp_enabled tetap 0) sampai kode pertama berhasil
 * diverifikasi lewat /api/auth/totp/confirm. Balikan berisi otpauth URL
 * (untuk QR / aplikasi autentikator) dan rahasia teks untuk input manual.
 */
export async function POST() {
  const r = await requireUser();
  if ("res" in r) return r.res;
  if (!r.user.email) return err("Akun belum punya email.", 422);
  const secret = totpGenerateSecret();
  await run("UPDATE users SET totp_secret = ?, totp_enabled = 0 WHERE id = ?", [
    secret,
    r.user.id,
  ]);
  return NextResponse.json({
    secret,
    otpauthUrl: totpKeyUri(r.user.email, secret),
  });
}
