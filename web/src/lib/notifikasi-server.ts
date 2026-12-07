import { createSign } from "node:crypto";
import { query, queryOne, run } from "./db";
import { sekarangWibString } from "./cron-otomatis-server";

/**
 * NOTIFIKASI PUSH (FCM) — fitur 2026-12-07.
 *
 * Server mengirim notifikasi push ke APK Android guru/admin lewat
 * Firebase Cloud Messaging HTTP v1. Autentikasi dibuat MANUAL
 * (JWT RS256 dari Service Account → token OAuth Google) memakai
 * node:crypto bawaan — TANPA firebase-admin/google-auth-library,
 * agar aplikasi tetap ringan di Vercel free tier.
 *
 * KEAMANAN: Service Account JSON disimpan UTUH di tabel khusus
 * `firebase_config` — BUKAN di tabel `settings`. GET /api/settings
 * mengembalikan SEMUA baris settings ke setiap pengguna yang
 * masuk, jadi rahasia di sana akan bocor ke semua guru. Tabel ini
 * hanya dibaca server; satu-satunya jalur admin membacanya adalah
 * /api/admin/notifikasi yang hanya mengembalikan metadata tersamar
 * (project_id + client_email) — private_key TIDAK PERNAH keluar.
 *
 * Semua pengiriman bersifat "tembak & lupakan yang aman":
 * kirimPush() TIDAK PERNAH melempar error — kegagalan (Firebase
 * belum diatur, jaringan, token mati) hanya dicatat di log agar
 * alur pemicu (kirim presensi, verifikasi, unggah jadwal, cron)
 * tidak pernah ikut gagal atau melambat karenanya.
 */

/* ---------------- Jenis notifikasi ---------------- */

export const JENIS_MASTER = "__master";

export type JenisNotifikasi =
  | "presensi_menunggu"
  | "presensi_acc"
  | "presensi_tolak"
  | "jadwal_baru"
  | "pengingat_sesi";

export interface JenisNotifikasiMeta {
  key: JenisNotifikasi;
  label: string;
  deskripsi: string;
  /** Siapa yang menerima: admin, guru pemilik presensi, atau semua guru. */
  penerima: string;
}

export const JENIS_NOTIFIKASI: JenisNotifikasiMeta[] = [
  {
    key: "presensi_menunggu",
    label: "Presensi menunggu verifikasi",
    deskripsi: "Dikirim ke admin setiap ada guru mengirim presensi baru.",
    penerima: "Admin",
  },
  {
    key: "presensi_acc",
    label: "Presensi disetujui",
    deskripsi:
      "Dikirim ke guru saat presensinya di-ACC admin, lengkap dengan honor yang tercatat.",
    penerima: "Guru pemilik presensi",
  },
  {
    key: "presensi_tolak",
    label: "Presensi ditolak",
    deskripsi:
      "Dikirim ke guru saat presensinya ditolak admin, lengkap dengan alasan penolakannya.",
    penerima: "Guru pemilik presensi",
  },
  {
    key: "jadwal_baru",
    label: "Jadwal pelajaran baru",
    deskripsi: "Dikirim ke semua guru saat admin mengunggah PDF jadwal baru.",
    penerima: "Semua guru",
  },
  {
    key: "pengingat_sesi",
    label: "Pengingat sesi mengajar",
    deskripsi:
      "Dikirim ke guru beberapa menit sebelum sesi berakhir bila sesi belum diselesaikan.",
    penerima: "Guru pemilik sesi",
  },
];

const JENIS_SAH = new Set<string>(JENIS_NOTIFIKASI.map((j) => j.key));

export function jenisSah(jenis: string): jenis is JenisNotifikasi {
  return JENIS_SAH.has(jenis);
}

/**
 * Nama topik FCM untuk pilihan penerima "Semua Perangkat" pada
 * Kirim Notifikasi Khusus. Perangkat berlangganan topik ini di sisi
 * APK (v1.8+) saat aplikasi pertama dibuka — TANPA login — sehingga
 * pengiriman ke topik menjangkau juga HP yang belum masuk. Server
 * hanya mengirim SATU pesan ke topik; Firebase yang menyebarkannya.
 */
