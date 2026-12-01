package com.solarswitch.app;

import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Lets the web app ask which APK is installed and install a newer one. Older APKs do not have
 * this plugin at all, which is how the web app knows they are out of date.
 */
@CapacitorPlugin(name = "AppUpdate")
public class AppUpdatePlugin extends Plugin {
    private final ExecutorService work = Executors.newSingleThreadExecutor();
    private final AtomicBoolean busy = new AtomicBoolean(false);

    @PluginMethod
    public void getInfo(PluginCall call) {
        JSObject result = new JSObject();
        result.put("versionCode", AppUpdater.installedCode(getContext()));
        result.put("versionName", AppUpdater.installedName(getContext()));
        call.resolve(result);
    }

    /** Downloads the APK (sending "progress" events) and opens Android's installer. */
    @PluginMethod
    public void install(PluginCall call) {
        String url = call.getString("url");
        if (!AppUpdater.isTrustedApkUrl(getContext(), url)) {
            call.reject("Untrusted download address");
            return;
        }
        if (!busy.compareAndSet(false, true)) {
            call.reject("An update is already downloading");
            return;
        }
        work.execute(() -> {
            try {
                File apk = AppUpdater.download(getContext(), url, (percent) -> {
                    JSObject event = new JSObject();
                    event.put("percent", percent);
                    notifyListeners("progress", event);
                });
                getActivity().runOnUiThread(() -> {
                    try {
                        AppUpdater.launchInstaller(getActivity(), apk);
                        call.resolve();
                    } catch (Exception e) {
                        call.reject("Could not open the installer", e);
                    }
                });
            } catch (Exception e) {
                call.reject(e.getMessage() == null ? "Download failed" : e.getMessage(), e);
            } finally {
                busy.set(false);
            }
        });
    }

    /** Opens an address from the app's own website in the phone's browser instead of the app. */
    @PluginMethod
    public void openInBrowser(PluginCall call) {
        String url = call.getString("url");
        if (!AppUpdater.isOwnSiteUrl(getContext(), url)) {
            call.reject("Untrusted address");
            return;
        }
        try {
            Intent view = new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE);
            getActivity().startActivity(view);
            call.resolve();
        } catch (Exception e) {
            call.reject("No browser found", e);
        }
    }
}
