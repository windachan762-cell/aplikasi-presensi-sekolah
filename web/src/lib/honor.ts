import { apiGet } from "./api";
import type { ModeGajian, PeriodeGajian } from "./periode";

export interface HonorSummary {
  totalJp: number; // gabungan mengajar + piket (JP efektif)
  honorJp: number; // gabungan (Rp)
  /** Rincian per jenis presensi — slip menampilkannya sebagai baris
   *  terpisah "Honor Mengajar" & "Honor Guru Piket". */
  jpMengajar: number;
  jpPiket: number;
  honorMengajar: number;
  honorPiket: number;
  tunjangan: number;
  bonus: number;
  potongan: number;
  total: number;
  tarif: number;
  /** Rincian per entri pembentuk agregat bonus & potongan (label
   *  siap tampil dari server) — jumlahnya selalu sama persis dengan
   *  agregat bonus/potongan. Dipakai lembar rincian saat baris
   *  Bonus/Potongan diketuk. */
  rincianBonus: { label: string; amount: number }[];
  rincianPotongan: { label: string; amount: number }[];
}

/**
 * Honor 1 guru untuk 1 PERIODE GAJIAN — dihitung di server
 * (/api/honor) dari Turso; HANYA absensi berstatus 'acc' yang
 * dihitung. `periodeKunci` adalah kunci dari penyelesai terpusat
 * (lib/periode.ts): "yyyy-mm" pada mode Bulanan, tanggal mulai blok
 * pada mode 2 Minggu. Tanpa kunci, server memakai periode berjalan.
 */
export async function computeHonor(
  teacherId: string,
  year: number,
  monthIdx0: number,
  _positionAllowance?: number,
  periodeKunci?: string
): Promise<HonorSummary> {
  const kunci = periodeKunci || `${year}-${String(monthIdx0 + 1).padStart(2, "0")}`;
  return apiGet<HonorSummary>(
    `/api/honor?teacher_id=${encodeURIComponent(teacherId)}&periode=${encodeURIComponent(kunci)}`
  );
}

/** Ringkasan honor + periode & mode yang benar-benar dipakai server. */
export interface HonorPeriodeBerjalan extends HonorSummary {
  periode: PeriodeGajian;
  modeGajian: ModeGajian;
  /** true bila mode Per 2 Minggu dan periode pertama belum mulai:
   *  `periode` adalah periode pertama (bawaan) — tampilkan dengan
   *  pemberitahuan "Periode gajian belum dimulai". */
  belumMulai: boolean;
}

/**
 * Honor untuk PERIODE GAJIAN BERJALAN — tanpa menyebut kunci sama
 * sekali: server menurunkan periode aktif dari mode & jangkar
 * tersimpan (periodeDariParams). Inilah satu-satunya cara yang aman
 * untuk kartu ringkasan Beranda pada KEDUA mode: kunci bulan
 * "yyyy-mm" yang dibentuk klien TIDAK sah pada mode Per 2 Minggu
 * (server menjawab 400 "Periode tidak valid" — bug Beranda Guru
 * 2026-12-07). Label tampilan diturunkan dari `modeGajian` &
 * `periode` pada jawaban ini, bukan ditebak klien.
 */
export async function computeHonorPeriodeBerjalan(
  teacherId: string
): Promise<HonorPeriodeBerjalan> {
  return apiGet<HonorPeriodeBerjalan>(
    `/api/honor?teacher_id=${encodeURIComponent(teacherId)}`
  );
}
