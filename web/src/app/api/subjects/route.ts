import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, err } from "@/lib/api-server";
import { newId, query, queryOne, run } from "@/lib/db";
import { ensureSubjectsTable, subjectUsedBy } from "@/lib/subjects-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const cleanName = (s: string) => s.trim().replace(/\s+/g, " ");

function mapRow(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    jenjang: String(r.jenjang),
    name: String(r.name),
    usedBy: Number(r.used_by ?? 0),
  };
}

/**
 * Katalog mapel (data induk) — KHUSUS ADMIN.
 * GET: semua mapel katalog + usedBy (jumlah guru pemakai).
 * POST: tambah mapel {jenjang, name} — duplikat per jenjang (tidak
 * peka huruf) ditolak 409.
 * DELETE: hapus {id} — mapel yang masih dipakai guru ditolak 409.
 */
export async function GET() {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  await ensureSubjectsTable();
  const rows = await query(
    `SELECT s.id, s.jenjang, s.name,
       (SELECT COUNT(*) FROM teaching_assignments a
         WHERE a.jenjang = s.jenjang AND LOWER(a.subject) = LOWER(s.name)
           AND a.is_active = 1) AS used_by
     FROM subjects s
     ORDER BY CASE s.jenjang WHEN 'SMP' THEN 0 ELSE 1 END, s.name`
  );
  return NextResponse.json({ subjects: rows.map(mapRow) });
}

export async function POST(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  await ensureSubjectsTable();
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const jenjang = String(b.jenjang || "");
  const name = cleanName(String(b.name || ""));
  if (!["SMP", "SMA"].includes(jenjang)) return err("Jenjang tidak valid.");
  if (!name) return err("Nama mapel wajib diisi.");
  const dup = await query(
    "SELECT id FROM subjects WHERE jenjang = ? AND LOWER(name) = LOWER(?)",
    [jenjang, name]
  );
  if (dup.length)
    return err(`Mapel ${name} untuk jenjang ${jenjang} sudah ada di katalog.`, 409);
  const id = newId();
  await run("INSERT INTO subjects (id, jenjang, name) VALUES (?,?,?)", [id, jenjang, name]);
  return NextResponse.json({ ok: true, id });
}

export async function DELETE(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  await ensureSubjectsTable();
  const { id } = (await req.json().catch(() => ({}))) as { id?: string };
  if (!id) return err("ID wajib ada.");
  const subject = await queryOne("SELECT * FROM subjects WHERE id = ?", [id]);
  if (!subject) return err("Mapel tidak ditemukan di katalog.", 404);
  const usedBy = await subjectUsedBy(String(subject.jenjang), String(subject.name));
  if (usedBy > 0)
    return err(
      `Mapel ${String(subject.name)} masih dipakai ${usedBy} guru, tidak bisa dihapus dari katalog.`,
      409
    );
  await run("DELETE FROM subjects WHERE id = ?", [id]);
  return NextResponse.json({ ok: true });
}
