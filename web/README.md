# Absensi & Gaji Guru — YPP Iqomatur Risalah Daringan

Web absensi kehadiran guru (wajib foto bukti) + honor per JP, siap deploy ke
**Vercel gratisan**. Backend:

- **Database: Turso** (libSQL/SQLite) — database proyek ini sudah dibuat:
  `data-absensi-guru` (`libsql://data-absensi-guru-qomaturisalah.aws-ap-southeast-1.turso.io`)
- **Login + 2FA buatan sendiri di aplikasi** (email + sandi bcrypt, TOTP
  otplib, sesi cookie httpOnly) — Turso hanya database, tidak ada Auth bawaan
- **Foto bukti: Vercel Blob privat** (fallback folder lokal saat dev)

Tampilan responsif mobile-first dan bisa dipasang sebagai PWA — cocok
dibungkus menjadi APK (WebView / TWA) sesudah online.

## Fitur

- **Login 1 kali** per perangkat: email + kata sandi + **2FA TOTP** (bila
  diaktifkan). Sesi = access cookie singkat (15 menit) + refresh cookie
  panjang (30 hari, hash-nya di tabel `sessions`) — membuka lagi langsung
  masuk, tanpa pilih peran. **Akses terdeteksi otomatis dari data akun**:
  role `admin` → panel admin; akun yang **tertaut ke data guru**
  (`teacher_id`) → bisa absen mengajar. Admin yang tertaut ke data guru
  otomatis mendapat panel admin + menu mengajar + ringkasan honor pribadi
  ("Admin + Mengajar") — tidak ada lagi peran manual `admin_guru` (akun
  lama ber-role itu tetap berfungsi: diperlakukan sebagai admin, akses
  mengajarnya mengikuti tautan gurunya). Rute terpisah
  `/admin/...` dan `/guru/...`. 2FA diaktifkan sendiri oleh tiap user dari
  menu Ganti Sandi & 2FA / Akun & Keamanan (enrollment TOTP, kode pertama
  untuk verifikasi).
- **Guru**: absen wajib foto (Vercel Blob privat, prefix `bukti/`), pilih
  mapel/kelas dari daftar ajarnya, jam mulai & selesai mengajar (1 JP = 45
  menit, JP otomatis dari durasi, bisa disesuaikan), materi, jam absen
  tercatat otomatis (jam:menit WIB). Riwayat + slip honor pribadi.
- **Admin**: antrean verifikasi absensi + foto bukti (ACC/Tolak — hanya
  yang di-ACC masuk hitungan), CRUD guru + mapel ajar + akun login, tarif
  per JP (bawaan Rp10.000), tunjangan jabatan, bonus & potongan per guru
  per bulan.
- **Ganti sandi pintar**: guru mengajukan (dari akun atau halaman lupa
  sandi) → sandi baru disimpan **terhash**, status menunggu, sandi lama
  tetap berlaku, guru diberi tahu "Silakan hubungi admin web untuk meminta
  ACC penggantian sandi Anda" → admin ACC/Tolak di menu Akun & Keamanan →
  hash baru diterapkan ke akun, semua sesi lama guru dibatalkan, dan hash
  pada pengajuan dihapus.
- **Foto aman**: yang tersimpan di database hanya pathname Blob; foto hanya
  disajikan lewat route terautentikasi `/api/foto/[id absensi]` (guru
  pemilik atau admin) — tidak ada URL publik langsung.
- **Rekap & export .xlsx persis format `DH_NOV-DES.xlsx`**: judul 2 baris,
  kolom No | Nama Guru | Kelas | Bid. Study | Tanggal 1–31 | Jumlah JP |
  Tunjangan Jabatan | Jumlah Honor | Total, kepala hijau `#70AD47`, baris
  nomor kuning, kolom Minggu merah, nama guru merge per guru, format
  akuntansi id-ID, baris JUMLAH TOTAL, tanda tangan Grujugan /
  K. BAIHAQI ZAINI.

## Variabel lingkungan

| Nama | Isi |
| --- | --- |
| `TURSO_DATABASE_URL` | `libsql://data-absensi-guru-qomaturisalah.aws-ap-southeast-1.turso.io` |
| `TURSO_AUTH_TOKEN` | Token database Turso (rahasia — dari dashboard Turso) |
| `BLOB_READ_WRITE_TOKEN` | Token Vercel Blob (otomatis bila Blob store dibuat dari proyek Vercel) |
| `AUTH_SECRET` | String acak panjang (≥32 karakter) untuk menandatangani token sesi |

Contoh lengkap ada di `.env.example`. Token TIDAK ditulis di README ini —
sampaikan/isi lewat jalur aman (dashboard Vercel / `.env.local`), jangan
lewat chat atau commit.

## Langkah deploy (langkah demi langkah)

### 1. Database Turso (sudah dibuat)

Database `data-absensi-guru` sudah ada. Yang masih perlu:

1. Buka https://turso.tech → database **data-absensi-guru** → buat token
   (Create Token) untuk `TURSO_AUTH_TOKEN`.
2. Jalankan skema + seed (pilih salah satu cara):
   - **Turso Dashboard → SQL Runner**: tempel isi `turso/schema.sql` →
     Run, lalu `turso/seed.sql` → Run (17 guru + 33 mapel dari file
     DH_NOV-DES masuk sebagai data awal), atau
   - **CLI**: `turso db shell data-absensi-guru < turso/schema.sql` lalu
     yang sama untuk `turso/seed.sql`.

### 2. Buat akun admin pertama

