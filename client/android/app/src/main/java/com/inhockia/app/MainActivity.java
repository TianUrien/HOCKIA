package com.inhockia.app;

import android.graphics.Color;
import android.os.Bundle;
import android.view.Gravity;
import android.view.ViewGroup;
import android.webkit.WebView;

import androidx.coordinatorlayout.widget.CoordinatorLayout;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.CapConfig;

import org.json.JSONException;

public class MainActivity extends BridgeActivity {
    /** Tablets get the phone layout: the WebView is held to this width (dp) and centred. */
    private static final int TABLET_CONTENT_WIDTH_DP = 640;

    LaunchIcon launchIcon;
    /** Tablets only: what shows on both sides of the page. */
    private ViewGroup aroundPage;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        launchIcon = new LaunchIcon(this);
        leaveLaunchToLaunchIcon();
        // Local plugins must be registered before the bridge is created.
        registerPlugin(InstallReferrerPlugin.class);
        registerPlugin(LaunchIconPlugin.class);
        super.onCreate(savedInstanceState);
        letterboxTablets();
        paintAroundPage(true);
    }

    /**
     * iOS needs the splash plugin's launch screen, and the two apps share one
     * configuration; a duration of 0 is the plugin's own way to sit it out.
     */
    private void leaveLaunchToLaunchIcon() {
        config = CapConfig.loadDefault(this);
        try {
            config.getPluginConfiguration("SplashScreen").getConfigJSON().put("launchShowDuration", 0);
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    /**
     * Behind the system bars, where the web view does not reach under them, and
     * beside the page on tablets. Through the theme as well: Capacitor paints
     * the window from it again on every status bar change.
     */
    void paintAroundPage(boolean launchCanvas) {
        int color = launchCanvas ? getColor(R.color.splash_background) : Color.WHITE;
        getTheme().applyStyle(launchCanvas ? R.style.AroundPageLaunch : R.style.AroundPage, true);
        if (aroundPage != null) aroundPage.setBackgroundColor(color);
        getWindow().getDecorView().setBackgroundColor(color);
    }

    /**
     * Founder ruling 2026-10-16: tablets show the phone layout, not the
     * desktop web layout. Capped at 640 dp and centred inside the bridge's
     * CoordinatorLayout, the WebView measures innerWidth 640 and the web app
     * never switches to its desktop (lg) breakpoint. Phones are untouched.
     */
    private void letterboxTablets() {
        int smallestWidthDp = getResources().getConfiguration().smallestScreenWidthDp;
        if (smallestWidthDp < 600) return;
        WebView webView = getBridge().getWebView();
        if (webView == null || !(webView.getParent() instanceof ViewGroup)) return;
        ViewGroup parent = (ViewGroup) webView.getParent();
        aroundPage = parent;
        float density = getResources().getDisplayMetrics().density;
        int widthPx = Math.round(Math.min(TABLET_CONTENT_WIDTH_DP, smallestWidthDp) * density);
        if (parent instanceof CoordinatorLayout) {
            CoordinatorLayout.LayoutParams lp = new CoordinatorLayout.LayoutParams(widthPx, ViewGroup.LayoutParams.MATCH_PARENT);
            lp.gravity = Gravity.CENTER_HORIZONTAL;
            webView.setLayoutParams(lp);
        } else {
            ViewGroup.LayoutParams lp = webView.getLayoutParams();
            lp.width = widthPx;
            webView.setLayoutParams(lp);
        }
    }
}
