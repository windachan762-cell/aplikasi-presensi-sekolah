"use client";
import { useCallback, useState } from "react";
import dynamic from "next/dynamic";
import { apiGet } from "@/lib/api";
import { LoadError, SkeletonCards, useFirstLoad } from "@/components/Loading";
import { NavIcon } from "@/components/Shell";
import { useProfile } from "@/lib/useProfile";
import { tanggalWaktuWIB } from "@/lib/format";
import type { JadwalPublik } from "@/lib/jadwal-server";

const PdfPreviewModal = dynamic(() => import("@/components/PdfPreviewModal"), {
  ssr: false,
});

function formatUkuran(bytes: number | null): string {
  if (bytes == null) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(".", ",")} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2).replace(".", ",")} MB`;
}

/**
 * JADWAL PELAJARAN (guru) — daftar PDF jadwal yang diunggah admin.
 * Ketuk satu jadwal untuk membukanya di popup PDF layar penuh yang
 * sama dengan pratinjau slip (bisa diperbesar & digeser, jalan di
 * WebView APK). Berkas diambil dari /api/jadwal/[id]/file — wajib
 * masuk, pathname penyimpanan tidak pernah terekspos.
 */
export default function JadwalGuruPage() {
  const { configured } = useProfile({ requireTeach: true });
  const [rows, setRows] = useState<JadwalPublik[]>([]);
  const [preview, setPreview] = useState<JadwalPublik | null>(null);

  const load = useCallback(async () => {
    const d = await apiGet<{ jadwal: JadwalPublik[] }>("/api/jadwal");
    setRows(d.jadwal);
  }, []);
  const { loading, error, retry } = useFirstLoad(load, configured);

  return (
    <>
      <div className="guru-wrap">
        <section className="card" aria-label="Jadwal pelajaran">
          <h2 style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="nav-ic"><NavIcon name="calendar" size={21} /></span>
            Jadwal Pelajaran
          </h2>
          <p className="muted" style={{ marginTop: 0 }}>
            Ketuk jadwal untuk membukanya. Di dalam popup, jadwal bisa
            diperbesar dengan tombol +/− atau cubit dua jari, lalu digeser.
          </p>
          {loading && <SkeletonCards rows={2} />}
          {error && <LoadError message={error} onRetry={retry} />}
          {!loading && !error && rows.length === 0 && (
            <p className="muted" style={{ margin: 0 }}>
              Belum ada jadwal pelajaran yang diunggah admin.
            </p>
          )}
          {!loading && !error && rows.length > 0 && (
            <div className="cat-list" style={{ marginTop: 0 }}>
              {rows.map((j) => (
                <button
                  type="button"
                  className="cat-item"
                  key={j.id}
                  onClick={() => setPreview(j)}
                  aria-label={`Buka jadwal ${j.judul}`}
                  style={{ textAlign: "left", width: "100%", cursor: "pointer", font: "inherit" }}
                >
                  <span className="cat-item-main">
                    <span className="cat-item-name">{j.judul}</span>
                    <span className="cat-used" style={{ textTransform: "none", letterSpacing: 0 }}>
                      {j.nama_file || "jadwal.pdf"} · {formatUkuran(j.ukuran)} · diunggah{" "}
                      {tanggalWaktuWIB(j.created_at)}
                    </span>
                  </span>
                  <span className="btn ghost small" aria-hidden="true">
                    Buka
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      {preview && (
        <PdfPreviewModal
          url={`/api/jadwal/${preview.id}/file`}
          title={preview.judul}
          onClose={() => setPreview(null)}
        />
      )}
    </>
  );
}
