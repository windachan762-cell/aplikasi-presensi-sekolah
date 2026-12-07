"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import AuthShell from "@/components/AuthShell";
import PasswordInput from "@/components/PasswordInput";
import { fetchWithTimeout, refreshSessionOnce } from "@/lib/api";
import { estimateAccess, type EffectiveAccess, type Profile } from "@/lib/types";

/**
 * Login persis pola referensi Stitch: langkah 1 email+sandi, langkah 2
 * verifikasi 2FA TOTP. Tanpa pilih peran — akses dasbor guru/admin
 * terdeteksi otomatis mengikuti akun yang masuk.
 */
function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [otp, setOtp] = useState("");
  const [step, setStep] = useState<"sandi" | "otp">("sandi");
  const [pendingToken, setPendingToken] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Pesan khusus bila diarahkan ke sini karena sesi dicabut perangkat lain.
  const [notice] = useState(() =>
    params.get("alasan") === "perangkat-lain"
      ? "Sesi berakhir karena akun masuk di perangkat lain."
      : ""
  );

  function goHome(profile: Profile, access?: EffectiveAccess) {
    // Arah otomatis dari akses efektif: admin → panel admin (admin yang
    // mengajar tetap mendarat di /admin, menu mengajarnya ikut tampil);
    // selain itu → halaman guru.
    const acc = access ?? estimateAccess(profile);
    router.replace(acc.isAdmin ? "/admin" : "/guru");
  }

  // Buka lagi aplikasi dengan sesi yang masih hidup (cookie refresh
  // "Ingat perangkat ini") → langsung masuk dasbor, tanpa form login.
  // Bila sesi sudah mati/dicabut, percobaan ini gagal diam-diam dan
  // form login tampil seperti biasa.
  const resumeTried = useRef(false);
  useEffect(() => {
    if (resumeTried.current) return;
    resumeTried.current = true;
    (async () => {
      const outcome = await refreshSessionOnce();
      if (!outcome.ok) return;
      const me = await fetchWithTimeout("/api/auth/me", {
        credentials: "same-origin",
      }).catch(() => null);
      if (!me || !me.ok) return;
      const data = (await me.json()) as { profile: Profile; access?: EffectiveAccess };
      goHome(data.profile, data.access);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function submitSandi(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ email, password, remember }),
    });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(json.error || "Email atau kata sandi salah.");
      return;
    }
    if (json.needTotp) {
      setPendingToken(json.pendingToken);
      setStep("otp");
      return;
    }
    goHome(json.profile as Profile, json.access as EffectiveAccess | undefined);
  }

  async function submitOtp(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch("/api/auth/verify-totp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ pendingToken, code: otp.trim() }),
    });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(json.error || "Kode autentikasi salah atau kedaluwarsa. Coba lagi.");
      return;
    }
    goHome(json.profile as Profile, json.access as EffectiveAccess | undefined);
  }

  return (
    <AuthShell>
      <div className="step-switch" role="tablist" aria-label="Langkah masuk">
        <button type="button" className={step === "sandi" ? "active" : ""} onClick={() => setStep("sandi")}>
          1. Masuk Akun
        </button>
        <button
          type="button"
          className={step === "otp" ? "active" : ""}
          onClick={() => pendingToken && setStep("otp")}
          aria-disabled={!pendingToken}
        >
          2. Verifikasi 2FA
        </button>
      </div>

      {step === "sandi" ? (
        <form className="login-card" onSubmit={submitSandi}>
          <h2>Masuk ke Akun Anda</h2>
          <p className="muted" style={{ marginTop: 0 }}>
            Masuk dengan email dan kata sandi akun Anda. Dasbor guru atau
            admin akan terbuka otomatis mengikuti akun yang masuk.
          </p>
          {notice && !error && (
            <div className="error" role="alert">{notice}</div>
          )}
          {error && <div className="error">{error}</div>}
          <label htmlFor="email">Email</label>
          <input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="nama@yayasan.sch.id" />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <label htmlFor="password">Kata Sandi</label>
            <Link href="/lupa-sandi" style={{ fontSize: 12, fontWeight: 600, display: "inline-flex", alignItems: "center", minHeight: 48, padding: "0 4px" }}>
              Lupa kata sandi?
            </Link>
          </div>
          <PasswordInput
            id="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            placeholder="Masukkan kata sandi"
          />
          <label
            htmlFor="remember"
            style={{
              display: "flex", gap: 10, alignItems: "flex-start",
              marginTop: 16, cursor: "pointer", fontWeight: 600,
            }}
          >
            <input
              id="remember"
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
              style={{ width: 18, height: 18, marginTop: 1, flex: "0 0 18px", accentColor: "var(--primary)" }}
            />
            <span>
              Ingat perangkat ini
              <span className="muted" style={{ display: "block", fontWeight: 500, fontSize: 12.5 }}>
                {remember
                  ? "Tetap masuk selama 30 hari (diperpanjang otomatis tiap dibuka) — berakhir bila Anda keluar sendiri atau masuk di perangkat lain."
                  : "Sesi hanya berlaku selama aplikasi/browser terbuka; menutupnya mengakhiri sesi."}
              </span>
            </span>
          </label>
          <button className="btn" style={{ width: "100%", marginTop: 18 }} disabled={busy}>
            {busy ? "Memeriksa…" : "Masuk ke Akun →"}
          </button>
        </form>
      ) : (
        <form className="login-card" onSubmit={submitOtp}>
          <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
            <div
              aria-hidden="true"
              style={{
                width: 40, height: 40, flex: "0 0 40px", borderRadius: 12,
                background: "var(--primary-container)", color: "var(--on-primary-container)",
                display: "flex", alignItems: "center", justifyContent: "center",
              }}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                <path d="m9 12 2 2 4-4" />
              </svg>
            </div>
            <div>
              <h2>Kode Autentikator (2FA)</h2>
              <p className="muted" style={{ margin: 0 }}>
                Masukkan 6 digit kode TOTP dari aplikasi autentikator Anda.
              </p>
            </div>
          </div>
          {error && <div className="error" style={{ marginTop: 14 }}>{error}</div>}
          <label htmlFor="otp">Kode 6 Digit</label>
          <input
            id="otp"
            className="otp-input"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            maxLength={6}
            placeholder="000000"
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
          />
          <p className="muted" style={{ fontSize: 12, fontWeight: 600, margin: "6px 0 0" }}>
            {remember
              ? "Perangkat ini diingat selama 30 hari tanpa login ulang."
              : "Sesi hanya berlaku selama aplikasi/browser terbuka (Ingat perangkat ini tidak dicentang)."}
          </p>
          <button className="btn" style={{ width: "100%", marginTop: 18 }} disabled={busy}>
            {busy ? "Memverifikasi…" : "Verifikasi & Masuk"}
          </button>
          <button type="button" className="link-btn" onClick={() => { setStep("sandi"); setError(""); }}>
            ← Kembali ke Email &amp; Sandi
          </button>
        </form>
      )}
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
