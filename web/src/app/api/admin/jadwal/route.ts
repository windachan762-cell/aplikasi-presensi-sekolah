import { NextRequest, NextResponse } from "next/server";
import { err, requireAdmin } from "@/lib/api-server";
import { createJadwal } from "@/lib/jadwal-server";
import { kirimPush } from "@/lib/notifikasi-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Daftarkan PDF jadwal yang baru diunggah klien langsung ke Vercel
 * Blob (lihat /api/admin/jadwal/upload). Hanya admin. Isi berkas
 * tidak lewat sini — yang dicatat hanya metadatanya; blob_path
 * wajib berada di prefix 'jadwal/' dan berakhiran .pdf agar route
 * ini tidak bisa dipakai mendaftarkan berkas sembarang.
 */
export async function POST(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const judul = String(body.judul || "").trim();
  const blobPath = String(body.blob_path || "").trim();
  const namaFile = String(body.nama_file || "").trim();
  const ukuranRaw = Number(body.ukuran);
  if (!judul) return err("Judul jadwal wajib diisi.");
  if (judul.length > 200) return err("Judul jadwal maksimal 200 karakter.");
  if (!blobPath.startsWith("jadwal/") || !blobPath.toLowerCase().endsWith(".pdf")) {
    return err("Berkas jadwal tidak valid — unggah ulang lewat formulir di halaman ini.");
  }
  const jadwal = await createJadwal({
    judul,
    blob_path: blobPath,
    nama_file: namaFile ? namaFile.slice(0, 255) : null,
    ukuran: Number.isFinite(ukuranRaw) && ukuranRaw >= 0 ? Math.floor(ukuranRaw) : null,
    dibuat_oleh: r.user.id,
  });
  /* Notifikasi push ke semua guru: jadwal baru tersedia.
   * kirimPush tidak pernah melempar — kegagalannya tidak boleh
   * menggagalkan pendaftaran jadwal. */
  try {
    await kirimPush({
      kePeran: "guru",
      jenis: "jadwal_baru",
      judul: "Jadwal pelajaran baru",
      isi: `Admin mengunggah jadwal baru: “${judul}”. Ketuk untuk melihat.`,
      url: "/guru/jadwal",
    });
  } catch (e) {
    console.error("[notifikasi] pemicu jadwal_baru gagal:", e);
  }
  return NextResponse.json({ jadwal, message: "Jadwal pelajaran tersimpan." });
}
