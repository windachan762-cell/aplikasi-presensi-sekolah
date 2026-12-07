/**
 * Token bertanda tangan HS256 minimal (JWT) memakai WebCrypto —
 * aman dipakai di middleware (Edge) maupun route handler (Node).
 * Dipakai untuk: access token singkat (15 mnt) & token penampung
 * tantangan TOTP saat login (5 mnt). Refresh token TIDAK memakai ini;
 * refresh token adalah string acak yang hash-nya disimpan di tabel
 * sessions (bisa dicabut per perangkat).
 */
export const AUTH_SECRET =
  process.env.AUTH_SECRET || "placeholder-auth-secret-ganti-di-produksi";

export const ACCESS_COOKIE = "ag_access";
export const REFRESH_COOKIE = "ag_refresh";
export const ACCESS_TTL_SEC = 15 * 60;
export const REFRESH_TTL_DAYS = 30;
/**
 * Masa tenggang rotasi refresh token: setelah token dirotasi, token
 * lama masih diterima selama jendela ini (request paralel yang membawa
 * token lama tidak dianggap sesi mati). Lewat jendela ini token lama
 * ditolak.
 */
export const REFRESH_GRACE_SEC = 30;

const enc = new TextEncoder();

function b64url(data: ArrayBuffer | Uint8Array | string): string {
  const bytes =
    typeof data === "string" ? enc.encode(data) : new Uint8Array(data as ArrayBuffer);
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(s: string): Uint8Array {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function hmacKey(): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    enc.encode(AUTH_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

export interface TokenPayload {
  sub: string; // user id
  role?: string;
  adm?: boolean; // akses efektif saat token dibuat: boleh panel admin
  tch?: boolean; // akses efektif saat token dibuat: boleh absen mengajar
  sid?: string; // id baris sessions — agar pencabutan sesi berlaku seketika
  rmb?: boolean; // khusus totp-pending: pilihan "Ingat perangkat ini" dari langkah 1
  purpose: "access" | "totp-pending";
  exp: number; // detik epoch
  iat: number;
}

export async function signToken(
  payload: Omit<TokenPayload, "exp" | "iat">,
  ttlSec: number
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const full: TokenPayload = { ...payload, iat: now, exp: now + ttlSec };
  const head = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64url(JSON.stringify(full));
  const key = await hmacKey();
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(`${head}.${body}`));
  return `${head}.${body}.${b64url(sig)}`;
}

export async function verifyToken(token: string): Promise<TokenPayload | null> {
  try {
    const [head, body, sig] = token.split(".");
    if (!head || !body || !sig) return null;
    const key = await hmacKey();
    const ok = await crypto.subtle.verify(
      "HMAC",
      key,
      b64urlDecode(sig) as BufferSource,
      enc.encode(`${head}.${body}`)
    );
    if (!ok) return null;
    const payload = JSON.parse(new TextDecoder().decode(b64urlDecode(body))) as TokenPayload;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

/** SHA-256 hex — untuk menyimpan hash refresh token di tabel sessions. */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(text));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function randomToken(bytes = 32): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return b64url(arr);
}
