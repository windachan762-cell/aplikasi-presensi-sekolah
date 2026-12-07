"use client";
import { createContext, useCallback, useContext, useRef, useState } from "react";

/**
 * Sistem notifikasi popup (toast) bersama untuk seluruh aplikasi.
 *
 * Dipasang sekali di root layout (ToastProvider) agar tersedia di semua
 * halaman admin, guru, dan halaman auth (login/lupa sandi). Halaman
 * memakai hook useToast():
 *
 *   const toast = useToast();
 *   toast.success("Data guru berhasil disimpan");
 *   toast.error("Gagal menyimpan …");
 *   toast.info("…");
 *
 * Perilaku: toast muncul di atas-tengah layar (di bawah topbar, tidak
 * menutupi bilah navigasi bawah di HP), menumpuk rapi maks 3, bisa
 * ditutup manual dengan tombol ×, dan HILANG SENDIRI setelah ±3,5
 * detik dengan animasi masuk/keluar halus (prefers-reduced-motion
 * dihormati lewat CSS).
 */

export type ToastType = "success" | "error" | "info";

interface ToastItem {
  id: number;
  type: ToastType;
  message: string;
  leaving?: boolean;
}

export interface ToastApi {
  toast: (type: ToastType, message: string) => void;
  success: (message: string) => void;
  error: (message: string) => void;
  info: (message: string) => void;
}

const ToastCtx = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const ctx = useContext(ToastCtx);
  if (!ctx) throw new Error("useToast dipakai di luar ToastProvider");
  return ctx;
}

/** Berapa lama toast tampil sebelum mulai hilang sendiri. */
export const TOAST_DURATION_MS = 3500;
/** Durasi animasi keluar — harus sejalan dengan keyframes di CSS. */
const TOAST_EXIT_MS = 260;
const MAX_TOASTS = 3;

/* Ikon garis SVG gaya Stitch (stroke 1.8, currentColor) — bukan emoji. */
function ToastIcon({ type }: { type: ToastType }) {
  return (
    <svg
      width={17}
      height={17}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {type === "success" && (
        <>
          <circle cx="12" cy="12" r="8.6" />
          <path d="m8.4 12.4 2.4 2.4 4.8-5.2" />
        </>
      )}
      {type === "error" && (
        <>
          <circle cx="12" cy="12" r="8.6" />
          <path d="m9.2 9.2 5.6 5.6M14.8 9.2l-5.6 5.6" />
        </>
      )}
      {type === "info" && (
        <>
          <circle cx="12" cy="12" r="8.6" />
          <path d="M12 11v5" />
          <path d="M12 7.8h.01" />
        </>
      )}
    </svg>
  );
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const idRef = useRef(0);
  const timersRef = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const clearTimer = useCallback((id: number) => {
    const t = timersRef.current.get(id);
    if (t) {
      clearTimeout(t);
      timersRef.current.delete(id);
    }
  }, []);

  /** Mulai animasi keluar, lalu buang dari daftar setelah animasi selesai. */
  const dismiss = useCallback(
    (id: number) => {
      clearTimer(id);
      setItems((prev) => prev.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
      setTimeout(() => {
        setItems((prev) => prev.filter((t) => t.id !== id));
      }, TOAST_EXIT_MS);
    },
    [clearTimer]
  );

  const push = useCallback(
    (type: ToastType, message: string) => {
      const id = ++idRef.current;
      setItems((prev) => {
        const next = [...prev, { id, type, message }];
        // Maks 3 toast menumpuk: yang paling lama dibuang lebih dulu.
        while (next.length > MAX_TOASTS) {
          const removed = next.shift();
          if (removed) clearTimer(removed.id);
        }
        return next;
      });
      timersRef.current.set(id, setTimeout(() => dismiss(id), TOAST_DURATION_MS));
    },
    [dismiss, clearTimer]
  );

  const api: ToastApi = {
    toast: push,
    success: (m) => push("success", m),
    error: (m) => push("error", m),
    info: (m) => push("info", m),
  };

  return (
    <ToastCtx.Provider value={api}>
      {children}
      <div className="toast-wrap" aria-live="polite" aria-atomic="false">
        {items.map((t) => (
          <div
            key={t.id}
            className={`toast ${t.type}${t.leaving ? " leaving" : ""}`}
            role="status"
          >
            <span className="toast-ic">
              <ToastIcon type={t.type} />
            </span>
            <span className="toast-msg">{t.message}</span>
            <button
              type="button"
              className="toast-x"
              aria-label="Tutup notifikasi"
              onClick={() => dismiss(t.id)}
            >
              <svg
                width={15}
                height={15}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2.2}
                strokeLinecap="round"
                aria-hidden="true"
                focusable="false"
              >
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
