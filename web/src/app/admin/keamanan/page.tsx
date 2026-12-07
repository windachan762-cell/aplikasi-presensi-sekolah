"use client";
import { useCallback, useState } from "react";
import { apiGet, apiSend } from "@/lib/api";
import { LoadError, SkeletonCards, useFirstLoad } from "@/components/Loading";
import { useProfile } from "@/lib/useProfile";
import TotpSetup from "@/components/TotpSetup";
import { useToast } from "@/components/Toast";
import type { PasswordChangeRequest } from "@/lib/types";
import { tanggalDariWaktuWIB, tanggalWaktuWIB } from "@/lib/format";

/**
 * Akun & Keamanan: antrean pengajuan ganti sandi guru.
 * ACC/Tolak dikirim ke API route server (/api/admin/password-requests):
 * saat ACC, hash sandi baru diterapkan ke akun guru, semua sesinya
 * dibatalkan, dan hash pada pengajuan dihapus — tidak pernah di browser.
 */
export default function KeamananPage() {
  const { profile, configured } = useProfile({ requireAdmin: true });
  const toast = useToast();
  const [rows, setRows] = useState<PasswordChangeRequest[]>([]);
  const [busyId, setBusyId] = useState("");

  const load = useCallback(async () => {
    const { requests } = await apiGet<{ requests: PasswordChangeRequest[] }>("/api/password-requests");
    setRows(requests);
  }, []);

  const { loading, error, retry } = useFirstLoad(load, configured);

  async function decide(r: PasswordChangeRequest, action: "approve" | "reject") {
    setBusyId(r.id);
    try {
      await apiSend("/api/admin/password-requests", "POST", { id: r.id, action });
      toast.success(
        action === "approve"
          ? `Pengajuan di-ACC — sandi baru ${r.requester_name} aktif.`
          : `Pengajuan ganti sandi ${r.requester_name} ditolak.`
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal memproses pengajuan.");
    }
    setBusyId("");
    load().catch(() => null);
  }

  const pending = rows.filter((r) => r.status === "pending");
  const decided = rows.filter((r) => r.status !== "pending");

  return (
    <>
      <div className="card">
        <h2>Pengajuan ganti sandi — menunggu ACC ({pending.length})</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Sandi lama guru tetap berlaku selama pengajuan menunggu. Setelah
          di-ACC, sandi baru langsung aktif, semua sesi lama guru dibatalkan,
          dan sandi yang diajukan dihapus dari data pengajuan.
        </p>
        {loading && <SkeletonCards rows={2} />}
        {error && <LoadError message={error} onRetry={retry} />}
        {!loading && !error && pending.map((r) => (
          <div key={r.id} className="card" style={{ marginBottom: 10 }}>
            <div className="att-head">
              <div style={{ minWidth: 0 }}>
                <div className="att-name">{r.requester_name}</div>
                <div className="att-sub muted" style={{ fontWeight: 500 }}>{r.email}</div>
              </div>
              <span className="pill pending">Menunggu</span>
            </div>
            <div className="att-meta">
              Diajukan {tanggalWaktuWIB(r.created_at)} WIB ·{" "}
              {r.via === "lupa_sandi" ? "dari halaman lupa sandi" : "dari akun guru"}
            </div>
            <div className="actions">
              <button className="btn ok small" disabled={busyId === r.id} onClick={() => decide(r, "approve")}>ACC — aktifkan sandi baru</button>
              <button className="btn danger small" disabled={busyId === r.id} onClick={() => decide(r, "reject")}>Tolak</button>
            </div>
          </div>
        ))}
        {!loading && !error && pending.length === 0 && <p className="muted">Tidak ada pengajuan menunggu.</p>}
      </div>
      <div className="card">
        <h2>Riwayat keputusan</h2>
        <div className="table-scroll">
          <table className="data">
            <tbody>
              {decided.map((r) => (
                <tr key={r.id}>
                  <td>{r.requester_name}</td>
                  <td>{r.email}</td>
                  <td><span className={`pill ${r.status}`}>{r.status === "approved" ? "Di-ACC" : "Ditolak"}</span></td>
                  <td className="muted">{r.decided_at ? tanggalDariWaktuWIB(r.decided_at) : ""}</td>
                </tr>
              ))}
              {!loading && !error && decided.length === 0 && <tr><td className="muted">Belum ada keputusan.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      <div className="card">
        <h2>Autentikasi 2 faktor (2FA) akun saya</h2>
        <TotpSetup enabled={Boolean(profile?.totp_enabled)} />
      </div>
    </>
  );
}
