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
import { tanggalPanjang } from "@/lib/format";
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
