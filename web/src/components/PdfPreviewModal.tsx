"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { NavIcon } from "./Shell";

/**
 * PRATINJAU PDF ASLI (popup layar penuh) — dokumen diambil dari
 * endpoint PDF server lalu dirender halaman demi halaman ke canvas
 * memakai pdf.js (pdfjs-dist build "legacy" yang DIBUNDEL ke
 * aplikasi, bukan CDN) agar jalan di WebView APK maupun browser
 * biasa. Saat terbuka dokumen tampil PAS LEBAR (fit-width); tombol
 * zoom memperbesar/memperkecil, dan saat diperbesar area bisa
 * digeser (gulir sentuh / seret tetikus). Tombol Unduh memakai URL
 * yang sama (server mengirim disposition attachment).
 *
 * Komponen ini SENGAJA dimuat malas (next/dynamic, ssr: false) dari
 * halaman pemakai agar pdf.js tidak masuk bundel utama.
 */

interface Props {
  /** URL berkas PDF; null = popup tertutup. */
  url: string | null;
  title: string;
  onClose: () => void;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type PdfDocProxy = any;

const ZOOM_STEP = 1.25;
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 3;

export default function PdfPreviewModal({ url, title, onClose }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const pagesRef = useRef<HTMLDivElement>(null);
  const docRef = useRef<PdfDocProxy>(null);
  const fitScaleRef = useRef(1);
  const renderSeq = useRef(0);
  const [zoom, setZoom] = useState(1); // 1 = pas lebar
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const renderAll = useCallback(async (faktor: number) => {
    const doc = docRef.current;
    const wrap = pagesRef.current;
    const scroller = scrollRef.current;
    if (!doc || !wrap || !scroller) return;
    const seq = ++renderSeq.current;
    const scale = fitScaleRef.current * faktor;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    wrap.innerHTML = "";
    for (let n = 1; n <= doc.numPages; n++) {
      if (seq !== renderSeq.current) return; // render lebih baru menang
      const page = await doc.getPage(n);
      if (seq !== renderSeq.current) return;
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.className = "pdfm-page";
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;
      wrap.appendChild(canvas);
      const ctx = canvas.getContext("2d");
      if (!ctx) continue;
      await page.render({
        canvasContext: ctx,
        viewport,
        transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
      }).promise;
    }
  }, []);

  // Muat dokumen setiap kali URL berubah / popup dibuka.
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    setStatus("loading");
    setErrorMsg("");
    setZoom(1);
    docRef.current = null;
    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist/legacy/build/pdf.js");
        if (!pdfjs.GlobalWorkerOptions.workerSrc) {
          pdfjs.GlobalWorkerOptions.workerSrc = new URL(
            "pdfjs-dist/legacy/build/pdf.worker.min.js",
            import.meta.url
          ).toString();
        }
        const res = await fetch(url, { credentials: "same-origin" });
        if (!res.ok) throw new Error(`Server menjawab ${res.status}.`);
        const buf = await res.arrayBuffer();
        if (cancelled) return;
        const doc = await pdfjs.getDocument({ data: buf }).promise;
        if (cancelled) {
          doc.destroy().catch(() => null);
          return;
        }
        docRef.current = doc;
        // Skala pas lebar dari halaman pertama & lebar area gulir.
        const page = await doc.getPage(1);
        const natural = page.getViewport({ scale: 1 });
        const lebarArea = (scrollRef.current?.clientWidth || 360) - 28;
        fitScaleRef.current = Math.max(0.2, lebarArea / natural.width);
        await renderAll(1);
        if (!cancelled) setStatus("ready");
      } catch (e) {
        if (!cancelled) {
          setStatus("error");
          setErrorMsg(
            e instanceof Error
              ? e.message
              : "Berkas PDF tidak bisa dimuat di perangkat ini."
          );
        }
      }
    })();
    return () => {
      cancelled = true;
      renderSeq.current++;
      const d = docRef.current;
      docRef.current = null;
      if (d) d.destroy().catch(() => null);
    };
  }, [url, reloadKey, renderAll]);

  // Render ulang saat faktor zoom berubah (dokumen sudah termuat).
  useEffect(() => {
    if (status === "ready" || docRef.current) {
      renderAll(zoom).catch(() => null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom]);

  // Kunci gulir halaman di belakang popup + tombol Escape menutup.
  useEffect(() => {
    if (!url) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [url, onClose]);

  // Seret untuk menggeser (tetikus / pena); sentuh memakai gulir
  // bawaan area agar cubit & usap tetap alami di HP.
  const drag = useRef<{ x: number; y: number; sl: number; st: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === "touch") return;
    const el = scrollRef.current;
    if (!el) return;
    drag.current = { x: e.clientX, y: e.clientY, sl: el.scrollLeft, st: el.scrollTop };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const el = scrollRef.current;
    if (!el || !drag.current) return;
    el.scrollLeft = drag.current.sl - (e.clientX - drag.current.x);
    el.scrollTop = drag.current.st - (e.clientY - drag.current.y);
  };
  const endDrag = () => {
    drag.current = null;
  };

  if (!url) return null;

  return (
    <div className="pdfm-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <div className="pdfm-bar">
        <div className="pdfm-title">{title}</div>
        <div className="pdfm-tools">
          <button
            type="button"
            className="pdfm-btn"
            aria-label="Perkecil"
            onClick={() => setZoom((z) => Math.max(ZOOM_MIN, z / ZOOM_STEP))}
          >
            −
          </button>
          <button
            type="button"
            className="pdfm-btn pdfm-pct"
            aria-label="Kembali ke pas lebar (100%)"
            title="Pas lebar"
            onClick={() => setZoom(1)}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            className="pdfm-btn"
            aria-label="Perbesar"
            onClick={() => setZoom((z) => Math.min(ZOOM_MAX, z * ZOOM_STEP))}
          >
            +
          </button>
          <a className="pdfm-btn pdfm-dl" href={url}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <NavIcon name="download" size={17} /> Unduh
            </span>
          </a>
          <button type="button" className="pdfm-btn pdfm-close" onClick={onClose}>
            Tutup
          </button>
        </div>
      </div>
      <div
        className="pdfm-scroll"
        ref={scrollRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerLeave={endDrag}
      >
        <div className="pdfm-pages" ref={pagesRef} />
        {status === "loading" && (
          <div className="pdfm-status">Memuat PDF…</div>
        )}
        {status === "error" && (
          <div className="pdfm-status">
            <p style={{ marginTop: 0 }}>
              Pratinjau tidak bisa ditampilkan di perangkat ini.
              {errorMsg ? ` (${errorMsg})` : ""}
            </p>
            <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
              <button type="button" className="pdfm-btn" onClick={() => setReloadKey((k) => k + 1)}>
                Coba Lagi
              </button>
              <a className="pdfm-btn pdfm-dl" href={url}>
                Unduh PDF Saja
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
