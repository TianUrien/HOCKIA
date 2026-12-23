package com.inhockia.app;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** lib/launchSplash.ts → LaunchIcon: resolves when the system icon is gone. */
@CapacitorPlugin(name = "LaunchIcon")
public class LaunchIconPlugin extends Plugin {

    @PluginMethod
    public void release(final PluginCall call) {
        ((MainActivity) getActivity()).launchIcon.release(getBridge().getWebView(), call::resolve);
    }

    /** The space around the page (MainActivity.paintAroundPage) has the launch canvas's colour, or white. */
    @PluginMethod
    public void canvas(final PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        MainActivity activity = (MainActivity) getActivity();
        activity.runOnUiThread(() -> {
            activity.paintAroundPage(on);
            call.resolve();
        });
    }
}
