package com.solarswitch.app;

import android.app.Activity;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import com.getcapacitor.CapConfig;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/**
 * Finds out whether a newer APK has been published on the website, tells the person once per
 * version with a notification, and downloads and hands a new APK to Android's installer.
 *
 * The newest version lives only on the server (app-version.json), never in the app itself, so an
 * installed app can always tell that a later build exists.
 */
final class AppUpdater {
    private static final String CHANNEL = "app_updates";
    private static final int NOTIFICATION_ID = 4102;
    private static final String PREFS = "solar_switch_updates";
    private static final long CHECK_EVERY_MS = 60L * 60L * 1000L;
    private static final ExecutorService WORK = Executors.newSingleThreadExecutor();

    interface Progress { void onProgress(int percent); }

    static final class Latest {
        final long versionCode;
        final String versionName;
        final String apkUrl;
        Latest(long versionCode, String versionName, String apkUrl) {
            this.versionCode = versionCode;
            this.versionName = versionName;
            this.apkUrl = apkUrl;
        }
    }

    private AppUpdater() {}

    static long installedCode(Context context) {
        try {
            PackageInfo pkg = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
            return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? pkg.getLongVersionCode() : pkg.versionCode;
        } catch (PackageManager.NameNotFoundException e) {
            return 0;
        }
    }

    static String installedName(Context context) {
        try {
            return context.getPackageManager().getPackageInfo(context.getPackageName(), 0).versionName;
        } catch (PackageManager.NameNotFoundException e) {
            return "";
        }
    }

    private static String site;

    /** The website the app shows (server.url in capacitor.config.ts), without a trailing slash. */
    static synchronized String site(Context context) {
        if (site == null) {
            String url = CapConfig.loadDefault(context).getServerUrl();
            site = (url == null ? "https://www.solarswitchapp.com" : url).replaceAll("/+$", "");
        }
        return site;
    }

    static boolean isOwnSiteUrl(Context context, String url) {
        return url != null && url.startsWith(site(context) + "/");
    }

    /** Only APKs from the app's own website are ever downloaded and installed. */
    static boolean isTrustedApkUrl(Context context, String url) {
        return isOwnSiteUrl(context, url) && url.split("[?#]")[0].endsWith(".apk");
    }

    static Latest fetchLatest(Context context) throws Exception {
        String site = site(context);
        // The dev test app (com.solarswitch.app.dev) is installed by hand; the website's download
        // is the real app, so it is never offered as an update.
        if (context.getPackageName().endsWith(".dev")) return new Latest(0, "", site + "/download/Solar-Switch-latest.apk");
        HttpURLConnection connection = (HttpURLConnection) new URL(site + "/app-version.json?t=" + System.currentTimeMillis()).openConnection();
        connection.setConnectTimeout(10000);
        connection.setReadTimeout(10000);
        connection.setUseCaches(false);
        connection.setRequestProperty("Cache-Control", "no-cache");
        try {
            if (connection.getResponseCode() != 200) throw new IllegalStateException("version check failed");
            ByteArrayOutputStream body = new ByteArrayOutputStream();
            try (InputStream in = connection.getInputStream()) {
                byte[] buffer = new byte[4096];
                int read;
                while ((read = in.read(buffer)) != -1) body.write(buffer, 0, read);
            }
            JSONObject json = new JSONObject(body.toString(StandardCharsets.UTF_8.name()));
            String apkUrl = json.optString("apkUrl", "");
            if (!isTrustedApkUrl(context, apkUrl)) apkUrl = site + "/download/Solar-Switch-latest.apk";
            return new Latest(json.optLong("versionCode", 0), json.optString("versionName", ""), apkUrl);
        } finally {
            connection.disconnect();
        }
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /**
     * When the app opens or comes back: at most once an hour, ask the website for the newest
     * version. If it is newer than this app, notify once for that version; if this app is already
     * the newest, clear any update notification left over from before the update.
     */
    static void checkInBackground(Context context) {
        Context app = context.getApplicationContext();
        SharedPreferences prefs = prefs(app);
        long now = System.currentTimeMillis();
        if (now - prefs.getLong("lastCheck", 0) < CHECK_EVERY_MS) return;
        prefs.edit().putLong("lastCheck", now).apply();
        WORK.execute(() -> {
            try {
                Latest latest = fetchLatest(app);
                if (latest.versionCode <= installedCode(app)) {
                    NotificationManagerCompat.from(app).cancel(NOTIFICATION_ID);
                    return;
                }
                if (prefs.getLong("notifiedCode", 0) >= latest.versionCode) return;
                if (notifyUpdate(app, latest)) prefs.edit().putLong("notifiedCode", latest.versionCode).apply();
            } catch (Exception ignored) {
                // Offline or the site is down: try again next time.
                prefs.edit().putLong("lastCheck", 0).apply();
            }
        });
    }

    private static boolean notifyUpdate(Context context, Latest latest) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && ContextCompat.checkSelfPermission(context, android.Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            // No notification permission: the banner inside the app still offers the update.
            return false;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "App updates", NotificationManager.IMPORTANCE_DEFAULT);
            channel.setDescription("Tells you when a newer Solar Switch app is ready to install");
            channel.setShowBadge(false);
            ((NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE)).createNotificationChannel(channel);
        }

