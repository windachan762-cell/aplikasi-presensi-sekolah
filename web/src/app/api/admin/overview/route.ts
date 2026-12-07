import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-server";
import { queryOne } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Angka ringkasan dashboard admin. */
export async function GET() {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  const [pending, teachers, pwPending] = await Promise.all([
    queryOne("SELECT COUNT(*) AS c FROM attendance WHERE status = 'menunggu'"),
    // "Guru aktif" = baris data guru (teacher_id menunjuk barisnya sendiri).
    queryOne("SELECT COUNT(*) AS c FROM users WHERE is_active = 1 AND teacher_id = id"),
    queryOne("SELECT COUNT(*) AS c FROM password_change_requests WHERE status = 'pending'"),
  ]);
  return NextResponse.json({
    pendingAttendance: Number(pending?.c) || 0,
    activeTeachers: Number(teachers?.c) || 0,
    pendingPasswordRequests: Number(pwPending?.c) || 0,
  });
}
