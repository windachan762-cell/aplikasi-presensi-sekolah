import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-server";
import { getDataStats } from "@/lib/data-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Statistik isi database untuk kartu Info Database (khusus admin). */
export async function GET() {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  const stats = await getDataStats();
  return NextResponse.json({ stats });
}
