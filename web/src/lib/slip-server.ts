import { query, queryOne } from "./db";
import { ensureSelesaiColumns } from "./selesai-server";
import { ensurePiketColumns } from "./piket-server";
import { loadSettings } from "./honor-server";
import { teacherPositionNames, ensurePositionsTable } from "./positions-server";
import { adjSnapshot, ensureAdjustmentKinds, labelPenyesuaian } from "./adjustments-server";
import { jpEfektif, keteranganGaji, hariIniWIB } from "./selesai";
import { NAMA_BULAN, periodKey, tanggalPanjang, tanggalSingkat } from "./format";
import { ymdValid, type PeriodeGajian } from "./periode";
import type { AppSettings } from "./types";

/**
 * SLIP GAJI PER GURU (admin) — SATU pembangun data untuk pratinjau
 * aplikasi (JSON) dan berkas PDF, agar angka & teks keduanya selalu
 * sama. Slip adalah DOKUMEN BAYAR: hanya sesi berstatus Di-ACC yang
 * masuk daftar & hitungan (menunggu/ditolak tidak tampil sama
 * sekali). JP memakai jpEfektif() yang sama dengan honor/rekap/
 * Excel; keterangan per baris memakai blok Keterangan Gaji yang
 * sama dengan riwayat (lib/selesai.ts keteranganGaji()).
 *
 * Periode: HARIAN (satu tanggal) atau BULANAN (satu bulan kalender).
 * Penyesuaian (bonus/potongan dari tabel adjustments) dan tunjangan
 * jabatan bersifat BULANAN — hanya masuk slip bulanan; slip harian
 * memuat honor sesi hari itu saja dan mencetak catatan soal itu.
 */

export type SlipMode = "harian" | "bulanan" | "periode";

export interface SlipRowData {
  id: string;
  date: string;
  tanggalLabel: string;
  jamLabel: string;
  mapel: string;
  jenis: "mengajar" | "piket";
  guruDigantiNama: string | null;
  jpDihitung: number;
  tarif: number;
  jumlah: number;
  keterangan: string;
}

/** Satu entri penyesuaian pada slip BULANAN — dirinci per entri
 *  (nama jenis snapshot + arah + jumlah + alasan), bukan agregat. */
export interface SlipAdjEntry {
  nama: string;
  direction: "tambah" | "kurang";
  amount: number;
  /** Alasan penyesuaian; null pada baris lama tanpa keterangan. */
  alasan: string | null;
  /** Label ringkasan siap cetak: "Bonus" / "Pengurangan Gaji",
   *  atau "{labelArah} — {alasan efektif}" bila alasan berbeda
   *  dari label arahnya (alasan menyatu di label, tanpa sub-teks). */
  label: string;
}

export interface SlipData {
  mode: SlipMode;
  /** Kata periode untuk kepala PDF: "Harian" / "Bulanan" / "Per 2 Minggu". */
  modeLabel: string;
  /** Label periode manusiawi: "Senin, 8 Desember 2026" / "Desember 2026" / "8 – 21 Des 2026". */
  periodeLabel: string;
  /** Potongan nama berkas: "8 Des 2026" / "Desember 2026". */
  periodeBerkas: string;
  guru: {
    id: string;
    full_name: string;
    jabatan: string[];
    mapel: string[];
  };
  settings: AppSettings;
  tarif: number;
  rows: SlipRowData[];
  jpMengajar: number;
  honorMengajar: number;
  jpPiket: number;
  honorPiket: number;
  /** Hanya terisi pada slip BULANAN (0 pada harian). */
  tunjangan: number;
  bonus: number;
  potongan: number;
  /** Rincian penyesuaian per entri (BULANAN saja; [] pada harian).
   *  Urutan cetak: penambah dulu, lalu pengurang. Jumlah per arah
   *  selalu sama dengan bonus/potongan agregat di atas. */
  penyesuaian: SlipAdjEntry[];
  totalDiterima: number;
  /** Tanggal cetak WIB hari ini, mis. "7 Desember 2026". */
  tanggalCetak: string;
  /**
   * Penanda tangan slip: guru pemegang jabatan "Kepala Sekolah"
   * (label "Mengetahui, Kepala Sekolah") bila jabatan itu ada yang
   * memegang; bila tidak ada, jatuh kembali ke nama & jabatan tanda
   * tangan dari settings (dokumen sekolah) agar slip tidak rusak.
   * teacherId = id baris guru pemegang jabatan (null pada fallback
   * settings) — dipakai pembangkit PDF untuk mengambil gambar TTD
   * orang itu lewat helper terpusat lib/ttd-server.ts.
   */
  penandaTangan: { nama: string; label: string; teacherId: string | null };
}

