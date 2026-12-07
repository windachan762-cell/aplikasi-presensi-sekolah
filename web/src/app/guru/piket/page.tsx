"use client";
import { useEffect, useRef, useState } from "react";
import { apiFetch, apiGet } from "@/lib/api";
import { LoadError, SkeletonTable } from "@/components/Loading";
import Petunjuk from "@/components/Petunjuk";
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

/* Ikon garis SVG gaya Stitch — pola yang sama dengan form mengajar. */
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

const SwapIcon = ({ size = 17 }: { size?: number }) => (
  <LineIcon size={size}>
    <path d="M7 4.5 3.5 8 7 11.5" />
    <path d="M3.8 8h13.4" />
    <path d="m17 12.5 3.5 3.5-3.5 3.5" />
    <path d="M20.2 16H6.8" />
  </LineIcon>
);

const ClockIcon = ({ size = 17 }: { size?: number }) => (
  <LineIcon size={size}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 1.8" />
  </LineIcon>
);

const NoteIcon = ({ size = 17 }: { size?: number }) => (
  <LineIcon size={size}>
    <path d="M5 4.5A1.5 1.5 0 0 1 6.5 3h11A1.5 1.5 0 0 1 19 4.5v15a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19.5v-15Z" />
    <path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4" />
  </LineIcon>
);

interface TeacherOption {
  id: string;
  full_name: string;
  assignments: { id: string; jenjang: string; subject: string }[];
}

