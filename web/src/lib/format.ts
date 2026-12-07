export const rp = (n: number) =>
  "Rp" + Math.round(n).toLocaleString("id-ID");

/** Bawaan lama 1 JP (menit) — hanya cadangan bila pengaturan belum terbaca. */
export const MENIT_PER_JP = 45;

/**
 * JP otomatis dari durasi mengajar: durasi ÷ menitPerJp (dari pengaturan
 * admin `menit_per_jp`, bawaan 45), dibulatkan ke terdekat, dibatasi 1–8.
 */
export function jpFromTimes(start: string, end: string, menitPerJp: number = MENIT_PER_JP): number | null {
  const [h1, m1] = start.split(":").map(Number);
  const [h2, m2] = end.split(":").map(Number);
  if ([h1, m1, h2, m2].some(Number.isNaN)) return null;
  const dur = h2 * 60 + m2 - (h1 * 60 + m1);
  if (dur <= 0) return null;
  const per = Number.isInteger(menitPerJp) && menitPerJp >= 1 && menitPerJp <= 240 ? menitPerJp : MENIT_PER_JP;
  return Math.min(8, Math.max(1, Math.round(dur / per)));
}

/** Menit per JP yang sah dari nilai mentah pengaturan (string/angka). */
export function parseMenitPerJp(raw: unknown): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 240 ? n : MENIT_PER_JP;
}

/** Bawaan toleransi selesai awal (menit) — logika pintar gaji. */
export const TOLERANSI_SELESAI = 10;

/** Toleransi selesai awal yang sah dari nilai mentah pengaturan:
 *  bilangan bulat 0–240 menit; selain itu jatuh ke bawaan 10. */
export function parseToleransi(raw: unknown): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= 240 ? n : TOLERANSI_SELESAI;
}

export function durationText(start: string, end: string): string {
  const [h1, m1] = start.split(":").map(Number);
  const [h2, m2] = end.split(":").map(Number);
  const dur = h2 * 60 + m2 - (h1 * 60 + m1);
  if (Number.isNaN(dur) || dur <= 0) return "";
  const h = Math.floor(dur / 60);
  const m = dur % 60;
  return h > 0 ? `${h} jam${m ? ` ${m} menit` : ""}` : `${m} menit`;
}

/**
 * Urai cap waktu dari database menjadi momen (Date) yang BENAR.
 *
 * Akar bug "jam presensi 13.01 padahal presensi 20.01 WIB": sebagian
 * besar cap waktu DB ditulis SQLite `datetime('now')` — UTC polos
 * TANPA penanda zona, mis. "2026-12-06 13:01:00". `new Date()` atas
 * string seperti itu membacanya sebagai waktu LOKAL perangkat/server,
 * jadi jam UTC-nya tampil apa adanya dan dilabeli WIB (selisih 7 jam).
 * Aturan proyek: string tanggal-jam TANPA penanda zona (Z / ±jj:mm)
 * SELALU berarti UTC — tambahkan "Z" sebelum mengurai. String yang
 * sudah membawa zona (ISO dari JS `toISOString()`, offset +07:00
 * pada berkas backup) dipakai apa adanya; tanggal polos
 * "yyyy-mm-dd" dibaca sebagai tengah malam UTC.
 */
export function parseWaktuDb(value: string | Date): Date {
  if (value instanceof Date) return value;
  const s = String(value).trim();
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(s)) return new Date(s);
  const m = s.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)$/);
  if (m) return new Date(`${m[1]}T${m[2]}Z`);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return new Date(`${s}T00:00:00Z`);
  return new Date(s);
}

/** Jam:menit WIB dari cap waktu DB (lihat parseWaktuDb). */
export function jamWIB(iso: string): string {
  return new Intl.DateTimeFormat("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Jakarta",
  })
    .format(parseWaktuDb(iso))
    .replace(":", ".");
}

/** "6 Des 2026" — tanggal kalender WIB dari sebuah cap waktu DB. */
export function tanggalDariWaktuWIB(iso: string): string {
  const t = parseWaktuDb(iso);
  if (Number.isNaN(t.getTime())) return iso;
  const [y, m, d] = wibParts(t);
  return `${d} ${NAMA_BULAN_SINGKAT[m - 1]} ${y}`;
}

