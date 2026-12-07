import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api-server";
import { liburAktifHariIni } from "@/lib/holidays-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Libur yang SEDANG BERLANGSUNG hari ini (WIB) untuk semua pengguna
 * login — satu-satunya data libur yang terekspos ke guru. Dipakai
 * pengumuman di Beranda Guru & form presensi. `aktif: null` berarti
 * tidak ada libur hari ini (semua normal).
 */
export async function GET() {
  const r = await requireUser();
  if ("res" in r) return r.res;
  const aktif = await liburAktifHariIni();
  return NextResponse.json({ aktif });
}
