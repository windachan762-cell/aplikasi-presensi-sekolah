import { NextRequest, NextResponse } from "next/server";
import { requireUser, err } from "@/lib/api-server";
import {
  checkPassword,
  currentSessionId,
  ensureSessionColumns,
  totpVerify,
} from "@/lib/auth-server";
import { queryOne, run } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Nonaktifkan 2FA oleh pemilik akun SENDIRI (dari Pengaturan).
 * Ditambahkan pada audit 2026-12-06: sebelumnya 2FA yang sudah aktif
 * TIDAK bisa dinonaktifkan dari UI/API sama sekali — guru yang kehilangan
 * aplikasi autentikator akan terkunci tanpa bantuan langsung ke database.
 * Syarat menonaktifkan sama kuatnya dengan perlindungannya:
 * - kata sandi akun saat ini benar, DAN
 * - kode autentikator yang masih aktif benar.
 * Setelah berhasil: totp_enabled=0 & rahasia dihapus; semua sesi LAIN
 * dicabut (pola yang sama seperti ganti sandi), sesi ini tetap hidup.
 */
export async function POST(req: NextRequest) {
  const r = await requireUser();
  if ("res" in r) return r.res;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const password = String(b.password || "");
  const code = String(b.code || "");
  if (!password) return err("Kata sandi wajib diisi.");
  if (!code) return err("Kode autentikasi wajib diisi.");

  const row = await queryOne(
    "SELECT password_hash, totp_secret, totp_enabled FROM users WHERE id = ?",
    [r.user.id]
  );
  if (!row || Number(row.totp_enabled) !== 1 || !row.totp_secret) {
    return err("2FA belum aktif untuk akun ini.", 422);
  }
  if (
    !row.password_hash ||
    !(await checkPassword(password, String(row.password_hash)))
  ) {
    return err("Kata sandi salah.", 401);
  }
  if (!totpVerify(code, String(row.totp_secret))) {
    return err("Kode autentikasi salah.", 401);
  }

  await run("UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?", [
    r.user.id,
  ]);

  await ensureSessionColumns();
  const sid = await currentSessionId().catch(() => null);
  if (sid) {
    await run(
      `UPDATE sessions SET revoked_at = datetime('now'), revoke_reason = 'password-change'
       WHERE user_id = ? AND id <> ? AND revoked_at IS NULL`,
      [r.user.id, sid]
    );
  } else {
    await run(
      `UPDATE sessions SET revoked_at = datetime('now'), revoke_reason = 'password-change'
       WHERE user_id = ? AND revoked_at IS NULL`,
      [r.user.id]
    );
  }

  return NextResponse.json({ ok: true });
}
