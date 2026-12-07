import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, err, selfTargetError } from "@/lib/api-server";
import { queryOne, run } from "@/lib/db";
import { ensureOwner } from "@/lib/owner-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Nonaktifkan / aktifkan kembali satu guru (admin).
 * Menonaktifkan: is_active = 0 (login sudah menolak akun nonaktif di
 * semua jalur: login, verifikasi 2FA, dan validasi sesi) + semua sesi
 * login guru itu DICABUT saat itu juga (revoke_reason
 * 'account-disabled') agar tidak ada perangkat yang masih bisa masuk
 * memakai sesi lama. Riwayat presensi, rekap, dan data lain TIDAK
 * disentuh — guru nonaktif tetap terbaca di Riwayat Guru admin.
 * Mengaktifkan kembali: cukup is_active = 1.
 * Penjaga: akun sendiri / data guru tertaut akun sendiri tidak bisa
 * dinonaktifkan (selfTargetError).
 */
export async function POST(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const id = String(b.id || "");
  if (!id) return err("ID wajib ada.");
  if (typeof b.aktif !== "boolean") return err("Nilai aktif wajib ada.");
  const target = await queryOne("SELECT id, full_name, is_active FROM users WHERE id = ?", [id]);
  if (!target) return err("Guru tidak ditemukan.", 404);
  if (b.aktif === false) {
    const selfErr = selfTargetError(
      { userId: r.user.id, teacherId: r.access.teacherId },
      id
    );
    if (selfErr) return err(selfErr, 403);
    // Akun pemilik tidak bisa dinonaktifkan admin lain.
    const ownerId = await ensureOwner();
    if (ownerId && id === ownerId && r.user.id !== ownerId)
      return err("Anda tidak memiliki izin untuk tindakan ini.", 403);
    await run("UPDATE users SET is_active = 0 WHERE id = ?", [id]);
    await run(
      `UPDATE sessions SET revoked_at = datetime('now'), revoke_reason = 'account-disabled'
       WHERE user_id = ? AND revoked_at IS NULL`,
      [id]
    );
  } else {
    await run("UPDATE users SET is_active = 1 WHERE id = ?", [id]);
  }
  return NextResponse.json({ ok: true, is_active: b.aktif ? 1 : 0 });
}
