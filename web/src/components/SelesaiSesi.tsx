"use client";
import { useEffect, useState } from "react";
import { apiGet, apiSend } from "@/lib/api";
import { useToast } from "./Toast";
import { NavIcon } from "./Shell";
import {
  hitungJpSelesai,
  jamTitik,
  keteranganGaji,
  teksPratinjauSelesai,
  type HitunganSelesai,
} from "@/lib/selesai";
import { parseMenitPerJp, parseToleransi } from "@/lib/format";
import { InfoCard, InfoRow } from "./SesiList";
import type { Attendance } from "@/lib/types";

/**
 * Komponen bersama SELESAI SESI — dipakai Beranda Guru & Riwayat.
 * DUA tombol eksplisit, satu tombol = satu hasil:
 * - "Selesai" (hijau) → lembar konfirmasi; POST mode 'normal'.
 * - "Tidak Selesai" (amber lembut) → lembar formulir DINI: alasan
 *   WAJIB (maks 300) + PRATINJAU hitungan; POST mode 'dini', sesi
 *   ditandai "JP Tidak Selesai" untuk admin.
 *
 * LOGIKA PINTAR GAJI (7 Des 2026): JP yang dibayar TIDAK lagi
 * dipilih guru — server menghitungnya dari durasi nyata memakai
 * hitungJpSelesai() (lib/selesai.ts) dan membekukannya ke baris
 * sesi. Lembar di sini menampilkan PRATINJAU dengan fungsi yang
 * sama persis (diperbarui tiap detak 20 detik) agar guru melihat
 * hasil hitungannya sebelum menekan tombol — angka final tetap
 * dari server. Berlaku untuk kedua tombol bila ditekan sebelum
 * jam rencana berakhir; penyelesaian otomatis tetap JP penuh.
 * Setelah tersimpan, pemanggil memuat ulang data dan kedua tombol
 * hilang karena sesi tidak lagi berstatus berlangsung.
 */

interface SelesaiResp {
  ok: boolean;
  jenis: "manual" | "dini";
  jp_efektif: number;
  jp_rencana: number;
  menit_awal: number;
  toleransi: number;
  dikurangi: boolean;
}

