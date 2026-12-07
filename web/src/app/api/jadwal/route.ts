import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api-server";
import { listJadwal } from "@/lib/jadwal-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Daftar jadwal pelajaran untuk pengguna yang masuk (guru & admin).
 * Hanya metadata — blob_path tidak pernah keluar dari server; isi
 * berkas diambil lewat /api/jadwal/[id]/file.
 */
export async function GET() {
  const r = await requireUser();
  if ("res" in r) return r.res;
  const jadwal = await listJadwal();
  return NextResponse.json({ jadwal });
}
