package com.solarswitch.app;

import android.app.Activity;
import android.content.Context;
import android.graphics.Color;
import android.net.Uri;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.VideoView;

/**
 * The opening video: after Android's own quick logo splash, the start of the Solar Switch video
 * plays full screen over the app while the site loads underneath, then fades away. It stops after
 * PLAY_MS, or as soon as it is tapped. If the video cannot play, the app simply shows at once.
 */
final class SplashVideo {
    /** How much of the video plays on each launch. */
    static final long PLAY_MS = 4000;
    // The video is portrait 1080 x 1920.
    private static final float VIDEO_ASPECT = 1080f / 1920f;

    private SplashVideo() {}

    /** A VideoView that takes exactly the size it is given (the cover size), not the video's own. */
    private static final class CoverVideoView extends VideoView {
        CoverVideoView(Context context) {
            super(context);
        }

        @Override
        protected void onMeasure(int widthMeasureSpec, int heightMeasureSpec) {
            ViewGroup.LayoutParams lp = getLayoutParams();
            if (lp != null && lp.width > 0 && lp.height > 0) setMeasuredDimension(lp.width, lp.height);
            else super.onMeasure(widthMeasureSpec, heightMeasureSpec);
        }
    }

    static void show(Activity activity) {
        ViewGroup root = activity.findViewById(android.R.id.content);
        if (root == null) return;
        FrameLayout overlay = new FrameLayout(activity);
        overlay.setBackgroundColor(Color.WHITE);
        overlay.setClickable(true);
        overlay.setClipChildren(true);

        CoverVideoView video = new CoverVideoView(activity);
        overlay.addView(video, new FrameLayout.LayoutParams(1, 1, Gravity.CENTER));
        root.addView(overlay, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        // Fill the screen without stretching: scale the video up until it covers, crop the rest.
        overlay.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> {
            int width = r - l;
            int height = b - t;
            if (width <= 0 || height <= 0) return;
            int coverW = Math.max(width, Math.round(height * VIDEO_ASPECT));
            int coverH = Math.round(coverW / VIDEO_ASPECT);
            if (coverH < height) {
                coverH = height;
                coverW = Math.round(height * VIDEO_ASPECT);
            }
            FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) video.getLayoutParams();
            if (lp.width != coverW || lp.height != coverH) {
                lp.width = coverW;
                lp.height = coverH;
                video.post(() -> video.setLayoutParams(lp));
            }
        });

        final boolean[] done = {false};
        Runnable finish = () -> {
            if (done[0]) return;
            done[0] = true;
            overlay.animate().alpha(0f).setDuration(350).withEndAction(() -> {
                video.stopPlayback();
                root.removeView(overlay);
            }).start();
        };

        video.setVideoURI(Uri.parse("android.resource://" + activity.getPackageName() + "/" + R.raw.splash_video));
        video.setOnPreparedListener(player -> {
            player.setVolume(0f, 0f);
            video.start();
            overlay.postDelayed(finish, PLAY_MS);
        });
        video.setOnCompletionListener(player -> finish.run());
        video.setOnErrorListener((player, what, extra) -> {
            finish.run();
            return true;
        });
        overlay.setOnClickListener((View v) -> finish.run());
        // Never keep anyone waiting if the video does not start.
        overlay.postDelayed(() -> {
            if (!video.isPlaying()) finish.run();
        }, 2500);
    }
}
