package id.yppiqomatur.absensi;

import android.Manifest;
import android.animation.ValueAnimator;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewGroup;
import android.view.animation.DecelerateInterpolator;
import android.view.animation.LinearInterpolator;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.core.content.FileProvider;

import com.google.firebase.messaging.FirebaseMessaging;

import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;

public class MainActivity extends Activity {

    private static final String HOME_URL = "https://presensi.andxinstore.eu.org";
    private static final int FILE_CHOOSER_REQUEST = 1001;
    private static final int PERMISSION_REQUEST = 1002;
    private static final int NOTIF_PERMISSION_REQUEST = 1003;

    private static final String STATE_CAMERA_URI = "state_camera_uri";
    private static final String STATE_CHOOSER_PENDING = "state_chooser_pending";

    private WebView webView;
    private PullRefreshLayout pullRefreshLayout;
    private LinearLayout errorView;
    private ValueCallback<Uri[]> filePathCallback;
    private Uri cameraPhotoUri;
    private String pendingAcceptType = "image/*";
    private boolean pendingAllowMultiple = false;
    private boolean pendingCaptureOnly = false;
    // True selama kamera/chooser sedang terbuka. Disimpan ke instance state
    // agar URI foto kamera tidak hilang bila sistem membunuh proses aplikasi
    // selagi aplikasi kamera terbuka (kejadian umum di HP RAM kecil).
    private boolean chooserPending = false;
    // Pendengar token FCM: meneruskan token baru ke WebView sebagai
    // CustomEvent 'presensi-token' (kontrak PushBridge sisi web).
    private FcmTokenStore.Listener fcmListener;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        if (savedInstanceState != null) {
            String savedUri = savedInstanceState.getString(STATE_CAMERA_URI);
            if (savedUri != null) {
                try {
                    cameraPhotoUri = Uri.parse(savedUri);
                } catch (Exception ignored) {
                    cameraPhotoUri = null;
                }
            }
            chooserPending = savedInstanceState.getBoolean(STATE_CHOOSER_PENDING, false);
        }

        FrameLayout root = new FrameLayout(this);
        webView = new WebView(this);
        // Matikan glow tepi bawaan agar tidak dobel dengan indikator tarik.
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        // Bungkus WebView dengan wadah tarik-untuk-menyegarkan: tarikan ke
        // bawah hanya diambil alih bila halaman sedang di paling atas.
        pullRefreshLayout = new PullRefreshLayout(this, webView);
        pullRefreshLayout.setOnRefreshListener(() -> {
            if (webView != null) webView.reload();
        });
        root.addView(pullRefreshLayout, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        // --- Tampilan error sederhana + tombol coba lagi ---
        errorView = new LinearLayout(this);
        errorView.setOrientation(LinearLayout.VERTICAL);
        errorView.setGravity(Gravity.CENTER);
        errorView.setPadding(48, 48, 48, 48);
        errorView.setVisibility(View.GONE);
        TextView msg = new TextView(this);
        msg.setText("Tidak dapat memuat halaman.\nPeriksa koneksi internet Anda, lalu coba lagi.");
        msg.setGravity(Gravity.CENTER);
        msg.setTextSize(16);
        Button retry = new Button(this);
        retry.setText("Coba Lagi");
        retry.setOnClickListener(v -> {
            errorView.setVisibility(View.GONE);
            webView.setVisibility(View.VISIBLE);
            webView.reload();
        });
        errorView.addView(msg);
        errorView.addView(retry);
        root.addView(errorView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setLoadsImagesAutomatically(true);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        }

        CookieManager.getInstance().setAcceptCookie(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);
        }

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                // Pemuatan selesai: hentikan indikator tarik-untuk-menyegarkan.
                if (pullRefreshLayout != null) pullRefreshLayout.finishRefresh();
                // Tulis cookie persisten (sesi login) ke disk secepatnya,
                // jangan menunggu jadwal flush internal WebView.
                try {
                    CookieManager.getInstance().flush();
                } catch (Exception ignored) {
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // Semua tautan tetap di dalam WebView
                return false;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return false;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                super.onReceivedError(view, request, error);
                if (request.isForMainFrame()) {
                    if (pullRefreshLayout != null) pullRefreshLayout.finishRefresh();
                    webView.setVisibility(View.GONE);
                    errorView.setVisibility(View.VISIBLE);
                }
            }