/** Alasan guru diringkas untuk kolom keterangan slip. */
function ringkasAlasan(alasan: string | null, maks = 140): string {
  const t = (alasan || "").trim().replace(/\s+/g, " ");
  if (!t) return "";
  return t.length > maks ? t.slice(0, maks - 1).trimEnd() + "…" : t;
}

/** Teks kolom Keterangan satu baris slip — dari blok Keterangan Gaji. */
function keteranganBaris(
  row: Record<string, unknown>,
  tarif: number
): string {
  const parts: string[] = [];
  if (row.jenis === "piket" && row.guru_diganti_nama) {
    parts.push(`Menggantikan: ${String(row.guru_diganti_nama)}.`);
  }
  const ket = keteranganGaji(
    {
      date: String(row.date),
      end_time: String(row.end_time),
      jp: row.jp,
      selesai_jenis: row.selesai_jenis,
      jp_aktual: row.jp_aktual,
      menit_awal: row.menit_awal,
      toleransi_menit: row.toleransi_menit,
    },
    tarif
  );
  if (!ket) {
    // Sesi Di-ACC yang (belum) tidak punya status selesai efektif —
    // tampilkan hitungan dasarnya saja, tanpa mengarang.
    parts.push(`Dihitung ${jpEfektif(row)} JP dari ${Number(row.jp) || 0} JP.`);
    return parts.join(" ");
  }
  if (ket.tuntas) {
    parts.push("Tuntas.");
  } else {
    const dasar = ket.barisPengurangan
      ? `Dikurangi — ${ket.barisPengurangan}`
      : `Dikurangi — dihitung dari ${ket.jpEfektif} JP yang dijalankan (diajukan ${ket.jpRencana} JP).`;
    parts.push(dasar);
    const alasan = ringkasAlasan(row.alasan_dini as string | null);
    if (alasan) parts.push(`Alasan: ${alasan}`);
  }
  return parts.join(" ");
}

