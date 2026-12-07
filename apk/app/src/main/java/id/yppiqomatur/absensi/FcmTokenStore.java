package id.yppiqomatur.absensi;

import android.content.Context;
import android.content.SharedPreferences;

/**
 * Penyimpanan token FCM perangkat + penyampai perubahan ke MainActivity.
 *
 * Kontrak dengan sisi web (PushBridge):
 * - WebView membaca token lewat window.PresensiNative.getToken()
 *   (dijawab dari nilai tersimpan di sini), dan
 * - setiap token baru/berubah juga didorong ke WebView sebagai
 *   CustomEvent 'presensi-token' — pendorongnya MainActivity, yang
 *   mendaftar sebagai Listener selama ia hidup.
 *
 * Token disimpan di SharedPreferences agar tetap tersedia untuk
 * getToken() walau token tiba saat aplikasi belum/tidak sedang dibuka
 * (Firebase memperbarui token lewat proses aplikasinya sendiri).
 */
public final class FcmTokenStore {

    private static final String PREF = "presensi_fcm";
    private static final String KEY_TOKEN = "token";

    public interface Listener {
        void onToken(String token);
    }

    private static volatile Listener listener;

    private FcmTokenStore() {
    }

    public static void setListener(Listener l) {
        listener = l;
    }

    /** Lepas listener hanya bila yang terdaftar memang milik pemanggil. */
    public static void clearListener(Listener l) {
        if (listener == l) listener = null;
    }

    public static String getToken(Context ctx) {
        try {
            SharedPreferences sp = ctx.getSharedPreferences(PREF, Context.MODE_PRIVATE);
            String t = sp.getString(KEY_TOKEN, null);
            return (t != null && !t.trim().isEmpty()) ? t : null;
        } catch (Exception e) {
            return null;
        }
    }

    public static void setToken(Context ctx, String token) {
        if (token == null || token.trim().isEmpty()) return;
        String bersih = token.trim();
        try {
            SharedPreferences sp = ctx.getSharedPreferences(PREF, Context.MODE_PRIVATE);
            String lama = sp.getString(KEY_TOKEN, null);
            if (!bersih.equals(lama)) {
                sp.edit().putString(KEY_TOKEN, bersih).apply();
            }
        } catch (Exception ignored) {
        }
        Listener l = listener;
        if (l != null) {
            try {
                l.onToken(bersih);
            } catch (Exception ignored) {
            }
        }
    }
}
