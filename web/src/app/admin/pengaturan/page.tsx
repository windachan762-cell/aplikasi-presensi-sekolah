"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { NavIcon } from "@/components/Shell";
import { apiGet, apiSend } from "@/lib/api";
import { useProfile } from "@/lib/useProfile";
import TotpSetup from "@/components/TotpSetup";
import TtdSetup from "@/components/TtdSetup";
import PasswordInput from "@/components/PasswordInput";
import Petunjuk from "@/components/Petunjuk";
import { useToast } from "@/components/Toast";
import { tanggalPanjang, tanggalSingkat } from "@/lib/format";
import type { ModeGajian } from "@/lib/periode";

/**
 * Pengaturan akun ADMIN sendiri (pribadi, bukan pengelolaan akun lain):
 * - Ganti kata sandi sendiri secara langsung — wajib sandi saat ini;
 *   server memverifikasi, lalu mencabut semua sesi LAIN admin ini
 *   (pola keamanan yang sama seperti ganti sandi di-ACC).
 * - Autentikasi 2 faktor (TotpSetup): pindai QR atau tempel kode manual.
 * Persetujuan pengajuan ganti sandi guru tetap di menu Akun & Keamanan.
 * Kartu "Backup & Data" hanya pintu masuk ke halaman /admin/backup —
 * fungsi backup/restore/hapus data tinggal di sana.
 * Kartu "Cron Eksternal — Selesai Otomatis Presensi" mengelola link
 * cron pihak ketiga (cron-job.org) yang menuntaskan sesi lewat
 * /api/cron/selesai-otomatis; kuncinya tinggal di tabel
 * cron_otomatis_config, tidak pernah di settings.
 * Kartu "Notifikasi & Firebase" hanya status + pintu masuk ke
 * halaman /admin/notifikasi — pengaturan lengkapnya tinggal di sana.
 */
export default function PengaturanAdminPage() {
  const { profile } = useProfile({ requireAdmin: true });
  const toast = useToast();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (newPassword.length < 8) {
      toast.error("Kata sandi baru minimal 8 karakter.");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("Konfirmasi kata sandi baru tidak sama. Periksa lagi ketikannya.");
      return;
    }
    setBusy(true);
    try {
      await apiSend("/api/auth/change-password", "POST", { currentPassword, newPassword });
    } catch (e2) {
      toast.error(e2 instanceof Error ? e2.message : "Gagal mengganti kata sandi. Coba lagi.");
      setBusy(false);
      return;
    }
    setBusy(false);
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    toast.success(
      "Kata sandi berhasil diganti. Sesi di perangkat lain telah dicabut; perangkat ini tetap masuk."
    );
  }

  return (
    <>
      <div className="card">
        <h2>Ganti kata sandi saya</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Mengganti sandi akun admin Anda sendiri. Sandi saat ini wajib diisi
          dengan benar; setelah berhasil, semua sesi di perangkat lain dicabut
          dan harus masuk ulang dengan sandi baru.
        </p>
        <Petunjuk
          steps={[
            <>Isi <b>kata sandi saat ini</b> dengan benar.</>,
            <>
              Ketik <b>kata sandi baru</b> (minimal 8 karakter), lalu ulangi
              persis sama di kolom <b>konfirmasi</b>.
            </>,
            <>
              Tekan <b>Simpan Kata Sandi Baru</b> — sandi langsung berubah dan
              sesi di perangkat lain otomatis dicabut.
            </>,
          ]}
        />
        <form onSubmit={submit}>
          <label htmlFor="sandi-ini">Kata sandi saat ini</label>
          <PasswordInput
            id="sandi-ini"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            autoComplete="current-password"
          />
          <label htmlFor="sandi-baru">Kata sandi baru</label>
          <PasswordInput
            id="sandi-baru"
            required
            minLength={8}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            autoComplete="new-password"
          />
          <label htmlFor="sandi-konfirmasi">Konfirmasi kata sandi baru</label>
          <PasswordInput
            id="sandi-konfirmasi"
            required
            minLength={8}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            autoComplete="new-password"
          />
          <button className="btn" style={{ marginTop: 16 }} disabled={busy}>
            {busy ? "Menyimpan…" : "Simpan Kata Sandi Baru"}
          </button>
        </form>
      </div>
      <ModeGajianCard />
      <CronOtomatisCard />
      <NotifikasiFirebaseCard />
      <div className="card">
        <h2>Autentikasi 2 faktor (2FA)</h2>
        <TotpSetup enabled={Boolean(profile?.totp_enabled)} />
      </div>
      <div className="card">
        <h2>TTD Digital</h2>
        <TtdSetup />
      </div>
      <div className="card">
        <h2 style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <NavIcon name="database" size={20} /> Backup &amp; Data
        </h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Unduh backup seluruh database, pulihkan dari berkas backup, atau
          hapus data dengan pengaman berlapis.
        </p>
        <Link className="btn" href="/admin/backup">
          Buka Backup &amp; Data
        </Link>
      </div>
    </>
  );
}

