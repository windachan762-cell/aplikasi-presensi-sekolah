import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ToastProvider } from "@/components/Toast";

export const metadata: Metadata = {
  title: "Presensi & Gaji Guru — YPP Iqomatur Risalah",
  description:
    "Presensi kehadiran guru dengan foto bukti, verifikasi admin, dan honor per JP dengan rekap persis format daftar hadir yayasan.",
  manifest: "/manifest.webmanifest",
  icons: {
    // Favicon mengikuti logo aktif (/api/logo) agar ikut berubah saat
    // admin mengganti logo; ikon PWA statis dibuat dari logo resmi.
    icon: "/api/logo",
    apple: "/icons/apple-touch-icon.png",
  },
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Presensi Guru" },
};

export const viewport: Viewport = {
  themeColor: "#0d6e5c",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@600;700;800&family=Instrument+Sans:wght@400;500;600;700&family=Spline+Sans+Mono:wght@500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