        Intent open = new Intent(context, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pending = PendingIntent.getActivity(context, NOTIFICATION_ID, open,
            PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0));

        String name = latest.versionName.isEmpty() ? "" : " " + latest.versionName;
        NotificationCompat.Builder notification = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_solar)
            .setContentTitle("Solar Switch update" + name)
            .setContentText("A newer version of the app is ready. Tap to install it.")
            .setContentIntent(pending)
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT);
        NotificationManagerCompat.from(context).notify(NOTIFICATION_ID, notification.build());
        return true;
    }

    /** Downloads the APK into the app's cache and checks it really is a newer Solar Switch. */
    static File download(Context context, String apkUrl, Progress progress) throws Exception {
        if (!isTrustedApkUrl(context, apkUrl)) throw new IllegalArgumentException("Untrusted download address");
        File dir = new File(context.getCacheDir(), "updates");
        if (!dir.exists() && !dir.mkdirs()) throw new IllegalStateException("No space for the download");
        File[] old = dir.listFiles();
        if (old != null) for (File f : old) //noinspection ResultOfMethodCallIgnored
            f.delete();
        File apk = new File(dir, "Solar-Switch-update.apk");

        HttpURLConnection connection = (HttpURLConnection) new URL(apkUrl + (apkUrl.contains("?") ? "&" : "?") + "t=" + System.currentTimeMillis()).openConnection();
        connection.setConnectTimeout(15000);
        connection.setReadTimeout(30000);
        connection.setUseCaches(false);
        try {
            if (connection.getResponseCode() != 200) throw new IllegalStateException("Download failed (" + connection.getResponseCode() + ")");
            long total = connection.getContentLengthLong();
            long done = 0;
            int lastPercent = -1;
            try (InputStream in = connection.getInputStream(); OutputStream out = new FileOutputStream(apk)) {
                byte[] buffer = new byte[64 * 1024];
                int read;
                while ((read = in.read(buffer)) != -1) {
                    out.write(buffer, 0, read);
                    done += read;
                    if (total > 0) {
                        int percent = (int) (done * 100 / total);
                        if (percent != lastPercent) {
                            lastPercent = percent;
                            progress.onProgress(percent);
                        }
                    }
                }
            }
        } finally {
            connection.disconnect();
        }

        PackageInfo info = context.getPackageManager().getPackageArchiveInfo(apk.getAbsolutePath(), 0);
        if (info == null || !context.getPackageName().equals(info.packageName)) {
            //noinspection ResultOfMethodCallIgnored
            apk.delete();
            throw new IllegalStateException("The downloaded file is not the Solar Switch app");
        }
        long code = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? info.getLongVersionCode() : info.versionCode;
        if (code <= installedCode(context)) {
            //noinspection ResultOfMethodCallIgnored
            apk.delete();
            throw new IllegalStateException("You already have the newest version");
        }
        return apk;
    }

    /**
     * Opens Android's installer for the downloaded APK. The first time, Android asks the person to
     * allow "Install unknown apps" for Solar Switch and then carries on with the install.
     */
    static void launchInstaller(Activity activity, File apk) {
        Uri uri = FileProvider.getUriForFile(activity, activity.getPackageName() + ".fileprovider", apk);
        Intent install = new Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        activity.startActivity(install);
    }
}