export const TOPIK_SEMUA_PERANGKAT = "semua-perangkat";

/* ---------------- Tabel ---------------- */

let tablesReady: Promise<void> | null = null;

export function ensureNotifikasiTables(): Promise<void> {
  if (!tablesReady) {
    tablesReady = (async () => {
      try {
        await run(
          `CREATE TABLE IF NOT EXISTS firebase_config (
             id INTEGER PRIMARY KEY CHECK (id = 1),
             service_account TEXT,
             project_id TEXT,
             client_email TEXT,
             updated_at TEXT
           )`
        );
        await run(
          `CREATE TABLE IF NOT EXISTS notif_settings (
             jenis TEXT PRIMARY KEY,
             aktif INTEGER NOT NULL
           )`
        );
        await run(
          `CREATE TABLE IF NOT EXISTS push_tokens (
             token TEXT PRIMARY KEY,
             user_id TEXT NOT NULL,
             peran TEXT,
             updated_at TEXT
           )`
        );
      } catch {
        // Sama seperti migrasi runtime lain: kegagalan di sini tidak
        // boleh mematikan jalur lain; pemakai tabel akan gagal
        // sendiri dengan error yang terlihat.
        tablesReady = null;
      }
    })();
  }
  return tablesReady;
}

/* ---------------- Saklar jenis notifikasi ---------------- */

/** Peta jenis → aktif. Baris yang belum ada berarti AKTIF (bawaan). */
export async function petaAktifNotifikasi(): Promise<Record<string, boolean>> {
  await ensureNotifikasiTables();
  const rows = await query("SELECT jenis, aktif FROM notif_settings");
  const peta: Record<string, boolean> = {};
  rows.forEach((r) => {
    peta[String(r.jenis)] = Number(r.aktif) !== 0;
  });
  return peta;
}

/**
 * Apakah jenis ini boleh dikirim: saklar induk ('__master') DAN
 * saklar jenisnya sendiri harus aktif. Baris yang belum pernah
 * disimpan dianggap AKTIF (semua jenis bawaan menyala).
 */
export async function notifAktif(jenis: string): Promise<boolean> {
  const peta = await petaAktifNotifikasi();
  if (peta[JENIS_MASTER] === false) return false;
  return peta[jenis] !== false;
}

export async function setAktifNotifikasi(jenis: string, aktif: boolean): Promise<void> {
  await ensureNotifikasiTables();
  await run(
    "INSERT INTO notif_settings (jenis, aktif) VALUES (?, ?) " +
      "ON CONFLICT(jenis) DO UPDATE SET aktif = excluded.aktif",
    [jenis, aktif ? 1 : 0]
  );
}

/* ---------------- Konfigurasi Firebase ---------------- */

export interface MetaFirebase {
  project_id: string;
  client_email: string;
  updated_at: string | null;
}

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
  [key: string]: unknown;
}

/**
 * Simpan Service Account JSON (teks utuh dari berkas yang diunduh
 * dari Firebase Console). Divalidasi: harus JSON sah dan memuat
 * project_id, client_email, dan private_key. Mengembalikan metadata
 * tersamar — private_key tidak pernah dikembalikan.
 */
