package dev.davidslayback.escapethebox;

import android.app.Activity;
import android.content.pm.ApplicationInfo;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.IOException;
import java.util.Map;

/**
 * Escape the box as an Android app: one full-screen WebView over the web build (dist/play, copied into the APK's
 * assets/play by scripts/android.sh). The page is served from the APK under an https origin, so WebAssembly gets
 * its MIME type and localStorage (the best score and the sound setting) persists. The page's "Back" link leaves
 * /play, which here closes the app instead of opening a homepage the APK doesn't have.
 */
public class MainActivity extends Activity {
    // WebView's reserved host for app content: requests to it never reach the network.
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START = "https://" + HOST + "/play/index.html";
    private static final Map<String, String> TYPES = Map.of(
            "html", "text/html", "js", "text/javascript", "wasm", "application/wasm",
            "mp4", "video/mp4", "jpg", "image/jpeg", "png", "image/png", "css", "text/css");

    private WebView web;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        // A debug build (gradlew assembleDebug) can be inspected from chrome://inspect over adb; a release one can't.
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        // The tour clip plays muted on the start screen; the game's own sound still waits for a tap (the page).
        s.setMediaPlaybackRequiresUserGesture(false);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri url = req.getUrl();
                if (!HOST.equals(url.getHost())) return null;
                String path = url.getPath() == null ? "" : url.getPath().replaceFirst("^/", "");
                if (path.isEmpty() || path.endsWith("/")) path += "index.html";
                String ext = path.substring(path.lastIndexOf('.') + 1);
                try {
                    return new WebResourceResponse(TYPES.getOrDefault(ext, "application/octet-stream"), null,
                            getAssets().open(path));
                } catch (IOException e) {
                    return new WebResourceResponse("text/plain", null, 404, "Not Found", null, null);
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri url = req.getUrl();
                String path = url.getPath() == null ? "" : url.getPath();
                if (HOST.equals(url.getHost()) && path.startsWith("/play/")) return false;
                finish();
                return true;
            }
        });
        setContentView(web);
        immersive();
        // Load once the view is laid out in the window: loaded before, the page starts at a pixel ratio of 1 and then
        // jumps to the screen's, and the game (which fixes its scale factor at 1, game3d main.rs) then sizes its
        // canvas and UI in device pixels, everything 2-3x too small.
        web.post(() -> {
            if (state == null) web.loadUrl(START);
            else web.restoreState(state);
        });
    }

    /** Hides the status and navigation bars; a swipe from an edge shows them for a moment. */
    private void immersive() {
        WindowInsetsController c = web.getWindowInsetsController();
        if (c == null) return;
        c.hide(WindowInsets.Type.systemBars());
        c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
    }

    @Override
    public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (focus) immersive();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    // The page pauses the game when it loses focus (game3d flow), and the WebView stops its timers here.
    @Override
    protected void onPause() {
        super.onPause();
        web.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }
}
