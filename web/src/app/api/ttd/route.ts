import { NextRequest, NextResponse } from "next/server";
import { requireUser, err } from "@/lib/api-server";
import { ambilTtdUser, hapusTtdUser, simpanTtdUser } from "@/lib/ttd-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * TTD DIGITAL milik akun yang sedang masuk — SEMUA operasi dibatasi
 * ke akun pemanggil (id dari sesi; id apa pun dari klien tidak dibaca
 * sama sekali), jadi tidak ada jalan membaca/mengubah TTD orang lain.
 *
 * GET    → status { hasTtd, updatedAt } untuk kartu Pengaturan.
 * POST   → simpan TTD baru. TTD HANYA bisa dibuat dengan menggambar
 *          di papan gambar aplikasi: badan permintaan wajib JSON
 *          { image: "data:image/png;base64,..." } hasil canvas.
 *          Tidak ada jalur unggah berkas. Validasi: awalan data URL
 *          PNG, magic-byte PNG, ukuran ≤ 500 KB, dimensi wajar.
 * DELETE → hapus TTD (kolom dikosongkan + berkas dibuang).
 */
const MAX_BYTES = 500 * 1024; // 500 KB
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PREFIX = "data:image/png;base64,";

function dimensiPng(data: Buffer): { w: number; h: number } | null {
  if (data.length < 24 || !data.subarray(0, 8).equals(PNG_SIG)) return null;
  return { w: data.readUInt32BE(16), h: data.readUInt32BE(20) };
}

export async function GET() {
  const r = await requireUser();
  if ("res" in r) return r.res;
  const ttd = await ambilTtdUser(r.user.id);
  return NextResponse.json({
    hasTtd: Boolean(ttd),
    updatedAt: ttd?.updatedAt ?? null,
  });
}

export async function POST(req: NextRequest) {
  const r = await requireUser();
  if ("res" in r) return r.res;
  const body = (await req.json().catch(() => null)) as {
    image?: unknown;
  } | null;
  const image = body?.image;
  if (typeof image !== "string" || !image.startsWith(PREFIX)) {
    return err(
      "TTD hanya bisa dibuat dengan menggambar di papan gambar aplikasi — kiriman harus berupa gambar hasil papan gambar itu."
    );
  }
  const data = Buffer.from(image.slice(PREFIX.length), "base64");
  if (data.length === 0) return err("Gambar TTD kosong — gambar dulu tanda tangan Anda.");
  if (data.length > MAX_BYTES)
    return err("Ukuran gambar TTD maksimal 500 KB. Gambar ulang dengan goresan yang lebih sederhana.");
  const dim = dimensiPng(data);
  if (!dim) return err("Isi gambar tidak sah — bukan PNG hasil papan gambar.");
  if (
    dim.w < 8 ||
    dim.h < 8 ||
    dim.w > 4096 ||
    dim.h > 4096 ||
    dim.w * dim.h > 16_777_216
  ) {
    return err("Dimensi gambar TTD tidak wajar.");
  }
  const updatedAt = await simpanTtdUser(r.user.id, data);
  return NextResponse.json({ ok: true, updatedAt });
}

export async function DELETE() {
  const r = await requireUser();
  if ("res" in r) return r.res;
  await hapusTtdUser(r.user.id);
  return NextResponse.json({ ok: true });
}