type BtnState = "netral" | "merah" | "hijau";

/** Siklus ketuk satu tombol mode: netral → merah → hijau → merah → … */
function siklusBerikutnya(s: BtnState): BtnState {
  return s === "netral" ? "merah" : s === "merah" ? "hijau" : "merah";
}

interface ModeGajianResp {
  mode: ModeGajian;
  siklusMulai: string | null;
  anchorEfektif: string;
  anchorBawaan: string;
}

/**
 * Kartu MODE GAJIAN (khusus admin — halaman ini sendiri khusus admin
 * dan API-nya menolak non-admin 403). Dua mode: Per Bulan (bulan
 * kalender) & Per 2 Minggu (blok 14 hari dari tanggal mulai periode pertama).
 * Status visual tombol persis pesanan: NETRAL = warna tombol biasa,
 * MERAH = tidak dipilih, HIJAU = dipilih. Saat dibuka, mode tersimpan
 * hijau & mode lain merah; menyimpan wajib tepat satu tombol hijau.
 */
function ModeGajianCard() {
  const toast = useToast();
  const [dimuat, setDimuat] = useState(false);
  const [stBulan, setStBulan] = useState<BtnState>("netral");
  const [stDua, setStDua] = useState<BtnState>("netral");
  const [anchor, setAnchor] = useState("");
  const [anchorBawaan, setAnchorBawaan] = useState("");
  const [anchorTersimpan, setAnchorTersimpan] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function terapkan(d: ModeGajianResp) {
    setStBulan(d.mode === "bulanan" ? "hijau" : "merah");
    setStDua(d.mode === "dua_mingguan" ? "hijau" : "merah");
    setAnchor(d.siklusMulai || d.anchorBawaan);
    setAnchorBawaan(d.anchorBawaan);
    setAnchorTersimpan(d.siklusMulai);
    setDimuat(true);
  }

  useEffect(() => {
    apiGet<ModeGajianResp>("/api/admin/mode-gajian")
      .then(terapkan)
      .catch(() => setDimuat(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hijauCount = (stBulan === "hijau" ? 1 : 0) + (stDua === "hijau" ? 1 : 0);
  const modePilihan: ModeGajian | null =
    hijauCount === 1 ? (stBulan === "hijau" ? "bulanan" : "dua_mingguan") : null;
  const bisaSimpan = dimuat && modePilihan !== null && !saving;

  async function simpan() {
    if (!modePilihan) return;
    setSaving(true);
    try {
      const d = await apiSend<ModeGajianResp>("/api/admin/mode-gajian", "PUT", {
        mode: modePilihan,
        siklus_mulai: modePilihan === "dua_mingguan" ? anchor : undefined,
      });
      terapkan(d);
      toast.success(
        modePilihan === "dua_mingguan"
          ? `Mode gajian Per 2 Minggu aktif — periode pertama dimulai ${tanggalPanjang(d.anchorEfektif)}.`
          : "Mode gajian Per Bulan aktif."
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal menyimpan mode gajian.");
    }
    setSaving(false);
  }

  const kelasBtn = (s: BtnState) =>
    `btn mode-btn${s === "hijau" ? " ok" : s === "merah" ? " danger" : " ghost"}`;

  return (
    <div className="card">
      <h2>Mode Gajian</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        Menentukan periode hitung gaji di Honor, Slip Gaji, Rekap, dan export
        Excel. Mengganti mode <b>tidak menghapus data apa pun</b>.
      </p>
      <Petunjuk
        steps={[
          <>
            Ketuk tombol mode sampai berwarna <b>hijau</b> untuk memilihnya;
            tombol <b>merah</b> berarti tidak dipilih. Menyimpan hanya bisa
            bila <b>tepat satu</b> tombol hijau.
          </>,
          <>
            <b>Per Bulan</b>: periode adalah bulan kalender, seperti selama ini.
          </>,
          <>
            <b>Per 2 Minggu</b>: periode adalah blok <b>14 hari</b> berurutan
            yang dihitung dari <b>Periode gajian pertama dimulai</b> (tanggal
            di bawah) — blok pertama mulai pada tanggal itu, blok berikutnya
            tepat 14 hari sesudahnya, dan begitu seterusnya (boleh melintasi
            bulan &amp; tahun). <b>Tidak ada periode sebelum tanggal itu</b>:
            presensi &amp; penyesuaian bertanggal lebih awal tidak masuk
            periode mana pun. Daftar pilihan periode hanya berisi periode
            pertama s.d. yang sedang berjalan — <b>periode berikutnya muncul
            otomatis</b> saat waktunya tiba. Mengubah tanggal itu menurunkan
            ulang seluruh periode.
          </>,
          <>
            Pada mode Per 2 Minggu, <b>tunjangan jabatan dihitung PENUH</b> di
            setiap periode gajian. Rekap tampilan <b>Bulanan tetap tersedia</b>{" "}
            di halaman Rekap pada kedua mode.
          </>,
        ]}
      />
      {!dimuat ? (
        <p className="muted">Memuat pengaturan mode gajian…</p>
      ) : (
        <>
          <div className="mode-btn-row" role="group" aria-label="Pilih mode gajian">
            <button
              type="button"
              className={kelasBtn(stBulan)}
              aria-pressed={stBulan === "hijau"}
              onClick={() => setStBulan((s) => siklusBerikutnya(s))}
            >
              Per Bulan
              <span className="mode-btn-state">
                {stBulan === "hijau" ? "Dipilih" : stBulan === "merah" ? "Tidak dipilih" : "Ketuk untuk memilih"}
              </span>
            </button>
            <button
              type="button"
              className={kelasBtn(stDua)}
              aria-pressed={stDua === "hijau"}
              onClick={() => setStDua((s) => siklusBerikutnya(s))}
            >
              Per 2 Minggu
              <span className="mode-btn-state">
                {stDua === "hijau" ? "Dipilih" : stDua === "merah" ? "Tidak dipilih" : "Ketuk untuk memilih"}
              </span>
            </button>
          </div>
          {modePilihan === "dua_mingguan" && (
            <div style={{ marginTop: 14 }}>
              <label htmlFor="siklus-mulai">Periode gajian pertama dimulai</label>
              <input
                id="siklus-mulai"
                type="date"
                value={anchor}
                onChange={(e) => setAnchor(e.target.value)}
              />
              <p className="muted" style={{ marginTop: 6 }}>
                {anchorTersimpan
                  ? "Tanggal mulai blok 14 hari PERTAMA; semua periode sesudahnya dihitung otomatis dari tanggal ini — tidak perlu dibuat satu-satu, dan tidak ada periode sebelum tanggal ini."
                  : `Belum pernah diisi — bawaan terhitung: Senin pada pekan tanggal 1 bulan ini (${tanggalPanjang(anchorBawaan)}). Isi untuk menentukan tanggal mulai periode pertama sendiri.`}
              </p>
            </div>
          )}
          {hijauCount !== 1 && (
            <p className="error" role="alert" style={{ marginTop: 12 }}>
              {hijauCount === 0
                ? "Belum ada mode yang dipilih — ketuk salah satu tombol sampai berwarna hijau."
                : "Dua mode terpilih (hijau) — ketuk salah satunya sekali lagi sampai merah, agar tepat satu yang hijau."}
            </p>
          )}
          <div className="inline-form" style={{ marginTop: 14 }}>
            <button type="button" className="btn" disabled={!bisaSimpan} onClick={simpan}>
              {saving ? "Menyimpan…" : "Simpan Mode Gajian"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

interface NotifikasiResp {
  firebase: { project_id: string; client_email: string; updated_at: string | null } | null;
  master: boolean;
}

/**
 * Kartu NOTIFIKASI & FIREBASE (khusus admin) — hanya STATUS + pintu
 * masuk ke halaman /admin/notifikasi; seluruh pengaturan (kunci
 * Service Account, saklar per jenis, kirim uji) tinggal di halaman
 * itu agar tidak ada UI ganda. Status dibaca dari
 * GET /api/admin/notifikasi (metadata tersamar — kunci tidak pernah
 * ikut terkirim).
 */
function NotifikasiFirebaseCard() {
  const [dimuat, setDimuat] = useState(false);
  const [gagal, setGagal] = useState(false);
  const [firebase, setFirebase] = useState<NotifikasiResp["firebase"]>(null);
  const [master, setMaster] = useState(true);

  useEffect(() => {
    apiGet<NotifikasiResp>("/api/admin/notifikasi")
      .then((d) => {
        setFirebase(d.firebase);
        setMaster(d.master);
        setDimuat(true);
      })
      .catch(() => {
        setGagal(true);
        setDimuat(true);
      });
  }, []);

  return (
    <div className="card">
      <h2>Notifikasi &amp; Firebase</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        Notifikasi push ke HP guru dan admin — presensi menunggu
        verifikasi, presensi disetujui/ditolak, jadwal pelajaran baru,
        dan pengingat sesi — dikirim lewat Firebase. Di halaman
        pengaturannya admin menempel kunci Service Account Firebase,
        mengatur saklar tiap jenis notifikasi, dan mengirim notifikasi
        uji.
      </p>
      {!dimuat ? (
        <p className="muted">Memuat status…</p>
      ) : gagal ? (
        <p className="muted">
          Status tidak bisa dimuat — buka halaman pengaturannya untuk
          memeriksa.
        </p>
      ) : (
        <>
          <p style={{ margin: "4px 0" }}>
            Firebase:{" "}
            {firebase ? (
              <>
                <b>Terhubung</b> — {firebase.project_id}
              </>
            ) : (
              <b>Belum diatur</b>
            )}
          </p>
          <p style={{ margin: "4px 0" }}>
            Notifikasi: <b>{master ? "Aktif" : "Nonaktif"}</b> (saklar
            induk)
          </p>
        </>
      )}
      <Link className="btn" href="/admin/notifikasi" style={{ marginTop: 12 }}>
        Buka Pengaturan Notifikasi
      </Link>
    </div>
  );
}

interface CronOtomatisResp {
  aktif: boolean;
  kunciAda: boolean;
  url: string | null;
  terakhir_jalan: string | null;
  terakhir_jumlah: number | null;
}

/** "7 Des 2026 · 21.05.03" dari cap "yyyy-mm-dd hh:mm:ss" WIB tersimpan. */
function tampilTerakhirJalan(s: string): string {
  const [ymd, jam] = s.split(" ");
  return `${tanggalSingkat(ymd)} · ${(jam || "").replace(/:/g, ".")}`;
}

/**
 * Kartu CRON EKSTERNAL — SELESAI OTOMATIS PRESENSI (khusus admin).
 * Sesi yang jam selesainya lewat ditandai selesai secara otomatis;
 * agar terjadi TEPAT WAKTU (bukan hanya diturunkan saat halaman
 * dibuka), layanan cron gratis cron-job.org memanggil link di kartu
 * ini setiap 1 menit. Cron bawaan Vercel hanya berjalan sekali
 * sehari, jadi tidak dipakai untuk ini. Kunci di dalam link tinggal
 * di tabel cron_otomatis_config — tidak pernah di settings, karena
 * /api/settings terbuka untuk semua pengguna yang masuk.
 */
function CronOtomatisCard() {
  const toast = useToast();
  const [dimuat, setDimuat] = useState(false);
  const [aktif, setAktif] = useState(true);
  const [kunciAda, setKunciAda] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [terakhirJalan, setTerakhirJalan] = useState<string | null>(null);
  const [terakhirJumlah, setTerakhirJumlah] = useState<number | null>(null);
  const [aksiBusy, setAksiBusy] = useState("");
  const [konfirmasiAcak, setKonfirmasiAcak] = useState(false);

  function terapkan(d: CronOtomatisResp) {
    setAktif(d.aktif);
    setKunciAda(d.kunciAda);
    setUrl(d.url);
    setTerakhirJalan(d.terakhir_jalan);
    setTerakhirJumlah(d.terakhir_jumlah);
    setDimuat(true);
  }

  useEffect(() => {
    apiGet<CronOtomatisResp>("/api/admin/cron-otomatis")
      .then(terapkan)
      .catch(() => setDimuat(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function kirimAksi(aksi: string, body: Record<string, unknown>, pesanSukses: string) {
    setAksiBusy(aksi);
    try {
      const d = await apiSend<CronOtomatisResp>("/api/admin/cron-otomatis", "POST", body);
      terapkan(d);
      toast.success(pesanSukses);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal menjalankan aksi cron. Coba lagi.");
    }
    setAksiBusy("");
  }

  const buatLink = () =>
    kirimAksi("buat", { aksi: "buat" }, "Link cron dibuat. Salin linknya, lalu ikuti petunjuk cron-job.org di kartu ini.");

  async function doAcakUlang() {
    await kirimAksi(
      "acak-ulang",
      { aksi: "acak-ulang" },
      "Kunci cron dibuat ulang. Perbarui URL di cron-job.org dengan link baru di kartu ini."
    );
    setKonfirmasiAcak(false);
  }

  const toggleAktif = () =>
    kirimAksi(
      "aktif",
      { aksi: "aktif", nilai: !aktif },
      !aktif
        ? "Cron selesai otomatis diaktifkan."
        : "Cron selesai otomatis dinonaktifkan — panggilan cron akan ditolak sampai diaktifkan lagi."
    );

  async function salin() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link cron disalin.");
    } catch {
      // Cadangan untuk WebView lama: pilih teks di kolom, coba perintah
      // salin lama; bila tetap gagal, admin menyalin manual dari teks
      // yang sudah terpilih.
      const el = document.getElementById("link-cron-otomatis") as HTMLInputElement | null;
      el?.focus();
      el?.select();
      let ok = false;
      try {
        ok = document.execCommand("copy");
      } catch {
        ok = false;
      }
      if (ok) toast.success("Link cron disalin.");
      else toast.error("Gagal menyalin otomatis — teks link sudah dipilih, salin manual (tekan lama → Salin).");
    }
  }

  const sibuk = aksiBusy !== "";

  return (
    <div className="card">
      <h2>Cron Eksternal — Selesai Otomatis Presensi</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        Sesi mengajar yang jam selesainya sudah lewat ditandai selesai
        secara otomatis. Agar itu terjadi <b>tepat waktu</b> — bukan hanya
        saat halaman dibuka — layanan cron eksternal memanggil link di
        bawah ini <b>setiap 1 menit</b>. Cron bawaan Vercel hanya berjalan
        sekali sehari, jadi tidak cukup cepat untuk keperluan ini.
      </p>
      <Petunjuk
        steps={[
          <>
            Buka <b>cron-job.org</b>, lalu daftar/masuk (gratis).
          </>,
          <>
            Buka menu <b>Cronjobs → Create cronjob</b>.
          </>,
          <>
            Isi <b>Title</b>: <b>Presensi — Selesai Otomatis</b>.
          </>,
          <>
            Isi <b>URL</b>: tempel link dari kartu ini (tekan tombol{" "}
            <b>Salin</b> di bawah).
          </>,
          <>
            Atur <b>Schedule</b>: <b>Every minute</b> (setiap 1 menit).
          </>,
          <>
            Tekan <b>Save</b>, pastikan status cronjob <b>Enabled</b>, lalu
            klik <b>Run now</b> sekali untuk menguji.
          </>,
          <>
            Kembali ke kartu ini — kolom <b>Terakhir dijalankan</b> terisi
            berarti cron sudah bekerja.
          </>,
        ]}
      />
      <p className="muted">
        <b>Penting:</b> link di kartu ini mengandung kunci rahasia —
        jangan dibagikan ke siapa pun. Bila kunci bocor, tekan{" "}
        <b>Buat Ulang Kunci</b> lalu perbarui URL di cron-job.org dengan
        link yang baru; link lama langsung berhenti bekerja.
      </p>
      {!dimuat ? (
        <p className="muted">Memuat pengaturan cron…</p>
      ) : (
        <>
          <p style={{ marginBottom: 4 }}>
            Status: <b>{aktif ? "Aktif" : "Nonaktif"}</b>
          </p>
          <p className="muted" style={{ marginTop: 0 }}>
            Terakhir dijalankan:{" "}
            {terakhirJalan
              ? `${tampilTerakhirJalan(terakhirJalan)} (menyelesaikan ${terakhirJumlah ?? 0} sesi)`
              : "belum pernah — atur cron di cron-job.org mengikuti petunjuk di atas, lalu jalankan sekali (Run now) untuk menguji."}
          </p>
          {kunciAda && url ? (
            <>
              <label htmlFor="link-cron-otomatis">Link cron (tempel ke cron-job.org)</label>
              <div style={{ display: "flex", gap: 12 }}>
                <input
                  id="link-cron-otomatis"
                  readOnly
                  value={url}
                  onFocus={(e) => e.currentTarget.select()}
                  style={{ flex: 1, minWidth: 0 }}
                />
                <button type="button" className="btn" onClick={salin}>
                  Salin
                </button>
              </div>
              <div className="inline-form" style={{ marginTop: 14 }}>
                <button type="button" className="btn" disabled={sibuk} onClick={toggleAktif}>
                  {aksiBusy === "aktif" ? "Menyimpan…" : aktif ? "Nonaktifkan" : "Aktifkan"}
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  disabled={sibuk}
                  onClick={() => setKonfirmasiAcak(true)}
                >
                  Buat Ulang Kunci
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="muted">Link cron belum dibuat.</p>
              <button type="button" className="btn" disabled={sibuk} onClick={buatLink}>
                {aksiBusy === "buat" ? "Membuat…" : "Buat Link Cron"}
              </button>
            </>
          )}
        </>
      )}
      {konfirmasiAcak && (
        <div
          className="sheet-backdrop"
          onClick={() => aksiBusy !== "acak-ulang" && setKonfirmasiAcak(false)}
        >
          <div
            className="sheet-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Buat ulang kunci cron"
            onClick={(e) => e.stopPropagation()}
          >
            <h2>Buat ulang kunci cron?</h2>
            <p>
              Link cron yang lama <b>langsung berhenti bekerja</b>. Setelah
              ini Anda harus memperbarui URL di cron-job.org dengan link
              baru dari kartu ini — sampai diperbarui, selesai otomatis
              tidak berjalan.
            </p>
            <div className="actions" style={{ marginTop: 16 }}>
              <button
                type="button"
                className="btn ghost"
                disabled={aksiBusy === "acak-ulang"}
                onClick={() => setKonfirmasiAcak(false)}
              >
                Batal
              </button>
              <button
                type="button"
                className="btn danger"
                disabled={aksiBusy === "acak-ulang"}
                onClick={doAcakUlang}
              >
                {aksiBusy === "acak-ulang" ? "Membuat…" : "Buat Ulang Kunci"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
