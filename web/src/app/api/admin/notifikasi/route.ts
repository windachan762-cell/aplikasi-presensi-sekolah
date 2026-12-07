import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, err } from "@/lib/api-server";
import {
  JENIS_MASTER,
  JENIS_NOTIFIKASI,
  TOPIK_SEMUA_PERANGKAT,
  ambilMetaFirebase,
  daftarGuruUntukNotif,
  hapusFirebaseConfig,
  hitungPerangkatTerdaftar,
  jenisSah,
  kirimPush,
  petaAktifNotifikasi,
  setAktifNotifikasi,
  simpanFirebaseConfig,
  tokenUntukUser,
  tokenUntukUserIds,
  userIdsPenerimaKhusus,
  userIdsUntukTeacherRow,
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
 * - Kirim Khusus (aksi 'kirim-khusus'): pesan bebas admin ke Semua
 *   Perangkat (topik FCM 'semua-perangkat'), Semua Guru, Semua
 *   Pengguna, atau Satu Guru Tertentu. Tidak digerbang saklar per
 *   jenis; laporan hasil jujur (terkirim/gagal/tanpa perangkat).
 */
async function muatPayload() {
  const [firebase, peta, guru, perangkat] = await Promise.all([
    ambilMetaFirebase(),
    petaAktifNotifikasi(),
    daftarGuruUntukNotif(),
    hitungPerangkatTerdaftar(),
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
    // Untuk kartu Kirim Notifikasi Khusus: dropdown guru (beserta
    // jumlah perangkatnya) + ringkasan perangkat terdaftar saat ini.
    guru,
    perangkat,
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

  if (aksi === "kirim-khusus") {
    // Kirim Notifikasi Khusus: pesan bebas admin. TIDAK digerbang
    // saklar per jenis (ini tindakan manual admin — kirimPush dengan
    // jenis '__khusus' tidak punya baris saklar sendiri), tetapi
    // saklar induk yang mati tetap menahan semua pengiriman.
    const judul = typeof b.judul === "string" ? b.judul.trim() : "";
    const isi = typeof b.isi === "string" ? b.isi.trim() : "";
    if (!judul) return err("Judul notifikasi wajib diisi.");
    if (judul.length > 80)
      return err("Judul terlalu panjang — maksimal 80 karakter.");
    if (!isi) return err("Isi pesan wajib diisi.");
    if (isi.length > 300)
      return err("Isi pesan terlalu panjang — maksimal 300 karakter.");
    const penerima = String(b.penerima || "");
    if (!["perangkat", "guru", "semua", "satu"].includes(penerima)) {
      return err("Pilihan penerima tidak dikenal.");
    }

    const meta = await ambilMetaFirebase();
    if (!meta) {
      return err(
        "Koneksi Firebase belum diatur — simpan Service Account JSON terlebih dahulu.",
        422
      );
    }

    if (penerima === "perangkat") {
      // Semua Perangkat: SATU pesan ke topik FCM 'semua-perangkat'.
      // Firebase yang menyebarkan; tidak ada hitungan per perangkat.
      const hasil = await kirimPush({
        keTopik: TOPIK_SEMUA_PERANGKAT,
        jenis: "__khusus",
        judul,
        isi,
        url: "/",
      });
      if (hasil.dilewati === "nonaktif") {
        return err(
          "Saklar induk 'Semua Notifikasi' sedang dimatikan — pengiriman khusus ikut tertahan. Nyalakan saklar induk di kartu Jenis Notifikasi terlebih dahulu.",
          422
        );
      }
      if (hasil.dilewati === "galat" || hasil.terkirim === 0) {
        return err(
          "Notifikasi gagal terkirim — periksa kembali Service Account Firebase (proyek & kunci) lalu coba lagi.",
          502
        );
      }
      return NextResponse.json({
        ...(await muatPayload()),
        message:
          "Terkirim ke semua perangkat berlangganan — Firebase menyebarkannya ke HP yang memasang APK v1.8+ dan pernah membukanya (termasuk yang belum login). Pengiriman topik tidak dihitung per perangkat.",
        hasilKhusus: { mode: "topik", terkirim: 1, gagal: 0, perangkat: 0, tanpaPerangkat: 0 },
      });
    }

    // Jalur registri token: tentukan penerima + hitung sasarannya
    // SEBELUM mengirim, agar laporan jujur (termasuk penerima yang
    // tidak memiliki perangkat) dalam keadaan apa pun.
    let userIds: string[] = [];
    let labelPenerima = "";
    if (penerima === "guru") {
      userIds = await userIdsPenerimaKhusus("guru");
      labelPenerima = "semua guru";
    } else if (penerima === "semua") {
      userIds = await userIdsPenerimaKhusus("semua");
      labelPenerima = "semua pengguna";
    } else {
      const guruId = String(b.guruId || "");
      const daftar = await daftarGuruUntukNotif();
      const g = daftar.find((x) => x.id === guruId);
      if (!g) {
        return err("Guru yang dipilih tidak ditemukan atau sudah nonaktif.");
      }
      userIds = await userIdsUntukTeacherRow(guruId);
      labelPenerima = `guru ${g.nama}`;
    }

    const tokenSasaran = await tokenUntukUserIds(userIds);
    const pemilikPerangkat = new Set(tokenSasaran.map((t) => t.user_id)).size;
    const tanpaPerangkat = Math.max(0, userIds.length - pemilikPerangkat);

    const hasil = await kirimPush({
      keUserIds: userIds,
      jenis: "__khusus",
      judul,
      isi,
      url: "/",
    });
    if (hasil.dilewati === "nonaktif") {
      return err(
        "Saklar induk 'Semua Notifikasi' sedang dimatikan — pengiriman khusus ikut tertahan. Nyalakan saklar induk di kartu Jenis Notifikasi terlebih dahulu.",
        422
      );
    }
    if (hasil.dilewati === "galat") {
      return err(
        "Notifikasi gagal terkirim — periksa kembali Service Account Firebase (proyek & kunci) lalu coba lagi.",
        502
      );
    }
    const message =
      hasil.token === 0
        ? `Tidak ada perangkat terdaftar untuk ${labelPenerima} — 0 notifikasi terkirim. ${tanpaPerangkat} penerima belum memiliki perangkat terdaftar (perangkat terdaftar saat guru membuka APK v1.8 dan masuk).`
        : `Notifikasi terkirim ke ${hasil.terkirim} perangkat${hasil.gagal > 0 ? `, gagal ${hasil.gagal} perangkat` : ""}. ${tanpaPerangkat} penerima tidak memiliki perangkat terdaftar.`;
    return NextResponse.json({
      ...(await muatPayload()),
      message,
      hasilKhusus: {
        mode: penerima,
        terkirim: hasil.terkirim,
        gagal: hasil.gagal,
        perangkat: hasil.token,
        tanpaPerangkat,
      },
    });
  }

  return err("Aksi notifikasi tidak dikenal.");
}
