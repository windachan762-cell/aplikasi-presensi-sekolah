import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { requireAdmin, err } from "@/lib/api-server";
import { checkPassword, ensureSessionColumns, hashPassword } from "@/lib/auth-server";
import { ACCESS_COOKIE, verifyToken } from "@/lib/auth-token";
import { queryOne, run } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Ganti kata sandi ADMIN SENDIRI secara langsung (dari Pengaturan Admin).
 * Berbeda dari alur guru: admin tidak perlu persetujuan siapa pun, tetapi
 * wajib membuktikan sandi saat ini. Setelah berhasil:
 * - hash sandi diperbarui;
 * - semua sesi LAIN admin ini dicabut (sebab 'password-change',
 *   mengikuti pola pencabutan sesi pada ganti sandi) — sesi perangkat
 *   yang sedang dipakai untuk mengganti TETAP hidup agar admin tidak
 *   terlempar keluar dari halaman pengaturan.
 * Endpoint ini khusus admin (requireAdmin): guru mengganti sandi lewat
 * alur pengajuan + ACC admin, bukan jalur langsung ini.
 */
export async function POST(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const currentPassword = String(b.currentPassword || "");
  const newPassword = String(b.newPassword || "");
  if (!currentPassword) return err("Kata sandi saat ini wajib diisi.");
  if (newPassword.length < 8) return err("Kata sandi baru minimal 8 karakter.");
  if (newPassword === currentPassword) {
    return err("Kata sandi baru harus berbeda dari kata sandi saat ini.");
  }

  const row = await queryOne("SELECT password_hash FROM users WHERE id = ?", [r.user.id]);
  if (!row || !row.password_hash) {
    return err("Akun ini belum memiliki kata sandi yang bisa diganti.", 422);
  }
  const cocok = await checkPassword(currentPassword, String(row.password_hash));
  if (!cocok) return err("Kata sandi saat ini salah.", 401);

  await run("UPDATE users SET password_hash = ? WHERE id = ?", [
    await hashPassword(newPassword),
    r.user.id,
  ]);

  // Cabut semua sesi lain; sesi saat ini (sid dari access cookie) dipertahankan.
  await ensureSessionColumns();
  let sid: string | null = null;
  const token = cookies().get(ACCESS_COOKIE)?.value;
  if (token) {
    const payload = await verifyToken(token).catch(() => null);
    if (payload && payload.purpose === "access" && payload.sid) sid = String(payload.sid);
  }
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
