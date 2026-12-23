import UIKit
import WebKit
import Capacitor

/// The launch artwork's canvas colour (#fbfafd): LaunchScreen.storyboard,
/// capacitor.config.ts SplashScreen.backgroundColor and LAUNCH_CANVAS_COLOR in
/// src/lib/launchSplash.ts.
private let launchCanvasColor = UIColor(red: 0xfb / 255.0, green: 0xfa / 255.0, blue: 0xfd / 255.0, alpha: 1)

/// Tag of the root view in LaunchScreen.storyboard.
private let launchRootTag = 7001

/// iPad only. The splash plugin puts the launch storyboard's view inside the
/// web view and sizes it to the window at (0,0). The web view is a centred
/// 640 pt column here, so that view started 90 pt in and ran off the right
/// edge: the logo sat to the right, then jumped (fault 70, 2026-12-23). This
/// keeps the launch view on the web view's own bounds, so the storyboard at
/// launch, the plugin's copy and the in-app start screen all draw the artwork
/// in the same column. Phones keep Capacitor's plain WKWebView.
private final class TabletColumnWebView: WKWebView {
    override func layoutSubviews() {
        super.layoutSubviews()
        for subview in subviews where subview.tag == launchRootTag && subview.frame != bounds {
            subview.frame = bounds
        }
    }
}

/// Bridge view controller for HOCKIA (Main.storyboard). Registers the app's
/// own plugins.
class MainViewController: CAPBridgeViewController {
    /// Tablets get the phone layout (founder ruling 2026-10-16): the WebView
    /// is held to a phone-like width and centred, the rest of the screen is
    /// painted white. The web app then measures innerWidth 640 and never
    /// switches to its desktop (lg) layout. Phones are untouched. Frame-based
    /// on purpose: nothing native resizes the WebView (no keyboard plugin).
    private static let tabletContentWidth: CGFloat = 640
    private var letterboxed = false

    override open func webView(with frame: CGRect, configuration: WKWebViewConfiguration) -> WKWebView {
        guard UIDevice.current.userInterfaceIdiom == .pad else {
            return super.webView(with: frame, configuration: configuration)
        }
        return TabletColumnWebView(frame: frame, configuration: configuration)
    }

    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(AppSurfacePlugin())
    }

    override open func viewDidLoad() {
        super.viewDidLoad()
        guard traitCollection.userInterfaceIdiom == .pad, let webView = webView else { return }
        let container = UIView(frame: webView.frame)
        // The sides start in the launch colour, so the start screen has no
        // white strips; AppSurface.canvas turns them white with the page.
        container.backgroundColor = launchCanvasColor
        container.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.autoresizingMask = []
        view = container
        container.addSubview(webView)
        letterboxed = true
    }

    override open func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        guard letterboxed, let webView = webView else { return }
        let bounds = view.bounds
        let width = min(Self.tabletContentWidth, bounds.width)
        webView.frame = CGRect(x: ((bounds.width - width) / 2).rounded(), y: 0, width: width, height: bounds.height)
    }
}

/// The colour iOS paints under and around the web page. capacitor.config.ts
/// starts it violet (#7b39ec) so the hand-off from the launch artwork never
/// flashes white. Once the native splash is gone the web app asks for white
/// (src/lib/launchSplash.ts): with contentInset 'automatic' the WKWebView's
/// layout viewport is a little shorter than the screen (862 pt on an 874 pt
/// iPhone 17, measured 2026-10-10), so a page that exactly fits would
/// otherwise show a violet strip along the bottom edge.
@objc(AppSurfacePlugin)
public class AppSurfacePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AppSurfacePlugin"
    public let jsName = "AppSurface"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "applyLightSurface", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "canvas", returnType: CAPPluginReturnPromise)
    ]

    /// iPad: the web app holds the launch canvas (launchSplash.ts) from boot.
    private var canvasHeld = true

    private var tabletSides: UIView? {
        guard UIDevice.current.userInterfaceIdiom == .pad, let webView = bridge?.webView else { return nil }
        return webView.superview
    }

    /// iPad: the sides around the 640 pt page follow the page's launch canvas,
    /// as on Android tablets. Phones have no sides; nothing changes there.
    @objc func canvas(_ call: CAPPluginCall) {
        let on = call.getBool("on") ?? false
        DispatchQueue.main.async {
            self.canvasHeld = on
            self.tabletSides?.backgroundColor = on ? launchCanvasColor : .white
            call.resolve()
        }
    }

    @objc func applyLightSurface(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let webView = self.bridge?.webView else {
                call.resolve()
                return
            }
            webView.backgroundColor = .white
            webView.scrollView.backgroundColor = .white
            // With Keyboard resize 'native' the web view shrinks above the
            // keyboard, and for a frame while a sheet and the keyboard go
            // down together the window behind it showed: black by default.
            // White = the sheet surface, so such a frame reads as sheet
            // (UX review on an iPhone 16, 2026-12-14).
            if self.tabletSides == nil || !self.canvasHeld {
                webView.superview?.backgroundColor = .white
            }
            webView.window?.backgroundColor = .white
            if #available(iOS 15.0, *) {
                webView.underPageBackgroundColor = .white
            }
            call.resolve()
        }
    }
}
