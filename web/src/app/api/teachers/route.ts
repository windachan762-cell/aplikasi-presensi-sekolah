import { NextResponse } from "next/server";
import { requireTeach } from "@/lib/api-server";
import { query } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Direktori guru untuk formulir PRESENSI PIKET: daftar guru LAIN
 * (baris data guru aktif, tidak termasuk diri sendiri) beserta mapel
 * ajar masing-masing — supaya pengganti memilih guru yang diganti
 * lalu mapelnya mengikuti mapel milik guru tersebut.
 * Hanya untuk akun yang bisa mengajar (requireTeach).
 */
export async function GET() {
  const r = await requireTeach();
  if ("res" in r) return r.res;
  const myId = r.access.teacherId as string;
  const [teachers, asg] = await Promise.all([
    query(
      `SELECT id, full_name FROM users
       WHERE teacher_id = id AND is_active = 1 AND id <> ?
       ORDER BY full_name`,
      [myId]
    ),
    query(
      `SELECT id, teacher_id, jenjang, subject FROM teaching_assignments
       WHERE is_active = 1 ORDER BY jenjang, subject`
    ),
  ]);
  const byTeacher = new Map<string, { id: string; jenjang: string; subject: string }[]>();
  asg.forEach((a) => {
    const key = String(a.teacher_id);
    const arr = byTeacher.get(key) || [];
    arr.push({ id: String(a.id), jenjang: String(a.jenjang), subject: String(a.subject) });
    byTeacher.set(key, arr);
  });
  return NextResponse.json({
    teachers: teachers.map((t) => ({
      id: String(t.id),
      full_name: String(t.full_name),
      assignments: byTeacher.get(String(t.id)) || [],
    })),
  });
}
