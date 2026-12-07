import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { requireAdmin, err, selfTargetError } from "@/lib/api-server";
import {
  checkPassword,
  ensureSessionColumns,
  hashPassword,
  rowToProfile,
} from "@/lib/auth-server";
import { ACCESS_COOKIE, verifyToken } from "@/lib/auth-token";
import { newId, query, queryOne, run } from "@/lib/db";
import { ensureOwner } from "@/lib/owner-server";
import { ensurePositionsTable } from "@/lib/positions-server";
import { accessLabel, isAdminRole, type Role } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Peran yang disimpan kini hanya 'admin' | 'guru'.
 * Nilai warisan 'admin_guru' (dari UI lama / skrip lama) diterima lalu
 * DINORMALKAN menjadi 'admin' — akses mengajarnya tidak lagi ditentukan
 * peran, melainkan terdeteksi otomatis dari tautan data guru
 * (teacher_id). Lihat getEffectiveAccess di lib/auth-server.ts.
 */
function normalizeRole(v: unknown): Role {
  return v === "guru" ? "guru" : "admin";
}

/** Validasi format email yang wajar (dipakai konsisten di POST & PATCH). */
function isValidEmail(v: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
}

/**
 * Resolusi tautan data guru dari masukan formulir:
 * - "self"           → baris akun ini sendiri adalah data gurunya.
 * - id baris lain    → tautkan ke data guru baris itu (harus ada).
 * - null/""/tak diisi → fallback: akun 'guru' menaut ke barisnya sendiri,
 *                       akun 'admin' tidak tertaut.
 * Mengembalikan { teacherId } atau { error }.
 */
async function resolveTeacherLink(
  raw: unknown,
  selfId: string,
  role: Role
): Promise<{ teacherId: string | null } | { error: string }> {
  if (raw === "self") return { teacherId: selfId };
  if (typeof raw === "string" && raw.trim() !== "") {
    const target = raw.trim();
    if (target === selfId) return { teacherId: selfId };
    const row = await queryOne("SELECT id FROM users WHERE id = ?", [target]);
    if (!row) return { error: "Data guru tujuan tautan tidak ditemukan." };
    return { teacherId: target };
  }
  if (raw === null || raw === "") {
    // Eksplisit "tidak tertaut" hanya dihormati bila formulir memang
    // mengirim field teacher_id; ketiadaan field ditangani pemanggil.
    return { teacherId: null };
  }
  return { teacherId: role === "guru" ? selfId : null };
}

/** Daftar semua pengguna/profil guru (admin). password_hash TIDAK pernah dikirim. */
export async function GET() {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  await ensureOwner();
  await ensurePositionsTable();
  const rows = await query(
    `SELECT u.id, u.email, u.full_name, u.role, u.teacher_id, u.position_allowance,
            u.totp_enabled, u.is_active, u.is_owner, u.created_at,
            (SELECT COUNT(*) FROM attendance a WHERE a.teacher_id = u.id) AS attendance_count
     FROM users u ORDER BY u.full_name`
  );
  const countById = new Map(rows.map((r) => [String(r.id), Number(r.attendance_count) || 0]));
  // Jabatan tiap guru (nama teks dari teacher_positions, urut nama) —
  // field tambahan `positions: string[]` per baris; field lama utuh.
  const posRows = await query(
    "SELECT teacher_id, position FROM teacher_positions ORDER BY position"
  );
  const positionsByTeacher = new Map<string, string[]>();
  for (const pr of posRows) {
    const tid = String(pr.teacher_id);
    const list = positionsByTeacher.get(tid) ?? [];
    list.push(String(pr.position));
    positionsByTeacher.set(tid, list);
  }
  const profiles = rows.map(rowToProfile);
  // Lencana akses efektif per akun — dihitung dari data yang sama:
  // admin dari role; mengajar dari teacher_id yang menunjuk baris yang ada.
  const ids = new Set(profiles.map((p) => p.id));
  const withAccess = profiles.map((p) => {
    const isAdmin = isAdminRole(p.role);
    const canTeach = !!p.teacher_id && ids.has(p.teacher_id);
    return {
      ...p,
      positions: positionsByTeacher.get(p.id) ?? [],
      // Jumlah riwayat presensi milik data guru ini — dipakai UI Data
      // Guru untuk menentukan pilihan hapus (permanen vs nonaktifkan).
      attendance_count: countById.get(p.id) ?? 0,
      access: {
        isAdmin,
        canTeach,
        teacherId: canTeach ? p.teacher_id : null,
        label: accessLabel(isAdmin, canTeach),
      },
    };
  });
  return NextResponse.json({ profiles: withAccess });
}

