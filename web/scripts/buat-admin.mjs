#!/usr/bin/env node
/**
 * Buat akun ADMIN PERTAMA untuk Absensi & Gaji Guru.
 *
 * Interaktif: tanya email, nama, kata sandi — lalu tulis ke database
 * Turso (atau file lokal bila TURSO_DATABASE_URL belum diisi, untuk uji).
 *
 * Pakai:
 *   cp .env.example .env.local   # isi TURSO_DATABASE_URL & TURSO_AUTH_TOKEN
 *   npm run buat-admin
 *
 * Skrip membaca .env.local / .env bila ada (tanpa dependensi dotenv).
 * Jalankan turso/schema.sql + turso/seed.sql dulu.
 */
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { existsSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createClient } from "@libsql/client";
import bcrypt from "bcryptjs";

for (const f of [".env.local", ".env"]) {
  if (!existsSync(f)) continue;
  for (const line of readFileSync(f, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^"|"$/g, "");
  }
}

const url = process.env.TURSO_DATABASE_URL || "file:local-dev.db";
const db = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN || undefined });

// Jawaban bisa dari terminal interaktif, dari stdin berpipe (satu baris
// per jawaban), atau dari variabel lingkungan BUAT_ADMIN_EMAIL / _NAMA /
// _SANDI / _MENGAJAR (untuk otomasi).
let email, nama, sandi, peranJawaban;
if (process.env.BUAT_ADMIN_EMAIL) {
  email = process.env.BUAT_ADMIN_EMAIL.trim().toLowerCase();
  nama = (process.env.BUAT_ADMIN_NAMA || "").trim();
  sandi = (process.env.BUAT_ADMIN_SANDI || "").trim();
  peranJawaban = (process.env.BUAT_ADMIN_MENGAJAR || "").trim().toLowerCase();
} else if (!stdin.isTTY) {
  const raw = await new Promise((resolve) => {
    let data = "";
    stdin.setEncoding("utf8");
    stdin.on("data", (c) => (data += c));
    stdin.on("end", () => resolve(data));
  });
  const lines = raw.split(/\r?\n/);
  email = (lines[0] || "").trim().toLowerCase();
  nama = (lines[1] || "").trim();
  sandi = (lines[2] || "").trim();
  peranJawaban = (lines[3] || "").trim().toLowerCase();
} else {
  const rl = createInterface({ input: stdin, output: stdout });
  email = (await rl.question("Email admin: ")).trim().toLowerCase();
  nama = (await rl.question("Nama admin: ")).trim();
  sandi = (await rl.question("Kata sandi admin (min. 8 karakter): ")).trim();
  peranJawaban = (await rl.question("Admin juga mengajar? (y/N): ")).trim().toLowerCase();
  rl.close();
}

if (!email || !nama || sandi.length < 8) {
  console.error("Email, nama wajib diisi dan kata sandi minimal 8 karakter.");
  process.exit(1);
}
// Peran tersimpan selalu 'admin'. Bila admin juga mengajar, akunnya
// DITAUTKAN ke data gurunya sendiri (teacher_id = id baris ini) — akses
// mengajar terdeteksi otomatis dari tautan itu, bukan dari peran khusus.
const role = "admin";
const mengajar = peranJawaban === "y";
const hash = await bcrypt.hash(sandi, 10);

const existing = await db.execute({
  sql: "SELECT id FROM users WHERE email = ?",
  args: [email],
});
if (existing.rows.length > 0) {
  const exId = existing.rows[0].id;
  await db.execute({
    sql: "UPDATE users SET full_name = ?, password_hash = ?, role = ?, teacher_id = ?, is_active = 1 WHERE email = ?",
    args: [nama, hash, role, mengajar ? exId : null, email],
  });
  console.log(
    `Akun admin ${email} sudah ada — nama, sandi & peran diperbarui (admin${mengajar ? " + tertaut data guru sendiri" : ""}).`
  );
} else {
  const id = randomUUID();
  await db.execute({
    sql: `INSERT INTO users (id, email, password_hash, full_name, role, teacher_id)
          VALUES (?,?,?,?,?,?)`,
    args: [id, email, hash, nama, role, mengajar ? id : null],
  });
  console.log(
    `Akun admin dibuat: ${email} (admin${mengajar ? " + tertaut data guru sendiri — otomatis bisa absen mengajar" : ""}). Silakan masuk lewat halaman /login.`
  );
}
console.log("Catatan: aktifkan 2FA setelah masuk lewat menu Ganti Sandi & 2FA / Akun & Keamanan.");
