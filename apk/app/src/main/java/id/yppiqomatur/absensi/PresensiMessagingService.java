package id.yppiqomatur.absensi;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.util.Map;

/**
 * Layanan penerima pesan FCM.
 *
 * Kontrak muatan dari server (src/lib/notifikasi-server.ts):
 * - notification: { title, body } — judul & isi yang ditampilkan.
 * - data: { url, jenis } — url adalah rute dalam aplikasi (mis.
 *   "/guru/riwayat") yang dibuka di WebView saat notifikasi diketuk.
 * - android.notification.channel_id = "presensi" — kanal di sini WAJIB
 *   ber-id persis "presensi" agar pesan yang ditampilkan sistem saat
 *   aplikasi di latar belakang memakai kanal yang sama.
 *
 * Saat aplikasi di latar belakang/mati, pesan berpayload notification
 * ditampilkan langsung oleh sistem (memakai kanal "presensi" dan, saat
 * diketuk, membuka MainActivity dengan data sebagai extra intent).
 * onMessageReceived di bawah hanya berjalan saat aplikasi di depan —
 * tampilannya dibangun manual dengan kanal & perilaku ketuk yang sama.
 */
public class PresensiMessagingService extends FirebaseMessagingService {

    public static final String CHANNEL_ID = "presensi";
    public static final String TOPIK_SEMUA_PERANGKAT = "semua-perangkat";

    @Override
    public void onCreate() {
        super.onCreate();
        pastikanKanal(this);
    }

    @Override
    public void onNewToken(String token) {
        super.onNewToken(token);
        // Simpan + teruskan ke WebView (lewat listener MainActivity) agar
        // PushBridge mendaftarkan token ini ke server untuk akun yang
        // sedang masuk. Pendaftaran per akun memang urusan sisi web.
        FcmTokenStore.setToken(getApplicationContext(), token);
    }

    @Override
    public void onMessageReceived(RemoteMessage pesan) {
        super.onMessageReceived(pesan);
        try {
            String judul = null;
            String isi = null;
            RemoteMessage.Notification n = pesan.getNotification();
            if (n != null) {
                judul = n.getTitle();
                isi = n.getBody();
            }
            Map<String, String> data = pesan.getData();
            if (judul == null && data != null) judul = data.get("title");
            if (isi == null && data != null) isi = data.get("body");
            if (judul == null || judul.trim().isEmpty()) judul = "Presensi";
            if (isi == null) isi = "";
            String url = (data != null) ? data.get("url") : null;
            String jenis = (data != null) ? data.get("jenis") : null;
            tampilkan(judul, isi, url, jenis, pesan.getMessageId());
        } catch (Exception ignored) {
            // Kegagalan menampilkan satu notifikasi tidak boleh mematikan
            // proses aplikasi.
        }
    }

    private void tampilkan(String judul, String isi, String url, String jenis, String messageId) {
        Context ctx = getApplicationContext();
        pastikanKanal(ctx);

        Intent buka = new Intent(ctx, MainActivity.class);
        buka.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (url != null) buka.putExtra("url", url);
        if (jenis != null) buka.putExtra("jenis", jenis);

        int kode = (messageId != null)
                ? messageId.hashCode()
                : (int) (System.currentTimeMillis() & 0x3fffffff);
        PendingIntent pi = PendingIntent.getActivity(ctx, kode, buka,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            b = new Notification.Builder(ctx, CHANNEL_ID);
        } else {
            b = new Notification.Builder(ctx);
            b.setPriority(Notification.PRIORITY_HIGH);
        }
        int ikon = ctx.getApplicationInfo().icon;
        if (ikon == 0) ikon = android.R.drawable.ic_dialog_info;
        b.setSmallIcon(ikon)
                .setContentTitle(judul)
                .setContentText(isi)
                .setStyle(new Notification.BigTextStyle().bigText(isi))
                .setAutoCancel(true)
                .setContentIntent(pi);

        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify(kode, b.build());
        }
    }

    /** Buat kanal notifikasi "presensi" (id persis kontrak server). Idempoten. */
    public static void pastikanKanal(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            if (nm.getNotificationChannel(CHANNEL_ID) == null) {
                NotificationChannel kanal = new NotificationChannel(
                        CHANNEL_ID, "Presensi", NotificationManager.IMPORTANCE_HIGH);
                kanal.setDescription("Notifikasi presensi, verifikasi, dan gaji");
                nm.createNotificationChannel(kanal);
            }
        } catch (Exception ignored) {
        }
    }
}
