package com.samdev.kingscard;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.DisplayCutout;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.ValueCallback;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * King's Card is one full-screen page. The game itself (HTML, CSS, JS) is served to the page from
 * inside the app: from a downloaded update if there is one, otherwise from the copy built in.
 * This class sets up the screen; LanBridge runs hotspot play; Updater fetches new versions.
 */
public class MainActivity extends Activity {
    // A made-up address that never reaches the internet: every request to it is answered below.
    private static final String HOST = "app.kingscard.invalid";
    private static final String HOME = "https://" + HOST + "/index.html";

    private WebView web;
    private LanBridge lan;
    private Updater updater;
    private volatile File webDir; // downloaded game folder, or null for the built-in copy
    private int insetTop, insetBottom, insetLeft, insetRight;
    private boolean resumedOnce;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }

        web = new WebView(this);
        web.setBackgroundColor(0xFF0B1036);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        web.setHapticFeedbackEnabled(false);
        web.setOnLongClickListener(new View.OnLongClickListener() {
            @Override
            public boolean onLongClick(View v) { return true; } // no text-selection popups over the table
        });

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportZoom(false);
        s.setTextZoom(100);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE); // files come from the app, so a cache would only hide updates
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);

        updater = new Updater(this, new Updater.Listener() {
            @Override
            public void onUpdate(String state, String name) {
                callPage("update", state, name == null ? "" : name);
            }
        });
        webDir = updater.activeWebDir();

        lan = new LanBridge(this, web);
        lan.attach(updater, new Runnable() {
            @Override
            public void run() { reloadGame(); }
        });
        web.addJavascriptInterface(lan, "KCBridge");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return serve(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !HOST.equals(request.getUrl().getHost()); // the game never leaves its own page
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                pushInsets();
            }
        });

        web.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override
            public WindowInsets onApplyWindowInsets(View v, WindowInsets insets) {
                int top = 0, bottom = 0, left = 0, right = 0;
                if (Build.VERSION.SDK_INT >= 30) {
                    Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                    top = i.top; bottom = i.bottom; left = i.left; right = i.right;
                } else {
                    if (Build.VERSION.SDK_INT >= 28) {
                        DisplayCutout c = insets.getDisplayCutout();
                        if (c != null) {
                            top = c.getSafeInsetTop(); left = c.getSafeInsetLeft(); right = c.getSafeInsetRight();
                        }
                    }
                    top = Math.max(top, insets.getSystemWindowInsetTop());
                    bottom = insets.getSystemWindowInsetBottom();
                    left = Math.max(left, insets.getSystemWindowInsetLeft());
                    right = Math.max(right, insets.getSystemWindowInsetRight());
                }
                insetTop = top; insetBottom = bottom; insetLeft = left; insetRight = right;
                pushInsets();
                return insets;
            }
        });

        setContentView(web);
        hideBars();
        web.loadUrl(HOME);
        handleIntent(getIntent());
    }

    /* ---------- serving the game to the page ---------- */

    private static String mime(String path) {
        String p = path.toLowerCase();
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js")) return "text/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".woff")) return "font/woff";
        if (p.endsWith(".mp3")) return "audio/mpeg";
        if (p.endsWith(".ogg")) return "audio/ogg";
        if (p.endsWith(".wav")) return "audio/wav";
        return "application/octet-stream";
    }

    private static WebResourceResponse reply(int code, String reason, String mime, InputStream body) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        boolean text = mime.startsWith("text/") || mime.equals("application/json") || mime.equals("image/svg+xml");
        return new WebResourceResponse(mime, text ? "utf-8" : null, code, reason, headers, body);
    }

    private WebResourceResponse serve(Uri url) {
        InputStream empty = new ByteArrayInputStream(new byte[0]);
        if (!HOST.equals(url.getHost())) return reply(403, "Blocked", "text/plain", empty); // the page has no business online
        String path = url.getPath();
        if (path == null || path.isEmpty() || path.equals("/")) path = "/index.html";
        if (path.contains("..")) return reply(404, "Not Found", "text/plain", empty);
        path = path.substring(1);
        try {
            File dir = webDir;
            if (dir != null) {
                File f = new File(dir, path);
                if (f.isFile()) return reply(200, "OK", mime(path), new FileInputStream(f));
            }
            return reply(200, "OK", mime(path), getAssets().open("www/" + path));
        } catch (Exception e) {
            return reply(404, "Not Found", "text/plain", empty);
        }
    }

    /** Switch to a freshly downloaded game bundle without closing the app. */
    void reloadGame() {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                webDir = updater.activeWebDir();
                web.clearCache(true);
                web.loadUrl(HOME);
            }
        });
    }

    private void callPage(String fn, Object... args) {
        StringBuilder sb = new StringBuilder("window.KCNative&&KCNative.").append(fn).append('(');
        for (int i = 0; i < args.length; i++) {
            if (i > 0) sb.append(',');
            sb.append(args[i] instanceof Number ? String.valueOf(args[i]) : JSONObject.quote(String.valueOf(args[i])));
        }
        final String code = sb.append(");").toString();
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try { web.evaluateJavascript(code, null); } catch (Exception ignored) { }
            }
        });
    }

    /* ---------- screen ---------- */

    /** Tell the page how much room the camera cut-out and system bars take, in CSS pixels. */
    private void pushInsets() {
        float d = getResources().getDisplayMetrics().density;
        String js = "(function(s){s.setProperty('--sat','" + Math.round(insetTop / d) + "px');"
                + "s.setProperty('--sab','" + Math.round(insetBottom / d) + "px');"
                + "s.setProperty('--sal','" + Math.round(insetLeft / d) + "px');"
                + "s.setProperty('--sar','" + Math.round(insetRight / d) + "px');"
                + "})(document.documentElement.style);window.dispatchEvent(new Event('resize'));";
        try { web.evaluateJavascript(js, null); } catch (Exception ignored) { }
    }

    private void hideBars() {
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) {
                c.hide(WindowInsets.Type.systemBars());
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideBars();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (updater != null && resumedOnce) updater.check(false); // at most once every few hours
        resumedOnce = true; // the first check waits until the page says it is ready
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleIntent(intent);
    }

    private void handleIntent(Intent intent) {
        if (intent != null && Updater.ACTION_INSTALL_STATUS.equals(intent.getAction())) updater.onInstallStatus(intent);
    }

    /** Back first closes whatever is open inside the game; from the home screen it leaves the app. */
    @Override
    public void onBackPressed() {
        web.evaluateJavascript("(function(){try{return !!(window.KCNative&&KCNative.back());}catch(e){return false;}})()", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String handled) {
                if (!"true".equals(handled)) moveTaskToBack(true);
            }
        });
    }

    @Override
    protected void onDestroy() {
        if (lan != null) lan.shutdown();
        if (updater != null) updater.shutdown();
        if (web != null) {
            web.removeJavascriptInterface("KCBridge");
            web.destroy();
        }
        super.onDestroy();
    }
}
