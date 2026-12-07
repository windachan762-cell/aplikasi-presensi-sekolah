import { NextRequest, NextResponse } from "next/server";
import { requireUser, guardConfigured, err } from "@/lib/api-server";
import { hashPassword, teacherIdOf } from "@/lib/auth-server";
import { type PasswordChangeRequest } from "@/lib/types";
import { newId, query, run } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function mapRow(r: Record<string, unknown>): PasswordChangeRequest {
  return {
    id: String(r.id),
    teacher_id: (r.teacher_id as string) || null,
    requester_name: String(r.requester_name),
    email: String(r.email),
    status: r.status as PasswordChangeRequest["status"],
    via: r.via as PasswordChangeRequest["via"],
    created_at: String(r.created_at),
    decided_at: (r.decided_at as string) || null,
    admin_note: (r.admin_note as string) || null,
  };
}

/**
 * Buat pengajuan ganti sandi. Dua jalur:
 * - Guru yang sudah masuk (via 'akun') — identitas dari sesi.
 * - Belum masuk dari halaman /lupa-sandi (via 'lupa_sandi') — nama+email
 *   diisi manual; admin mencocokkan saat memutuskan.
 * Sandi baru langsung di-hash (bcrypt) sebelum disimpan; sandi lama
 * tetap berlaku sampai admin meng-ACC.
 */
export async function POST(req: NextRequest) {
  const blocked = guardConfigured();
  if (blocked) return blocked;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const newPassword = String(b.newPassword || "");
  if (newPassword.length < 8) return err("Kata sandi baru minimal 8 karakter.");

  // Coba sesi dulu (jalur akun); tanpa sesi = jalur lupa sandi.
  const { currentUser } = await import("@/lib/auth-server");
  const user = await currentUser().catch(() => null);
  const via = user ? "akun" : "lupa_sandi";
  const requester_name = user ? user.full_name : String(b.name || "").trim();
  const email = user ? user.email || "" : String(b.email || "").trim().toLowerCase();
  if (!requester_name || !email) return err("Nama dan email wajib diisi.");

  // Satu pengajuan menunggu per email — cegah tumpukan duplikat.
  const dup = await query(
    "SELECT id FROM password_change_requests WHERE email = ? AND status = 'pending'",
    [email]
  );
  if (dup.length) {
    return err(
      "Masih ada pengajuan yang menunggu ACC admin untuk email ini. Silakan hubungi admin web.",
      409
    );
  }

  const id = newId();
  await run(
    `INSERT INTO password_change_requests (id, teacher_id, requester_name, email, new_password_hash, note, via, status)
     VALUES (?,?,?,?,?,?,?, 'pending')`,
    [
      id,
      user ? teacherIdOf(user) : null,
      requester_name,
      email,
      await hashPassword(newPassword),
      b.note ? String(b.note) : null,
      via,
    ]
  );
  return NextResponse.json({ ok: true, id });
}

/**
 * Daftar pengajuan. Admin: semua. Guru: hanya miliknya.
 * Kolom new_password_hash TIDAK pernah ikut dikirim.
 */
export async function GET() {
  const r = await requireUser();
  if ("res" in r) return r.res;
  const cols =
    "id, teacher_id, requester_name, email, status, via, created_at, decided_at, admin_note";
  const rows = r.access.isAdmin
    ? await query(`SELECT ${cols} FROM password_change_requests ORDER BY created_at DESC`)
    : await query(
        `SELECT ${cols} FROM password_change_requests WHERE teacher_id = ? ORDER BY created_at DESC`,
        [r.access.teacherId || teacherIdOf(r.user)]
      );
  return NextResponse.json({ requests: rows.map(mapRow) });
}