export default function PiketPage() {
  const { profile, configured } = useProfile({ requireTeach: true });
  const toast = useToast();
  const [teachers, setTeachers] = useState<TeacherOption[]>([]);
  const [ownAssignments, setOwnAssignments] = useState<Assignment[]>([]);
  const [cari, setCari] = useState("");
  const [digantiId, setDigantiId] = useState("");
  const [assignmentId, setAssignmentId] = useState("");
  const [alasan, setAlasan] = useState("");
  // Tanggal bawaan = hari ini menurut WIB (bukan tanggal UTC — lihat
  // catatan yang sama di form Presensi Mengajar).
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
  // Penjaga satu sesi aktif (pembantu UI; server tetap penjaga utama).
  const [aktifKey, setAktifKey] = useState(0);
  const sesiAktif = useSesiAktif(aktifKey);
  // LIBUR (2026-12-07): selama libur berlangsung form digantikan
  // pengumuman; server juga menolak POST presensi baru.
  const liburAktif = useLiburAktif();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [loadKey, setLoadKey] = useState(0);

  // Foto hanya dari kamera: kompresi otomatis sebelum diunggah
  // (pola yang sama persis dengan form presensi mengajar).
  async function handlePhotoFile(f: File | null) {
    if (!f) return;
    setCompressing(true);
    setPhotoInfo("Memperkecil foto…");
    // Waktu foto diambil untuk nama berkas: EXIF DateTimeOriginal dari
    // berkas ASLI bila terbaca (dibaca sebelum kompresi — hasil encode
    // canvas tidak lagi membawa EXIF), selain itu waktu foto dipilih
    // sekarang. Keduanya jam dinding WIB. Nama memakai guru yang LOGIN
    // (yang bertugas piket), bukan guru yang digantikan.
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

  useEffect(() => {
    if (!profile || !configured) return;
    let cancelled = false;
    setLoading(true);
    setLoadError("");
    // Daftar guru yang bisa diganti adalah inti form; mapel sendiri
    // (untuk jalur jatuh) & settings bersifat sekunder — kegagalan
    // sekunder tidak boleh mematikan form dengan pesan yang salah
    // (temuan audit 2026-12-07).
    Promise.all([
      apiGet<{ teachers: TeacherOption[] }>("/api/teachers"),
      apiGet<{ assignments: Assignment[] }>("/api/assignments?scope=mine").catch(
        () => ({ assignments: [] as Assignment[] })
      ),
      apiGet<{ settings: Record<string, string> }>("/api/settings").catch(() => null),
    ])
      .then(([t, a, s]) => {
        if (cancelled) return;
        setTeachers(t.teachers);
        setOwnAssignments(a.assignments);
        if (s) setMenitPerJp(parseMenitPerJp(s.settings?.menit_per_jp));
      })
      .catch(() => {
        if (!cancelled) setLoadError("Gagal memuat daftar guru yang dapat digantikan. Periksa koneksi internet Anda, lalu coba lagi.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [profile, configured, loadKey]);

  const diganti = teachers.find((t) => t.id === digantiId) || null;
  // Mapel yang bisa dipilih: mapel MILIK guru yang diganti. Bila guru
  // itu belum punya mapel terdaftar, jatuh ke mapel milik pengganti
  // sendiri (dengan pemberitahuan) agar presensi tidak terkunci.
  const pakaiMapelSendiri = !!diganti && diganti.assignments.length === 0;
  const mapelOptions: { id: string; jenjang: string; subject: string }[] = !diganti
    ? []
    : pakaiMapelSendiri
      ? ownAssignments
      : diganti.assignments;

  function pilihGuru(t: TeacherOption) {
    setDigantiId(t.id);
    // Mapel mengikuti guru yang diganti; kosongkan pilihan sebelumnya.
    const opts = t.assignments.length ? t.assignments : ownAssignments;
    setAssignmentId(opts[0]?.id || "");
    setError("");
  }

  const cocok = teachers.filter((t) => {
    const q = cari.trim().toLowerCase();
    if (!q) return true;
    return (
      t.full_name.toLowerCase().includes(q) ||
      t.assignments.some((a) => `${a.jenjang} ${a.subject}`.toLowerCase().includes(q))
    );
  });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    if (!diganti) {
      setError("Pilih dulu guru yang Anda gantikan.");
      return;
    }
    if (!alasan.trim()) {
      setError("Alasan menggantikan wajib diisi — kenapa guru tersebut digantikan.");
      return;
    }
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
    fd.set("jenis", "piket");
    fd.set("guru_diganti_id", diganti.id);
    fd.set("alasan_piket", alasan.trim());
    fd.set("assignment_id", assignmentId);
    fd.set("date", date);
    fd.set("start_time", start);
    fd.set("end_time", end);
    fd.set("jp", String(jp));
    fd.set("material", material);
    fd.set("room", room);
    const res = await apiFetch("/api/attendance", { method: "POST", body: fd }).catch(() => null);
    const json = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (!res || !res.ok) {
      toast.error((json as { error?: string }).error || "Presensi piket gagal terkirim. Coba lagi.");
      return;
    }
    toast.success("Presensi piket berhasil dikirim — menunggu verifikasi admin.");
    setDone(true);
  }

  if (done) {
    return (
      <>
      <ModePresensi active="piket" />
      <div className="card">
        <h2>Presensi piket terkirim — menunggu verifikasi admin</h2>
        <p className="muted">
          Anda tercatat menggantikan <b>{diganti?.full_name}</b>. Setelah admin meng-ACC,
          honor sesi ini masuk slip Anda pada baris terpisah <b>“Honor Guru Piket”</b>.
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
    <ModePresensi active="piket" />
    {sesiAktif && <BannerSesiAktif sesi={sesiAktif} />}
    {liburAktif ? (
      <LiburBanner libur={liburAktif} untukForm />
    ) : (
    <form className="card" onSubmit={submit}>
      <h2>
        Form Presensi Piket ·{" "}
        {tanggalPanjang(date)}
      </h2>
      <p className="muted" style={{ marginTop: 0 }}>
        Presensi untuk <b>menggantikan guru lain yang berhalangan</b>. Sekarang pukul{" "}
        <b>{now} WIB</b> — jam presensi tercatat otomatis saat Anda mengirim.
      </p>
      <Petunjuk
        steps={[
          <>Pilih <b>guru yang Anda gantikan</b> — mapel yang tampil mengikuti mapel milik guru tersebut.</>,
          <>Tulis <b>alasan menggantikan</b> (mis. guru berhalangan karena sakit, izin, atau dinas luar).</>,
          <>Isi jam mengajar &amp; foto bukti dari kamera seperti presensi biasa, lalu kirim — presensi <b>menunggu ACC admin</b>.</>,
          <>Setelah di-ACC, honor sesi ini masuk slip Anda pada baris <b>“Honor Guru Piket”</b>.</>,
        ]}
      />
      {error && <div className="error">{error}</div>}
      {loadError && <LoadError message={loadError} onRetry={() => setLoadKey((k) => k + 1)} />}
      {loading ? (
        <SkeletonTable rows={4} />
      ) : (
        <>
          <div className="form-section">
            <div className="form-section-title">
              <span className="nav-ic"><SwapIcon /></span> Guru yang Diganti
            </div>
            {!diganti ? (
              <>
                <label htmlFor="cari-guru-piket">Cari guru yang digantikan</label>
                <input
                  id="cari-guru-piket"
                  type="search"
                  placeholder="cth. ketik nama guru atau mapelnya"
                  value={cari}
                  onChange={(e) => setCari(e.target.value)}
                  autoComplete="off"
                />
                <div className="guru-pick-list" style={{ marginTop: "var(--sp-3)" }}>
                  {cocok.map((t) => (
                    <button key={t.id} type="button" className="guru-pick" onClick={() => pilihGuru(t)}>
                      <span className="gp-main">
                        <span className="gp-name">{t.full_name}</span>
                        <span className="gp-sub">
                          {t.assignments.length
                            ? t.assignments.map((a) => `${a.jenjang} — ${a.subject}`).join(" · ")
                            : "Belum ada mapel ajar terdaftar"}
                        </span>
                      </span>
                      <span className="gp-arrow" aria-hidden="true">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
                      </span>
                    </button>
                  ))}
                  {cocok.length === 0 && (
                    <p className="muted" style={{ margin: 0 }}>
                      Tidak ada guru yang cocok — coba kata kunci lain.
                    </p>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="chip-row" style={{ marginBottom: "var(--sp-3)" }}>
                  <span className="chip">
                    Menggantikan: <b>{diganti.full_name}</b>
                  </span>
                  <button
                    type="button"
                    className="btn ghost small"
                    onClick={() => {
                      setDigantiId("");
                      setAssignmentId("");
                    }}
                  >
                    Ganti guru
                  </button>
                </div>
                <label htmlFor="mapel-piket">Kelas &amp; mata pelajaran guru yang diganti</label>
                <select
                  id="mapel-piket"
                  value={assignmentId}
                  onChange={(e) => setAssignmentId(e.target.value)}
                >
                  {mapelOptions.length === 0 && <option value="">— tidak ada mapel tersedia —</option>}
                  {mapelOptions.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.jenjang} — {a.subject}
                    </option>
                  ))}
                </select>
                {pakaiMapelSendiri ? (
                  <p className="muted" style={{ fontSize: 13 }}>
                    {diganti.full_name} belum punya mapel ajar terdaftar, jadi daftar di atas
                    memakai <b>mapel Anda sendiri</b>. Presensi tetap tercatat sebagai piket
                    untuk beliau — sampaikan ke admin bila mapelnya perlu didaftarkan.
                  </p>
                ) : mapelOptions.length === 0 ? (
                  <p className="muted" style={{ fontSize: 13 }}>
                    Belum ada mapel yang bisa dipilih — presensi tetap bisa dikirim tanpa
                    mapel; jelaskan pelajarannya pada kolom materi di bawah.
                  </p>
                ) : null}
              </>
            )}
            <div className="grid2">
              <div>
                <label htmlFor="ruang-piket">Ruang / kelas</label>
                <input id="ruang-piket" value={room} onChange={(e) => setRoom(e.target.value)} placeholder="cth. XII-1" />
              </div>
              <div>
                <label htmlFor="materi-piket">Materi yang diajarkan</label>
                <input id="materi-piket" value={material} onChange={(e) => setMaterial(e.target.value)} placeholder="cth. Limit fungsi trigonometri" />
              </div>
            </div>
          </div>

          <div className="form-section">
            <div className="form-section-title">
              <span className="nav-ic"><NoteIcon /></span> Alasan Menggantikan
            </div>
            <label htmlFor="alasan-piket">Kenapa guru tersebut digantikan? (wajib)</label>
            <textarea
              id="alasan-piket"
              rows={3}
              maxLength={500}
              required
              value={alasan}
              onChange={(e) => setAlasan(e.target.value)}
              placeholder="cth. Guru berhalangan hadir karena sakit"
            />
            <div className="char-count">{alasan.trim().length}/500</div>
          </div>

          <div className="form-section">
            <div className="form-section-title">
              <span className="nav-ic"><ClockIcon /></span> Jam Mengajar
            </div>
            <div className="grid2">
              <div>
                <label htmlFor="mulai-piket">Pukul mulai mengajar</label>
                <input id="mulai-piket" type="time" required value={start} onChange={(e) => ubahStart(e.target.value)} />
              </div>
              <div>
                <label htmlFor="selesai-piket">Pukul selesai mengajar</label>
                <input id="selesai-piket" type="time" required value={end} onChange={(e) => ubahEnd(e.target.value)} />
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
                <label htmlFor="tanggal-piket">Tanggal mengajar</label>
                <input id="tanggal-piket" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
              </div>
            </div>
          </div>

          <div className="form-section">
            <div className="form-section-title">
              <span className="nav-ic"><CameraIcon size={17} /></span> Foto Bukti
            </div>
            <label>Foto bukti mengajar (wajib)</label>
            {/* Foto bukti HANYA dari kamera — sama seperti presensi mengajar. */}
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
            {busy ? "Mengirim…" : compressing ? "Memperkecil foto…" : sesiAktif ? "Selesaikan Sesi Berlangsung Dulu" : "Kirim Presensi Piket"}
          </button>
        </>
      )}
    </form>
    )}
    </>
  );
}
