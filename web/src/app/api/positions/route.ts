import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, err } from "@/lib/api-server";
import { newId, query, queryOne, run } from "@/lib/db";
import { ensurePositionsTable, positionUsedBy } from "@/lib/positions-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const cleanName = (s: string) => s.trim().replace(/\s+/g, " ");

function mapRow(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    name: String(r.name),
    usedBy: Number(r.used_by ?? 0),
  };
}

/**
 * Katalog jabatan (data induk) — KHUSUS ADMIN. Meniru /api/subjects
 * tanpa jenjang.
 * GET: semua jabatan katalog + usedBy (jumlah guru pemakai).
 * POST: tambah jabatan {name} — duplikat (tidak peka huruf) ditolak 409.
 * DELETE: hapus {id} — jabatan yang masih dipakai guru ditolak 409.
 */
export async function GET() {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  await ensurePositionsTable();
  const rows = await query(
    `SELECT p.id, p.name,
       (SELECT COUNT(*) FROM teacher_positions tp
         WHERE LOWER(tp.position) = LOWER(p.name)) AS used_by
     FROM positions p
     ORDER BY p.name`
  );
  return NextResponse.json({ positions: rows.map(mapRow) });
}

export async function POST(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  await ensurePositionsTable();
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const name = cleanName(String(b.name || ""));
  if (!name) return err("Nama jabatan wajib diisi.");
  const dup = await query(
    "SELECT id FROM positions WHERE LOWER(name) = LOWER(?)",
    [name]
  );
  if (dup.length)
    return err(`Jabatan ${name} sudah ada di katalog.`, 409);
  const id = newId();
  await run("INSERT INTO positions (id, name) VALUES (?,?)", [id, name]);
  return NextResponse.json({ ok: true, id });
}

export async function DELETE(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  await ensurePositionsTable();
  const { id } = (await req.json().catch(() => ({}))) as { id?: string };
  if (!id) return err("ID wajib ada.");
  const position = await queryOne("SELECT * FROM positions WHERE id = ?", [id]);
  if (!position) return err("Jabatan tidak ditemukan di katalog.", 404);
  const usedBy = await positionUsedBy(String(position.name));
  if (usedBy > 0)
    return err(
      `Jabatan ${String(position.name)} masih dipakai ${usedBy} guru, tidak bisa dihapus dari katalog.`,
      409
    );
  await run("DELETE FROM positions WHERE id = ?", [id]);
  return NextResponse.json({ ok: true });
}