/** "6/12/2026, 20.01.05" WIB — tanggal + jam lengkap dari cap waktu DB. */
export function tanggalWaktuWIB(iso: string): string {
  const t = parseWaktuDb(iso);
  if (Number.isNaN(t.getTime())) return iso;
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone: "Asia/Jakarta",
  }).format(t);
}

/** Periode berjalan menurut WIB: { tahun, bulanIdx0 (0 = Januari) }. */
export function periodeSekarangWIB(): { year: number; monthIdx0: number } {
  const [y, m] = wibParts(new Date());
  return { year: y, monthIdx0: m - 1 };
}

export const NAMA_BULAN = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

export const NAMA_BULAN_SINGKAT = [
  "Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
  "Jul", "Agu", "Sep", "Okt", "Nov", "Des",
];

/** "Sabtu, 6 Desember 2026" dari "2026-12-06" (tanggal kalender, bukan momen). */
export function tanggalPanjang(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  if ([y, m, d].some(Number.isNaN)) return ymd;
  return new Intl.DateTimeFormat("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** "6 Des 2026" dari "2026-12-06" (tanggal kalender, tanpa konversi zona). */
export function tanggalSingkat(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  if ([y, m, d].some(Number.isNaN) || m < 1 || m > 12) return ymd;
  return `${d} ${NAMA_BULAN_SINGKAT[m - 1]} ${y}`;
}

/**
 * Inisial avatar dari nama lengkap: huruf pertama kata pertama +
 * huruf pertama kata kedua (maks 2 huruf, kapital). Kata yang diawali
 * tanda baca (mis. "K." / "KH.") diambil huruf pertamanya juga.
 * Nama kosong → "?".
 */
export function inisialNama(name: string | null | undefined): string {
  const words = String(name || "")
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/^[^A-Za-z]+/, ""))
    .filter((w) => /[A-Za-z]/.test(w.charAt(0)));
  if (words.length === 0) return "?";
  const first = words[0].charAt(0);
  const second = words.length > 1 ? words[1].charAt(0) : "";
  return (first + second).toUpperCase();
}

/** [tahun, bulan 1-12, tanggal] kalender WIB dari sebuah momen. */
function wibParts(d: Date): [number, number, number] {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value || 0);
  return [get("year"), get("month"), get("day")];
}

/**
 * Waktu login ramah WIB dari timestamptz ISO:
 * hari kalender WIB yang sama → "Hari ini · HH.mm"; kemarin WIB →
 * "Kemarin · HH.mm"; selain itu "D MMM YYYY · HH.mm".
 */
export function waktuLogin(iso: string): string {
  const t = parseWaktuDb(iso);
  if (Number.isNaN(t.getTime())) return iso;
  const [y, m, d] = wibParts(t);
  const [ny, nm, nd] = wibParts(new Date());
  const dayDiff = Math.round(
    (Date.UTC(ny, nm - 1, nd) - Date.UTC(y, m - 1, d)) / 86400000
  );
  const jam = jamWIB(iso);
  if (dayDiff === 0) return `Hari ini · ${jam}`;
  if (dayDiff === 1) return `Kemarin · ${jam}`;
  return `${d} ${NAMA_BULAN_SINGKAT[m - 1]} ${y} · ${jam}`;
}

export function periodKey(year: number, monthIdx0: number): string {
  return `${year}-${String(monthIdx0 + 1).padStart(2, "0")}-01`;
}

export function daysInMonth(year: number, monthIdx0: number): number {
  return new Date(year, monthIdx0 + 1, 0).getDate();
}

/** Tanggal-tanggal (1-based) yang jatuh pada hari Minggu di bulan tsb. */
export function sundayDates(year: number, monthIdx0: number): Set<number> {
  const set = new Set<number>();
  const n = daysInMonth(year, monthIdx0);
  for (let d = 1; d <= n; d++) {
    if (new Date(year, monthIdx0, d).getDay() === 0) set.add(d);
  }
  return set;
}