export async function simpanFirebaseConfig(
  jsonText: string
): Promise<{ ok: true; meta: MetaFirebase } | { ok: false; error: string }> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: "Teks yang ditempel bukan JSON yang sah. Tempel seluruh isi berkas Service Account (.json) tanpa diubah." };
  }
  const sa = parsed as Record<string, unknown>;
  const projectId = typeof sa?.project_id === "string" ? sa.project_id.trim() : "";
  const clientEmail = typeof sa?.client_email === "string" ? sa.client_email.trim() : "";
  const privateKey = typeof sa?.private_key === "string" ? sa.private_key : "";
  if (!projectId || !clientEmail || !privateKey.includes("PRIVATE KEY")) {
    return {
      ok: false,
      error:
        "JSON tidak lengkap — wajib memuat project_id, client_email, dan private_key. Pastikan yang ditempel adalah berkas Service Account dari Firebase Console (Project settings → Service accounts → Generate new private key).",
    };
  }
  await ensureNotifikasiTables();
  const updatedAt = new Date().toISOString();
  await run(
    "INSERT INTO firebase_config (id, service_account, project_id, client_email, updated_at) " +
      "VALUES (1, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET service_account = excluded.service_account, " +
      "project_id = excluded.project_id, client_email = excluded.client_email, updated_at = excluded.updated_at",
    [JSON.stringify(sa), projectId, clientEmail, updatedAt]
  );
  // Token akses yang tersimpan di memori berasal dari kunci lama.
  cacheTokenAkses = null;
  return { ok: true, meta: { project_id: projectId, client_email: clientEmail, updated_at: updatedAt } };
}

/** Metadata tersamar untuk tampilan admin — TANPA isi kunci. */
export async function ambilMetaFirebase(): Promise<MetaFirebase | null> {
  await ensureNotifikasiTables();
  const row = await queryOne(
    "SELECT project_id, client_email, updated_at FROM firebase_config WHERE id = 1"
  );
  if (!row || !row.project_id) return null;
  return {
    project_id: String(row.project_id),
    client_email: row.client_email ? String(row.client_email) : "",
    updated_at: row.updated_at ? String(row.updated_at) : null,
  };
}

export async function hapusFirebaseConfig(): Promise<void> {
  await ensureNotifikasiTables();
  await run("DELETE FROM firebase_config WHERE id = 1");
  cacheTokenAkses = null;
}

/** Service Account utuh — HANYA untuk pemakaian server (pengiriman). */
async function ambilServiceAccount(): Promise<ServiceAccount | null> {
  await ensureNotifikasiTables();
  const row = await queryOne("SELECT service_account FROM firebase_config WHERE id = 1");
  if (!row?.service_account) return null;
  try {
    const sa = JSON.parse(String(row.service_account)) as ServiceAccount;
    if (!sa.project_id || !sa.client_email || !sa.private_key) return null;
    return sa;
  } catch {
    return null;
  }
}

/* ---------------- Token perangkat ---------------- */

/** Daftarkan/perbarui token FCM satu perangkat milik pengguna. */
export async function daftarToken(userId: string, peran: string, token: string): Promise<void> {
  await ensureNotifikasiTables();
  await run(
    "INSERT INTO push_tokens (token, user_id, peran, updated_at) VALUES (?, ?, ?, ?) " +
      "ON CONFLICT(token) DO UPDATE SET user_id = excluded.user_id, peran = excluded.peran, updated_at = excluded.updated_at",
    [token, userId, peran, sekarangWibString()]
  );
}

/** Hapus token (keluar akun / token dilaporkan mati oleh FCM). */
export async function hapusToken(token: string): Promise<void> {
  await ensureNotifikasiTables();
  await run("DELETE FROM push_tokens WHERE token = ?", [token]);
}

export interface BarisToken {
  token: string;
  user_id: string;
}

/** Semua token milik satu pengguna. */
export async function tokenUntukUser(userId: string): Promise<BarisToken[]> {
  await ensureNotifikasiTables();
  const rows = await query(
    "SELECT token, user_id FROM push_tokens WHERE user_id = ?",
    [userId]
  );
  return rows.map((r) => ({ token: String(r.token), user_id: String(r.user_id) }));
}

/**
 * Token berdasarkan PERAN penerima, diselesaikan lewat tabel users
 * (sumber kebenaran peran — kolom peran di push_tokens hanya catatan
 * konteks saat pendaftaran):
 * - 'admin': akun berperan admin/admin_guru yang aktif.
 * - 'guru': akun aktif yang tertaut ke data guru (teacher_id terisi).
 */
