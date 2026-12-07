"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { apiGet } from "@/lib/api";
import { LoadError, SkeletonStats } from "@/components/Loading";
import { NavIcon } from "@/components/Shell";
import StatTiles from "@/components/StatTiles";
import LoginHistoryList, {
  type LoginHistoryEntry,
} from "@/components/LoginHistoryList";
import { PiketBadge } from "@/components/Piket";
import LiburBanner, { useLiburAktif } from "@/components/LiburBanner";
import { SelesaiSesiButton } from "@/components/SelesaiSesi";
import { useProfile } from "@/lib/useProfile";
import {
  computeHonorPeriodeBerjalan,
  type HonorSummary,
} from "@/lib/honor";
import type { ModeGajian } from "@/lib/periode";
import { rp, tanggalPanjang } from "@/lib/format";
import { hariIniWIB, jamTitik, selesaiEfektif, sisaWaktuText } from "@/lib/selesai";
import type { Assignment, Attendance } from "@/lib/types";

type TodayRow = Attendance & { mapel: string };

export default function GuruHome() {
  const { profile, access, configured } = useProfile({ requireTeach: true });
  // Ringkasan dimuat PER BAGIAN (honor & sesi hari ini terpisah):
  // satu sub-permintaan yang gagal/lambat TIDAK boleh mengosongkan
  // seluruh Beranda — bagian lain tetap tampil dan yang gagal punya
  // tombol Coba Lagi sendiri (perbaikan bug 2026-12-07).
  const [honor, setHonor] = useState<HonorSummary | null>(null);
  const [honorMode, setHonorMode] = useState<ModeGajian>("bulanan");
  const [honorBelumMulai, setHonorBelumMulai] = useState(false);
  const [honorPeriodeDari, setHonorPeriodeDari] = useState("");
  const [honorState, setHonorState] = useState<"loading" | "ok" | "error">("loading");
  const [honorKey, setHonorKey] = useState(0);
  const [todayRows, setTodayRows] = useState<TodayRow[]>([]);
  const [todayState, setTodayState] = useState<"loading" | "ok" | "error">("loading");
  const [todayKey, setTodayKey] = useState(0);
  const [loadKey, setLoadKey] = useState(0);
  // Detak tampilan 30 detik: sisa waktu & status 'otomatis' diperbarui
  // di perangkat saja (tanpa polling jaringan) agar kartu berlangsung
  // berubah sendiri tepat saat jam sesi berakhir.
  const [tick, setTick] = useState(() => Date.now());

  // Riwayat login milik guru ini sendiri (endpoint selalu menyaring
  // user_id pemanggil di server) untuk kartu "Riwayat Login Saya" di
  // bagian paling bawah Beranda — satu-satunya tempat kartu ini
  // tampil untuk guru (tidak lagi di Pengaturan, keputusan user).
  const [logins, setLogins] = useState<LoginHistoryEntry[] | null>(null);

  useEffect(() => {
    if (!profile || !configured) return;
    apiGet<{ entries: LoginHistoryEntry[] }>("/api/guru/login-history")
      .then((d) => setLogins(d.entries))
      .catch(() => setLogins([]));
  }, [profile, configured]);

  // Jabatan guru ini sendiri — diambil dari profile.positions
  // (/api/auth/me menyaring teacher_positions milik data guru akun
  // ini di server). JANGAN memanggil /api/teacher-positions tanpa
  // ?teacher_id= di sini: untuk pemanggil admin endpoint itu
  // mengembalikan jabatan SEMUA guru, sehingga kartu sambutan
  // sempat menampilkan seluruh katalog (bug 2026-12-07).
  const myPositions = profile?.positions ?? [];

  useEffect(() => {
    const t = setInterval(() => setTick(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  // Honor PERIODE GAJIAN BERJALAN: kunci TIDAK dibentuk di klien —
  // server yang menurunkan periode aktif dari mode & jangkar
  // tersimpan. (Membentuk kunci bulan "yyyy-mm" di sini adalah bug
  // 2026-12-07: pada mode Per 2 Minggu server menjawab 400 dan
  // seluruh ringkasan Beranda gagal dimuat.)
  useEffect(() => {
    if (!profile || !configured) return;
    let cancelled = false;
    setHonorState("loading");
    computeHonorPeriodeBerjalan(access?.teacherId || profile.teacher_id || profile.id)
      .then((v) => {
        if (cancelled) return;
        setHonor(v);
        setHonorMode(v.modeGajian);
        setHonorBelumMulai(!!v.belumMulai);
        setHonorPeriodeDari(v.periode?.dari || "");
        setHonorState("ok");
      })
      .catch(() => {
        if (!cancelled) setHonorState("error");
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile, configured, honorKey, loadKey]);

  // Sesi hari ini (daftar presensi + label mapel) — dimuat terpisah
  // dari honor agar kegagalannya tidak menenggelamkan ringkasan.
  useEffect(() => {
    if (!profile || !configured) return;
    let cancelled = false;
    setTodayState("loading");
    const today = hariIniWIB();
    Promise.all([
      apiGet<{ attendance: Attendance[] }>(`/api/attendance?date=${today}`),
      apiGet<{ assignments: Assignment[] }>("/api/assignments"),
    ])
      .then(([{ attendance }, { assignments }]) => {
        if (cancelled) return;
        const map = new Map(assignments.map((a) => [a.id, `${a.jenjang} — ${a.subject}`]));
        setTodayRows(
          attendance.map((r) => ({
            ...r,
            // Mapel sesi piket milik guru yang diganti — daftar mapel
            // sendiri tidak memuatnya, jadi pakai label join dari server.
            mapel: map.get(r.assignment_id || "") || r.mapel_label || "—",
          }))
        );
        setTodayState("ok");
      })
      .catch(() => {
        if (!cancelled) setTodayState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [profile, configured, todayKey, loadKey]);

  // Sesi hari ini yang masih berlangsung: belum ditandai selesai,
  // akhir terencananya belum lewat (status efektif dihitung ulang tiap
  // detak), dan tidak ditolak admin.
  const ongoing = todayRows.filter(
    (r) => r.status !== "tolak" && selesaiEfektif(r, tick) === null
  );

  // Pengumuman LIBUR (fitur 2026-12-07): tampil paling atas selama
  // libur berlangsung; tombol presensi di kartu sambutan dinonaktifkan
  // (server tetap menolak POST presensi baru selama libur).
  const liburAktif = useLiburAktif();

  return (
    <>
      {liburAktif && <LiburBanner libur={liburAktif} />}
      <div className="card">
        <h2>Assalamu’alaikum, {profile?.full_name || "Bapak/Ibu Guru"}</h2>
        {myPositions.length > 0 && (
          <p className="muted" style={{ marginTop: 0 }}>
            Jabatan: <b>{myPositions.join(", ")}</b>
          </p>
        )}
        <p className="muted" style={{ marginTop: 0 }}>
          Satu kiriman presensi untuk satu sesi mengajar — foto bukti mengajar{" "}
          <b>wajib dilampirkan</b>; tanpa foto, presensi tidak bisa dikirim.
        </p>
        <div className="actions">
          {liburAktif ? (
            <>
              <button type="button" className="btn gold" disabled>
                Presensi Mengajar
              </button>
              <button type="button" className="btn ghost" disabled>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                  <NavIcon name="swap" size={18} /> Presensi Piket
                </span>
              </button>
            </>
          ) : (
            <>
              <Link className="btn gold" href="/guru/absen">
                Presensi Mengajar
              </Link>
              <Link className="btn ghost" href="/guru/piket">
                <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                  <NavIcon name="swap" size={18} /> Presensi Piket
                </span>
              </Link>
            </>
          )}
          <Link className="btn ghost" href="/guru/slip">
            <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
              <NavIcon name="banknote" size={18} /> Slip Gaji Saya
            </span>
          </Link>
        </div>
        <p className="muted" style={{ marginBottom: 0 }}>
          Menggantikan guru lain yang berhalangan? Pakai <b>Presensi Piket</b> — honor
          sesi pengganti tercatat terpisah sebagai “Honor Guru Piket” di slip Anda.
        </p>
      </div>
      {/* Menu pemintasan guru — meniru pola "Jalan pintas" Beranda
          Admin (permintaan user 2026-12-07): guru juga punya jalan
          pintas ke menu-menu utamanya, bukan hanya admin. */}
      <div className="card">
        <h2>Jalan pintas</h2>
        <div className="shortcut-grid">
          <Link href="/guru/absen">
            <span className="nav-ic"><NavIcon name="camera" size={21} /></span>
            Presensi Mengajar
          </Link>
          <Link href="/guru/piket">
            <span className="nav-ic"><NavIcon name="swap" size={21} /></span>
            Presensi Piket
          </Link>
          <Link href="/guru/riwayat">
            <span className="nav-ic"><NavIcon name="history" size={21} /></span>
            Riwayat Presensi
          </Link>
          <Link href="/guru/honor">
            <span className="nav-ic"><NavIcon name="wallet" size={21} /></span>
            Slip Honor
          </Link>
          <Link href="/guru/slip">
            <span className="nav-ic"><NavIcon name="banknote" size={21} /></span>
            Slip Gaji
          </Link>
          <Link href="/guru/jadwal">
            <span className="nav-ic"><NavIcon name="calendar" size={21} /></span>
            Jadwal Pelajaran
          </Link>
          <Link href="/guru/pengaturan">
            <span className="nav-ic"><NavIcon name="gear" size={21} /></span>
            Pengaturan
          </Link>
        </div>
      </div>
      {todayState === "ok" && ongoing.length > 0 && (
        <div className="card">
          <h2>Sesi Berlangsung</h2>
          <p className="muted" style={{ marginTop: 0 }}>
            Tekan <b>Selesai</b> bila jam pelajaran tuntas. Bila tidak ditekan, sesi
            selesai <b>otomatis</b> saat jamnya berakhir. Berkendala di tengah kelas? Tekan
            <b> Tidak Selesai</b> — sesi diakhiri lebih awal dengan alasan, honor dihitung
            dari JP yang dijalankan.
          </p>
          {ongoing.map((r) => (
            <div key={r.id} className="att-card live-card">
              <div className="att-body">
                <div className="att-head">
                  <div style={{ minWidth: 0 }}>
                    <div className="att-name">{r.mapel}</div>
                    <div className="att-sub">
                      Pukul <span className="mono">{jamTitik(r.start_time)}–{jamTitik(r.end_time)}</span> WIB · {r.jp} JP
                      {r.room ? <> · Ruang {r.room}</> : null}
                    </div>
                  </div>
                  <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
                    <span className="pill live">Berlangsung</span>
                    <PiketBadge sesi={r} />
                  </span>
                </div>
                <div className="chip-row">
                  <span className="chip">
                    Berakhir pukul <b className="mono">{jamTitik(r.end_time)}</b> WIB · {sisaWaktuText(r.date, r.end_time, tick)}
                  </span>
                  {r.jenis === "piket" && r.guru_diganti_nama ? (
                    <span className="chip">Menggantikan <b>{r.guru_diganti_nama}</b></span>
                  ) : null}
                  {r.material ? (
                    <span className="chip">Materi <b>{r.material}</b></span>
                  ) : null}
                </div>
                <div className="actions">
                  <SelesaiSesiButton sesi={r} mapel={r.mapel} onSelesai={() => setLoadKey((k) => k + 1)} />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      {honorState === "ok" && honorBelumMulai && (
        <div className="notice" role="status">
          Periode gajian belum dimulai — periode pertama dimulai{" "}
          {honorPeriodeDari ? tanggalPanjang(honorPeriodeDari) : ""}. Angka
          honor di bawah adalah periode pertama itu.
        </div>
      )}
      {honorState === "error" && (
        <LoadError
          message="Gagal memuat ringkasan honor. Periksa koneksi internet Anda, lalu coba lagi."
          onRetry={() => setHonorKey((k) => k + 1)}
        />
      )}
      {todayState === "error" && (
        <LoadError
          message="Gagal memuat sesi hari ini. Periksa koneksi internet Anda, lalu coba lagi."
          onRetry={() => setTodayKey((k) => k + 1)}
        />
      )}
      {honorState === "loading" && todayState === "loading" ? (
        <SkeletonStats count={3} />
      ) : (
        <StatTiles
          items={[
            {
              icon: "calendar",
              value: todayState === "ok" ? todayRows.length : "—",
              label: "Sesi Hari Ini",
            },
            {
              icon: "layers",
              value: honor ? honor.totalJp : "—",
              // Label mengikuti mode gajian AKTIF dari server: pada
              // mode Per 2 Minggu angka ini honor PERIODE berjalan,
              // bukan sebulan — menyebutnya "Bulan Ini" menyesatkan.
              label:
                honorMode === "dua_mingguan"
                  ? "JP Disetujui Periode Ini"
                  : "JP Disetujui Bulan Ini",
            },
            ...(honor && honor.jpPiket > 0
              ? [
                  {
                    icon: "swap",
                    value: honor.jpPiket,
                    label:
                      honorMode === "dua_mingguan"
                        ? "JP Piket Periode Ini"
                        : "JP Piket Bulan Ini",
                  },
                ]
              : []),
            {
              icon: "wallet",
              value: honor ? rp(honor.total) : "—",
              label:
                honorMode === "dua_mingguan"
                  ? "Estimasi Honor Periode Ini"
                  : "Estimasi Honor Bulan Ini",
              highlight: true,
            },
          ]}
        />
      )}
      <div className="card">
        <h2>Cara presensi</h2>
        <ol style={{ margin: 0, paddingLeft: 20 }}>
          <li>Pilih kelas &amp; mata pelajaran yang Bapak/Ibu ajar.</li>
          <li>Isi pukul mulai &amp; selesai mengajar — jumlah JP terhitung otomatis dari durasi (tetap bisa disesuaikan).</li>
          <li>Lampirkan foto bukti mengajar, lalu kirim. Admin akan memverifikasi (ACC/Tolak).</li>
          <li>Setelah jam pelajaran berakhir, tekan <b>Selesai</b> pada sesi yang berlangsung — atau biarkan selesai otomatis.</li>
          <li>Menggantikan guru lain yang berhalangan? Gunakan tombol <b>Presensi Piket</b> di atas — pilih guru yang digantikan dan isi alasannya; honor masuk baris “Honor Guru Piket”.</li>
        </ol>
      </div>
      {/* Kartu Riwayat Login Saya SENGAJA di bagian PALING BAWAH
          Beranda (keputusan user): info keamanan akun tidak mengganggu
          alur presensi di atas, dan hanya tampil di sini — tidak lagi
          di Pengaturan. */}
      <div className="card">
        <h2 style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span className="nav-ic"><NavIcon name="history" size={21} /></span>
          Riwayat Login Saya
        </h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Setiap login <b>berhasil</b> ke akun Anda tercatat di sini — nama
          perangkat, jenisnya, browser, dan alamat IP-nya — agar Anda bisa
          memeriksa perangkat mana saja yang pernah masuk. Bila ada login
          yang <b>tidak Anda kenal</b>, segera ganti kata sandi lewat
          Pengaturan dan hubungi admin.
        </p>
        {logins === null ? (
          <p className="muted">Memuat riwayat login…</p>
        ) : logins.length === 0 ? (
          <p className="muted">
            Belum ada riwayat login tercatat. Pencatatan dimulai sejak fitur ini aktif.
          </p>
        ) : (
          <>
            <LoginHistoryList entries={logins.slice(0, 10)} />
            <p className="muted login-foot">
              Menampilkan 10 login terakhir · Riwayat tersimpan 60 hari, lalu terhapus otomatis.
            </p>
          </>
        )}
      </div>
    </>
  );
}
