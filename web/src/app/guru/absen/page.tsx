"use client";
import { useEffect, useRef, useState } from "react";
import { apiFetch, apiGet } from "@/lib/api";
import { LoadError, SkeletonTable } from "@/components/Loading";
import { useProfile } from "@/lib/useProfile";
import { compressPhoto, formatBytes } from "@/lib/compressPhoto";
import { buildProofPhotoName, readExifCaptureTime, wibParts } from "@/lib/photoName";
import { parseMenitPerJp, MENIT_PER_JP, tanggalPanjang } from "@/lib/format";
import { useToast } from "@/components/Toast";
import ModePresensi from "@/components/ModePresensi";
import { BannerSesiAktif, useSesiAktif } from "@/components/SesiAktif";
import LiburBanner, { useLiburAktif } from "@/components/LiburBanner";
import { useAutoJam } from "@/lib/useAutoJam";
import { hariIniWIB } from "@/lib/selesai";
import type { Assignment } from "@/lib/types";

/* Ikon garis SVG gaya Stitch: stroke 1.8, ujung membulat, currentColor —
   pola yang sama dengan NavIcon di Shell.tsx. */
function LineIcon({ size = 24, children }: { size?: number; children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

const CameraIcon = ({ size = 24 }: { size?: number }) => (
  <LineIcon size={size}>
    <path d="M3 8.2A1.7 1.7 0 0 1 4.7 6.5h1.4l1.6-2.3a1 1 0 0 1 .8-.4h7a1 1 0 0 1 .8.4l1.6 2.3h1.4A1.7 1.7 0 0 1 21 8.2V18a1.7 1.7 0 0 1-1.7 1.7H4.7A1.7 1.7 0 0 1 3 18V8.2Z" />
    <circle cx="12" cy="13" r="3.3" />
  </LineIcon>
);

const SendIcon = ({ size = 19 }: { size?: number }) => (
  <LineIcon size={size}>
    <path d="m22 2-7 20-4-9-9-4Z" />
    <path d="M22 2 11 13" />
  </LineIcon>
);

const BookIcon = ({ size = 17 }: { size?: number }) => (
  <LineIcon size={size}>
    <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V4H6.5A2.5 2.5 0 0 0 4 6.5v13Z" />
    <path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" />
  </LineIcon>
);

const ClockIcon = ({ size = 17 }: { size?: number }) => (
  <LineIcon size={size}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 1.8" />
  </LineIcon>
);

export default function AbsenPage() {
  const { profile, configured } = useProfile({ requireTeach: true });
  const toast = useToast();
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [assignmentId, setAssignmentId] = useState("");
  // Tanggal bawaan = hari ini menurut WIB (bukan tanggal UTC dari
  // toISOString — pukul 00.00–06.59 WIB tanggal UTC masih kemarin,
  // sehingga form sempat terisi tanggal yang salah).
  const [date, setDate] = useState(() => hariIniWIB());
  const [menitPerJp, setMenitPerJp] = useState(MENIT_PER_JP);
  // Jumlah JP SELALU mulai dari 1 (keputusan user 6 Des): tidak lagi
  // diturunkan otomatis dari durasi — guru menentukan sendiri lewat stepper.
  const [jp, setJp] = useState(1);
  // Jam mulai mengikuti waktu WIB terbaru sampai guru mengubahnya
  // sendiri; jam selesai SELALU dihitung ulang = mulai + JP × menit
  // per JP setiap kali JP atau jam mulai berubah (useAutoJam) —
  // persis penurunan akhir terencana di server, jadi tampilan tidak
  // pernah basi. Edit manual jam selesai dihormati sampai JP/mulai
  // berubah lagi.
  const { start, end, ubahStart, ubahEnd } = useAutoJam(jp, menitPerJp);
  const [material, setMaterial] = useState("");
  const [room, setRoom] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoInfo, setPhotoInfo] = useState("");
  const [compressing, setCompressing] = useState(false);
  const [preview, setPreview] = useState("");
  const [now, setNow] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  // Penjaga satu sesi aktif (pembantu UI; server tetap penjaga utama):
  // sesi yang belum selesai menonaktifkan form ini.
  const [aktifKey, setAktifKey] = useState(0);
  const sesiAktif = useSesiAktif(aktifKey);
  // LIBUR (2026-12-07): selama libur berlangsung form digantikan
  // pengumuman; server juga menolak POST presensi baru.
  const liburAktif = useLiburAktif();

  // Foto hanya dari kamera: kompresi otomatis
  // di HP/browser guru SEBELUM foto diunggah (maks 1280px, JPEG
  // ±200–300 KB). Gagal kompres → file asli dipakai.
  async function handlePhotoFile(f: File | null) {
    if (!f) return;
    setCompressing(true);
    setPhotoInfo("Memperkecil foto…");
    // Waktu foto diambil untuk nama berkas: EXIF DateTimeOriginal dari
    // berkas ASLI bila terbaca (dibaca sebelum kompresi — hasil encode
    // canvas tidak lagi membawa EXIF), selain itu waktu foto dipilih
    // sekarang. Keduanya jam dinding WIB.
    const capture = (await readExifCaptureTime(f)) ?? wibParts(new Date());
    const result = await compressPhoto(f);
    setCompressing(false);
    // Nama berkas baku: "Bukti Presensi {Nama Guru} {tanggal} {jam}.jpg".
    // Bila kompresi gagal dan berkas asli dipakai apa adanya, ekstensi
    // asli dipertahankan agar nama tidak berbohong soal isi berkas.
    const ext = result.compressed
      ? "jpg"
      : (f.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
    const named = new File([result.file], buildProofPhotoName(profile?.full_name ?? "", capture, ext), {
      type: result.file.type,
      lastModified: result.file.lastModified,
    });
    setPhoto(named);
    setPreview((old) => {
      if (old) URL.revokeObjectURL(old);
      return URL.createObjectURL(named);
    });
    setPhotoInfo(
      result.compressed
        ? `Foto dikompresi otomatis: ${formatBytes(result.originalSize)} → ${formatBytes(result.finalSize)}`
        : `Ukuran foto: ${formatBytes(result.originalSize)} (diunggah apa adanya)`
    );
  }

  function resetPhoto() {
    setPhoto(null);
    setPhotoInfo("");
    setPreview((old) => {
      if (old) URL.revokeObjectURL(old);
      return "";
    });
    if (cameraInputRef.current) cameraInputRef.current.value = "";
  }

  useEffect(() => {
    const tick = () =>
      setNow(
        new Intl.DateTimeFormat("id-ID", {
          hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Jakarta",
        }).format(new Date())
      );
    tick();
    const id = setInterval(tick, 15000);
    return () => clearInterval(id);
  }, []);

  const [asgLoading, setAsgLoading] = useState(true);
  const [asgError, setAsgError] = useState("");
  const [asgKey, setAsgKey] = useState(0);

  useEffect(() => {
    if (!profile || !configured) return;
    let cancelled = false;
    setAsgLoading(true);
    setAsgError("");
    apiGet<{ assignments: Assignment[] }>("/api/assignments?scope=mine")
      .then(({ assignments }) => {
        if (cancelled) return;
        setAssignments(assignments);
        if (assignments[0]) setAssignmentId(assignments[0].id);
      })
      .catch(() => {
        if (!cancelled) setAsgError("Gagal memuat daftar mapel ajar. Periksa koneksi internet Anda, lalu coba lagi.");
      })
      .finally(() => {
        if (!cancelled) setAsgLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [profile, configured, asgKey]);

  // Lama 1 JP dari pengaturan admin (menit_per_jp) — dibaca sekali;
  // gagal baca → cadangan bawaan 45 menit.
  useEffect(() => {
    if (!profile || !configured) return;
    let cancelled = false;
    apiGet<{ settings: Record<string, string> }>("/api/settings")
      .then(({ settings }) => {
        if (!cancelled) setMenitPerJp(parseMenitPerJp(settings?.menit_per_jp));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [profile, configured]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    if (sesiAktif) {
      setError("Anda masih punya sesi yang belum selesai. Selesaikan dulu sesi itu untuk presensi lagi.");
      return;
    }
    if (!photo) {
      setError("Foto bukti mengajar wajib dilampirkan — tanpa foto, presensi tidak bisa dikirim.");
      return;
    }
    if (!(end > start)) {
      setError("Pukul selesai harus lebih akhir dari pukul mulai.");
      return;
    }
    setBusy(true);
    setError("");
    const fd = new FormData();
    fd.set("photo", photo);
    fd.set("assignment_id", assignmentId);
    fd.set("date", date);
    fd.set("start_time", start);
    fd.set("end_time", end);
    fd.set("jp", String(jp));
    fd.set("material", material);
    fd.set("room", room);
    // Foto diunggah ke server (Vercel Blob privat / penyimpanan lokal);
    // jam absen (submitted_at) dicatat server saat baris dibuat.
    const res = await apiFetch("/api/attendance", { method: "POST", body: fd }).catch(() => null);
    const json = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (!res || !res.ok) {
      toast.error((json as { error?: string }).error || "Presensi gagal terkirim. Coba lagi.");
      return;
    }
    toast.success("Presensi berhasil dikirim — menunggu verifikasi admin.");
    setDone(true);
  }

  if (done) {
    return (
      <>
      <ModePresensi active="mengajar" />
      <div className="card">
        <h2>Presensi terkirim — menunggu verifikasi admin</h2>
        <p className="muted">
          Jam presensi Anda tercatat otomatis. Honor sesi ini masuk hitungan setelah
          admin meng-ACC presensi Anda.
        </p>
        <button
          className="btn ghost"
          onClick={() => {
            setDone(false);
            setAktifKey((k) => k + 1);
          }}
        >
          Presensi sesi lain
        </button>
      </div>
      </>
    );
  }

  return (
    <>
    <ModePresensi active="mengajar" />
    {sesiAktif && <BannerSesiAktif sesi={sesiAktif} />}
    {liburAktif ? (
      <LiburBanner libur={liburAktif} untukForm />
    ) : (
    <form className="card" onSubmit={submit}>
      <h2>
        Form Presensi Mengajar ·{" "}
        {tanggalPanjang(date)}
      </h2>
      <p className="muted" style={{ marginTop: 0 }}>
        Sekarang pukul <b>{now} WIB</b> — jam presensi tercatat otomatis saat Anda mengirim.
      </p>
      {error && <div className="error">{error}</div>}
      {asgError && <LoadError message={asgError} onRetry={() => setAsgKey((k) => k + 1)} />}
      {asgLoading ? (
        <SkeletonTable rows={4} />
      ) : (
      <>
      <div className="form-section">
        <div className="form-section-title">
          <span className="nav-ic"><BookIcon /></span> Mapel &amp; Kelas
        </div>
        <div className="grid2">
          <div>
            <label htmlFor="mapel">Kelas &amp; mata pelajaran</label>
            <select id="mapel" required value={assignmentId} onChange={(e) => setAssignmentId(e.target.value)}>
              {assignments.length === 0 && <option value="">— belum ada mapel ajar —</option>}
              {assignments.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.jenjang} — {a.subject}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="ruang">Ruang / kelas</label>
            <input id="ruang" value={room} onChange={(e) => setRoom(e.target.value)} placeholder="cth. XII-1" />
          </div>
        </div>
        <label htmlFor="materi">Materi yang diajarkan</label>
        <input id="materi" value={material} onChange={(e) => setMaterial(e.target.value)} placeholder="cth. Limit fungsi trigonometri" />
      </div>
      <div className="form-section">
        <div className="form-section-title">
          <span className="nav-ic"><ClockIcon /></span> Jam Mengajar
        </div>
        <div className="grid2">
          <div>
            <label htmlFor="mulai">Pukul mulai mengajar</label>
            <input id="mulai" type="time" required value={start} onChange={(e) => ubahStart(e.target.value)} />
          </div>
          <div>
            <label htmlFor="selesai">Pukul selesai mengajar</label>
            <input id="selesai" type="time" required value={end} onChange={(e) => ubahEnd(e.target.value)} />
          </div>
        </div>
        <div className="grid2">
          <div>
            <label>Jumlah JP sesi ini</label>
            <div className="stepper">
              <button type="button" onClick={() => setJp(Math.max(1, jp - 1))}>−</button>
              <b>{jp}</b>
              <button type="button" onClick={() => setJp(Math.min(8, jp + 1))}>+</button>
            </div>
            <p className="muted" style={{ fontSize: 13 }}>
              1 JP = {menitPerJp} menit. Pukul selesai di atas terisi otomatis dari
              jumlah JP — ubah langsung pukul selesai bila sesi Anda berbeda.
            </p>
          </div>
          <div>
            <label htmlFor="tanggal">Tanggal mengajar</label>
            <input id="tanggal" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
        </div>
      </div>
      <div className="form-section">
        <div className="form-section-title">
          <span className="nav-ic"><CameraIcon size={17} /></span> Foto Bukti
        </div>
        <label>Foto bukti mengajar (wajib)</label>
      {/* Foto bukti HANYA dari kamera (keputusan user): satu input berkas
          tersembunyi secara visual (tetap di DOM & aksesibel, bukan
          display:none) dengan capture="environment" agar di HP/APK
          langsung membuka kamera belakang. Tidak ada jalur galeri.
          Validasi wajib foto dilakukan di submit() seperti sebelumnya. */}
      <input
        ref={cameraInputRef}
        className="visually-hidden"
        type="file"
        accept="image/*"
        capture="environment"
        aria-label="Ambil foto bukti dengan kamera"
        onChange={(e) => {
          const f = e.target.files?.[0] || null;
          e.target.value = "";
          void handlePhotoFile(f);
        }}
      />
      {!photo ? (
        <>
          <div className="photo-actions">
            <button
              type="button"
              className="btn photo-pick"
              disabled={compressing}
              onClick={() => cameraInputRef.current?.click()}
            >
              <CameraIcon size={27} />
              Ambil Foto
            </button>
          </div>
          <p className="muted" style={{ fontSize: 13, marginTop: 8 }}>
            Foto wajib diambil langsung dari kamera saat mengajar — galeri tidak tersedia.
          </p>
          {photoInfo && (
            <p className="muted" style={{ fontSize: 13, marginTop: 8 }}>
              {photoInfo}
            </p>
          )}
        </>
      ) : (
        <div className="photo-preview">
          {preview && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="Pratinjau foto bukti" />
          )}
          <div className="photo-meta">
            <div className="photo-name" title={photo.name}>{photo.name}</div>
            {photoInfo && (
              <p className="muted" style={{ fontSize: 13, margin: "4px 0 0" }}>
                {photoInfo}
              </p>
            )}
            <button type="button" className="btn ghost small" onClick={resetPhoto}>
              Ganti Foto
            </button>
          </div>
        </div>
      )}
      </div>
      <button className="btn gold" style={{ width: "100%", marginTop: 18 }} disabled={busy || compressing || !!sesiAktif}>
        <SendIcon size={19} />
        {busy ? "Mengirim…" : compressing ? "Memperkecil foto…" : sesiAktif ? "Selesaikan Sesi Berlangsung Dulu" : "Kirim Presensi"}
      </button>
      </>
      )}
    </form>
    )}
    </>
  );
}
