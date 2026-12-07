/** @type {import('next').NextConfig} */
const nextConfig = {
  // exceljs memakai dependensi node; pastikan tidak dibundel ke client.
  // pdfkit WAJIB eksternal: ia membaca berkas metrik font standar
  // (data/*.afm) lewat path relatif ke paketnya — dibundel webpack
  // path itu rusak dan pembuatan PDF gagal ENOENT Helvetica.afm.
  experimental: { serverComponentsExternalPackages: ["exceljs", "@libsql/client", "pdfkit"] },
  async headers() {
    return [
      {
        // Dokumen HTML TIDAK boleh disajikan dari cache peramban/
        // WebView: aset /_next/static ber-hash namanya (aman immutable)
        // dan /api mengatur headernya sendiri, tetapi HTML basi pernah
        // menampilkan UI versi lama lintas deploy di WebView APK
        // (kasus 6 Des 2026 — halaman lama tampil padahal server sudah
        // versi baru). no-store memaksa dokumen selalu diambil segar;
        // aset statis ber-hash tidak terpengaruh aturan ini.
        source: "/((?!_next/static|_next/image|favicon.ico|api/|icons/|logo-sekolah.png).*)",
        headers: [
          { key: "Cache-Control", value: "private, no-cache, no-store, must-revalidate" },
          { key: "Pragma", value: "no-cache" },
          { key: "Expires", value: "0" },
        ],
      },
      {
        // Aset statis public/ (ikon PWA & logo bawaan) BUKAN dokumen
        // HTML: ikut kena no-store sebelumnya sehingga diunduh ulang
        // penuh di setiap kunjungan (temuan ukur 2026-12-07). Beri
        // cache sepekan + SWR; berkasnya hanya berubah lewat deploy.
        source: "/icons/:path*",
        headers: [
          { key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" },
        ],
      },
      {
        source: "/logo-sekolah.png",
        headers: [
          { key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" },
        ],
      },
    ];
  },
  async redirects() {
    return [
      // Menu lama "Ganti Sandi & 2FA" menjadi "Pengaturan" — rute lama
      // tetap hidup sebagai pengalihan HTTP agar tidak ada tautan mati.
      { source: "/guru/ganti-sandi", destination: "/guru/pengaturan", permanent: false },
    ];
  },
};
export default nextConfig;
