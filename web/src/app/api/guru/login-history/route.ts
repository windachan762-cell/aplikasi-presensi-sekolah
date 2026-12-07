import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api-server";
import { currentSessionId } from "@/lib/auth-server";
import {
  listLoginHistoryForUser,
  purgeOldLoginHistory,
} from "@/lib/login-history-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Riwayat login MILIK SENDIRI — endpoint personal bersama untuk
 * kartu "Riwayat Login Saya" di bagian paling bawah Beranda Guru
 * DAN Beranda Admin (admin memakai endpoint ini juga untuk kartu
 * personalnya). Cukup login sebagai pengguna apa pun;
 * daftar SELALU disaring user_id pemanggil di server — parameter
 * apa pun dari klien tidak dibaca, jadi tidak ada jalan meminta
 * riwayat milik orang lain dari endpoint ini. Pembersihan malas
 * 60 hari. Baris sesi pemanggil ditandai
 * current.
 */
export async function GET() {
  const r = await requireUser();
  if ("res" in r) return r.res;

  await purgeOldLoginHistory();
  // Maksimal 5 entri terbaru saja (keputusan user 2026-12-07:
  // riwayat login di Beranda cukup 5, tidak perlu daftar panjang).
  const { rows, total } = await listLoginHistoryForUser(r.user.id, 5);
  const mySid = await currentSessionId();

  return NextResponse.json({
    total,
    entries: rows.map((row) => ({
      id: row.id,
      user_id: row.user_id,
      name: row.name,
      email: row.email,
      ip: row.ip,
      device_label: row.device_label,
      device_name: row.device_name,
      device_type: row.device_type,
      browser: row.browser,
      os: row.os,
      via_app: row.via_app,
      created_at: row.created_at,
      current: !!mySid && row.session_id === mySid,
    })),
  });
}