/**
 * HAPUS PERMANEN satu baris pengguna/data guru. Pengaman berlapis:
 * - target punya riwayat presensi → DITOLAK (409); jalan keluarnya
 *   nonaktifkan (riwayat & rekap tetap utuh).
 * - baris data guru masih menjadi tautan akun lain → DITOLAK (409)
 *   agar akses akun lain tidak berubah diam-diam.
 * - akun sendiri / data guru tertaut akun sendiri → DITOLAK (403).
 * Penghapusan membersihkan baris-baris turunan secara eksplisit
 * (mapel, sesi login, penyesuaian, pengajuan sandi) — tidak bergantung
 * pada perilaku FOREIGN KEY di koneksi.
 */
export async function DELETE(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const id = String(b.id || "");
  if (!id) return err("ID wajib ada.");
  const target = await queryOne("SELECT id, full_name FROM users WHERE id = ?", [id]);
  if (!target) return err("Guru tidak ditemukan.", 404);
  const selfErr = selfTargetError(
    { userId: r.user.id, teacherId: r.access.teacherId },
    id
  );
  if (selfErr) return err(selfErr, 403);
  // Akun pemilik tidak bisa dihapus admin lain (pemilik sendiri sudah
  // terhalang penjaga akun-sendiri di atas).
  const ownerId = await ensureOwner();
  if (ownerId && id === ownerId && r.user.id !== ownerId)
    return err("Anda tidak memiliki izin untuk tindakan ini.", 403);
  const cnt = await queryOne(
    "SELECT COUNT(*) AS c FROM attendance WHERE teacher_id = ?",
    [id]
  );
  const n = Number(cnt?.c) || 0;
  if (n > 0)
    return err(
      `${String(target.full_name)} memiliki ${n} riwayat presensi, jadi tidak bisa dihapus permanen — riwayat dan rekapnya harus tetap tersimpan. Nonaktifkan saja: akunnya tidak bisa masuk lagi, tetapi riwayatnya tetap terbaca.`,
      409
    );
  const linked = await query(
    "SELECT full_name FROM users WHERE teacher_id = ? AND id <> ?",
    [id, id]
  );
  if (linked.length)
    return err(
      `Data guru ini masih menjadi tautan bagi akun ${linked
        .map((x) => String(x.full_name))
        .join(", ")}. Lepaskan tautan akun itu dulu, atau nonaktifkan guru ini.`,
      409
    );
  // Lepas rujukan diri (teacher_id menunjuk barisnya sendiri) agar
  // penghapusan tidak terhalang kunci asing, lalu bersihkan turunan.
  await run("UPDATE users SET teacher_id = NULL WHERE id = ?", [id]);
  await run("DELETE FROM sessions WHERE user_id = ?", [id]);
  await run("DELETE FROM teaching_assignments WHERE teacher_id = ?", [id]);
  await ensurePositionsTable();
  await run("DELETE FROM teacher_positions WHERE teacher_id = ?", [id]);
  await run("DELETE FROM adjustments WHERE teacher_id = ?", [id]);
  await run("DELETE FROM password_change_requests WHERE teacher_id = ?", [id]);
  await run("DELETE FROM users WHERE id = ?", [id]);
  return NextResponse.json({ ok: true });
}

