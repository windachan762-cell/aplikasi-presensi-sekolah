import type { Attendance } from "@/lib/types";
import { InfoCard, InfoRow } from "./SesiList";

/**
 * Penanda PRESENSI PIKET (guru pengganti) — dipakai Verifikasi admin,
 * Riwayat guru, dan Riwayat Guru admin:
 * - Lencana "PIKET" berwarna navy solid (berbeda jelas dari lencana
 *   status ACC/Menunggu/Tolak dan dari label amber "JP Tidak Selesai");
 * - Blok rincian: siapa guru yang digantikan + alasan menggantikannya
 *   dalam kutipan, agar admin paham konteksnya sebelum ACC.
 */

export function PiketBadge({ sesi }: { sesi: Pick<Attendance, "jenis"> }) {
  if (sesi.jenis !== "piket") return null;
  return <span className="pill piket">Piket</span>;
}

/** Rincian piket: kartu info "Menggantikan: [nama]" + kutipan alasan piket. */
export function PiketInfo({
  sesi,
}: {
  sesi: Pick<Attendance, "jenis" | "guru_diganti_nama" | "alasan_piket">;
}) {
  if (sesi.jenis !== "piket") return null;
  return (
    <InfoCard>
      <InfoRow label="Menggantikan">
        <b>{sesi.guru_diganti_nama || "guru lain"}</b>
      </InfoRow>
      {sesi.alasan_piket ? (
        <div className="info-quote-wrap">
          <blockquote className="alasan-quote piket">
            <span className="alasan-label">Alasan menggantikan:</span>
            {sesi.alasan_piket}
          </blockquote>
        </div>
      ) : null}
    </InfoCard>
  );
}
