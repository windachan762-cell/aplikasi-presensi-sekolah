"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { estimateAccess, type EffectiveAccess, type Profile } from "./types";
import { fetchWithTimeout, refreshSessionOnce } from "./api";

/**
 * Ambil profil user yang masuk dari /api/auth/me (sesi cookie httpOnly:
 * access singkat + refresh panjang di tabel sessions — user cukup login
 * 1 kali per perangkat, peran mengikuti akun).
 * Server juga mengembalikan `access`: akses efektif yang TERDETEKSI
 * OTOMATIS dari data akun (admin dari role; mengajar dari tautan data
 * guru). Penjagaan halaman memakai access itu, bukan role mentah.
 * `configured` false bila server menjawab database belum dikonfigurasi.
 *
 * Permintaan diberi batas waktu: bila server/koneksi tertahan, status
 * `error` terisi (bukan memuat selamanya) dan layout menampilkan pesan
 * + tombol coba lagi yang memanggil `retry`.
 */
export function useProfile(opts?: { requireAdmin?: boolean; requireTeach?: boolean }) {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [access, setAccess] = useState<EffectiveAccess | null>(null);
  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(true);
  const [error, setError] = useState("");
  const [nonce, setNonce] = useState(0);
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const retry = useCallback(() => {
    setLoading(true);
    setError("");
    setNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        let res = await fetchWithTimeout("/api/auth/me", { credentials: "same-origin" });
        if (res.status === 401) {
          // Refresh lewat jalur TUNGGAL bersama (single-flight) yang
          // sama dengan apiFetch — tidak ada jalur refresh kedua.
          const outcome = await refreshSessionOnce();
          if (outcome.ok) {
            res = await fetchWithTimeout("/api/auth/me", { credentials: "same-origin" });
          } else if (outcome.code === "session-replaced") {
            if (cancelled) return;
            // Pesan jelas di halaman login: akun masuk di perangkat lain.
            router.replace("/login?alasan=perangkat-lain");
            return;
          }
        }
        if (cancelled) return;
        if (res.status === 503) {
          setConfigured(false);
          setLoading(false);
          return;
        }
        if (!res.ok) {
          router.replace("/login");
          return;
        }
        const data = (await res.json()) as { profile: Profile; access?: EffectiveAccess };
        const p = data.profile;
        const acc = data.access ?? estimateAccess(p);
        const o = optsRef.current;
        if (o?.requireAdmin && !acc.isAdmin) {
          router.replace(acc.canTeach ? "/guru" : "/login");
          return;
        }
        if (o?.requireTeach && !acc.canTeach) {
          router.replace(acc.isAdmin ? "/admin" : "/login");
          return;
        }
        setProfile(p);
        setAccess(acc);
        setLoading(false);
      } catch {
        if (cancelled) return;
        // Gagal jaringan / melewati batas waktu: tampilkan error +
        // tombol coba lagi, JANGAN tertahan memuat selamanya.
        setError("Tidak dapat terhubung ke server. Periksa koneksi internet Anda, lalu coba lagi.");
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce]);

  return { profile, access, loading, configured, error, retry };
}
