import { createClient, type Client } from "@libsql/client";

// Fallback supaya `next build` tetap lolos TANPA env asli: bila
// TURSO_DATABASE_URL belum diisi, dipakai basis data file lokal
// (berguna juga untuk dev lokal). Route API menjawab 503 "belum
// dikonfigurasi" hanya bila URL masih placeholder bawaan contoh.
export const TURSO_URL =
  process.env.TURSO_DATABASE_URL || "file:local-dev.db";

export const isDbConfigured =
  Boolean(process.env.TURSO_DATABASE_URL) &&
  !String(process.env.TURSO_DATABASE_URL).includes("placeholder");

let client: Client | null = null;

export function db(): Client {
  if (!client) {
    client = createClient({
      url: TURSO_URL,
      authToken: process.env.TURSO_AUTH_TOKEN || undefined,
    });
  }
  return client;
}

export const newId = () =>
  globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);

/** Baris hasil query sebagai objek polos. */
export async function query(
  sql: string,
  args: (string | number | null)[] = []
): Promise<Record<string, unknown>[]> {
  const rs = await db().execute({ sql, args });
  return rs.rows as unknown as Record<string, unknown>[];
}

export async function queryOne(
  sql: string,
  args: (string | number | null)[] = []
): Promise<Record<string, unknown> | null> {
  const rows = await query(sql, args);
  return rows[0] || null;
}

export async function run(
  sql: string,
  args: (string | number | null)[] = []
): Promise<void> {
  await db().execute({ sql, args });
}
