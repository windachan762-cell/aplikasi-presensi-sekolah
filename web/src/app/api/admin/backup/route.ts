import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-server";
import { backupFilename, buildBackup, recordBackupTime } from "@/lib/data-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Unduh backup database sebagai SATU berkas JSON (khusus admin).
 * Berisi hash sandi & rahasia TOTP akun — berkas ini rahasia.
 * Setelah berkas berhasil dibuat, waktu unduh dicatat di pengaturan
 * (last_backup_at) untuk ditampilkan di kartu Info Database.
 */
export async function GET() {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  const backup = await buildBackup();
  await recordBackupTime(backup.exported_at);
  const filename = backupFilename();
  return new NextResponse(JSON.stringify(backup, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
