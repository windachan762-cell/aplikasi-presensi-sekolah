import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, requireUser, err } from "@/lib/api-server";
import { newId, query, run } from "@/lib/db";
import { ensurePositionsTable } from "@/lib/positions-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function mapRow(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    teacher_id: String(r.teacher_id),
    position: String(r.position),
  };
}

/**
 * Daftar jabatan guru. Meniru /api/assignments tanpa jenjang.
 * Admin (akses efektif): semua (atau per ?teacher_id=).
 * Akun yang bisa mengajar: hanya jabatan data guru tautannya.
 */
export async function GET(req: NextRequest) {
  const r = await requireUser();
  if ("res" in r) return r.res;
  await ensurePositionsTable();
  const teacherId = req.nextUrl.searchParams.get("teacher_id");
  let rows: Record<string, unknown>[];
  if (r.access.isAdmin) {
    rows = teacherId
      ? await query("SELECT * FROM teacher_positions WHERE teacher_id = ? ORDER BY position", [teacherId])
      : await query("SELECT * FROM teacher_positions ORDER BY position");
  } else if (r.access.canTeach) {
    rows = await query(
      "SELECT * FROM teacher_positions WHERE teacher_id = ? ORDER BY position",
      [r.access.teacherId as string]
    );
  } else {
    return err("Akun ini tidak tertaut ke data guru.", 403);
  }
  return NextResponse.json({ teacherPositions: rows.map(mapRow) });
}

export async function POST(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  await ensurePositionsTable();
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const teacher_id = String(b.teacher_id || "");
  const position = String(b.position || "").trim().replace(/\s+/g, " ");
  if (!teacher_id || !position) return err("Guru dan jabatan wajib diisi.");
  // Duplikat persis per guru (tidak peka huruf) ditolak di server —
  // pola yang sama dengan penjaga duplikat di /api/assignments.
  const dup = await query(
    "SELECT id FROM teacher_positions WHERE teacher_id = ? AND LOWER(position) = LOWER(?)",
    [teacher_id, position]
  );
  if (dup.length)
    return err(`Jabatan ${position} sudah ada pada guru ini.`, 409);
  const id = newId();
  await run(
    "INSERT INTO teacher_positions (id, teacher_id, position) VALUES (?,?,?)",
    [id, teacher_id, position]
  );
  return NextResponse.json({ ok: true, id });
}

export async function DELETE(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  await ensurePositionsTable();
  const { id } = (await req.json().catch(() => ({}))) as { id?: string };
  if (!id) return err("ID wajib ada.");
  await run("DELETE FROM teacher_positions WHERE id = ?", [id]);
  return NextResponse.json({ ok: true });
}