/** Tambah guru/pengguna baru. Sandi awal opsional (membuat akun login). */
export async function POST(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const full_name = String(b.full_name || "").trim();
  const role = normalizeRole(b.role);
  const email = b.email ? String(b.email).trim().toLowerCase() : null;
  if (!full_name) return err("Nama wajib diisi.");
  // Peran admin hanya boleh dibuat oleh pemilik sistem.
  if (isAdminRole(role)) {
    const ownerId = await ensureOwner();
    if (!ownerId || r.user.id !== ownerId)
      return err("Anda tidak memiliki izin untuk tindakan ini.", 403);
  }
  if (email && !isValidEmail(email))
    return err("Format email tidak sah.", 422);
  if (email) {
    const dup = await query("SELECT id FROM users WHERE email = ?", [email]);
    if (dup.length) return err("Email sudah dipakai akun lain.", 409);
  }
  const id = newId();
  const link =
    "teacher_id" in b
      ? await resolveTeacherLink(b.teacher_id, id, role)
      : { teacherId: role === "guru" ? id : null };
  if ("error" in link) return err(link.error, 422);
  const password_hash = b.password ? await hashPassword(String(b.password)) : null;
  await run(
    `INSERT INTO users (id, email, password_hash, full_name, role, teacher_id, position_allowance)
     VALUES (?,?,?,?,?,?,?)`,
    [id, email, password_hash, full_name, role, link.teacherId, Number(b.position_allowance) || 0]
  );
  return NextResponse.json({ ok: true, id });
}