export async function tokenUntukPeran(peran: "admin" | "guru"): Promise<BarisToken[]> {
  await ensureNotifikasiTables();
  const syarat =
    peran === "admin"
      ? "(u.role = 'admin' OR u.role = 'admin_guru')"
      : "u.teacher_id IS NOT NULL";
  const rows = await query(
    `SELECT pt.token, pt.user_id FROM push_tokens pt
       JOIN users u ON u.id = pt.user_id
      WHERE ${syarat} AND u.is_active != 0`
  );
  return rows.map((r) => ({ token: String(r.token), user_id: String(r.user_id) }));
}

/**
 * Id akun-akun login yang mewakili satu baris data guru
 * (attendance.teacher_id): baris guru itu sendiri bila ia akun yang
 * bisa masuk (teacher_id menunjuk dirinya), dan/atau akun lain yang
 * tertaut ke baris guru tersebut.
 */
export async function userIdsUntukTeacherRow(teacherRowId: string): Promise<string[]> {
  const rows = await query(
    "SELECT id FROM users WHERE (id = ? OR teacher_id = ?) AND is_active != 0",
    [teacherRowId, teacherRowId]
  );
  return rows.map((r) => String(r.id));
}

/** Token untuk sekumpulan id pengguna (duplikat token disaring). */
export async function tokenUntukUserIds(userIds: string[]): Promise<BarisToken[]> {
  await ensureNotifikasiTables();
  const unik = [...new Set(userIds.filter(Boolean))];
  if (unik.length === 0) return [];
  const rows = await query(
    `SELECT token, user_id FROM push_tokens WHERE user_id IN (${unik.map(() => "?").join(",")})`,
    unik
  );
  const terlihat = new Set<string>();
  const hasil: BarisToken[] = [];
  for (const r of rows) {
    const token = String(r.token);
    if (terlihat.has(token)) continue;
    terlihat.add(token);
    hasil.push({ token, user_id: String(r.user_id) });
  }
  return hasil;
}

/** Semua token perangkat milik pengguna AKTIF (admin, guru, akun lain). */
export async function tokenSemuaPengguna(): Promise<BarisToken[]> {
  await ensureNotifikasiTables();
  const rows = await query(
    `SELECT pt.token, pt.user_id FROM push_tokens pt
       JOIN users u ON u.id = pt.user_id
      WHERE u.is_active != 0`
  );
  const terlihat = new Set<string>();
  const hasil: BarisToken[] = [];
  for (const r of rows) {
    const token = String(r.token);
    if (terlihat.has(token)) continue;
    terlihat.add(token);
    hasil.push({ token, user_id: String(r.user_id) });
  }
  return hasil;
}

/**
 * Id pengguna penerima untuk "Kirim Notifikasi Khusus":
 * - 'guru': akun aktif yang tertaut data guru (predikat yang sama
 *   dengan tokenUntukPeran('guru')).
 * - 'semua': semua akun aktif.
 * Dipakai sebagai sasaran kirim DAN menghitung berapa penerima yang
 * tidak memiliki perangkat terdaftar.
 */
export async function userIdsPenerimaKhusus(
  mode: "guru" | "semua"
): Promise<string[]> {
  const rows =
    mode === "guru"
      ? await query(
          "SELECT id FROM users WHERE teacher_id IS NOT NULL AND is_active != 0"
        )
      : await query("SELECT id FROM users WHERE is_active != 0");
  return rows.map((r) => String(r.id));
}

export interface GuruPilihanNotif {
  id: string;
  nama: string;
  /** Jumlah token perangkat terdaftar untuk guru ini. */
  perangkat: number;
}

/**
 * Daftar guru aktif (baris data guru) untuk dropdown "Satu Guru
 * Tertentu", lengkap dengan jumlah perangkat terdaftar masing-masing
 * — perangkat milik akun guru itu sendiri dan akun lain yang tertaut
 * kepadanya (pola yang sama dengan userIdsUntukTeacherRow).
 */