            @SuppressWarnings("deprecation")
            @Override
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                super.onReceivedError(view, errorCode, description, failingUrl);
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
                    webView.setVisibility(View.GONE);
                    errorView.setVisibility(View.VISIBLE);
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                super.onProgressChanged(view, newProgress);
                // Cadangan penghenti indikator segar: progres penuh dianggap
                // selesai walau onPageFinished terlambat/tidak datang.
                if (newProgress >= 100 && pullRefreshLayout != null) {
                    pullRefreshLayout.finishRefresh();
                }
            }

            // API 21+ — pemilih berkas untuk input file (foto bukti absensi)
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams fileChooserParams) {
                // Prinsip keras: TIDAK ADA jalur di sini yang boleh melempar
                // exception keluar — exception di callback WebChromeClient
                // mematikan proses aplikasi (force close) di depan user.
                try {
                    // Panggilan baru membatalkan callback lama yang tertunda,
                    // tepat satu kali (memanggil dua kali juga ilegal).
                    deliverFileResult(null);
                    if (isFinishing() || (Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN_MR1 && isDestroyed())) {
                        if (callback != null) callback.onReceiveValue(null);
                        return true;
                    }
                    filePathCallback = callback;
                    String[] types = (fileChooserParams != null) ? fileChooserParams.getAcceptTypes() : null;
                    pendingAcceptType = (types != null && types.length > 0 && types[0] != null && !types[0].isEmpty())
                            ? types[0] : "image/*";
                    pendingAllowMultiple = fileChooserParams != null
                            && fileChooserParams.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE;
                    boolean capture = fileChooserParams != null && fileChooserParams.isCaptureEnabled();
                    ensurePermissionsThenPick(capture);
                } catch (Exception e) {
                    // Pilihan terakhir: batalkan input file dengan bersih
                    // daripada membiarkan aplikasi mati.
                    try {
                        if (filePathCallback == callback) {
                            filePathCallback = null;
                        }
                        if (callback != null) callback.onReceiveValue(null);
                    } catch (Exception ignored) {
                    }
                }
                return true;
            }
        });

        // Unduhan (export Excel .xlsx) via DownloadManager
        webView.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String userAgent, String contentDisposition,
                                        String mimeType, long contentLength) {
                try {
                    String fileName = URLUtil.guessFileName(url, contentDisposition, mimeType);
                    DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
                    req.setMimeType(mimeType);
                    req.addRequestHeader("User-Agent", userAgent);
                    String cookies = CookieManager.getInstance().getCookie(url);
                    if (cookies != null) req.addRequestHeader("Cookie", cookies);
                    req.setTitle(fileName);
                    req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                    req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName);
                    DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                    if (dm != null) dm.enqueue(req);
                    Toast.makeText(MainActivity.this, "Mengunduh " + fileName, Toast.LENGTH_SHORT).show();
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "Unduhan gagal dimulai", Toast.LENGTH_SHORT).show();
                }
            }
        });

        // --- Notifikasi push (FCM) ---
        // Jembatan token untuk PushBridge sisi web: window.PresensiNative
        // .getToken() menjawab token perangkat yang tersimpan. Harus
        // terpasang SEBELUM halaman pertama dimuat.
        webView.addJavascriptInterface(new PresensiNativeBridge(), "PresensiNative");
        PresensiMessagingService.pastikanKanal(this);
        fcmListener = token -> dorongTokenKeWeb(token);
        FcmTokenStore.setListener(fcmListener);
        mulaiFcm();
        mintaIzinNotifikasi();

        if (savedInstanceState == null) {
            // Mulai dingin: buang cache sumber daya WebView agar halaman
            // terbaru selalu yang dimuat (obat tampilan basi dari cache).
            // Cookie dan penyimpanan DOM sengaja TIDAK disentuh — sesi
            // login user harus tetap utuh.
            webView.clearCache(true);
            // Dibuka dari ketukan notifikasi? Langsung ke rute tujuannya.
            String awal = urlDariNotifikasi(getIntent());
            webView.loadUrl(awal != null ? awal : HOME_URL);
        } else {
            webView.restoreState(savedInstanceState);
        }
    }

    // ---------- Notifikasi push (FCM) ----------

    /**
     * Objek yang diekspos ke halaman web sebagai window.PresensiNative.
     * PushBridge memanggil getToken() setiap halaman selesai dimuat dan
     * mendaftarkan hasilnya ke server atas nama akun yang sedang masuk.
     */
    public class PresensiNativeBridge {
        @JavascriptInterface
        public String getToken() {
            return FcmTokenStore.getToken(getApplicationContext());
        }
    }

    /**
     * Bootstrap FCM setiap aplikasi dibuka:
     * - berlangganan topik "semua-perangkat" (siaran admin ke semua HP
     *   yang memasang APK, TANPA perlu login — langganan idempoten), dan
     * - ambil token perangkat terkini lalu simpan; PushBridge akan
     *   mengambilnya lewat getToken() / event 'presensi-token'.
     * Semua kegagalan ditelan: WebView adalah fungsi utama aplikasi.
     */
    private void mulaiFcm() {
        try {
            FirebaseMessaging.getInstance()
                    .subscribeToTopic(PresensiMessagingService.TOPIK_SEMUA_PERANGKAT);
        } catch (Exception ignored) {
        }
        try {
            FirebaseMessaging.getInstance().getToken()
                    .addOnCompleteListener(task -> {
                        try {
                            if (task.isSuccessful() && task.getResult() != null) {
                                FcmTokenStore.setToken(getApplicationContext(), task.getResult());
                            }
                        } catch (Exception ignored) {
                        }
                    });
        } catch (Exception ignored) {
        }
    }

    /** Dorong token ke WebView sebagai CustomEvent 'presensi-token'. */
    private void dorongTokenKeWeb(final String token) {
        if (webView == null || token == null) return;
        final String js = "try{window.dispatchEvent(new CustomEvent('presensi-token',{detail:"
                + JSONObject.quote(token) + "}));}catch(e){}";
        webView.post(() -> {
            try {
                if (webView != null) webView.evaluateJavascript(js, null);
            } catch (Exception ignored) {
            }
        });
    }

    /**
     * Minta izin notifikasi (Android 13+) SEKALI saja, saat pertama
     * aplikasi dibuka. Ditolak pun aplikasi berjalan normal — tidak
     * diminta berulang-ulang.
     */
    private void mintaIzinNotifikasi() {
        if (Build.VERSION.SDK_INT < 33) return;
        try {
            if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                    == PackageManager.PERMISSION_GRANTED) return;
            android.content.SharedPreferences sp =
                    getSharedPreferences("presensi_fcm", MODE_PRIVATE);
            if (sp.getBoolean("izin_notif_diminta", false)) return;
            sp.edit().putBoolean("izin_notif_diminta", true).apply();
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},
                    NOTIF_PERMISSION_REQUEST);
        } catch (Exception ignored) {
        }
    }

    /**
     * Rute tujuan dari ketukan notifikasi. Server mengirim data.url
     * sebagai rute dalam aplikasi ("/guru/riwayat", "/admin/verifikasi",
     * "/"); hanya rute relatif dan URL di host sendiri yang diterima.
     */
    private String urlDariNotifikasi(Intent intent) {
        if (intent == null) return null;
        try {
            String url = intent.getStringExtra("url");
            if (url == null) return null;
            url = url.trim();
            if (url.isEmpty()) return null;
            if (url.startsWith("/")) return HOME_URL + url;
            if (url.startsWith(HOME_URL)) return url;
        } catch (Exception ignored) {
        }
        return null;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        // Aplikasi sedang terbuka saat notifikasi diketuk (launchMode
        // singleTop): arahkan WebView ke rute tujuan notifikasi.
        String target = urlDariNotifikasi(intent);
        if (target != null && webView != null) {
            if (errorView != null) errorView.setVisibility(View.GONE);
            webView.setVisibility(View.VISIBLE);
            webView.loadUrl(target);
        }
    }

    // ---------- Penyampaian hasil file: selalu tepat satu kali ----------

    /**
     * Satu-satunya pintu memanggil ValueCallback WebView. Field dikosongkan
     * SEBELUM callback dipanggil, jadi apa pun yang terjadi (termasuk
     * exception dari sisi WebView) callback tidak pernah terpanggil dua
     * kali dan tidak pernah tertinggal menggantung.
     */
    private void deliverFileResult(Uri[] results) {
        ValueCallback<Uri[]> cb = filePathCallback;
        filePathCallback = null;
        chooserPending = false;
        if (cb == null) return;
        try {
            cb.onReceiveValue(results);
        } catch (Exception ignored) {
            // WebView sudah tidak menunggu hasil ini — abaikan, jangan mati.
        }
    }

    // ---------- Pemilih berkas / kamera ----------

    private void ensurePermissionsThenPick(boolean captureOnly) {
        pendingCaptureOnly = captureOnly;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            List<String> need = new ArrayList<>();
            try {
                if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                    need.add(Manifest.permission.CAMERA);
                }
                if (Build.VERSION.SDK_INT >= 33) {
                    if (checkSelfPermission(Manifest.permission.READ_MEDIA_IMAGES) != PackageManager.PERMISSION_GRANTED) {
                        need.add(Manifest.permission.READ_MEDIA_IMAGES);
                    }
                } else if (checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                    need.add(Manifest.permission.READ_EXTERNAL_STORAGE);
                }
            } catch (Exception ignored) {
                need.clear();
            }
            if (!need.isEmpty()) {
                try {
                    requestPermissions(need.toArray(new String[0]), PERMISSION_REQUEST);
                    // Pemilih dibuka (atau dibatalkan) dari onRequestPermissionsResult
                    return;
                } catch (Exception e) {
                    // Dialog izin gagal tampil — lanjut tanpa izin runtime;
                    // ACTION_IMAGE_CAPTURE & ACTION_GET_CONTENT tidak
                    // mewajibkan aplikasi kita memegang izin tersebut.
                }
            }
        }
        openFileChooser(captureOnly);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != PERMISSION_REQUEST) return;
        if (filePathCallback == null) return;
        // Permintaan terinterupsi sistem (hasil kosong) = anggap dibatalkan
        // user; jangan membuka chooser yang bisa berputar tanpa akhir.
        if (grantResults == null || grantResults.length == 0) {
            deliverFileResult(null);
            return;
        }
        // Apa pun hasil izinnya (diberikan/ditolak sebagian), buka pemilih:
        // intent kamera & galeri tetap sah dipakai tanpa izin di aplikasi
        // kita karena aplikasi tujuan yang memegang izinnya.
        try {
            openFileChooser(pendingCaptureOnly);
        } catch (Exception e) {
            deliverFileResult(null);
        }
    }

    /**
     * Beri izin baca/tulis URI FileProvider secara eksplisit ke semua
     * aplikasi kamera yang terpasang. FLAG pada intent saja tidak selalu
     * diteruskan OEM — grant eksplisit per paket menutup celah
     * SecurityException di aplikasi kamera saat ia menyimpan foto
     * (di mata user: aplikasi "force close" saat mengambil foto).
     */
    private void grantUriToCameraApps(Uri uri) {
        try {
            Intent probe = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            List<ResolveInfo> apps = getPackageManager().queryIntentActivities(probe, 0);
            if (apps == null) return;
            for (ResolveInfo ri : apps) {
                if (ri != null && ri.activityInfo != null && ri.activityInfo.packageName != null) {
                    try {
                        grantUriPermission(ri.activityInfo.packageName, uri,
                                Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                                        | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    } catch (Exception ignored) {
                    }
                }
            }
        } catch (Exception ignored) {
        }
    }

    /**
     * Luncurkan kamera LANGSUNG (tanpa chooser) untuk input file dengan
     * capture="environment". Mengembalikan true bila intent kamera berhasil
     * diluncurkan; false bila berkas foto gagal dibuat atau tidak ada
     * aplikasi kamera — pemanggil lalu jatuh ke chooser biasa.
     *
     * Sengaja TIDAK memakai resolveActivity() sebagai gerbang: sejak
     * Android 11 hasil resolveActivity disaring oleh package visibility.
     * startActivityForResult + try/catch adalah uji yang benar.
     */
    private boolean launchCameraDirect() {
        Uri uri;
        try {
            File photoFile = createImageFile();
            uri = FileProvider.getUriForFile(this,
                    getApplicationContext().getPackageName() + ".fileprovider", photoFile);
        } catch (Exception e) {
            // Termasuk IllegalArgumentException "Failed to find configured
            // root" dari FileProvider — dulu jalur ini aman, jalur chooser
            // tidak (lihat openFileChooser versi lama).
            cameraPhotoUri = null;
            return false;
        }
        cameraPhotoUri = uri;
        grantUriToCameraApps(uri);
        Intent camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
        camera.putExtra(MediaStore.EXTRA_OUTPUT, uri);
        camera.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        // ClipData pada intent itu sendiri: jalur grant yang paling
        // diandalkan banyak OEM untuk EXTRA_OUTPUT.
        try {
            camera.setClipData(ClipData.newRawUri("", uri));
        } catch (Exception ignored) {
        }
        try {
            chooserPending = true;
            startActivityForResult(camera, FILE_CHOOSER_REQUEST);
            return true;
        } catch (Exception e) {
            chooserPending = false;
            cameraPhotoUri = null;
            return false;
        }
    }

    private void openFileChooser(boolean captureOnly) {
        boolean cameraAvailable = false;
        try {
            cameraAvailable = getPackageManager().hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY);
        } catch (Exception ignored) {
        }
        boolean wantsImage = pendingAcceptType == null || pendingAcceptType.startsWith("image");

        // capture="environment" (tombol Ambil Foto di web): kamera langsung,
        // BUKAN pemilih berkas dulu. Gagal → jatuh ke chooser biasa di bawah.
        if (captureOnly && cameraAvailable && wantsImage && launchCameraDirect()) {
            return;
        }

        Intent gallery = new Intent(Intent.ACTION_GET_CONTENT);
        gallery.addCategory(Intent.CATEGORY_OPENABLE);
        gallery.setType(pendingAcceptType != null && pendingAcceptType.contains("/") ? pendingAcceptType : "image/*");
        gallery.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, pendingAllowMultiple);

        // Intent kamera untuk daftar awal chooser. SELURUH blok ini kini di
        // dalam try/catch: pada versi lama FileProvider.getUriForFile di
        // sini TIDAK terlindungi — satu-satunya panggilan getUriForFile
        // tanpa perangkap — sehingga IllegalArgumentException apa pun
        // (root FileProvider tak cocok, berkas gagal dibuat) langsung
        // mematikan aplikasi tepat saat user mengetuk upload foto.
        Intent cameraIntent = null;
        Uri camUri = null;
        if (cameraAvailable && wantsImage) {
            try {
                File photoFile = createImageFile();
                camUri = FileProvider.getUriForFile(this,
                        getApplicationContext().getPackageName() + ".fileprovider", photoFile);
                Intent cam = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                cam.putExtra(MediaStore.EXTRA_OUTPUT, camUri);
                cam.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                        | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                try {
                    cam.setClipData(ClipData.newRawUri("", camUri));
                } catch (Exception ignored) {
                }
                cameraIntent = cam;
            } catch (Exception e) {
                cameraIntent = null;
                camUri = null;
            }
        }

        Intent chooser = Intent.createChooser(gallery, cameraIntent != null ? "Pilih foto bukti" : "Pilih berkas");
        if (cameraIntent != null) {
            chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{cameraIntent});
            cameraPhotoUri = camUri;
            grantUriToCameraApps(camUri);
            // KRITIS: grant untuk intent di dalam EXTRA_INITIAL_INTENTS
            // TIDAK diteruskan oleh chooser sistem — flag + ClipData harus
            // ada pada intent chooser-nya sendiri, kalau tidak aplikasi
            // kamera yang dipilih dari daftar ini menerima SecurityException
            // saat menulis foto ke URI kita dan mati di tengah pengambilan
            // foto. Ini celah versi lama yang kedua.
            try {
                chooser.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                        | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                chooser.setClipData(ClipData.newRawUri("", camUri));
            } catch (Exception ignored) {
            }
        } else {
            cameraPhotoUri = null;
        }

        try {
            chooserPending = true;
            startActivityForResult(chooser, FILE_CHOOSER_REQUEST);
        } catch (Exception e) {
            chooserPending = false;
            cameraPhotoUri = null;
            deliverFileResult(null);
        }
    }

    /**
     * Buat berkas foto kamera. Direktori utama: cache aplikasi (tercakup
     * cache-path di file_paths.xml). Bila gagal (cache dibersihkan sistem /
     * volume penuh), jatuh ke files internal lalu external-files — ketiganya
     * dideklarasikan sebagai root FileProvider. Tanpa kesesuaian root,
     * getUriForFile melempar IllegalArgumentException.
     */
    private File createImageFile() throws IOException {
        String stamp = new SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(new Date());
        String prefix = "BUKTI_" + stamp + "_";
        List<File> dirs = new ArrayList<>();
        try {
            dirs.add(new File(getCacheDir(), "camera"));
        } catch (Exception ignored) {
        }
        try {
            dirs.add(new File(getFilesDir(), "camera"));
        } catch (Exception ignored) {
        }
        try {
            File ext = getExternalFilesDir(null);
            if (ext != null) dirs.add(new File(ext, "camera"));
        } catch (Exception ignored) {
        }
        IOException last = null;
        for (File dir : dirs) {
            try {
                if (dir != null && (dir.exists() || dir.mkdirs())) {
                    return File.createTempFile(prefix, ".jpg", dir);
                }
            } catch (IOException e) {
                last = e;
            } catch (Exception e) {
                last = new IOException(e);
            }
        }
        throw last != null ? last : new IOException("Tidak ada direktori foto yang tersedia");
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != FILE_CHOOSER_REQUEST) return;
        chooserPending = false;
        // Bila proses sempat dibunuh sistem selagi kamera/chooser terbuka,
        // Activity dibuat ulang dan filePathCallback sudah tidak ada
        // (WebView memuat ulang halamannya sendiri). Tidak ada yang bisa
        // menerima hasil — keluar dengan aman, JANGAN menyentuh callback.
        if (filePathCallback == null) {
            cameraPhotoUri = null;
            return;
        }
        Uri[] results = null;
        try {
            if (resultCode == Activity.RESULT_OK) {
                if (data != null) {
                    ClipData clip = null;
                    try {
                        clip = data.getClipData();
                    } catch (Exception ignored) {
                    }
                    if (clip != null && clip.getItemCount() > 0) {
                        List<Uri> uris = new ArrayList<>();
                        for (int i = 0; i < clip.getItemCount(); i++) {
                            try {
                                ClipData.Item item = clip.getItemAt(i);
                                Uri u = (item != null) ? item.getUri() : null;
                                // URI null di dalam array hasil bisa membuat
                                // sisi native WebView crash — saring.
                                if (u != null) uris.add(u);
                            } catch (Exception ignored) {
                            }
                        }
                        if (!uris.isEmpty()) results = uris.toArray(new Uri[0]);
                    } else {
                        Uri single = null;
                        try {
                            single = data.getData();
                        } catch (Exception ignored) {
                        }
                        if (single != null) results = new Uri[]{single};
                    }
                }
                if (results == null && cameraPhotoUri != null) {
                    results = new Uri[]{cameraPhotoUri};
                }
            }
        } catch (Exception e) {
            results = null;
        } finally {
            // Tepat satu kali, apa pun yang terjadi di atas.
            deliverFileResult(results);
            cameraPhotoUri = null;
        }
    }

    // ---------- Navigasi & siklus hidup ----------

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
        // Simpan URI foto kamera + status chooser: bila sistem membunuh
        // proses selagi kamera terbuka, hasil foto tetap bisa dilacak
        // saat Activity dibuat ulang.
        outState.putBoolean(STATE_CHOOSER_PENDING, chooserPending);
        if (cameraPhotoUri != null) {
            outState.putString(STATE_CAMERA_URI, cameraPhotoUri.toString());
        }
    }

    @Override
    protected void onPause() {
        // Flush cookie ke penyimpanan persisten SEBELUM aplikasi mungkin
        // dimatikan sistem — tanpa ini cookie sesi login bisa hilang
        // saat aplikasi ditutup lalu dibuka lagi.
        try {
            CookieManager.getInstance().flush();
        } catch (Exception ignored) {
        }
        if (webView != null) webView.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
    }

    @Override
    protected void onDestroy() {
        if (fcmListener != null) {
            FcmTokenStore.clearListener(fcmListener);
            fcmListener = null;
        }
        // Lepaskan callback file yang masih tertunda agar WebView tidak
        // menunggu selamanya bila Activity dihancurkan di tengah chooser.
        deliverFileResult(null);
        if (pullRefreshLayout != null) {
            pullRefreshLayout.cancelRefresh();
            pullRefreshLayout = null;
        }
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    // ---------- Tarik untuk menyegarkan (pull-to-refresh) ----------
    //
    // Implementasi khusus ringan TANPA dependensi tambahan (SwipeRefreshLayout
    // dari AAR resmi menuntut penautan resource library di pipeline build
    // manual aapt2 VM ini — berisiko; perilaku akhirnya yang dinilai).
    //
    // Prinsip gestur:
    // - Sentuhan hanya diambil alih bila WebView benar-benar di paling atas
    //   (scrollY == 0 dan tidak bisa digulir ke atas lagi). Di posisi lain
    //   semua peristiwa diteruskan ke WebView: gulir, klik, tautan, dan
    //   onShowFileChooser/kamera tidak pernah disentuh kelas ini.
    // - Selama menarik, WebView digeser ke bawah mengikuti jari (dengan
    //   redaman) dan indikator melingkar hijau zamrud muncul dari atas;
    //   melepaskan tarikan melewati ambang memicu webView.reload() lewat
    //   OnRefreshListener. Di bawah ambang, tampilan pegas kembali ke 0.
    // - Indikator berhenti lewat finishRefresh() yang dipanggil Activity
    //   dari onPageFinished / onProgressChanged 100 / error rangka utama,
    //   plus pengaman timeout 20 detik agar indikator tak menggantung.

    interface OnRefreshListener {
        void onRefresh();
    }

    static class PullRefreshLayout extends FrameLayout {

        private final WebView target;
        private final RefreshIndicator indicator;
        private final int touchSlop;
        private final float triggerPx;
        private final float maxPullPx;
        private final int indicatorSizePx;
        private final Handler handler = new Handler(Looper.getMainLooper());
        private final Runnable timeoutRunnable = this::finishRefresh;

        private OnRefreshListener listener;
        private int activePointerId = -1;
        private float downY = 0f;
        private boolean dragging = false;
        private boolean refreshing = false;
        private float offset = 0f;
        private ValueAnimator animator;

        PullRefreshLayout(Context context, WebView target) {
            super(context);
            this.target = target;
            float density = getResources().getDisplayMetrics().density;
            touchSlop = ViewConfiguration.get(context).getScaledTouchSlop();
            triggerPx = 72f * density;
            maxPullPx = 150f * density;
            indicatorSizePx = (int) (44f * density);

            addView(target, new LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

            indicator = new RefreshIndicator(context);
            LayoutParams ilp = new LayoutParams(indicatorSizePx, indicatorSizePx);
            ilp.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
            addView(indicator, ilp);
            applyOffset(0f);
        }

        void setOnRefreshListener(OnRefreshListener l) {
            listener = l;
        }

        private boolean atTop() {
            return target.getVisibility() == View.VISIBLE
                    && target.getScrollY() <= 0
                    && !target.canScrollVertically(-1);
        }

        private void cancelAnimator() {
            if (animator != null) {
                animator.cancel();
                animator = null;
            }
        }

        /** Geser WebView + indikator ke posisi tarikan o (piksel, >= 0). */
        private void applyOffset(float o) {
            offset = Math.max(0f, o);
            target.setTranslationY(offset);
            float p = Math.min(1f, offset / triggerPx);
            // Indikator mulai tersembunyi penuh di atas; pada tarikan sebesar
            // ambang ia duduk di tengah celah yang terbuka.
            float travel = indicatorSizePx + (triggerPx - indicatorSizePx) / 2f;
            indicator.setTranslationY(-indicatorSizePx + offset * travel / triggerPx);
            if (refreshing) {
                indicator.setAlpha(1f);
                indicator.setScaleX(1f);
                indicator.setScaleY(1f);
            } else {
                indicator.setAlpha(p);
                float scale = 0.7f + 0.3f * p;
                indicator.setScaleX(scale);
                indicator.setScaleY(scale);
                indicator.setProgress(p);
            }
        }

        private void animateOffset(float to) {
            cancelAnimator();
            animator = ValueAnimator.ofFloat(offset, to);
            animator.setDuration(260);
            animator.setInterpolator(new DecelerateInterpolator());
            animator.addUpdateListener(a -> applyOffset((Float) a.getAnimatedValue()));
            animator.start();
        }

        private void startRefresh() {
            refreshing = true;
            indicator.setRefreshing(true);
            animateOffset(triggerPx);
            handler.removeCallbacks(timeoutRunnable);
            handler.postDelayed(timeoutRunnable, 20000);
            if (listener != null) listener.onRefresh();
        }

        /** Dipanggil Activity saat pemuatan selesai/gagal. Aman dipanggil kapan pun. */
        void finishRefresh() {
            if (!refreshing) return;
            refreshing = false;
            handler.removeCallbacks(timeoutRunnable);
            indicator.setRefreshing(false);
            animateOffset(0f);
        }

        /** Bersihkan keadaan tanpa animasi (Activity dihancurkan). */
        void cancelRefresh() {
            handler.removeCallbacks(timeoutRunnable);
            cancelAnimator();
            refreshing = false;
            indicator.setRefreshing(false);
        }

        @Override
        public boolean onInterceptTouchEvent(MotionEvent ev) {
            if (refreshing) return false;
            switch (ev.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    activePointerId = ev.getPointerId(0);
                    downY = ev.getY();
                    dragging = false;
                    cancelAnimator();
                    break;
                case MotionEvent.ACTION_MOVE:
                    if (activePointerId == -1) break;
                    int idx = ev.findPointerIndex(activePointerId);
                    if (idx < 0) break;
                    float dy = ev.getY(idx) - downY;
                    if (dy > touchSlop && atTop()) {
                        // Ambil alih gestur; geser acuan agar tarikan terasa
                        // mulai dari ambang sentuh, bukan dari nol kasar.
                        downY = ev.getY(idx) - touchSlop;
                        dragging = true;
                        return true;
                    }
                    break;
                case MotionEvent.ACTION_UP:
                case MotionEvent.ACTION_CANCEL:
                    activePointerId = -1;
                    dragging = false;
                    break;
                default:
                    break;
            }
            return false;
        }

        @Override
        public boolean onTouchEvent(MotionEvent ev) {
            switch (ev.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    if (activePointerId == -1) {
                        activePointerId = ev.getPointerId(0);
                        downY = ev.getY();
                    }
                    return true;
                case MotionEvent.ACTION_MOVE: {
                    if (activePointerId == -1) return true;
                    int idx = ev.findPointerIndex(activePointerId);
                    if (idx < 0) return true;
                    float dy = ev.getY(idx) - downY;
                    if (dy <= 0f) {
                        applyOffset(0f);
                    } else {
                        // Redaman 0,55x: halaman mengikuti jari dengan rasa
                        // pegas, dibatasi tarikan maksimum.
                        applyOffset(Math.min(dy * 0.55f, maxPullPx));
                    }
                    return true;
                }
                case MotionEvent.ACTION_POINTER_UP: {
                    int pid = ev.getPointerId(ev.getActionIndex());
                    if (pid == activePointerId) {
                        // Jari utama terangkat di tengah tarikan multi-sentuh:
                        // perlakukan seperti melepas tarikan.
                        releaseGesture();
                    }
                    return true;
                }
                case MotionEvent.ACTION_UP:
                case MotionEvent.ACTION_CANCEL:
                    releaseGesture();
                    return true;
                default:
                    return true;
            }
        }

        private void releaseGesture() {
            activePointerId = -1;
            boolean wasDragging = dragging;
            dragging = false;
            if (wasDragging && offset >= triggerPx) {
                startRefresh();
            } else if (offset > 0f) {
                animateOffset(0f);
            }
        }
    }

    /** Indikator lingkaran putih berisi busur hijau zamrud #0D6E5C. */
    static class RefreshIndicator extends View {

        private final Paint bgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint arcPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF arcRect = new RectF();
        private float progress = 0f;
        private boolean refreshing = false;
        private float rotation = 0f;
        private ValueAnimator spinAnimator;

        RefreshIndicator(Context context) {
            super(context);
            float density = getResources().getDisplayMetrics().density;
            bgPaint.setColor(Color.WHITE);
            bgPaint.setStyle(Paint.Style.FILL);
            setLayerType(LAYER_TYPE_SOFTWARE, null);
            bgPaint.setShadowLayer(4f * density, 0f, 2f * density, 0x33000000);
            arcPaint.setColor(0xFF0D6E5C);
            arcPaint.setStyle(Paint.Style.STROKE);
            arcPaint.setStrokeWidth(3f * density);
            arcPaint.setStrokeCap(Paint.Cap.ROUND);
        }

        void setProgress(float p) {
            if (refreshing) return;
            progress = Math.max(0f, Math.min(1f, p));
            invalidate();
        }

        void setRefreshing(boolean r) {
            if (refreshing == r) return;
            refreshing = r;
            if (r) {
                spinAnimator = ValueAnimator.ofFloat(0f, 360f);
                spinAnimator.setDuration(900);
                spinAnimator.setRepeatCount(ValueAnimator.INFINITE);
                spinAnimator.setInterpolator(new LinearInterpolator());
                spinAnimator.addUpdateListener(a -> {
                    rotation = (Float) a.getAnimatedValue();
                    invalidate();
                });
                spinAnimator.start();
            } else {
                stopSpin();
                rotation = 0f;
                progress = 0f;
                invalidate();
            }
        }

        private void stopSpin() {
            if (spinAnimator != null) {
                spinAnimator.cancel();
                spinAnimator = null;
            }
        }

        @Override
        protected void onDetachedFromWindow() {
            stopSpin();
            super.onDetachedFromWindow();
        }

        @Override
        protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            float density = getResources().getDisplayMetrics().density;
            float cx = getWidth() / 2f;
            float cy = getHeight() / 2f;
            float radius = Math.min(getWidth(), getHeight()) / 2f - 3f * density;
            if (radius <= 0f) return;
            canvas.drawCircle(cx, cy, radius, bgPaint);
            float inset = radius * 0.38f;
            arcRect.set(cx - radius + inset, cy - radius + inset,
                    cx + radius - inset, cy + radius - inset);
            float sweep = refreshing ? 270f : progress * 300f;
            if (sweep > 0.5f) {
                canvas.save();
                if (refreshing) canvas.rotate(rotation, cx, cy);
                canvas.drawArc(arcRect, -90f, sweep, false, arcPaint);
                canvas.restore();
            }
        }
    }
}