```bash
cp .env.example .env.local   # isi TURSO_AUTH_TOKEN & AUTH_SECRET
npm install
npm run buat-admin           # interaktif: email, nama, sandi, admin mengajar?
```

### 3. Buat Blob store untuk foto bukti

Di dashboard Vercel proyek ini: **Storage → Create Database → Blob** →
hubungkan ke proyek. `BLOB_READ_WRITE_TOKEN` terisi otomatis sebagai
environment variable. (Tanpa langkah ini aplikasi tetap jalan saat dev
lokal dengan menyimpan foto ke `public/uploads/` — tidak untuk produksi.)

### 4. Hubungkan ke GitHub & Vercel

1. Push folder proyek ini ke repositori GitHub.
2. https://vercel.com → **Add New → Project** → impor repositori itu.
3. Di **Environment Variables** isi: `TURSO_DATABASE_URL`,
   `TURSO_AUTH_TOKEN`, `AUTH_SECRET` (Blob dari langkah 3 otomatis).
4. **Deploy**. Vercel memberi alamat `https://nama-proyek.vercel.app`.

### 5. Buat akun guru & aktifkan 2FA

- Guru hasil seed belum punya akun: admin masuk → **Data Guru & Mapel** →
  pada baris guru isi email + sandi akun → **Simpan**. Guru langsung bisa
  masuk dengan email + sandi itu.
- Tiap user mengaktifkan 2FA sendiri setelah masuk: guru lewat menu
  **Ganti Sandi & 2FA**, admin lewat **Akun & Keamanan** — pindai/ketik
  kunci TOTP ke aplikasi autentikator, masukkan 1 kode, selesai. Login
  berikutnya meminta kode TOTP setelah kata sandi.

### 6. Cek setelah deploy

- Buka alamat Vercel → masuk sebagai admin → guru hasil seed tampil di
  Data Guru.
- Masuk sebagai guru → absen dengan foto → kembali sebagai admin →
  verifikasi (ACC) → buka Rekap → unduh `.xlsx` dan bandingkan dengan file
  contoh.

## Menjalankan lokal

```bash
cp .env.example .env.local   # isi token Turso & AUTH_SECRET
npm install
npm run dev                  # http://localhost:3000
npm run build                # build produksi (tetap lolos tanpa env asli)
```

Tanpa `BLOB_READ_WRITE_TOKEN`, foto dev lokal disimpan ke
`public/uploads/bukti/` (fallback otomatis). Tanpa `TURSO_DATABASE_URL`,
dipakai file SQLite lokal `local-dev.db` dan halaman menampilkan
pemberitahuan "belum dikonfigurasi".

## Struktur

```
src/app/login, lupa-sandi     gerbang masuk + pengajuan sandi tanpa masuk
src/app/guru/...              beranda, absen (foto+jam), riwayat, slip honor, ganti sandi & 2FA
src/app/admin/...             ringkasan, verifikasi, data guru, honor, rekap, keamanan
src/app/api/auth/...          login, verify-totp, refresh, logout, me, enrollment TOTP
src/app/api/...               profiles, assignments, attendance, adjustments,
                              settings, honor, rekap, password-requests
src/app/api/export            unduh .xlsx rekap (admin saja)
src/app/api/foto/[id]         sajikan foto bukti (hanya pemilik/admin)
src/app/api/admin/password-requests  ACC/Tolak ganti sandi
src/lib/db.ts                 klien Turso (libSQL)
src/lib/auth-server.ts        bcrypt, TOTP, sesi (tabel sessions)
src/lib/auth-token.ts         JWT HS256 (access & token tantangan TOTP)
src/lib/blob.ts               Vercel Blob privat + fallback lokal
src/lib/rekapExcel.ts         pembangun .xlsx persis format DH_NOV-DES.xlsx (exceljs)
turso/schema.sql              tabel users, teaching_assignments, attendance,
                              adjustments, settings, password_change_requests, sessions
turso/seed.sql                17 guru + 33 mapel dari file contoh
scripts/buat-admin.mjs        buat akun admin pertama (npm run buat-admin)
public/manifest.webmanifest   PWA (siap dibungkus APK)
```

## Catatan keamanan

- `TURSO_AUTH_TOKEN`, `BLOB_READ_WRITE_TOKEN`, dan `AUTH_SECRET` hanya
  dipakai di server — jangan pernah memakai awalan `NEXT_PUBLIC_` untuk
  ketiganya, dan jangan commit `.env.local`.
- Kata sandi tersimpan sebagai hash bcrypt; token refresh sesi tersimpan
  sebagai hash SHA-256 di tabel `sessions` dan bisa dicabut (logout /
  ganti sandi).
- Sandi baru pada pengajuan ganti sandi tersimpan **terhash** hanya sampai
  admin memutuskan, lalu hash-nya dihapus dari baris pengajuan.
- Foto bukti tersimpan di Blob **privat**; yang bisa melihat hanya guru
  pemiliknya dan admin, lewat route `/api/foto/[id]` yang memeriksa sesi.

## Logo sekolah

Logo resmi (emblem SMP Cendekia Daringan) menjadi logo bawaan aplikasi di
`public/logo-sekolah.png` dan tampil di halaman depan, login, lupa sandi,
serta bilah samping admin & guru lewat route publik `GET /api/logo`.
Admin dapat menggantinya dari Panel Admin → Rekap & Export → kartu
**Logo Sekolah** (unggah PNG/JPG/WEBP/SVG maks. 2 MB, atau kembalikan ke
logo bawaan). Logo hasil gantian disimpan di Vercel Blob dan path-nya
dicatat di `settings.logo_path`, sehingga langsung berlaku di semua
halaman tanpa redeploy.
