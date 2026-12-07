import { NextRequest, NextResponse } from "next/server";
import { err, requireAdmin } from "@/lib/api-server";
import {
  applyRestore,
  buildBackup,
  safetyFilename,
  validateBackup,
  verifyAdminPassword,
} from "@/lib/data-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * RESTORE database dari berkas backup (khusus admin).
 * Server TIDAK percaya klien: peran admin diperiksa, kata sandi admin
 * diverifikasi ulang (bcrypt), dan seluruh berkas divalidasi ulang
 * dari nol. SEBELUM data ditimpa, keadaan saat ini dibackup dan
 * dikembalikan dalam respons sebagai berkas pengaman. Penimpaan
 * berjalan dalam SATU transaksi tulis — gagal di tengah berarti
 * database tidak berubah sama sekali. Semua sesi dicabut oleh
 * restore, termasuk sesi admin yang menjalankan.
 */
export async function POST(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;

  const body = (await req.json().catch(() => null)) as {
    password?: unknown;
    backup?: unknown;
  } | null;
  if (!body) return err("Isi permintaan tidak terbaca.", 400);

  const password = typeof body.password === "string" ? body.password : "";
  if (!password) return err("Kata sandi wajib diisi untuk restore.", 400);
  if (!(await verifyAdminPassword(r.user.id, password)))
    return err("Kata sandi salah. Restore dibatalkan.", 403);

  const validation = await validateBackup(body.backup);
  if (!validation.ok) return err(validation.error, validation.status);

  // Backup pengaman keadaan TEPAT sebelum ditimpa.
  const safety = await buildBackup();

  let counts: Record<string, number>;
  try {
    counts = await applyRestore(validation.backup);
  } catch {
    return err(
      "Restore gagal di tengah proses dan DIBATALKAN sepenuhnya — database tidak berubah sama sekali. Berkas backup mungkin rusak; coba berkas lain.",
      500
    );
  }

  return NextResponse.json({
    ok: true,
    restored: counts,
    sourceExportedAt: validation.backup.exported_at,
    safetyBackup: safety,
    safetyFilename: safetyFilename(),
  });
}
