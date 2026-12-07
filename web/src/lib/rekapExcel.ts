import ExcelJS from "exceljs";
import { daysInMonth, NAMA_BULAN, sundayDates } from "./format";
import type { AppSettings } from "./types";

export interface RekapRow {
  subject: string;
  jenjang: string;
  /** jp per tanggal, index 0 = tanggal 1 */
  perDay: number[];
}
export interface RekapTeacher {
  name: string;
  rows: RekapRow[];
  positionAllowance: number; // tunjangan jabatan
  bonus: number;
  potongan: number;
}

const FONT = "Bahnschrift SemiBold Condensed";
const GREEN = "70AD47"; // kepala tabel, persis file contoh (theme accent6)
const YELLOW = "FFFF00"; // baris nomor kolom
const RED = "FF0000"; // kolom hari Minggu
const GREY = "D9D9D9"; // baris JUMLAH TOTAL (theme accent3 tint 0,6 ≈ #DBDBDB)
const ACCT = '_(* #,##0.00_);_(* (#,##0.00);_(* "-"??_);_(@_)';
const ACCT_TOTAL = '_-* #,##0.00_-;-* #,##0.00_-;_-* "-"??_-;_-@_-';

const thin = { style: "thin" as const };
const borderAll = { left: thin, right: thin, top: thin, bottom: thin };

function fill(rgb: string): ExcelJS.Fill {
  // Terima RRGGBB (6) atau AARRGGBB (8); selalu hasilkan AARRGGBB alpha FF.
  const argb = rgb.length === 8 ? "FF" + rgb.slice(2) : "FF" + rgb;
  return { type: "pattern", pattern: "solid", fgColor: { argb } };
}

/**
 * Bangun workbook rekap PERSIS format DH_NOV-DES.xlsx:
 * judul 2 baris di tengah, kepala hijau, baris nomor kuning, kolom tanggal
 * merah sesuai pengaturan kalender rekap bulan itu (bawaan: hari Minggu),
 * nama guru merge per guru, nilai Jumlah JP / Jumlah Honor / Total,
 * baris JUMLAH TOTAL, blok tanda tangan di bawah kolom Jumlah Honor–Total.
 * Jumlah kolom tanggal mengikuti daysCount (bawaan: hari kalender asli).
 */
