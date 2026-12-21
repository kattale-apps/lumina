package com.solarswitch.app;

import android.app.DownloadManager;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.webkit.URLUtil;
import android.widget.Toast;

/**
 * Files the website offers to download (such as checkout terms at /terms/download) are saved to
 * the phone's Downloads with Android's download manager; the web view cannot save them itself.
 * Only files from the app's own website; APKs go through the app's own updater instead.
 */
final class FileDownloads {
    private FileDownloads() {}

    static void save(Context context, String url, String contentDisposition, String mimeType) {
        if (!AppUpdater.isOwnSiteUrl(context, url) || url.split("[?#]")[0].endsWith(".apk")) return;
        try {
            String name = URLUtil.guessFileName(url, contentDisposition, mimeType);
            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
            request.setTitle(name);
            request.setMimeType(mimeType);
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            // Android 10+: the shared Downloads folder needs no permission; older phones keep it
            // in the download manager's own place, still opened from its notification.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
            DownloadManager manager = (DownloadManager) context.getSystemService(Context.DOWNLOAD_SERVICE);
            manager.enqueue(request);
            Toast.makeText(context, "Downloading " + name, Toast.LENGTH_SHORT).show();
        } catch (Exception e) {
            Toast.makeText(context, "The download did not start. Please try again.", Toast.LENGTH_SHORT).show();
        }
    }
}