export async function buildSlipData(args: {
  teacherId: string;
  mode: SlipMode;
  tanggal?: string; // yyyy-mm-dd (harian)
  bulan?: number; // 1–12 (bulanan)
  tahun?: number; // yyyy (bulanan)
  /** Periode gajian terlarut dari penyelesai terpusat (mode
   *  "periode"): rentang tanggal + labelnya. Penyesuaian & tunjangan
   *  masuk seperti slip bulanan (per periode gajian). */
  periode?: PeriodeGajian;
}): Promise<SlipData | null> {
  const { teacherId, mode } = args;
  await ensureSelesaiColumns();
  await ensurePiketColumns();
  await ensurePositionsTable();
  await ensureAdjustmentKinds();
  const teacher = await queryOne(
    "SELECT id, full_name, position_allowance FROM users WHERE id = ?",
    [teacherId]
  );
  if (!teacher) return null;

  let from: string;
  let to: string;
  let periodeLabel: string;
  let periodeBerkas: string;
  let modeLabel: string;
  // Penyesuaian diambil menurut TANGGAL EFEKTIF dalam rentang pada
  // mode bulanan & periode; slip harian tanpa penyesuaian.
  let ambilPenyesuaian = false;
  if (mode === "harian") {
    const tgl = String(args.tanggal || "");
    // ymdValid menolak juga tanggal mustahil (mis. 2026-02-31) yang
    // lolos regex format lalu bergeser diam-diam lewat Date.UTC.
    if (!ymdValid(tgl)) return null;
    from = tgl;
    // Batas atas eksklusif: hari berikutnya.
    const [y, m, d] = tgl.split("-").map(Number);
    to = new Date(Date.UTC(y, m - 1, d) + 86400_000).toISOString().slice(0, 10);
    periodeLabel = tanggalPanjang(tgl);
    periodeBerkas = tanggalSingkat(tgl);
    modeLabel = "Harian";
  } else if (mode === "periode") {
    const p = args.periode;
    if (!p) return null;
    from = p.dari;
    to = p.sampai;
    periodeLabel = p.label;
    periodeBerkas = p.label;
    modeLabel = p.mode === "dua_mingguan" ? "Per 2 Minggu" : "Bulanan";
    ambilPenyesuaian = true;
  } else {
    const bulan = args.bulan ?? 0;
    const tahun = args.tahun ?? 0;
    if (bulan < 1 || bulan > 12 || tahun < 2000 || tahun > 2100) return null;
    from = periodKey(tahun, bulan - 1);
    to = periodKey(bulan === 12 ? tahun + 1 : tahun, bulan % 12);
    periodeLabel = `${NAMA_BULAN[bulan - 1]} ${tahun}`;
    periodeBerkas = periodeLabel;
    modeLabel = "Bulanan";
    ambilPenyesuaian = true;
  }

  const [settings, jabatan, asgRows, sesiRows, adjRows] = await Promise.all([
    loadSettings(),
    teacherPositionNames(teacherId),
    query(
      "SELECT jenjang, subject FROM teaching_assignments WHERE teacher_id = ? AND is_active = 1 ORDER BY jenjang, subject",
      [teacherId]
    ),
    query(
      `SELECT a.*, ta.jenjang AS asg_jenjang, ta.subject AS asg_subject,
              dg.full_name AS guru_diganti_nama
       FROM attendance a
       LEFT JOIN teaching_assignments ta ON ta.id = a.assignment_id
       LEFT JOIN users dg ON dg.id = a.guru_diganti_id
       WHERE a.teacher_id = ? AND a.status = 'acc' AND a.date >= ? AND a.date < ?
       ORDER BY a.date ASC, a.start_time ASC, a.submitted_at ASC`,
      [teacherId, from, to]
    ),
    ambilPenyesuaian
      ? query(
          "SELECT kind, amount, note, kind_name, direction, created_at FROM adjustments WHERE teacher_id = ? AND tanggal >= ? AND tanggal < ? ORDER BY created_at ASC",
          [teacherId, from, to]
        )
      : Promise.resolve([] as Record<string, unknown>[]),
  ]);

  const tarif = settings.tarif_jp;

  // Penanda tangan mengikuti pemegang jabatan "Kepala Sekolah"
  // (pencocokan nama jabatan tidak peka huruf besar/kecil; penugasan
  // menyimpan nama jabatan sebagai teks). Lebih dari satu pemegang →
  // yang pertama menurut urutan nama guru (deterministik). Tidak ada
  // pemegang → nama & jabatan dari settings seperti sebelumnya.
  let penandaTangan: SlipData["penandaTangan"] = {
    nama: settings.nama_ttd,
    label: settings.jabatan_ttd,
    teacherId: null,
  };
  try {
    const ks = await queryOne(
      `SELECT u.id AS guru_id, u.full_name AS nama
         FROM teacher_positions tp
         JOIN users u ON u.id = tp.teacher_id
        WHERE LOWER(TRIM(tp.position)) = 'kepala sekolah'
        ORDER BY u.full_name ASC
        LIMIT 1`
    );
    if (ks?.nama) {
      penandaTangan = {
        nama: String(ks.nama),
        label: "Mengetahui, Kepala Sekolah",
        teacherId: ks.guru_id ? String(ks.guru_id) : null,
      };
    }
  } catch {
    /* tabel jabatan tak terbaca — pakai settings, slip tetap terbit */
  }
  let jpMengajar = 0;
  let jpPiket = 0;
  const rows: SlipRowData[] = sesiRows.map((r) => {
    const jpHitung = jpEfektif(r);
    const jenis = r.jenis === "piket" ? ("piket" as const) : ("mengajar" as const);
    if (jenis === "piket") jpPiket += jpHitung;
    else jpMengajar += jpHitung;
    return {
      id: String(r.id),
      date: String(r.date),
      tanggalLabel: tanggalSingkat(String(r.date)),
      jamLabel: `${String(r.start_time).slice(0, 5).replace(":", ".")}–${String(r.end_time).slice(0, 5).replace(":", ".")}`,
      mapel:
        r.asg_jenjang && r.asg_subject
          ? `${r.asg_jenjang} — ${r.asg_subject}`
          : "—",
      jenis,
      guruDigantiNama: (r.guru_diganti_nama as string) || null,
      jpDihitung: jpHitung,
      tarif,
      jumlah: jpHitung * tarif,
      keterangan: keteranganBaris(r, tarif),
    };
  });

  let bonus = 0;
  let potongan = 0;
  const adjTambah: SlipAdjEntry[] = [];
  const adjKurang: SlipAdjEntry[] = [];
  adjRows.forEach((a) => {
    // Agregat tetap dari ember lama `kind` — persis seperti honor &
    // rekap menghitungnya, jadi total slip tidak mungkin berbeda.
    if (a.kind === "bonus") bonus += Number(a.amount) || 0;
    else potongan += Number(a.amount) || 0;
    const snap = adjSnapshot(a);
    const entry: SlipAdjEntry = {
      nama: snap.kind_name,
      direction: snap.direction,
      amount: Number(a.amount) || 0,
      alasan: a.note ? String(a.note) : null,
      label: labelPenyesuaian(a),
    };
    (snap.direction === "kurang" ? adjKurang : adjTambah).push(entry);
  });
  const penyesuaian = [...adjTambah, ...adjKurang];
  const tunjangan = mode === "harian" ? 0 : Number(teacher.position_allowance) || 0;
  const honorMengajar = jpMengajar * tarif;
  const honorPiket = jpPiket * tarif;

  return {
    mode,
    modeLabel,
    periodeLabel,
    periodeBerkas,
    guru: {
      id: String(teacher.id),
      full_name: String(teacher.full_name),
      jabatan,
      mapel: asgRows.map((a) => `${a.jenjang} — ${a.subject}`),
    },
    settings,
    tarif,
    rows,
    jpMengajar,
    honorMengajar,
    jpPiket,
    honorPiket,
    tunjangan,
    bonus,
    potongan,
    penyesuaian,
    totalDiterima: honorMengajar + honorPiket + tunjangan + bonus - potongan,
    tanggalCetak: tanggalPanjang(hariIniWIB()),
    penandaTangan,
  };
}

/** Nama berkas unduhan slip: "Slip Gaji {Nama Guru} {Periode}.pdf".
 *  Karakter non-Latin-1 (mis. tanda pisah panjang "–" pada label
 *  rentang periode) diganti padanan ASCII-nya: nilai header
 *  Content-Disposition polos wajib ByteString. */
export function namaBerkasSlip(slip: SlipData): string {
  const aman = (s: string) =>
    s
      .replace(/[/\\?%*:|"<>]/g, "")
      .replace(/[–—]/g, "-")
      .replace(/[^\x20-\xFF]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  return `Slip Gaji ${aman(slip.guru.full_name)} ${aman(slip.periodeBerkas)}.pdf`;
}