export async function buildRekapWorkbook(opts: {
  year: number;
  monthIdx0: number;
  teachers: RekapTeacher[];
  settings: AppSettings;
  signDate: Date; // tanggal tanda tangan (bawaan: hari ini)
  /** Jumlah kolom tanggal (pengaturan kalender rekap bulan itu). Bawaan: hari kalender sebenarnya. */
  daysCount?: number;
  /** Nomor tanggal yang diblok merah. Bawaan: hari Minggu bulan itu.
   *  Pada mode 2 Minggu: POSISI kolom (1..14) yang merah. */
  redDates?: number[];
  /**
   * Label periode gajian (penyelesai terpusat) — ditulis terpusat
   * tebal pada baris 3 (baris kosong pada format DH) agar judul
   * memuat periodenya: "Desember 2026" / "8 – 21 Des 2026".
   * Kosong = baris 3 tetap kosong (perilaku lama).
   */
  periodeLabel?: string;
  /**
   * Nomor tanggal kalender untuk kepala kolom hari (mode 2 Minggu:
   * nomor tanggal sebenarnya di dalam blok, bisa mengulang lintas
   * bulan). Bawaan: 1..daysCount.
   */
  dayNumbers?: number[];
}): Promise<ExcelJS.Workbook> {
  const { year, monthIdx0, teachers, settings } = opts;
  const tarif = settings.tarif_jp;
  const ndays = Math.min(31, Math.max(1, opts.daysCount ?? daysInMonth(year, monthIdx0)));
  const redSet = new Set(opts.redDates ?? [...sundayDates(year, monthIdx0)]);
  const dayNumbers = opts.dayNumbers;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sheet1");

  // Indeks kolom: 1 No, 2 Nama, 3 Kelas, 4 Bid. Study, 5..(4+ndays) tanggal,
  // lalu Jumlah JP, Tunjangan, Jumlah Honor, Total (menggeser ikut ndays;
  // pada ndays=31 persis posisi file contoh AJ/AK/AL/AM).
  const colJP = 5 + ndays;
  const colTunj = colJP + 1;
  const colHonor = colJP + 2;
  const colTotal = colJP + 3;
  const LAST = colTotal;

  // Lebar kolom persis file contoh (per peran kolom)
  for (let c = 1; c <= LAST + 1; c++) {
    const col = ws.getColumn(c);
    if (c === 1) col.width = 4.86;
    else if (c === 2) col.width = 43.71;
    else if (c === 3) col.width = 8;
    else if (c === 4) col.width = 19.86;
    else if (c === colJP) col.width = 10.86;
    else if (c === colTunj) col.width = 19.43;
    else if (c === colHonor) col.width = 14.14;
    else if (c === colTotal) col.width = 26.29;
    else if (c === LAST + 1) col.width = 2;
    else if (c === 10) col.width = 5.14; // J, persis file
    else col.width = 4.14;
  }
  // Judul (baris 1–2, di tengah, merge A:AM)
  ws.mergeCells(1, 1, 1, LAST);
  ws.mergeCells(2, 1, 2, LAST);
  for (const [row, text] of [
    [1, settings.judul_rekap],
    [2, settings.nama_yayasan],
  ] as const) {
    const cell = ws.getCell(row, 1);
    cell.value = text;
    cell.font = { name: FONT, size: 14, bold: true };
    cell.alignment = { horizontal: "center", vertical: "middle" };
    ws.getRow(row).height = 18;
  }
  // Baris 3: label periode gajian (baris kosong pada format DH).
  if (opts.periodeLabel) {
    ws.mergeCells(3, 1, 3, LAST);
    const cell = ws.getCell(3, 1);
    cell.value = `Periode: ${opts.periodeLabel}`;
    cell.font = { name: FONT, size: 12, bold: true };
    cell.alignment = { horizontal: "center", vertical: "middle" };
    ws.getRow(3).height = 16;
  }

  // Kepala tabel baris 4–5
  const headerRow = 4;
  const headers: [number, string][] = [
    [1, "No."],
    [2, "NAMA GURU"],
    [3, "KELAS"],
    [4, "BID. STUDY"],
    [colJP, "Jumlah JP"],
    [colTunj, "Tunjangan Jabatan"],
    [colHonor, "Jumlah Honor"],
    [colTotal, "Total"],
  ];
  ws.mergeCells(headerRow, 5, headerRow, 4 + ndays); // Tanggal di atas kolom tanggal
  const tgl = ws.getCell(headerRow, 5);
  tgl.value = "Tanggal";
  for (let c = 1; c <= LAST; c++) {
    const cell = ws.getCell(headerRow, c);
    cell.fill = fill(GREEN);
    cell.font = { name: FONT, size: 11 };
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    cell.border = borderAll;
  }
  tgl.alignment = { horizontal: "center", vertical: "middle" };
  headers.forEach(([c, text]) => (ws.getCell(headerRow, c).value = text));
  // Baris angka tanggal (baris 5): nomor tanggal sebenarnya dalam
  // periode (dayNumbers) atau 1–ndays.
  for (let d = 1; d <= ndays; d++) {
    const cell = ws.getCell(5, 4 + d);
    cell.value = dayNumbers ? dayNumbers[d - 1] : d;
    cell.font = { name: FONT, size: 11 };
    cell.alignment = { horizontal: "center", vertical: "middle" };
    cell.border = borderAll;
    cell.fill = fill(GREEN);
  }
  for (const c of [1, 2, 3, 4, colJP, colTunj, colHonor, colTotal]) {
    ws.mergeCells(4, c, 5, c);
    const cell = ws.getCell(4, c);
    cell.fill = fill(GREEN);
    cell.border = borderAll;
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
  }
  // Baris nomor kolom 1–LAST (baris 6, kuning)
  for (let c = 1; c <= LAST; c++) {
    const cell = ws.getCell(6, c);
    cell.value = c;
    cell.fill = fill(YELLOW);
    cell.font = { name: FONT, size: 11 };
    cell.alignment = { horizontal: "center", vertical: "middle" };
    cell.border = borderAll;
  }

  // Data guru mulai baris 7
  let row = 7;
  let grandTotal = 0;
  teachers.forEach((t, idx) => {
    const start = row;
    let teacherHonor = 0;
    t.rows.forEach((r) => {
      // Tanggal 1–ndays (JP pada tanggal di luar kolom tetap terhitung
      // di total lewat API; di lembar ini selnya memang tidak tampil)
      for (let d = 1; d <= ndays; d++) {
        const cell = ws.getCell(row, 4 + d);
        const v = r.perDay[d - 1] || 0;
        if (v) cell.value = v;
        cell.alignment = { horizontal: "center", vertical: "middle" };
        cell.border = borderAll;
        cell.font = { name: FONT, size: 11 };
        if (redSet.has(d)) cell.fill = fill(RED);
      }
      ws.getCell(row, 3).value = r.jenjang;
      ws.getCell(row, 4).value = r.subject || null;
      for (const c of [3, 4]) {
        const cell = ws.getCell(row, c);
        cell.font = { name: FONT, size: 11 };
        cell.border = borderAll;
        cell.alignment = { vertical: "middle" };
      }
      // Jumlah JP & Jumlah Honor ditulis sebagai NILAI hasil hitungan,
      // BUKAN rumus Excel: berkas dari ExcelJS tidak menyimpan hasil
      // rumus, dan penampil spreadsheet Android tidak menghitung ulang
      // rumus — kolom honor/total tampil "-" padahal JP-nya tercatat
      // (bug 2026-12-07). Total JP = jumlah seluruh perDay baris ini,
      // termasuk JP pada tanggal di luar jumlah kolom (selnya tidak
      // tampil, totalnya tetap terhitung — sama seperti tabel web).
      const totalJp = r.perDay.reduce((s, v) => s + (v || 0), 0);
      const aj = ws.getCell(row, colJP);
      aj.value = totalJp;
      aj.numFmt = "0";
      const honorBaris = totalJp * tarif;
      teacherHonor += honorBaris;
      const al = ws.getCell(row, colHonor);
      al.value = honorBaris;
      al.numFmt = ACCT;
      for (const c of [colJP, colHonor]) {
        const cell = ws.getCell(row, c);
        cell.font = { name: FONT, size: 11 };
        cell.border = borderAll;
        cell.alignment = { horizontal: "center", vertical: "middle" };
      }
      // Tunjangan & Total hanya di baris pertama guru (merge)
      const ak = ws.getCell(row, colTunj);
      ak.numFmt = ACCT;
      ak.border = borderAll;
      const am = ws.getCell(row, colTotal);
      am.numFmt = ACCT;
      am.border = borderAll;
      row++;
    });
    const end = row - 1;
    // Merge No, Nama, Tunjangan, Total per guru
    if (end > start) {
      ws.mergeCells(start, 1, end, 1);
      ws.mergeCells(start, 2, end, 2);
      ws.mergeCells(start, colTunj, end, colTunj);
      ws.mergeCells(start, colTotal, end, colTotal);
    }
    const no = ws.getCell(start, 1);
    no.value = idx + 1;
    const nama = ws.getCell(start, 2);
    nama.value = t.name;
    nama.font = { name: FONT, size: 11, bold: true };
    nama.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    no.alignment = { horizontal: "center", vertical: "middle" };
    for (const c of [1, 2]) ws.getCell(start, c).border = borderAll;
    const ak = ws.getCell(start, colTunj);
    if (t.positionAllowance) ak.value = t.positionAllowance;
    ak.alignment = { horizontal: "center", vertical: "middle" };
    // Total = honor semua baris guru + tunjangan + bonus - potongan,
    // sebagai nilai langsung (susunan hitungan meniru persis total
    // guru pada /api/rekap).
    const totalGuru = teacherHonor + t.positionAllowance + t.bonus - t.potongan;
    grandTotal += totalGuru;
    const am = ws.getCell(start, colTotal);
    am.value = totalGuru;
    am.alignment = { horizontal: "center", vertical: "middle" };
  });

  // Baris JUMLAH TOTAL
  const totalRow = row;
  ws.mergeCells(totalRow, 1, totalRow, LAST - 1);
  const lbl = ws.getCell(totalRow, 1);
  lbl.value = "JUMLAH TOTAL";
  lbl.font = { name: FONT, size: 14, bold: true };
  lbl.alignment = { horizontal: "center", vertical: "middle" };
  const tot = ws.getCell(totalRow, LAST);
  tot.value = grandTotal;
  tot.numFmt = ACCT_TOTAL;
  tot.font = { name: FONT, size: 14, bold: true };
  tot.alignment = { horizontal: "center", vertical: "middle" };
  for (let c = 1; c <= LAST; c++) {
    ws.getCell(totalRow, c).fill = fill(GREY);
    ws.getCell(totalRow, c).border = borderAll;
  }

  // Blok tanda tangan (di bawah kolom AL–AM, pola baris file contoh).
  // Tanggal tanda tangan = tanggal kalender WIB dari momen signDate —
  // getDate()/getMonth()/getFullYear() polos akan membaca zona server
  // (UTC di Vercel) dan bisa mundur sehari pada 00.00–06.59 WIB.
  const sdParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(opts.signDate);
  const sdGet = (t: string) => Number(sdParts.find((p) => p.type === t)?.value || 0);
  const ttd: [number, string, boolean][] = [
    [3, `${settings.kota_ttd} ${sdGet("day")} ${NAMA_BULAN[sdGet("month") - 1]} ${sdGet("year")}`, false],
    [4, "Mengetahui", false],
    [5, settings.jabatan_ttd, false],
    [8, settings.nama_ttd, true],
  ];
  for (const [off, text, bold] of ttd) {
    const cell = ws.getCell(totalRow + off, colHonor);
    cell.value = text;
    cell.font = { name: FONT, size: 11, bold, underline: bold ? "single" : undefined };
  }

  ws.pageSetup = { orientation: "landscape", paperSize: 9 /* A4 */, fitToPage: true };
  return wb;
}
