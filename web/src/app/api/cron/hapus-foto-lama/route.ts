import { NextRequest, NextResponse } from "next/server";
import { query, run } from "@/lib/db";
import { deletePhoto } from "@/lib/blob";
import { purgeOldLoginHistory } from "@/lib/login-history-server";
import { hariIniWIB } from "@/lib/selesai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Cron harian (vercel.json): hapus FOTO bukti absensi yang tanggal
 * mengajarnya sudah lewat 60 hari, agar jatah Vercel Blob gratis
 * (1 GB) awet. DATA ABSENSI TIDAK dihapus — hanya berkas fotonya;
 * photo_url dikosongkan (NULL) dan halaman menampilkan penanda
 * "Foto sudah dihapus (lewat 60 hari)". Rekap honor bulan lama
 * tetap utuh karena hitungan honor tidak memakai foto.
 *
 * Tugas kedua: menghapus baris login_history berumur > 60 hari
 * (retensi Riwayat Login) — lihat purgeOldLoginHistory.
 *
 * Dilindungi CRON_SECRET: Vercel Cron mengirim header
 * `Authorization: Bearer <CRON_SECRET>` secara otomatis.
 */
const BATAS_HARI = 60;

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json(
      { error: "CRON_SECRET belum diatur di server." },
      { status: 503 }
    );
  }
  if (req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Tidak berhak." }, { status: 401 });
  }

  // Batas dihitung dari TANGGAL ABSENSI (kolom date, kalender WIB),
  // bukan tanggal unggah: "hari ini" wajib hari WIB — memotong dari
  // tanggal UTC server akan menggeser batas sehari pada 00.00–06.59
  // WIB. Pola yang sama dengan batas foto di /api/admin/riwayat.
  const [cy, cm, cd] = hariIniWIB().split("-").map(Number);
  const cutoff = new Date(Date.UTC(cy, cm - 1, cd) - BATAS_HARI * 86400_000)
    .toISOString()
    .slice(0, 10);

  const rows = await query(
    "SELECT id, photo_url FROM attendance WHERE date < ? AND photo_url IS NOT NULL AND photo_url <> ''",
    [cutoff]
  );

  let deleted = 0;
  let failed = 0;
  for (const r of rows) {
    const ok = await deletePhoto(String(r.photo_url));
    if (ok) {
      await run("UPDATE attendance SET photo_url = NULL WHERE id = ?", [String(r.id)]);
      deleted++;
    } else {
      failed++;
    }
  }

  // Tugas kedua cron yang sama: bersihkan riwayat login berumur
  // > 60 hari (retensi fitur Riwayat Login di Beranda admin), agar
  // pembersihan tetap berjalan walau halaman admin tidak dibuka.
  let loginPurged = 0;
  try {
    loginPurged = await purgeOldLoginHistory();
  } catch {
    loginPurged = -1; // gagal bersih-bersih tidak menggagalkan tugas foto
  }

  console.log(
    `[cron hapus-foto-lama] batas tanggal < ${cutoff} (${BATAS_HARI} hari): ${deleted} foto dihapus, ${failed} gagal, ${rows.length} kandidat; riwayat login lama terhapus: ${loginPurged}.`
  );
  return NextResponse.json({
    ok: true,
    cutoff,
    candidates: rows.length,
    deleted,
    failed,
    loginHistoryPurged: loginPurged,
  });
}