/** Ubah profil (nama/email/peran/tautan guru/tunjangan/aktif + opsional sandi akun baru). */
export async function PATCH(req: NextRequest) {
  const r = await requireAdmin();
  if ("res" in r) return r.res;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const id = String(b.id || "");
  if (!id) return err("ID wajib ada.");
  const ownerId = await ensureOwner();
  const callerIsOwner = !!ownerId && r.user.id === ownerId;
  const current = await queryOne("SELECT * FROM users WHERE id = ?", [id]);
  if (!current) return err("Pengguna tidak ditemukan.", 404);
  const targetIsOwner = !!ownerId && id === ownerId;
  // Email yang TIDAK dikirim berarti "tidak berubah" (bukan dikosongkan);
  // email yang dikirim sebagai string kosong berarti dikosongkan.
  const email =
    "email" in b
      ? b.email
        ? String(b.email).trim().toLowerCase()
        : null
      : ((current.email as string) || null);
  if (email && !isValidEmail(email))
    return err("Format email tidak sah.", 422);
  if (email) {
    const dup = await query("SELECT id FROM users WHERE email = ? AND id <> ?", [email, id]);
    if (dup.length) return err("Email sudah dipakai akun lain.", 409);
  }
  const role = normalizeRole("role" in b ? b.role : current.role);
  let teacherId: string | null = (current.teacher_id as string) || null;
  if ("teacher_id" in b) {
    const link = await resolveTeacherLink(b.teacher_id, id, role);
    if ("error" in link) return err(link.error, 422);
    teacherId = link.teacherId;
  }
  const newName = String(b.full_name || current.full_name).trim();
  const newActive =
    b.is_active === undefined ? Number(current.is_active) : b.is_active ? 1 : 0;

  /* ---- Aturan kepemilikan (2026-12-06) ----
   * 1) Mengubah status admin sebuah akun (promosi ke admin ATAU
   *    demosi dari admin) hanya boleh dilakukan pemilik.
   * 2) Akun pemilik dilindungi dari admin lain: peran, tautan guru,
   *    status aktif, nama, email, dan sandi akunnya tidak bisa diubah
   *    admin lain sama sekali.
   * 3) Perubahan nama/email akun pemilik — termasuk oleh pemilik
   *    sendiri — wajib kata sandi akun pemilik saat ini (bcrypt).
   */
  const adminStatusChanged = isAdminRole(role) !== isAdminRole(current.role as Role);
  // Penjaga akun-sendiri lewat jalur peran/status: tidak ada admin —
  // termasuk pemilik — yang bisa mencabut peran admin atau
  // menonaktifkan akunnya SENDIRI dari sini (mengunci diri keluar).
  if (
    id === r.user.id &&
    ((isAdminRole(current.role as Role) && !isAdminRole(role)) ||
      (newActive === 0 && Number(current.is_active) === 1))
  )
    return err(
      "Anda tidak bisa mencabut peran admin atau menonaktifkan akun Anda sendiri.",
      403
    );
  if (adminStatusChanged && !callerIsOwner)
    return err("Anda tidak memiliki izin untuk tindakan ini.", 403);
  const nameChanged = newName !== String(current.full_name);
  const emailChanged = (email || null) !== ((current.email as string) || null);
  if (targetIsOwner && !callerIsOwner) {
    const protectedChanged =
      adminStatusChanged ||
      teacherId !== ((current.teacher_id as string) || null) ||
      newActive !== Number(current.is_active) ||
      nameChanged ||
      emailChanged ||
      !!b.password;
    if (protectedChanged)
      return err("Anda tidak memiliki izin untuk tindakan ini.", 403);
  }
  // Aturan seragam akun sendiri: perubahan email akun pemanggil sendiri
  // (admin mana pun, bukan hanya pemilik) wajib konfirmasi kata sandi
  // akun itu. Aturan pemilik lama (nama/email pemilik wajib sandi)
  // tetap berlaku di sampingnya. Keduanya dicek SEBELUM UPDATE, jadi
  // kegagalan tidak menyimpan perubahan apa pun.
  const isSelfTarget = id === r.user.id;
  const selfEmailChanged = isSelfTarget && emailChanged;
  const ownerConfirmRequired = targetIsOwner && (nameChanged || emailChanged);
  if (ownerConfirmRequired || selfEmailChanged) {
    const ownerPassword =
      typeof b.owner_password === "string"
        ? b.owner_password
        : typeof b.current_password === "string"
          ? b.current_password
          : "";
    if (!ownerPassword)
      return err(
        selfEmailChanged
          ? "Perubahan email wajib dikonfirmasi dengan kata sandi akun ini."
          : "Perubahan nama/email wajib dikonfirmasi dengan kata sandi akun ini.",
        422
      );
    if (!current.password_hash)
      return err(
        selfEmailChanged
          ? "Akun ini belum memiliki kata sandi, jadi perubahan email belum bisa dikonfirmasi."
          : "Akun ini belum memiliki kata sandi, jadi perubahan nama/email belum bisa dikonfirmasi.",
        422
      );
    const cocok = await checkPassword(ownerPassword, String(current.password_hash));
    if (!cocok)
      return err(
        selfEmailChanged
          ? "Kata sandi salah — perubahan email tidak disimpan."
          : "Kata sandi salah — perubahan nama/email tidak disimpan.",
        403
      );
  }

  await run(
    `UPDATE users SET full_name = ?, email = ?, role = ?, teacher_id = ?,
       position_allowance = ?, is_active = ? WHERE id = ?`,
    [
      newName,
      email,
      role,
      teacherId,
      Number(b.position_allowance ?? current.position_allowance) || 0,
      newActive,
      id,
    ]
  );
  if (b.password) {
    await run("UPDATE users SET password_hash = ? WHERE id = ?", [
      await hashPassword(String(b.password)),
      id,
    ]);
  }
  // Email akun sendiri berubah (admin mana pun, bukan hanya pemilik):
  // cabut sesi LAIN akun itu (perangkat lain harus masuk ulang dengan
  // email baru); sesi saat ini tetap hidup — pola yang sama dengan
  // ganti sandi admin. Pemilik mengubah email akun LAIN tidak memicu
  // pencabutan ini (perilaku lama tidak berubah).
  if (emailChanged && id === r.user.id) {
    await ensureSessionColumns();
    let sid: string | null = null;
    const token = cookies().get(ACCESS_COOKIE)?.value;
    if (token) {
      const payload = await verifyToken(token).catch(() => null);
      if (payload && payload.purpose === "access" && payload.sid)
        sid = String(payload.sid);
    }
    if (sid) {
      await run(
        `UPDATE sessions SET revoked_at = datetime('now'), revoke_reason = 'email-change'
         WHERE user_id = ? AND id <> ? AND revoked_at IS NULL`,
        [id, sid]
      );
    } else {
      await run(
        `UPDATE sessions SET revoked_at = datetime('now'), revoke_reason = 'email-change'
         WHERE user_id = ? AND revoked_at IS NULL`,
        [id]
      );
    }
  }
  return NextResponse.json({ ok: true });
}
