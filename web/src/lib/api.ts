"use client";

/**
 * Klien API untuk halaman-halaman browser. Semua data lewat route
 * handler server (/api/...) yang membaca Turso — browser tidak pernah
 * memegang kunci database. Bila access token kedaluwarsa (401), dicoba
 * refresh sesi 1 kali secara otomatis (perangkat terpercaya).
 *
 * Setiap permintaan diberi BATAS WAKTU (timeout) agar halaman tidak
 * pernah tertahan memuat selamanya: permintaan yang melewati batas
 * dibatalkan dan dilempar sebagai error, lalu halaman menampilkan
 * pesan gagal + tombol coba lagi.
 */
export const API_TIMEOUT_MS = 15000;

export interface RefreshOutcome {
  ok: boolean;
  /** 'session-replaced' bila sesi dicabut karena login di perangkat lain. */
  code?: string;
  error?: string;
}

let refreshing: Promise<RefreshOutcome> | null = null;

/**
 * Refresh sesi TUNGGAL bersama (single-flight): semua pemanggil yang
 * bersamaan berbagi SATU promise refresh yang sama, sehingga token
 * refresh tidak pernah dirotasi dua kali secara paralel dari klien
 * yang sama (penyebab klasik logout palsu). Dipakai apiFetch DAN
 * useProfile agar tidak ada jalur refresh kedua di luar ini.
 */
export function refreshSessionOnce(): Promise<RefreshOutcome> {
  if (!refreshing) {
    refreshing = fetchWithTimeout("/api/auth/refresh", {
      method: "POST",
      credentials: "same-origin",
    })
      .then(async (r) => {
        if (r.ok) return { ok: true } as RefreshOutcome;
        const body = (await r.json().catch(() => ({}))) as { code?: string; error?: string };
        return { ok: false, code: body.code, error: body.error } as RefreshOutcome;
      })
      .catch(() => ({ ok: false }) as RefreshOutcome)
      .finally(() => {
        refreshing = null;
      });
  }
  return refreshing;
}

/** fetch dengan timeout; menggabungkan signal pemanggil bila ada. */
export async function fetchWithTimeout(
  input: string,
  init: RequestInit = {},
  timeoutMs: number = API_TIMEOUT_MS
): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const outer = init.signal;
  if (outer) {
    if (outer.aborted) ctrl.abort();
    else outer.addEventListener("abort", () => ctrl.abort(), { once: true });
  }
  try {
    return await fetch(input, { ...init, signal: ctrl.signal });
  } catch (e) {
    if (ctrl.signal.aborted && !(outer && outer.aborted)) {
      throw new Error("Permintaan ke server melewati batas waktu. Periksa koneksi internet Anda, lalu coba lagi.");
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  let res = await fetchWithTimeout(input, { ...init, credentials: "same-origin" });
  if (res.status === 401 && !input.startsWith("/api/auth/")) {
    const outcome = await refreshSessionOnce();
    if (outcome.ok) {
      res = await fetchWithTimeout(input, { ...init, credentials: "same-origin" });
    }
  }
  return res;
}

export async function apiJson<T>(input: string, init: RequestInit = {}): Promise<T> {
  const res = await apiFetch(input, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init.headers || {}) },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || `Gagal memuat (${res.status})`);
  }
  return (await res.json()) as T;
}

export const apiGet = <T,>(url: string) => apiJson<T>(url);
export const apiSend = <T,>(url: string, method: string, body: unknown) =>
  apiJson<T>(url, { method, body: JSON.stringify(body) });
