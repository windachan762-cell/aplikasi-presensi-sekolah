"use client";
import { useCallback, useEffect, useState } from "react";
import { apiGet } from "@/lib/api";
import { LoadError, SkeletonCards, useFirstLoad } from "@/components/Loading";
import { NavIcon } from "@/components/Shell";
import { KeteranganGaji, SelesaiSesiButton, SelesaiStatus } from "@/components/SelesaiSesi";
import { PiketBadge, PiketInfo } from "@/components/Piket";
import {
  AlasanTolak,
  InfoCard,
  InfoRow,
  SesiDetail,
  SesiHead,
  SesiRow,
} from "@/components/SesiList";
import { useProfile } from "@/lib/useProfile";
import { jamWIB, tanggalPanjang, tanggalSingkat } from "@/lib/format";
import { photoFileName } from "@/lib/photoName";
import { hariIniWIB, jpEfektif, selesaiEfektif } from "@/lib/selesai";
import type { Assignment, Attendance } from "@/lib/types";

const LABEL: Record<string, string> = { menunggu: "Menunggu", acc: "Di-ACC", tolak: "Ditolak" };
const PILL: Record<string, string> = { menunggu: "pending", acc: "approved", tolak: "rejected" };

type Row = Attendance & { mapel: string };

/**
 * RIWAYAT sisi guru — pola daftar baris + detail yang sama dengan
 * admin: thumbnail foto kecil, judul mapel, tanggal menonjol; ketuk
 * baris membuka DETAIL (foto besar → lightbox bersama; aksi
 * "Selesaikan Sesi" untuk sesi yang masih berlangsung ada di dalam
 * detail). Foto TIDAK lagi membuka tab baru seperti cara lama.
 */
export default function RiwayatPage() {
  const { profile, configured } = useProfile({ requireTeach: true });
  const [rows, setRows] = useState<Row[]>([]);
  const [tarif, setTarif] = useState(10000);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    // Hanya daftar presensi yang kritis. Assignments (label mapel)
    // dan settings (tarif) diberi jalur jatuh sendiri-sendiri agar
    // kegagalan sekunder tidak mengosongkan riwayat (temuan audit
    // 2026-12-07) — label mapel jatuh ke mapel_label dari server.
    const [{ attendance }, assignmentsR, settingsR] = await Promise.all([
      apiGet<{ attendance: Attendance[] }>("/api/attendance"),
      apiGet<{ assignments: Assignment[] }>("/api/assignments").catch(
        () => ({ assignments: [] as Assignment[] })
      ),
      apiGet<{ settings: Record<string, string> }>("/api/settings").catch(
        () => null as { settings: Record<string, string> } | null
      ),
    ]);
    setTarif(Number(settingsR?.settings?.tarif_jp) || 10000);
    const map = new Map(assignmentsR.assignments.map((a) => [a.id, `${a.jenjang} — ${a.subject}`]));
    setRows(
      attendance.map((r) => ({
        ...r,
        // Mapel sesi piket milik guru yang diganti → label join server.
        mapel: map.get(r.assignment_id || "") || r.mapel_label || "—",
      }))
    );
  }, []);
  const { loading, error, retry } = useFirstLoad(load, !!profile && configured);

  // Tautan "Buka Sesi" dari banner sesi aktif di form presensi:
  // ?sesi=<id> langsung membuka detail sesi itu begitu data termuat
  // (selectedId yang tak ditemukan jatuh kembali ke daftar).
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("sesi");
    if (id) setSelectedId(id);
  }, []);

  const today = hariIniWIB();
  const selected = rows.find((r) => r.id === selectedId) || null;

  const bisaSelesai = (r: Row) =>
    r.date === today && r.status !== "tolak" && selesaiEfektif(r) === null;

  if (!loading && !error && selected) {
    const r = selected;
    const dini = r.selesai_efektif === "dini";
    return (
      <div className="card">
        <SesiDetail
          onBack={() => setSelectedId(null)}
          backLabel="Kembali ke riwayat"
          photoUrl={r.photo_url ? `/api/foto/${r.id}` : null}
          fotoHilang={r.photo_url ? null : "terhapus"}
          photoAlt="Foto bukti mengajar"
          photoFileName={photoFileName(r.photo_url)}
        >
          <SesiHead
            title={profile?.full_name || "—"}
            sub={r.mapel}
            chips={
              <>
                <span className={`pill ${PILL[r.status]}`}>{LABEL[r.status]}</span>
                <PiketBadge sesi={r} />
                <SelesaiStatus sesi={r} tampilBerlangsung={r.date === today && r.status !== "tolak"} />
              </>
            }
          />
          <InfoCard>
            <InfoRow label="Mengajar">
              <span className="mono">{String(r.start_time).slice(0, 5)}–{String(r.end_time).slice(0, 5)}</span>
              {" WIB · "}
              {dini ? (
                <>Dijalankan <b>{jpEfektif(r)} JP</b> dari {r.jp} JP</>
              ) : (
                <b>{r.jp} JP</b>
              )}
            </InfoRow>
            <InfoRow label="Presensi">
              <span className="mono">{jamWIB(r.submitted_at)}</span> WIB
            </InfoRow>
            <InfoRow label="Tanggal">{tanggalPanjang(r.date)}</InfoRow>
            {r.room ? <InfoRow label="Ruang">{r.room}</InfoRow> : null}
            {r.material ? <InfoRow label="Materi">{r.material}</InfoRow> : null}
          </InfoCard>
          <PiketInfo sesi={r} />
          <KeteranganGaji sesi={r} tarif={tarif} />
          <AlasanTolak sesi={r} />
          {bisaSelesai(r) && (
            <div className="actions" style={{ marginTop: "var(--sp-4)" }}>
              <SelesaiSesiButton
                sesi={r}
                mapel={r.mapel}
                onSelesai={() => {
                  setSelectedId(null);
                  load().catch(() => null);
                }}
              />
            </div>
          )}
        </SesiDetail>
      </div>
    );
  }

  return (
    <div className="card">
      <h2>Riwayat presensi saya</h2>
      {loading && <SkeletonCards rows={4} />}
      {error && <LoadError message={error} onRetry={retry} />}
      {!loading && !error && rows.length > 0 && (
        <div className="sesi-rows">
          {rows.map((r) => (
            <SesiRow
              key={r.id}
              photoUrl={r.photo_url ? `/api/foto/${r.id}` : null}
              fotoHilang={r.photo_url ? null : "terhapus"}
              photoFileName={photoFileName(r.photo_url)}
              photoAlt="Foto bukti mengajar"
              title={r.mapel}
              meta={`${String(r.start_time).slice(0, 5)}–${String(r.end_time).slice(0, 5)} · ${jpEfektif(r)} JP · Presensi ${jamWIB(r.submitted_at)} WIB`}
              chips={
                <>
                  <span className={`pill ${PILL[r.status]}`}>{LABEL[r.status]}</span>
                  <PiketBadge sesi={r} />
                  <SelesaiStatus sesi={r} tampilBerlangsung={r.date === today && r.status !== "tolak"} />
                </>
              }
              dateLabel={tanggalSingkat(r.date)}
              onOpen={() => setSelectedId(r.id)}
            />
          ))}
        </div>
      )}
      {!loading && !error && rows.length === 0 && (
        <div className="empty-state">
          <span className="empty-ic"><NavIcon name="history" size={28} /></span>
          <div className="empty-title">Belum ada presensi</div>
          <p>Baris dari rekap lama (file DH) tidak mencatat jam, jadi tidak tampil di sini.</p>
        </div>
      )}
    </div>
  );
}
