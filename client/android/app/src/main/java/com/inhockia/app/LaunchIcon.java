package com.inhockia.app;

import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewTreeObserver;
import android.webkit.WebView;
import android.window.SplashScreenView;

import androidx.activity.ComponentActivity;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.splashscreen.SplashScreenViewProvider;

import java.util.Locale;

/**
 * The system launch icon, kept on top until the web page is really on screen.
 *
 * The Capacitor splash plugin holds the icon by refusing every draw of the
 * window, so the web view cannot put a single frame up until the icon is
 * gone: the screen was empty in between (UX lead, 2026-12-17). Here the window
 * draws from the start, under the icon, and the icon leaves once the web view
 * confirms that the page's first frame is drawn.
 *
 * Nobody stays behind the icon: it goes after FIRST_FRAME_LIMIT_MS when the
 * frame is never confirmed, and after LAUNCH_LIMIT_MS when the page never
 * reports at all.
 */
final class LaunchIcon {

    static final long LAUNCH_LIMIT_MS = 8000;
    static final long FIRST_FRAME_LIMIT_MS = 3000;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable remove = this::remove;
    private final ViewTreeObserver.OnPreDrawListener centre = this::keepCentred;
    private final ViewGroup window;
    private SplashScreenViewProvider icon;
    private Runnable onRemoved;
    private boolean released;
    private boolean removed;

    /** Call before super.onCreate. */
    LaunchIcon(ComponentActivity activity) {
        SplashScreen.installSplashScreen(activity).setOnExitAnimationListener((view) -> {
            icon = view;
            if (removed) view.remove();
        });
        window = (ViewGroup) activity.getWindow().getDecorView();
        window.getViewTreeObserver().addOnPreDrawListener(centre);
        main.postDelayed(remove, LAUNCH_LIMIT_MS);
    }

    /**
     * With a three-button bar Android hands the app its icon centred above the
     * bar, half a bar higher than it just drew it, and the mark jumps. This
     * runs after every layout and before its draw, so it never shows: the
     * exit listener above can come several frames later.
     */
    private boolean keepCentred() {
        View mark = null;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            for (int i = window.getChildCount() - 1; i >= 0 && mark == null; i--) {
                if (window.getChildAt(i) instanceof SplashScreenView) {
                    mark = ((SplashScreenView) window.getChildAt(i)).getIconView();
                }
            }
        }
        if (mark != null && mark.getHeight() > 0) {
            int[] at = new int[2];
            mark.getLocationInWindow(at);
            float off = window.getHeight() / 2f - (at[1] + mark.getHeight() / 2f);
            if (Math.abs(off) >= 1) mark.setTranslationY(mark.getTranslationY() + off);
        }
        return true;
    }

    /** The page has its first screen in the document; the icon goes once that is drawn. */
    void release(WebView webView, Runnable done) {
        main.post(() -> {
            if (removed) {
                done.run();
                return;
            }
            onRemoved = done;
            if (released) return;
            released = true;
            main.removeCallbacks(remove);
            main.postDelayed(remove, FIRST_FRAME_LIMIT_MS);
            webView.evaluateJavascript(centreOnScreen(webView), (ignored) -> webView.postVisualStateCallback(0, new WebView.VisualStateCallback() {
                @Override
                public void onComplete(long requestId) {
                    // The next draw has the page. Let it, and the frame after it, through.
                    View root = webView.getRootView();
                    webView.invalidate();
                    root.postOnAnimation(() -> root.postOnAnimation(remove));
                }
            }));
        });
    }

    /**
     * The icon is centred on the screen. The page is not, when the system bars
     * sit outside the web view (web views older than 140 and some tablets), so
     * it is told how far its own middle is from the screen's.
     */
    private String centreOnScreen(WebView webView) {
        int[] at = new int[2];
        webView.getLocationInWindow(at);
        float off = window.getHeight() / 2f - (at[1] + webView.getHeight() / 2f);
        float density = webView.getResources().getDisplayMetrics().density;
        return String.format(Locale.US, "document.documentElement.style.setProperty('--launch-shift','%.2fpx')", off / density);
    }

    private void remove() {
        if (removed) return;
        removed = true;
        main.removeCallbacks(remove);
        window.getViewTreeObserver().removeOnPreDrawListener(centre);
        if (icon != null) icon.remove();
        if (onRemoved != null) onRemoved.run();
    }
}
