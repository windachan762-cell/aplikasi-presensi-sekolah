import { NextRequest, NextResponse } from "next/server";
import { err, requireAdmin } from "@/lib/api-server";
import { deleteJadwal } from "@/lib/jadwal-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Hapus satu jadwal pelajaran (berkas blob + barisnya). Hanya admin.
 * 404 bila id tidak ditemukan.
 */
export async function DELETE(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  const ok = await deleteJadwal(params.id);
  if (!ok) return err("Jadwal tidak ditemukan.", 404);
  return NextResponse.json({ ok: true, message: "Jadwal pelajaran dihapus." });
}
