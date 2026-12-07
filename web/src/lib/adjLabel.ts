/**
 * Label rincian penyesuaian di sisi KLIEN — cermin persis
 * labelPenyesuaian() di server (lib/adjustments-server.ts), dipakai
 * lembar rincian Bonus/Potongan pada halaman yang memuat entri dari
 * /api/adjustments (Rekap). Endpoint honor menghitung labelnya di
 * server; di sini entrinya mentah sehingga label diturunkan lokal
 * dengan aturan yang sama.
 */
export function labelPenyesuaianClient(a: {
  kind_name?: string | null;
  direction?: string | null;
  note?: string | null;
  kind?: string | null;
}): string {
  const direction =
    a.direction === "tambah" || a.direction === "kurang"
      ? a.direction
      : a.kind === "potongan"
        ? "kurang"
        : "tambah";
  const kindName =
    a.kind_name || (direction === "kurang" ? "Potongan" : "Bonus");
  const labelArah = direction === "kurang" ? "Pengurangan Gaji" : "Bonus";
  const alasanEfektif = (a.note ? String(a.note) : "").trim() || kindName;
  return alasanEfektif === labelArah ? labelArah : `${labelArah} — ${alasanEfektif}`;
}
