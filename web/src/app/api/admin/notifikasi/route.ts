import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, err } from "@/lib/api-server";
import {
  JENIS_MASTER,
  JENIS_NOTIFIKASI,
  ambilMetaFirebase,
  hapusFirebaseConfig,
  jenisSah,
  kirimPush,
  petaAktifNotifikasi,
  setAktifNotifikasi,
  simpanFirebaseConfig,
  tokenUntukUser,
} from "@/lib/notifikasi-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Pengelolaan NOTIFIKASI PUSH — KHUSUS ADMIN (requireAdmin).
 *
 * - Koneksi Firebase: Service Account JSON disimpan server di
 *   tabel firebase_config (BUKAN settings — /api/settings terbuka
 *   untuk semua pengguna masuk). GET hanya mengembalikan metadata
 *   tersamar (project_id + client_email); private_key tidak pernah
 *   keluar dari server.
 * - Saklar: satu saklar induk ('__master') + satu per jenis.
 *   Baris yang belum disimpan berarti AKTIF.
 * - Kirim Uji: mengirim ke perangkat admin yang menekan tombol,
 *   mengabaikan saklar (memang untuk menguji), tetapi tetap butuh
 *   koneksi Firebase dan token perangkat admin itu sendiri.
 */
async function muatPayload() {
  const [firebase, peta] = await Promise.all([
    ambilMetaFirebase(),
    petaAktifNotifikasi(),
  ]);
  return {
    firebase,
    master: peta[JENIS_MASTER] !== false,
    jenis: JENIS_NOTIFIKASI.map((j) => ({
      key: j.key,
      label: j.label,
      deskripsi: j.deskripsi,
      penerima: j.penerima,
      aktif: peta[j.key] !== false,
    })),
  };
}

export async function GET() {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  return NextResponse.json(await muatPayload());
}

export async function POST(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const aksi = String(b.aksi || "");

  if (aksi === "simpan-firebase") {
    const json = typeof b.json === "string" ? b.json : "";
    if (!json.trim()) return err("Tempel isi berkas Service Account (.json) terlebih dahulu.");
    const hasil = await simpanFirebaseConfig(json);
    if (!hasil.ok) return err(hasil.error, 422);
    return NextResponse.json({
      ...(await muatPayload()),
      message: `Koneksi Firebase tersimpan (proyek ${hasil.meta.project_id}).`,
    });
  }

  if (aksi === "hapus-firebase") {
    await hapusFirebaseConfig();
    return NextResponse.json({
      ...(await muatPayload()),
      message: "Koneksi Firebase dihapus. Notifikasi tidak akan terkirim sampai kunci baru disimpan.",
    });
  }

  if (aksi === "toggle") {
    const jenis = String(b.jenis || "");
    if (jenis !== JENIS_MASTER && !jenisSah(jenis)) {
      return err("Jenis notifikasi tidak dikenal.");
    }
    if (typeof b.nilai !== "boolean") {
      return err("Nilai saklar harus true atau false.");
    }
    await setAktifNotifikasi(jenis, b.nilai);
    return NextResponse.json(await muatPayload());
  }

  if (aksi === "uji") {
    const meta = await ambilMetaFirebase();
    if (!meta) {
      return err("Koneksi Firebase belum diatur — simpan Service Account JSON terlebih dahulu.", 422);
    }
    const tokenSaya = await tokenUntukUser(r.user.id);
    if (tokenSaya.length === 0) {
      return err(
        "Belum ada perangkat terdaftar untuk akun Anda — buka aplikasi lewat APK yang sudah mendukung notifikasi.",
        422
      );
    }
    const hasil = await kirimPush({
      keUserIds: [r.user.id],
      jenis: "__uji",
      judul: "Notifikasi uji — Presensi",
      isi: "Ini notifikasi uji dari menu Notifikasi admin. Bila pesan ini muncul di HP Anda, koneksi Firebase bekerja.",
      url: "/admin/notifikasi",
      abaikanToggle: true,
    });
    if (hasil.dilewati === "galat" || (hasil.terkirim === 0 && hasil.gagal > 0)) {
      return err(
        "Notifikasi uji gagal terkirim — periksa kembali Service Account Firebase (proyek & kunci) lalu coba lagi.",
        502
      );
    }
    return NextResponse.json({
      ...(await muatPayload()),
      message: `Notifikasi uji terkirim ke ${hasil.terkirim} perangkat Anda. Periksa panel notifikasi HP.`,
    });
  }

  return err("Aksi notifikasi tidak dikenal.");
}
