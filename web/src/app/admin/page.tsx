"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiGet, refreshSessionOnce } from "@/lib/api";
import { MODE_KEY } from "@/components/Shell";
import { LoadError, SkeletonStats, useFirstLoad } from "@/components/Loading";
import StatTiles from "@/components/StatTiles";
import { NavIcon } from "@/components/Shell";
import LoginHistoryList, {
  type LoginHistoryEntry,
} from "@/components/LoginHistoryList";
import { useProfile } from "@/lib/useProfile";
import {
  computeHonorPeriodeBerjalan,
  type HonorSummary,
} from "@/lib/honor";
import type { ModeGajian } from "@/lib/periode";
import { rp } from "@/lib/format";
import { hariIniWIB } from "@/lib/selesai";

export default function AdminHome() {
  const { profile, access, configured } = useProfile({ requireAdmin: true });
  const [pending, setPending] = useState(0);
  const [teachers, setTeachers] = useState(0);
  const [pwPending, setPwPending] = useState(0);
  const [mine, setMine] = useState<HonorSummary | null>(null);
  const [mineMode, setMineMode] = useState<ModeGajian>("bulanan");
  const [todayMine, setTodayMine] = useState(0);
  // Terdeteksi otomatis: admin ini tertaut ke data guru → juga mengajar.
  const dual = !!access?.canTeach;
  const myTeacherId = access?.teacherId || profile?.teacher_id || null;

  const router = useRouter();
  const [goingTeach, setGoingTeach] = useState<string | null>(null);

  /* Tautan pada kartu "Menu Mengajar": segarkan sesi DULU sebelum
     menavigasi — klaim tch pada access cookie (JWT ≤15 menit) bisa
     basi dan middleware akan memantulkan /guru/** kembali ke /admin.
     Memakai jalur refresh tunggal bersama (refreshSessionOnce), pola
     yang sama seperti saklar mode di Shell. Gagal refresh tidak
     membatalkan navigasi. */
  async function goTeach(href: string) {
    if (goingTeach) return;
    setGoingTeach(href);
    try {
      await refreshSessionOnce();
    } catch {
      /* abaikan — navigasi tetap dicoba */
    }
    router.push(href);
  }

  /* Fungsi saklar mode, dihadirkan DI DALAM kartu Menu Mengajar:
     laporan user menunjukkan tombol switch Admin|Guru tidak terlihat
     sama sekali di perangkatnya (kemungkinan shell basi dari cache
     WebView), jadi perpindahan mode tidak boleh hanya bergantung
     pada switch topbar/sidebar. Tombol ini melakukan hal yang sama
     persis seperti ModeSwitch di Shell: simpan mode "guru" ke
     localStorage, segarkan sesi, lalu pindah ke Beranda Guru —
     sesampainya di sana seluruh tampilan mengikuti mode Guru. */
  async function goModeGuru() {
    if (goingTeach) return;
    setGoingTeach("mode-guru");
    try {
      window.localStorage.setItem(MODE_KEY, "guru");
    } catch {
      /* abaikan — URL /guru sendiri sudah menetapkan mode */
    }
    try {
      await refreshSessionOnce();
    } catch {
      /* abaikan — navigasi tetap dicoba */
    }
    router.push("/guru");
  }

  // Daftar login personal `myLogins` = MILIK ADMIN INI SENDIRI
  // (endpoint personal yang menyaring user_id pemanggil di server)
  // untuk kartu paling bawah "Riwayat Login Saya".
  const [myLogins, setMyLogins] = useState<LoginHistoryEntry[] | null>(null);

  useEffect(() => {
    if (!profile || !configured) return;
    apiGet<{ entries: LoginHistoryEntry[] }>("/api/guru/login-history")
      .then((d) => setMyLogins(d.entries))
      .catch(() => setMyLogins([]));
  }, [profile, configured]);

  const loadOverview = useCallback(async () => {
    const o = await apiGet<{ pendingAttendance: number; activeTeachers: number; pendingPasswordRequests: number }>(
      "/api/admin/overview"
    );
    setPending(o.pendingAttendance);
    setTeachers(o.activeTeachers);
    setPwPending(o.pendingPasswordRequests);
  }, []);
  const firstLoad = useFirstLoad(loadOverview, configured);

  useEffect(() => {
    if (!profile || !configured || !dual || !myTeacherId) return;
    // Bulan & tanggal "hari ini" menurut WIB — konsisten dengan
    // server; tanggal UTC (toISOString) masih kemarin pada pukul
    // 00.00–06.59 WIB.
    const today = hariIniWIB();
    // Honor PERIODE GAJIAN BERJALAN dari server (tanpa kunci bulan
    // buatan klien — kunci "yyyy-mm" ditolak 400 pada mode Per 2
    // Minggu; bug yang sama dengan Beranda Guru 2026-12-07, di sini
    // tertelan diam-diam oleh .catch sehingga kartu tampil kosong).
    computeHonorPeriodeBerjalan(myTeacherId)
      .then((v) => {
        setMine(v);
        setMineMode(v.modeGajian);
      })
      .catch(() => null);
    apiGet<{ attendance: unknown[] }>(
      `/api/attendance?date=${today}&teacher_id=${encodeURIComponent(myTeacherId)}`
    )
      .then((d) => setTodayMine(d.attendance.length))
      .catch(() => null);
  }, [profile, configured, dual, myTeacherId]);

  return (
    <>
      {firstLoad.error && <LoadError message={firstLoad.error} onRetry={firstLoad.retry} />}
      {firstLoad.loading ? (
        <SkeletonStats count={3} />
      ) : (
        <div className="stat-grid">
          <div className="stat"><div className="v">{pending}</div><div className="k">Presensi menunggu verifikasi</div></div>
          <div className="stat"><div className="v">{teachers}</div><div className="k">Guru aktif</div></div>
          <div className="stat"><div className="v">{pwPending}</div><div className="k">Pengajuan ganti sandi menunggu ACC</div></div>
        </div>
      )}
      {dual && (
        <div className="card">
          <h2 style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="nav-ic"><NavIcon name="gradCap" size={21} /></span>
            Menu Mengajar
          </h2>
          <p className="muted" style={{ margin: 0 }}>
            Anda juga mengajar — menu mengajar Anda selalu tersedia di sini.
          </p>
          <div className="teach-grid">
            <button type="button" disabled={goingTeach !== null} onClick={() => goTeach("/guru/absen")}>
              <span className="nav-ic"><NavIcon name="camera" size={21} /></span>
              Presensi
            </button>
            <button type="button" disabled={goingTeach !== null} onClick={() => goTeach("/guru")}>
              <span className="nav-ic"><NavIcon name="home" size={21} /></span>
              Beranda Guru
            </button>
            <button type="button" disabled={goingTeach !== null} onClick={() => goTeach("/guru/riwayat")}>
              <span className="nav-ic"><NavIcon name="history" size={21} /></span>
              Riwayat Saya
            </button>
            <button type="button" disabled={goingTeach !== null} onClick={() => goTeach("/guru/honor")}>
              <span className="nav-ic"><NavIcon name="wallet" size={21} /></span>
              Honor Saya
            </button>
          </div>
          <button
            type="button"
            className="btn ghost teach-mode-btn"
            disabled={goingTeach !== null}
            onClick={goModeGuru}
          >
            <NavIcon name="gradCap" size={19} />
            Beralih ke Mode Guru
          </button>
        </div>
      )}
      {pending > 0 && (
        <div className="card">
          <h2>Antrean verifikasi</h2>
          <p className="muted">Ada presensi dengan foto bukti yang menunggu keputusan Anda.</p>
          <Link className="btn" href="/admin/verifikasi">Buka Verifikasi</Link>
        </div>
      )}
      {dual && (
        <div className="card" style={{ background: "var(--navy)", color: "#dfe7ee" }}>
          <h2 style={{ color: "#fff" }}>Ringkasan mengajar Anda</h2>
          <StatTiles
            dark
            items={[
              { icon: "calendar", value: todayMine, label: "Sesi Hari Ini" },
              {
                icon: "layers",
                value: mine ? mine.totalJp : "—",
                label:
                  mineMode === "dua_mingguan"
                    ? "JP Disetujui Periode Ini"
                    : "JP Disetujui Bulan Ini",
              },
              {
                icon: "wallet",
                value: mine ? rp(mine.total) : "—",
                label: "Estimasi Honor Pribadi",
                highlight: true,
              },
            ]}
          />
          <div className="actions">
            <Link className="btn gold" href="/guru/absen">Presensi Mengajar</Link>
            <Link className="btn ghost" href="/guru/honor">Slip Honor Saya</Link>
          </div>
        </div>
      )}
      <div className="card">
        <h2>Jalan pintas</h2>
        <div className="shortcut-grid">
          <Link href="/admin/guru">
            <span className="nav-ic"><NavIcon name="users" size={21} /></span>
            Data Guru &amp; Mapel
          </Link>
          <Link href="/admin/mapel">
            <span className="nav-ic"><NavIcon name="book" size={21} /></span>
            Setting Mapel — katalog mapel SMP &amp; SMA
          </Link>
          <Link href="/admin/jabatan">
            <span className="nav-ic"><NavIcon name="award" size={21} /></span>
            Setting Jabatan — katalog jabatan guru
          </Link>
          <Link href="/admin/honor">
            <span className="nav-ic"><NavIcon name="banknote" size={21} /></span>
            Tarif per JP, tunjangan, bonus &amp; potongan
          </Link>
          <Link href="/admin/slip">
            <span className="nav-ic"><NavIcon name="wallet" size={21} /></span>
            Slip Gaji Guru — pratinjau &amp; unduh PDF per guru
          </Link>
          <Link href="/admin/libur">
            <span className="nav-ic"><NavIcon name="calendar" size={21} /></span>
            Libur — tetapkan periode libur, presensi baru tertutup selama libur
          </Link>
          <Link href="/admin/jadwal">
            <span className="nav-ic"><NavIcon name="calendar" size={21} /></span>
            Jadwal Pelajaran — unggah &amp; hapus PDF jadwal untuk guru
          </Link>
          <Link href="/admin/rekap">
            <span className="nav-ic"><NavIcon name="table" size={21} /></span>
            Rekap bulanan &amp; export Excel
          </Link>
          <Link href="/admin/riwayat">
            <span className="nav-ic"><NavIcon name="history" size={21} /></span>
            Riwayat Presensi Semua Guru — presensi seumur per guru
          </Link>
          <Link href="/admin/keamanan">
            <span className="nav-ic"><NavIcon name="key" size={21} /></span>
            Akun &amp; Keamanan (ACC ganti sandi)
          </Link>
          <Link href="/admin/backup">
            <span className="nav-ic"><NavIcon name="database" size={21} /></span>
            Backup &amp; Data — unduh, pulihkan &amp; hapus data
          </Link>
        </div>
      </div>
      {/* Kartu personal admin — SENGAJA paling bawah Beranda (satu
          tempat dengan kartu yang sama di Beranda Guru): isinya
          SELALU hanya login akun yang sedang masuk. */}
      <div className="card">
        <h2 style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span className="nav-ic"><NavIcon name="history" size={21} /></span>
          Riwayat Login Saya
        </h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Hanya login ke <b>akun Anda sendiri</b> — nama perangkat,
          jenisnya, browser, dan alamat IP-nya — agar Anda bisa memeriksa
          perangkat mana saja yang pernah masuk ke akun Anda.
        </p>
        {myLogins === null ? (
          <p className="muted">Memuat riwayat login…</p>
        ) : myLogins.length === 0 ? (
          <p className="muted">
            Belum ada riwayat login tercatat. Pencatatan dimulai sejak fitur ini aktif.
          </p>
        ) : (
          <>
            <LoginHistoryList entries={myLogins.slice(0, 10)} />
            <p className="muted login-foot">
              Menampilkan 10 login terakhir · Riwayat tersimpan 60 hari, lalu terhapus otomatis.
            </p>
          </>
        )}
      </div>
    </>
  );
}
