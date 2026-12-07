import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, requireUser, err } from "@/lib/api-server";
import { newId, query, run } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function mapRow(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    teacher_id: String(r.teacher_id),
    jenjang: String(r.jenjang),
    subject: String(r.subject),
    is_active: Number(r.is_active) === 1,
  };
}

/**
 * Daftar mapel ajar. Admin (akses efektif): semua (atau per ?teacher_id=).
 * Akun yang bisa mengajar: hanya mapel data guru tautannya.
 * ?scope=mine: selalu mapel milik pemanggil sendiri (data guru tautannya),
 * tanpa memandang isAdmin — dipakai form presensi agar akun rangkap
 * Admin+Guru tidak tercemar mapel guru lain.
 */
export async function GET(req: NextRequest) {
  const r = await requireUser();
  if ("res" in r) return r.res;
  const teacherId = req.nextUrl.searchParams.get("teacher_id");
  const scope = req.nextUrl.searchParams.get("scope");
  let rows: Record<string, unknown>[];
  if (scope === "mine") {
    if (!r.access.canTeach || !r.access.teacherId)
      return err("Akun ini tidak tertaut ke data guru.", 403);
    rows = await query(
      "SELECT * FROM teaching_assignments WHERE teacher_id = ? ORDER BY subject",
      [r.access.teacherId as string]
    );
  } else if (r.access.isAdmin) {
    rows = teacherId
      ? await query("SELECT * FROM teaching_assignments WHERE teacher_id = ? ORDER BY subject", [teacherId])
      : await query("SELECT * FROM teaching_assignments ORDER BY subject");
  } else if (r.access.canTeach) {
    rows = await query(
      "SELECT * FROM teaching_assignments WHERE teacher_id = ? ORDER BY subject",
      [r.access.teacherId as string]
    );
  } else {
    return err("Akun ini tidak tertaut ke data guru.", 403);
  }
  return NextResponse.json({ assignments: rows.map(mapRow) });
}

export async function POST(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const teacher_id = String(b.teacher_id || "");
  const jenjang = String(b.jenjang || "SMP");
  const subject = String(b.subject || "").trim();
  if (!teacher_id || !subject) return err("Guru dan mata pelajaran wajib diisi.");
  if (!["SMP", "SMA"].includes(jenjang)) return err("Jenjang tidak valid.");
  // Duplikat persis (guru + jenjang + mapel, tidak peka huruf) ditolak
  // di server juga — sebelumnya hanya ditahan validasi klien, sehingga
  // jalur API langsung bisa membuat dua baris mapel yang sama dan
  // memecah tampilan rekap guru itu.
  const dup = await query(
    "SELECT id FROM teaching_assignments WHERE teacher_id = ? AND jenjang = ? AND LOWER(subject) = LOWER(?) AND is_active = 1",
    [teacher_id, jenjang, subject]
  );
  if (dup.length)
    return err(`Mapel ${subject} untuk jenjang ${jenjang} sudah ada pada guru ini.`, 409);
  const id = newId();
  await run(
    "INSERT INTO teaching_assignments (id, teacher_id, jenjang, subject) VALUES (?,?,?,?)",
    [id, teacher_id, jenjang, subject]
  );
  return NextResponse.json({ ok: true, id });
}

export async function DELETE(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  const { id } = (await req.json().catch(() => ({}))) as { id?: string };
  if (!id) return err("ID wajib ada.");
  await run("DELETE FROM teaching_assignments WHERE id = ?", [id]);
  return NextResponse.json({ ok: true });
}
