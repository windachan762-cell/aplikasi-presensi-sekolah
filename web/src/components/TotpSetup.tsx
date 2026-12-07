"use client";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { apiSend } from "@/lib/api";
import { useToast } from "@/components/Toast";
import Petunjuk from "@/components/Petunjuk";
import PasswordInput from "@/components/PasswordInput";

/**
 * Enrollment 2FA TOTP oleh user sendiri: minta rahasia + otpauth URL
 * dari server, lalu tampilkan DUA cara menambahkan akun ke aplikasi
 * autentikator (Google Authenticator dsb.):
 * 1. PINDAI QR — kode QR digambar dari otpauth URL di peramban sendiri
 *    (rahasia tidak pernah dikirim ke layanan QR pihak ketiga);
 * 2. TEMPEL KODE — rahasia teks untuk diketik/ditempel manual.
 * Setelah itu verifikasi 1 kode untuk mengaktifkan.
 */
export default function TotpSetup({ enabled }: { enabled: boolean }) {
  const toast = useToast();
  const [secret, setSecret] = useState("");
  const [otpauthUrl, setOtpauthUrl] = useState("");
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [code, setCode] = useState("");
  const [active, setActive] = useState(enabled);
  // Sinkronkan dengan prop: halaman induk memuat profil secara async,
  // jadi `enabled` bisa berubah false→true SETELAH komponen terpasang.
  // Tanpa ini kartu selamanya menampilkan "belum aktif" untuk akun yang
  // 2FA-nya sudah aktif (bug terbukti pada uji ulang audit 2026-12-06:
  // tombol Nonaktifkan tidak pernah muncul).
  useEffect(() => {
    setActive(enabled);
  }, [enabled]);
  const [busy, setBusy] = useState(false);
  const [showDisable, setShowDisable] = useState(false);
  const [disPassword, setDisPassword] = useState("");
  const [disCode, setDisCode] = useState("");

  // Gambar QR setiap kali otpauth URL baru diterima dari server.
  useEffect(() => {
    if (!otpauthUrl) {
      setQrDataUrl("");
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(otpauthUrl, { width: 220, margin: 1 })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl("");
      });
    return () => {
      cancelled = true;
    };
  }, [otpauthUrl]);

  async function mulai() {
    setBusy(true);
    try {
      const d = await apiSend<{ secret: string; otpauthUrl: string }>(
        "/api/auth/totp/setup",
        "POST",
        {}
      );
      setSecret(d.secret);
      setOtpauthUrl(d.otpauthUrl);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal memulai enrollment 2FA.");
    }
    setBusy(false);
  }

  async function aktifkan(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiSend("/api/auth/totp/confirm", "POST", { code });
      setActive(true);
      setSecret("");
      toast.success("2FA berhasil diaktifkan. Mulai login berikutnya, kode autentikator akan diminta setelah kata sandi.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Kode salah. Coba lagi.");
    }
    setBusy(false);
  }

  async function nonaktifkan(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiSend("/api/auth/totp/disable", "POST", {
        password: disPassword,
        code: disCode,
      });
      setActive(false);
      setShowDisable(false);
      setDisPassword("");
      setDisCode("");
      toast.success("2FA berhasil dinonaktifkan. Login berikutnya cukup email + kata sandi.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal menonaktifkan 2FA.");
    }
    setBusy(false);
  }

  if (active) {
    return (
      <div>
        <p className="muted" style={{ marginTop: 0 }}>
          2FA TOTP akun ini <b>sudah aktif</b> — setelah email + kata sandi benar,
          login meminta kode dari aplikasi autentikator. Sesi perangkat yang
          sudah masuk tetap terpercaya (tidak ditanya berulang).
        </p>
        {!showDisable ? (
          <button
            className="btn ghost"
            onClick={() => setShowDisable(true)}
          >
            Nonaktifkan 2FA
          </button>
        ) : (
          <form onSubmit={nonaktifkan}>
            <p className="muted">
              Untuk menonaktifkan 2FA, masukkan <b>kata sandi akun</b> dan{" "}
              <b>kode autentikator saat ini</b>. Sesi di perangkat lain akan
              dicabut; sesi ini tetap masuk.
            </p>
            <label htmlFor="totp-dis-pwd">Kata sandi akun</label>
            <PasswordInput
              id="totp-dis-pwd"
              required
              autoComplete="current-password"
              value={disPassword}
              onChange={(e) => setDisPassword(e.target.value)}
            />
            <label htmlFor="totp-dis-code" style={{ marginTop: 12 }}>
              Kode autentikator (6 angka)
            </label>
            <input
              id="totp-dis-code"
              className="otp-input"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              maxLength={6}
              value={disCode}
              onChange={(e) => setDisCode(e.target.value.replace(/\D/g, ""))}
            />
            <div
              style={{
                display: "flex",
                gap: 12,
                marginTop: 12,
                flexWrap: "wrap",
              }}
            >
              <button className="btn danger" disabled={busy}>
                {busy ? "Memproses…" : "Nonaktifkan 2FA"}
              </button>
              <button
                type="button"
                className="btn ghost"
                disabled={busy}
                onClick={() => {
                  setShowDisable(false);
                  setDisPassword("");
                  setDisCode("");
                }}
              >
                Batal
              </button>
            </div>
          </form>
        )}
      </div>
    );
  }

  return (
    <div>
      <p className="muted" style={{ marginTop: 0 }}>
        2FA belum aktif untuk akun ini. Aktifkan agar login wajib kode dari
        aplikasi autentikator (Google Authenticator dsb.) setelah kata sandi.
      </p>
      <Petunjuk
        steps={[
          <>
            Tekan tombol <b>Aktifkan 2FA</b> di bawah — kode QR dan kode rahasia
            akan tampil di layar ini.
          </>,
          <>
            <b>Cara pindai QR:</b> buka aplikasi autentikator (mis. Google
            Authenticator) → ketuk tombol tambah (<b>+</b>) → pilih{" "}
            <b>Pindai kode QR</b> → arahkan kamera ke kode QR di layar.
          </>,
          <>
            <b>Cara tempel kode:</b> salin kode rahasia yang tampil → di aplikasi
            autentikator pilih <b>Masukkan kunci penyiapan</b> (input manual) →
            tempel kode itu.
          </>,
          <>
            Masukkan <b>kode 6 angka</b> yang muncul di aplikasi ke kolom
            verifikasi di bawah, lalu tekan <b>Verifikasi &amp; Aktifkan</b>.
          </>,
          <>
            Simpan kode rahasia Anda di tempat yang aman — kode itu menjadi
            cadangan bila HP atau aplikasi autentikator Anda berganti/hilang.
          </>,
        ]}
      />
      {!secret ? (
        <button className="btn" onClick={mulai} disabled={busy}>
          {busy ? "Menyiapkan…" : "Aktifkan 2FA"}
        </button>
      ) : (
        <form onSubmit={aktifkan}>
          <p style={{ marginBottom: 6 }}>
            1. Tambahkan akun di aplikasi autentikator — <b>pindai kode QR</b> ini:
          </p>
          {qrDataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={qrDataUrl}
              alt="Kode QR untuk menambahkan akun ke aplikasi autentikator"
              width={220}
              height={220}
              style={{
                display: "block",
                maxWidth: "100%",
                height: "auto",
                background: "#fff",
                border: "1px solid var(--line)",
                borderRadius: "var(--radius-md)",
                padding: 6,
              }}
            />
          ) : (
            <p className="muted" style={{ fontSize: 13 }}>
              Kode QR sedang disiapkan…
            </p>
          )}
          <p style={{ marginBottom: 6, marginTop: 14 }}>
            atau <b>tempel kode manual</b> ini di aplikasi autentikator
            (pilihan &quot;Masukkan kunci penyiapan&quot;):
          </p>
          <p>
            <code style={{ fontSize: 16, letterSpacing: 1, wordBreak: "break-all" }}>{secret}</code>
          </p>
          <p className="muted" style={{ fontSize: 13 }}>
            Tautan otpauth (untuk aplikasi yang mendukung tempel tautan):{" "}
            <code style={{ wordBreak: "break-all" }}>{otpauthUrl}</code>
          </p>
          <label htmlFor="totp-code">2. Masukkan kode 6 angka yang muncul di aplikasi</label>
          <input
            id="totp-code"
            className="otp-input"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          />
          <button className="btn" style={{ marginTop: 12 }} disabled={busy}>
            {busy ? "Memverifikasi…" : "Verifikasi & Aktifkan"}
          </button>
        </form>
      )}
    </div>
  );
}
