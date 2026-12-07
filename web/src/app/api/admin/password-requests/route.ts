import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, err } from "@/lib/api-server";
import { revokeAllSessions } from "@/lib/auth-server";
import { queryOne, run } from "@/lib/db";
import { ensureOwner } from "@/lib/owner-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * ACC / Tolak pengajuan ganti sandi (hanya admin).
 * Saat ACC: hash sandi baru dari pengajuan diterapkan ke akun guru
 * (users.password_hash), SEMUA sesi guru itu dibatalkan (wajib masuk
 * ulang dengan sandi baru), lalu hash pada baris pengajuan DIHAPUS
 * (new_password_hash = NULL) dan baris ditandai selesai.
 * Sandi lama guru tetap berlaku selama pengajuan masih 'pending'.
 */
export async function POST(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  const { id, action, note } = (await req.json().catch(() => ({}))) as {
    id?: string;
    action?: "approve" | "reject";
    note?: string;
  };
  if (!id || !action || !["approve", "reject"].includes(action)) {
    return err("Permintaan tidak valid.");
  }

  const reqRow = await queryOne(
    "SELECT * FROM password_change_requests WHERE id = ? AND status = 'pending'",
    [id]
  );
  if (!reqRow) {
    return err("Pengajuan tidak ditemukan / sudah diputuskan.", 404);
  }

  // Akun tujuan pengajuan: dari teacher_id pengajuan, atau cocokkan
  // email. Ditentukan untuk KEDUA aksi karena pengajuan yang menyasar
  // akun pemilik hanya boleh diputuskan pemilik sendiri — admin lain
  // yang meng-ACC pengajuan "lupa sandi" untuk email pemilik dapat
  // mengambil alih akun pemilik dengan sandi pilihannya sendiri.
  let targetId: string | null = reqRow.teacher_id
    ? String(reqRow.teacher_id)
    : null;
  if (!targetId) {
    const byEmail = await queryOne("SELECT id FROM users WHERE email = ?", [
      String(reqRow.email),
    ]);
    targetId = byEmail ? String(byEmail.id) : null;
  }
  const ownerId = await ensureOwner();
  if (ownerId && targetId === ownerId && r.user.id !== ownerId) {
    return err("Anda tidak memiliki izin untuk tindakan ini.", 403);
  }

  if (action === "approve") {
    if (!reqRow.new_password_hash) {
      return err("Sandi baru pengajuan sudah tidak tersedia.", 422);
    }
    if (!targetId) {
      return err("Akun login guru tidak ditemukan untuk email pengajuan ini.", 422);
    }
    await run("UPDATE users SET password_hash = ? WHERE id = ?", [
      String(reqRow.new_password_hash),
      targetId,
    ]);
    // Sandi berganti -> semua sesi lama guru dicabut.
    await revokeAllSessions(targetId);
  }

  await run(
    `UPDATE password_change_requests
     SET status = ?, decided_by = ?, decided_at = datetime('now'),
         admin_note = ?, new_password_hash = NULL
     WHERE id = ?`,
    [action === "approve" ? "approved" : "rejected", r.user.id, note || null, id]
  );

  return NextResponse.json({ ok: true });
}