export function SelesaiSesiButton({
  sesi,
  mapel,
  onSelesai,
}: {
  sesi: Attendance;
  mapel: string;
  onSelesai: () => void;
}) {
  const toast = useToast();
  const [sheet, setSheet] = useState<null | "normal" | "dini">(null);
  const [alasan, setAlasan] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Pengaturan hitungan (lama 1 JP + toleransi) — dibaca sekali;
  // jatuh ke bawaan wajar selama belum termuat/gagal.
  const [menitPerJp, setMenitPerJp] = useState(45);
  const [toleransi, setToleransi] = useState(10);
  // Detak pratinjau: hitungan berjalan mengikuti jam nyata.
  const [tick, setTick] = useState(() => Date.now());

  useEffect(() => {
    let cancelled = false;
    apiGet<{ settings: Record<string, string> }>("/api/settings")
      .then(({ settings }) => {
        if (cancelled) return;
        setMenitPerJp(parseMenitPerJp(settings?.menit_per_jp));
        setToleransi(parseToleransi(settings?.toleransi_selesai_menit));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!sheet) return;
    setTick(Date.now());
    const t = setInterval(() => setTick(Date.now()), 20000);
    return () => clearInterval(t);
  }, [sheet]);

  const hitungan: HitunganSelesai = hitungJpSelesai(sesi, menitPerJp, toleransi, tick);

  function buka(mode: "normal" | "dini") {
    setAlasan("");
    setError("");
    setTick(Date.now());
    setSheet(mode);
  }

  // Kunci gulir latar + Esc untuk menutup, pola sama seperti modal keluar.
  useEffect(() => {
    if (!sheet) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) setSheet(null);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
    };
  }, [sheet, busy]);

  async function kirim() {
    if (!sheet) return;
    setBusy(true);
    setError("");
    try {
      const res = await apiSend<SelesaiResp>(
        `/api/attendance/${sesi.id}/selesai`,
        "POST",
        sheet === "dini"
          ? { mode: "dini", alasan: alasan.trim() }
          : { mode: "normal" }
      );
      setSheet(null);
      if (res.jenis === "dini") {
        toast.success(
          `Sesi diakhiri lebih awal — dihitung ${res.jp_efektif} JP dari ${res.jp_rencana} JP, tetap menunggu ACC admin.`
        );
      } else if (res.dikurangi) {
        toast.success(
          `Sesi selesai — dihitung ${res.jp_efektif} JP dari ${res.jp_rencana} JP karena selesai lebih awal, menunggu verifikasi admin.`
        );
      } else {
        toast.success(`Sesi selesai — ${res.jp_efektif} JP penuh tercatat, menunggu verifikasi admin.`);
      }
      onSelesai();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menyelesaikan sesi.");
    } finally {
      setBusy(false);
    }
  }

  const alasanSah = alasan.trim().length > 0 && alasan.trim().length <= 300;
  const dini = sheet === "dini";

  /** Kotak pratinjau hasil hitungan pintar — sama di kedua lembar. */
  const pratinjau = (
    <div className="notice" style={{ marginTop: 12, textAlign: "left" }}>
      <div>
        Dihitung <b>{hitungan.jpEfektif} JP</b> dari {sesi.jp} JP
        <span className="muted">
          {" "}· durasi berjalan {hitungan.durasiMenit} menit · 1 JP = {menitPerJp} menit ·
          toleransi {hitungan.toleransiEfektif} menit
        </span>
      </div>
      <div style={{ marginTop: 4 }}>{teksPratinjauSelesai(hitungan, sesi.jp)}</div>
    </div>
  );

  return (
    <>
      <div className="selesai-btns">
        <button type="button" className="btn ok small" onClick={() => buka("normal")}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <NavIcon name="check" size={17} /> Selesai
          </span>
        </button>
        <button type="button" className="btn warn-soft small" onClick={() => buka("dini")}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <NavIcon name="flag" size={17} /> Tidak Selesai
          </span>
        </button>
      </div>
      {sheet && (
        <div
          className="sheet-backdrop"
          onClick={() => {
            if (!busy) setSheet(null);
          }}
        >
          <div
            className="sheet-panel"
            role="dialog"
            aria-modal="true"
            aria-label={dini ? "Akhiri sesi lebih awal" : "Selesaikan sesi mengajar"}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-ic">
              <NavIcon name={dini ? "flag" : "check"} size={30} />
            </div>
            <h2>{dini ? "Akhiri sesi lebih awal?" : "Selesaikan sesi?"}</h2>
            <p className="muted" style={{ margin: "0 0 4px" }}>
              {mapel} · Pukul <b className="mono">{jamTitik(sesi.start_time)}–{jamTitik(sesi.end_time)}</b> WIB ·{" "}
              <b>{sesi.jp} JP</b>
            </p>
            {dini ? (
              <>
                <p style={{ marginTop: 8 }}>
                  Sesi diakhiri <b>sebelum jam pelajaran tuntas</b> — untuk guru yang
                  berkendala di tengah kelas. <b>JP yang dibayar dihitung otomatis
                  dari durasi mengajar Anda</b> (bukan dipilih manual), sesi ditandai{" "}
                  <b>“JP Tidak Selesai”</b> untuk admin, dan tetap menunggu ACC admin.
                </p>
                {pratinjau}
                <label htmlFor={`alasan-${sesi.id}`}>Alasan tidak menyelesaikan sesi (wajib)</label>
                <textarea
                  id={`alasan-${sesi.id}`}
                  rows={3}
                  maxLength={300}
                  value={alasan}
                  onChange={(e) => setAlasan(e.target.value)}
                  placeholder="cth. Ada rapat mendadak di kantor yayasan"
                  disabled={busy}
                />
                <div className="char-count">{alasan.trim().length}/300</div>
              </>
            ) : hitungan.lewatAkhir ? (
              <p style={{ marginTop: 8 }}>
                Menandai selesai akan mencatat <b>JP penuh sebanyak {sesi.jp} JP</b> —
                sesi tetap menunggu verifikasi (ACC) admin seperti biasa. Bila sesi
                sebenarnya tidak tuntas, pakai tombol <b>Tidak Selesai</b>.
              </p>
            ) : (
              <>
                <p style={{ marginTop: 8 }}>
                  Jam pelajaran sesi ini <b>belum berakhir</b>. Menandai selesai
                  sekarang membuat honor dihitung dari <b>durasi mengajar nyata</b>{" "}
                  Anda:
                </p>
                {pratinjau}
                <p style={{ marginTop: 8 }}>
                  Bila sesi sebenarnya tidak tuntas, pakai tombol{" "}
                  <b>Tidak Selesai</b> agar bisa menulis alasannya.
                </p>
              </>
            )}
            {error && (
              <div className="error" style={{ marginTop: 12, marginBottom: 0 }}>
                {error}
              </div>
            )}
            <div className="actions" style={{ marginTop: 16 }}>
              <button type="button" className="btn ghost" onClick={() => setSheet(null)} disabled={busy}>
                Batal
              </button>
              <button
                type="button"
                className={dini ? "btn gold" : "btn ok"}
                onClick={kirim}
                disabled={busy || (dini && !alasanSah)}
              >
                {busy ? "Memproses…" : dini ? "Akhiri Sesi" : "Tandai Selesai"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/**
 * Penanda status selesai untuk kartu sesi (Riwayat & Verifikasi):
 * - 'dini' → label khusus mencolok "JP TIDAK SELESAI";
 * - 'manual'/'otomatis' → penanda kecil netral;
 * - belum selesai → chip "Berlangsung" (hanya bila diminta).
 */
export function SelesaiStatus({
  sesi,
  tampilBerlangsung = false,
}: {
  sesi: Attendance;
  tampilBerlangsung?: boolean;
}) {
  const ef = sesi.selesai_efektif;
  if (ef === "dini") return <span className="pill dini">JP Tidak Selesai</span>;
  if (ef === "manual") return <span className="pill done">Selesai</span>;
  if (ef === "otomatis") return <span className="pill done">Selesai Otomatis</span>;
  if (tampilBerlangsung) return <span className="pill live">Berlangsung</span>;
  return null;
}

/**
 * Blok KETERANGAN GAJI pada detail sesi (Riwayat admin, Verifikasi,
 * Riwayat guru) — teks diturunkan dari fakta beku sesi lewat
 * keteranganGaji() di lib/selesai.ts: baris hitungan JP × tarif,
 * penanda "Tuntas" bila penuh, kalimat pengurangan bila JP terpotong
 * (hanya bila fakta beku ada — baris lama tidak dikarang detailnya),
 * dan alasan guru bila ia mengakhiri lebih awal. Tidak tampil selama
 * sesi masih berlangsung (gaji belum bisa ditentukan).
 */
export function KeteranganGaji({
  sesi,
  tarif,
}: {
  sesi: Attendance;
  tarif: number;
}) {
  const ket = keteranganGaji(sesi, tarif);
  if (!ket) return null;
  return (
    <>
      <InfoCard>
        <InfoRow label="Keterangan Gaji">
          {ket.barisUtama}
          {ket.tuntas ? (
            <>
              {" "}— <b>Tuntas</b>
            </>
          ) : null}
        </InfoRow>
        {ket.barisPengurangan ? (
          <InfoRow label="Dikurangi">{ket.barisPengurangan}</InfoRow>
        ) : null}
        {ket.dikurangi && !ket.barisPengurangan ? (
          <InfoRow label="Dikurangi">
            Dihitung dari {ket.jpEfektif} JP yang dijalankan (diajukan {ket.jpRencana} JP).
          </InfoRow>
        ) : null}
      </InfoCard>
      {sesi.alasan_dini ? (
        <div className="info-quote-wrap">
          <blockquote className="alasan-quote">
            <span className="alasan-label">Alasan guru mengakhiri lebih awal:</span>
            {sesi.alasan_dini}
          </blockquote>
        </div>
      ) : null}
    </>
  );
}
