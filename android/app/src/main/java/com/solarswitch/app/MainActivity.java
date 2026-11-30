package com.solarswitch.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    static final String EXTRA_PATH = "solar_switch_path";
    private static final int LATEST_APP_VERSION_CODE = 2;
    private static final int UPDATE_NOTIFICATION_ID = 4102;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(InboxPlugin.class);
        super.onCreate(savedInstanceState);
        notifyUpdateIfNeeded();
        // Android's saved-login popup lands on top of the box being typed in inside the
        // web view, so keep autofill out of the app; logins are saved by the app itself.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && getBridge() != null) {
            getBridge().getWebView().setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        }
        // Keep the background check for the app-icon badge running after updates and restarts.
        if (InboxWorker.prefs(this).getString("key", null) != null) {
            InboxWorker.schedule(this);
            InboxWorker.checkNow(this);
        }
        openPathFrom(getIntent());
    }

    @Override
    public void onResume() {
        super.onResume();
        // Coming back to the app: bring the badge up to date straight away.
        if (InboxWorker.prefs(this).getString("key", null) != null) InboxWorker.checkNow(this);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        openPathFrom(intent);
    }

    /** A tapped notification opens the page it is about, such as My recommendations. */
    private void openPathFrom(Intent intent) {
        if (intent == null || getBridge() == null) return;
        String path = intent.getStringExtra(EXTRA_PATH);
        if (path == null || !path.startsWith("/") || path.startsWith("//")) return;
        intent.removeExtra(EXTRA_PATH);
        String base = getBridge().getServerUrl();
        if (base == null) return;
        String url = base.replaceAll("/+$", "") + path;
        getBridge().getWebView().post(() -> getBridge().getWebView().loadUrl(url));
    }

    /** Tell the web app which APK is installed, and notify builds with an older version code. */
    private void notifyUpdateIfNeeded() {
        long installedCode;
        try {
            PackageInfo pkg = getPackageManager().getPackageInfo(getPackageName(), 0);
            installedCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? pkg.getLongVersionCode()
                : pkg.versionCode;
        } catch (Exception ignored) {
            installedCode = 1;
        }

        if (getBridge() != null) {
            long code = installedCode;
            getBridge().getWebView().post(() -> getBridge().getWebView().evaluateJavascript(
                "window.SOLAR_SWITCH_APP_VERSION_CODE=" + code + ";", null));
        }

        if (installedCode >= LATEST_APP_VERSION_CODE) return;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && ContextCompat.checkSelfPermission(this, android.Manifest.permission.POST_NOTIFICATIONS)
                != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this,
                new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, UPDATE_NOTIFICATION_ID);
        }

        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel("app_updates", "App updates",
                NotificationManager.IMPORTANCE_HIGH);
            channel.setDescription("Notifications when a newer Solar Switch app is available");
            manager.createNotificationChannel(channel);
        }

        String url = "https://lumina-xi-ochre-15.vercel.app/download/Solar-Switch-latest.apk";
        PendingIntent pending = PendingIntent.getActivity(this, UPDATE_NOTIFICATION_ID,
            new Intent(Intent.ACTION_VIEW, Uri.parse(url)),
            PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                ? PendingIntent.FLAG_IMMUTABLE : 0));

        NotificationCompat.Builder notification = new NotificationCompat.Builder(this, "app_updates")
            .setSmallIcon(R.drawable.ic_stat_solar)
            .setBadgeIconType(NotificationCompat.BADGE_ICON_SMALL)
            .setContentTitle("Update Solar Switch")
            .setContentText("A newer app version and logo are available. Tap to update.")
            .setStyle(new NotificationCompat.BigTextStyle()
                .bigText("A newer Solar Switch app is available. Tap to download and install the updated APK."))
            .setContentIntent(pending)
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH);

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
                || ContextCompat.checkSelfPermission(this, android.Manifest.permission.POST_NOTIFICATIONS)
                == android.content.pm.PackageManager.PERMISSION_GRANTED) {
            NotificationManagerCompat.from(this).notify(UPDATE_NOTIFICATION_ID, notification.build());
        }
    }
}
