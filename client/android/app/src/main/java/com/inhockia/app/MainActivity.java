package com.inhockia.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.widget.FrameLayout;

import androidx.coordinatorlayout.widget.CoordinatorLayout;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.CapConfig;

import org.json.JSONException;

public class MainActivity extends BridgeActivity {
    /** Tablets get the phone layout: the WebView is held to this width (dp) and centred. */
    private static final int TABLET_CONTENT_WIDTH_DP = 640;
    /** Android's own light scrim for a transparent navigation bar (90 % white). */
    private static final int NAV_BUTTONS_BACKDROP = 0xE6FFFFFF;

    LaunchIcon launchIcon;
    /** Tablets only: what shows on both sides of the page. */
    private ViewGroup aroundPage;
    /** Three-button navigation only: what sits between the page and the phone's own buttons. */
    private View navButtonsBackdrop;
    private boolean launchCanvasOn = true;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        launchIcon = new LaunchIcon(this);
        leaveLaunchToLaunchIcon();
        // Local plugins must be registered before the bridge is created.
        registerPlugin(InstallReferrerPlugin.class);
        registerPlugin(LaunchIconPlugin.class);
        super.onCreate(savedInstanceState);
        nameNotificationChannel();
        letterboxTablets();
        backNavButtons();
        paintAroundPage(true);
    }

    /** Where Android filed Hockia's pushes while the app had no channel of its own. */
    private static final String UNNAMED_CHANNEL = "fcm_fallback_notification_channel";

    /**
     * The server sends every push to this channel. Without it Android filed
     * them under "Miscellaneous" (founder's Samsung, 22 Dec 2026). Made at
     * start-up, before a push can arrive: a phone only has a push address once
     * the app has run. Creating it again only refreshes its name, which follows
     * the phone's language; what the member chose for it is theirs and stays.
     *
     * The old "Miscellaneous" is removed, once. A member who had turned it off
     * said no to these notifications, so the new category starts off for them.
     */
    private void nameNotificationChannel() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) return;
        NotificationChannel unnamed = manager.getNotificationChannel(UNNAMED_CHANNEL);
        boolean turnedOff = unnamed != null && unnamed.getImportance() == NotificationManager.IMPORTANCE_NONE;
        NotificationChannel channel = new NotificationChannel(
            getString(R.string.notification_channel_id),
            getString(R.string.notification_channel_name),
            turnedOff ? NotificationManager.IMPORTANCE_NONE : NotificationManager.IMPORTANCE_HIGH
        );
        channel.setShowBadge(true);
        manager.createNotificationChannel(channel);
        if (unnamed != null) manager.deleteNotificationChannel(UNNAMED_CHANNEL);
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
        launchCanvasOn = launchCanvas;
        sizeNavButtonsBackdrop();
    }

    /**
     * The page is drawn edge to edge, so with three-button navigation its rows
     * scrolled behind the phone's Recents, Home and Back and neither could be
     * read (founder's Samsung, 22 Dec 2026). The system's own scrim for this
     * (navigation bar contrast) is not drawn over the web view on the Android
     * versions tried, so the app draws the same light band itself and turns the
     * system's off, to never have two. Gesture navigation has no buttons to
     * back, and gets nothing.
     */
    private void backNavButtons() {
        if (Build.VERSION.SDK_INT >= 29) getWindow().setNavigationBarContrastEnforced(false);
        ViewGroup content = findViewById(android.R.id.content);
        if (content == null) return;
        navButtonsBackdrop = new View(this);
        navButtonsBackdrop.setBackgroundColor(NAV_BUTTONS_BACKDROP);
        navButtonsBackdrop.setVisibility(View.GONE);
        navButtonsBackdrop.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        content.addView(
            navButtonsBackdrop,
            new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, Gravity.BOTTOM)
        );
        // Both: older Androids stop handing insets to a view whose sibling used them.
        ViewCompat.setOnApplyWindowInsetsListener(navButtonsBackdrop, (v, insets) -> {
            v.post(this::sizeNavButtonsBackdrop);
            return insets;
        });
        content.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> v.post(this::sizeNavButtonsBackdrop));
    }

    private void sizeNavButtonsBackdrop() {
        View band = navButtonsBackdrop;
        if (band == null) return;
        int height = launchCanvasOn ? 0 : navButtonsHeight();
        ViewGroup.LayoutParams lp = band.getLayoutParams();
        int visibility = height > 0 ? View.VISIBLE : View.GONE;
        if (lp.height == height && band.getVisibility() == visibility) return;
        lp.height = height;
        band.setLayoutParams(lp);
        band.setVisibility(visibility);
    }

    /** The navigation bar's height when it holds buttons and the page reaches under it; else 0. */
    private int navButtonsHeight() {
        View decor = getWindow().getDecorView();
        ViewGroup content = findViewById(android.R.id.content);
        WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(decor);
        if (insets == null || content == null) return 0;
        // Buttons can be tapped; the gesture pill cannot.
        if (insets.getInsets(WindowInsetsCompat.Type.tappableElement()).bottom <= 0) return 0;
        Insets bar = insets.getInsets(WindowInsetsCompat.Type.navigationBars());
        if (bar.bottom <= 0) return 0;
        // Where the system keeps the page above the bar, the bar has its own colour.
        int[] at = new int[2];
        content.getLocationInWindow(at);
        boolean pageUnderBar = content.getPaddingBottom() == 0 && at[1] + content.getHeight() >= decor.getHeight();
        return pageUnderBar ? bar.bottom : 0;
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
