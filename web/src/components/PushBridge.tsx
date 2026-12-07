"use client";
import { useEffect, useRef } from "react";
import { apiSend } from "@/lib/api";

/**
 * JEMBATAN NOTIFIKASI PUSH antara APK Android dan aplikasi web.
 *
 * Kontrak dengan sisi natif APK (dibangun terpisah):
 * - APK menanam Firebase SDK, memperoleh token FCM perangkat, dan
 *   menyediakannya ke WebView lewat salah satu dari dua jalan:
 *   1. Objek `window.PresensiNative.getToken()` — boleh
 *      mengembalikan string token atau Promise<string>.
 *   2. CustomEvent 'presensi-token' di window dengan
 *      `detail` = string token (dipakai juga saat token DIPERBARUI
 *      oleh Firebase di tengah jalan).
 * Komponen ini mengambil token dari kedua jalan itu dan
 * mendaftarkannya ke server (POST /api/notifikasi/token) atas nama
 * pengguna yang sedang masuk. Di browser biasa (tanpa APK) komponen
 * ini tidak melakukan apa-apa — tidak ada UI sama sekali.
 */

declare global {
  interface Window {
    PresensiNative?: {
      getToken?: () => string | null | Promise<string | null>;
      [key: string]: unknown;
    };
  }
}

export default function PushBridge() {
  const terkirimRef = useRef<string>("");

  useEffect(() => {
    let batal = false;

    async function daftarkan(token: unknown) {
      if (typeof token !== "string") return;
      const bersih = token.trim();
      if (!bersih || batal || terkirimRef.current === bersih) return;
      terkirimRef.current = bersih;
      try {
        await apiSend("/api/notifikasi/token", "POST", { token: bersih });
      } catch {
        // Pendaftaran gagal (jaringan/sesi) tidak boleh mengganggu
        // aplikasi; token akan dicoba lagi pada muat berikutnya.
        terkirimRef.current = "";
      }
    }

    async function dariNative() {
      try {
        const get = window.PresensiNative?.getToken;
        if (typeof get === "function") {
          await daftarkan(await get.call(window.PresensiNative));
        }
      } catch {
        /* APK lama tanpa jembatan — abaikan. */
      }
    }

    const padaEvent = (e: Event) => {
      const detail = (e as CustomEvent<unknown>).detail;
      void daftarkan(detail);
    };

    void dariNative();
    window.addEventListener("presensi-token", padaEvent);
    return () => {
      batal = true;
      window.removeEventListener("presensi-token", padaEvent);
    };
  }, []);

  return null;
}
