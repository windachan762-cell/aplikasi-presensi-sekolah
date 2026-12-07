"use client";
import { useState } from "react";
import Link from "next/link";
import AuthShell from "@/components/AuthShell";
import PasswordInput from "@/components/PasswordInput";
import { useToast } from "@/components/Toast";

/**
 * Pengajuan ganti sandi TANPA masuk. Masuk antrean ACC admin yang sama
 * (POST /api/password-requests, via='lupa_sandi'). Sandi baru disimpan
 * TERHASH di server; sandi lama tetap berlaku sampai admin meng-ACC;
 * setelah ACC, sandi baru yang diajukan ini aktif dan semua sesi lama
 * guru dibatalkan.
 */
export default function LupaSandiPage() {
  const toast = useToast();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await fetch("/api/password-requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, newPassword }),
    }).catch(() => null);
    const json = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (!res || !res.ok) {
      toast.error((json as { error?: string }).error || "Pengajuan gagal terkirim. Periksa koneksi lalu coba lagi.");
      return;
    }
    toast.success("Pengajuan ganti sandi berhasil dikirim — menunggu ACC admin.");
    setDone(true);
  }

  return (
    <AuthShell>
      <form className="login-card" onSubmit={submit}>
        <h2>Ajukan Ganti Kata Sandi</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Sandi lama tetap aktif sampai admin menyetujui (ACC) pengajuan Anda.
        </p>
        {done ? (
          <div className="notice" style={{ marginBottom: 0 }}>
            Pengajuan terkirim — silakan hubungi admin web untuk meminta ACC
            penggantian sandi Anda. Kata sandi lama Anda tetap berlaku sampai
            pengajuan di-ACC admin.
          </div>
        ) : (
          <>
            <label htmlFor="nama">Nama lengkap</label>
            <input id="nama" required value={name} onChange={(e) => setName(e.target.value)} />
            <label htmlFor="email">Email Akun</label>
            <input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            <label htmlFor="baru">Sandi Baru yang Diajukan</label>
            <PasswordInput id="baru" required minLength={8} placeholder="Minimal 8 karakter" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" />
            <button className="btn" style={{ width: "100%", marginTop: 18 }} disabled={busy}>
              {busy ? "Mengirim…" : "Kirim Pengajuan"}
            </button>
          </>
        )}
        <p style={{ textAlign: "center", marginBottom: 0 }}>
          <Link href="/login" style={{ display: "inline-flex", alignItems: "center", minHeight: 48, padding: "0 8px" }}>← Kembali ke Masuk Akun</Link>
        </p>
      </form>
    </AuthShell>
  );
}
