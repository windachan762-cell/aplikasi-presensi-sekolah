import { NextRequest, NextResponse } from "next/server";
import { err, requireAdmin } from "@/lib/api-server";
import { labelRentang, ymdValid } from "@/lib/periode";
import {
  createHoliday,
  deleteHoliday,
  listHolidays,
  statusLibur,
} from "@/lib/holidays-server";
import { hariIniWIB } from "@/lib/selesai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Kelola periode LIBUR (fitur 2026-12-07). Hanya admin.
 *  GET    → daftar libur + status masing-masing terhadap hari ini
 *           (WIB): berlangsung | akan_datang | selesai.
 *  POST   → tambah {tanggal_mulai, tanggal_selesai, keterangan};
 *           keterangan WAJIB; selesai tidak boleh sebelum mulai.
 *  DELETE → {id}; 404 bila tidak ada.
 * Selama hari ini berada dalam rentang libur mana pun, POST presensi
 * baru ditolak server (lihat api/attendance) — jadwalkan jauh hari,
 * libur aktif sendiri saat tanggalnya tiba.
 */
export async function GET() {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  const hariIni = hariIniWIB();
  const daftar = await listHolidays();
  return NextResponse.json({
    libur: daftar.map((h) => ({ ...h, status: statusLibur(h, hariIni) })),
  });
}

export async function POST(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const mulai = String(body.tanggal_mulai || "").trim();
  const selesai = String(body.tanggal_selesai || "").trim();
  const keterangan = String(body.keterangan || "").trim();
  if (!ymdValid(mulai) || !ymdValid(selesai)) {
    return err("Tanggal mulai & selesai libur harus berformat yyyy-mm-dd.");
  }
  if (selesai < mulai) {
    return err("Tanggal selesai tidak boleh sebelum tanggal mulai.");
  }
  if (!keterangan) {
    return err("Keterangan libur wajib diisi.");
  }
  if (keterangan.length > 500) {
    return err("Keterangan libur maksimal 500 karakter.");
  }
  const h = await createHoliday({
    tanggal_mulai: mulai,
    tanggal_selesai: selesai,
    keterangan,
    dibuat_oleh: r.user.id,
  });
  return NextResponse.json({
    libur: { ...h, status: statusLibur(h, hariIniWIB()) },
    message: `Libur ${labelRentang(mulai, selesai)} disimpan.`,
  });
}

export async function DELETE(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const id = String(body.id || "");
  if (!id) return err("ID libur wajib dikirim.");
  const terhapus = await deleteHoliday(id);
  if (!terhapus) return err("Periode libur tidak ditemukan.", 404);
  return NextResponse.json({ message: "Periode libur dihapus." });
}