export async function daftarGuruUntukNotif(): Promise<GuruPilihanNotif[]> {
  await ensureNotifikasiTables();
  const rows = await query(
    `SELECT t.id AS id, t.full_name AS nama,
       (SELECT COUNT(*) FROM push_tokens pt
          JOIN users u ON u.id = pt.user_id
         WHERE (u.id = t.id OR u.teacher_id = t.id) AND u.is_active != 0) AS perangkat
      FROM users t
     WHERE t.teacher_id = t.id AND t.is_active = 1
     ORDER BY t.full_name`
  );
  return rows.map((r) => ({
    id: String(r.id),
    nama: String(r.nama),
    perangkat: Number(r.perangkat) || 0,
  }));
}

/** Ringkasan jumlah perangkat terdaftar untuk lembar konfirmasi. */
export async function hitungPerangkatTerdaftar(): Promise<{
  guru: number;
  semua: number;
}> {
  const [g, s] = await Promise.all([tokenUntukPeran("guru"), tokenSemuaPengguna()]);
  return { guru: g.length, semua: s.length };
}

/* ---------------- FCM HTTP v1 (autentikasi manual) ---------------- */

function base64url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

let cacheTokenAkses: { token: string; kedaluwarsaMs: number } | null = null;

/**
 * Token akses OAuth Google dari Service Account: JWT RS256
 * (iss/sub = client_email, aud = endpoint token Google, scope
 * firebase.messaging) ditukar di oauth2.googleapis.com/token.
 * Hasil disimpan di memori modul sampai hampir kedaluwarsa.
 */
async function ambilTokenAkses(sa: ServiceAccount): Promise<string> {
  const now = Date.now();
  if (cacheTokenAkses && cacheTokenAkses.kedaluwarsaMs - 60_000 > now) {
    return cacheTokenAkses.token;
  }
  const iat = Math.floor(now / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const klaim = base64url(
    JSON.stringify({
      iss: sa.client_email,
      sub: sa.client_email,
      aud: "https://oauth2.googleapis.com/token",
      iat,
      exp: iat + 3600,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
    })
  );
  const penanda = createSign("RSA-SHA256");
  penanda.update(`${header}.${klaim}`);
  penanda.end();
  const tandaTangan = base64url(
    penanda.sign(sa.private_key.replace(/\\n/g, "\n"))
  );
  const jwt = `${header}.${klaim}.${tandaTangan}`;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    // Batas waktu 8 detik: endpoint Google yang menggantung tidak
    // boleh menahan alur pemicu (kirim presensi/verifikasi/dll).
    // Abort dihitung sebagai kegagalan biasa oleh pemanggil.
    signal: AbortSignal.timeout(8000),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }).toString(),
  });
  if (!res.ok) {
    throw new Error(`Pertukaran token Google gagal (${res.status}).`);
  }
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) throw new Error("Google tidak mengembalikan access_token.");
  cacheTokenAkses = {
    token: data.access_token,
    kedaluwarsaMs: now + (Number(data.expires_in) || 3600) * 1000,
  };
  return data.access_token;
}

/** Apakah tubuh error FCM menyatakan token sudah tidak terdaftar? */
function tokenMati(data: unknown): boolean {
  const err = (data as { error?: { status?: string; details?: { errorCode?: string }[] } })?.error;
  if (!err) return false;
  if (err.status === "UNREGISTERED") return true;
  return (err.details || []).some((d) => d.errorCode === "UNREGISTERED");
}

/* ---------------- Pengiriman ---------------- */

export interface OpsiKirimPush {
  /** Penerima: daftar id pengguna eksplisit … */
  keUserIds?: string[];
  /** … atau berdasarkan peran ('admin' | 'guru'). Salah satu dipakai. */
  kePeran?: "admin" | "guru";
  /**
   * … atau ke TOPIK FCM (nama topik, mis. TOPIK_SEMUA_PERANGKAT):
   * satu pesan ke topik, Firebase yang menyebarkan ke perangkat
   * berlangganan. Bila diisi, keUserIds/kePeran diabaikan.
   */
  keTopik?: string;
  jenis: JenisNotifikasi | "__uji" | "__khusus";
  judul: string;
  isi: string;
  /** Rute dalam aplikasi yang dibuka saat notifikasi diketuk. */
  url?: string;
  /** Khusus tombol "Kirim Uji": abaikan saklar jenis & induk. */
  abaikanToggle?: boolean;
}

export interface HasilKirimPush {
  terkirim: number;
  gagal: number;
  /** Berapa token perangkat yang menjadi sasaran. */
  token: number;
  /** Alasan tidak terkirim sama sekali, bila ada. */
  dilewati: "nonaktif" | "belum-diatur" | "tanpa-token" | "galat" | null;
}

/**
 * Kirim push ke penerima. TIDAK PERNAH melempar: semua kegagalan
 * ditangkap, dicatat di log server, dan dilaporkan lewat hasil —
 * alur pemicu (presensi/verifikasi/jadwal/cron) tidak boleh ikut
 * gagal atau melambat karena notifikasi.
 */
export async function kirimPush(opsi: OpsiKirimPush): Promise<HasilKirimPush> {
  const kosong: HasilKirimPush = { terkirim: 0, gagal: 0, token: 0, dilewati: null };
  try {
    if (!opsi.abaikanToggle && !(await notifAktif(opsi.jenis))) {
      return { ...kosong, dilewati: "nonaktif" };
    }
    const sa = await ambilServiceAccount();
    if (!sa) return { ...kosong, dilewati: "belum-diatur" };

    const urlKirim = `https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`;

    if (opsi.keTopik) {
      // Satu pesan ke TOPIK FCM: Firebase menyebarkannya ke semua
      // perangkat yang berlangganan topik itu — termasuk HP yang
      // memasang APK tetapi belum masuk (berlangganan terjadi di
      // sisi APK saat pertama dibuka). Tidak ada registri token dan
      // tidak ada hitungan per perangkat untuk jalur ini.
      const tokenAkses = await ambilTokenAkses(sa);
      const res = await fetch(urlKirim, {
        method: "POST",
        signal: AbortSignal.timeout(8000),
        headers: {
          Authorization: `Bearer ${tokenAkses}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: {
            topic: opsi.keTopik,
            notification: { title: opsi.judul, body: opsi.isi },
            data: { url: opsi.url || "", jenis: opsi.jenis },
            android: {
              priority: "high",
              notification: { channel_id: "presensi" },
            },
          },
        }),
      });
      if (res.ok) return { terkirim: 1, gagal: 0, token: 0, dilewati: null };
      return { terkirim: 0, gagal: 1, token: 0, dilewati: null };
    }

    let sasaran: BarisToken[] = [];
    if (opsi.keUserIds) sasaran = await tokenUntukUserIds(opsi.keUserIds);
    else if (opsi.kePeran) sasaran = await tokenUntukPeran(opsi.kePeran);
    if (sasaran.length === 0) return { ...kosong, dilewati: "tanpa-token" };

    const tokenAkses = await ambilTokenAkses(sa);
    let terkirim = 0;
    let gagal = 0;
    for (const { token } of sasaran) {
      try {
        const res = await fetch(urlKirim, {
          method: "POST",
          // Batas waktu 8 detik per token — abort masuk catch di
          // bawah dan dihitung sebagai gagal, sama seperti error lain.
          signal: AbortSignal.timeout(8000),
          headers: {
            Authorization: `Bearer ${tokenAkses}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            message: {
              token,
              notification: { title: opsi.judul, body: opsi.isi },
              data: { url: opsi.url || "", jenis: opsi.jenis },
              android: {
                priority: "high",
                notification: { channel_id: "presensi" },
              },
            },
          }),
        });
        if (res.ok) {
          terkirim++;
        } else {
          gagal++;
          const data = await res.json().catch(() => null);
          if (tokenMati(data)) {
            // Token perangkat sudah tidak terdaftar di FCM (aplikasi
            // dihapus / data dibersihkan) — buang agar tidak
            // dikirimi lagi selamanya.
            await hapusToken(token).catch(() => undefined);
          }
        }
      } catch {
        gagal++;
      }
    }
    return { terkirim, gagal, token: sasaran.length, dilewati: null };
  } catch (e) {
    console.error("[notifikasi] kirimPush gagal:", e);
    return { ...kosong, dilewati: "galat" };
  }
}
