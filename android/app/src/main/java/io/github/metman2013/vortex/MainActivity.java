package io.github.metman2013.vortex;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.app.PendingIntent;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.app.UiModeManager;
import android.content.res.Configuration;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Vortex for Android: the dashboard, bundled in the app, with its own
 * settings, like the desktop app. The web files live in assets/www and are
 * served from https://appassets.androidplatform.net/. The page's
 * js/local-backend.js polls the station's cloud API (through httpGet below)
 * and keeps the history on the phone, so no server is needed.
 */
public class MainActivity extends Activity {
    static final String ACTION_SETTINGS = "io.github.metman2013.vortex.SETTINGS";
    private static final String ACTION_INSTALL_STATUS = "io.github.metman2013.vortex.INSTALL_STATUS";
    // Releases of this app: the repository is metman2013/Tornyx (it was metman2013/Vortex before 1.6.5;
    // GitHub still redirects the old address).
    private static final String[] UPDATE_URL_PREFIXES = {
        "https://github.com/metman2013/Tornyx/releases/download/",
        "https://github.com/metman2013/Vortex/releases/download/",
    };
    private static final String HOST = "appassets.androidplatform.net";
    private static final String ORIGIN = "https://" + HOST + "/";
    private static final String DASHBOARD = ORIGIN + "index.html";
    /** On a TV (Fire TV, Android TV / Google TV): one big screen for across the room. */
    private static final String TV_DASHBOARD = ORIGIN + "tv.html";
    private boolean tv;
    private static final String SETTINGS = ORIGIN + "settings.html";
    private static final String PREFS = "vortex";
    private static final String KEY_SETTINGS = "settings";
    private static final int BG = Color.parseColor("#0a1020");
    private static final int MAX_BODY = 8 * 1024 * 1024;
    private static final Map<String, String> MIME = new HashMap<>();
    static {
        MIME.put("html", "text/html"); MIME.put("js", "text/javascript"); MIME.put("mjs", "text/javascript");
        MIME.put("css", "text/css"); MIME.put("json", "application/json"); MIME.put("webmanifest", "application/manifest+json");
        MIME.put("svg", "image/svg+xml"); MIME.put("png", "image/png"); MIME.put("jpg", "image/jpeg"); MIME.put("jpeg", "image/jpeg");
        MIME.put("webp", "image/webp"); MIME.put("gif", "image/gif"); MIME.put("ico", "image/x-icon"); MIME.put("txt", "text/plain");
    }

    private static final int REQ_LOCATION = 7;
    private static final long FRESH_LOCATION_MS = 15 * 60 * 1000L;

    private final ExecutorService http = Executors.newFixedThreadPool(3);
    private final List<String> waitingForPermission = new ArrayList<>();
    private WebView web;

    @Override
    protected void onCreate(Bundle state) {
        tv = isTv();
        super.onCreate(state);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        // Draw edge-to-edge on every Android version (15+ always does) and pad
        // the page ourselves, so the result is the same everywhere.
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
        } else {
            root.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            int l, t, r, b;
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                l = i.left; t = i.top; r = i.right; b = i.bottom;
            } else {
                l = insets.getSystemWindowInsetLeft(); t = insets.getSystemWindowInsetTop();
                r = insets.getSystemWindowInsetRight(); b = insets.getSystemWindowInsetBottom();
            }
            v.setPadding(l, t, r, b);
            return insets;
        });

        web = new WebView(this);
        web.setBackgroundColor(BG);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportZoom(false);
        // A webcam picture from a camera or server on the home network (http://192.168…) may show;
        // scripts and data still only come over https or through the app.
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        s.setUserAgentString(s.getUserAgentString() + " VortexAndroid/" + BuildConfig.VERSION_NAME);
        web.addJavascriptInterface(new Bridge(), "VortexAndroid");
        web.setWebViewClient(new Client());
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        applyScreenOn();

        if (state != null && web.restoreState(state) != null) return;
        boolean firstRun = !prefs().contains(KEY_SETTINGS);
        web.loadUrl(firstRun || ACTION_SETTINGS.equals(getIntent().getAction()) ? SETTINGS : home());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (ACTION_SETTINGS.equals(intent.getAction())) web.loadUrl(SETTINGS);
        else if (ACTION_INSTALL_STATUS.equals(intent.getAction())) onInstallStatus(intent);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        web.resumeTimers();
    }

    @Override
    protected void onPause() {
        web.onPause();
        web.pauseTimers(); // no polling while Vortex isn't on screen
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        http.shutdownNow();
        web.destroy();
        super.onDestroy();
    }

    /**
     * Back goes back in the page's history (settings → dashboard) and otherwise
     * leaves the app. On Android 13+ that is a callback that is registered only
     * while there is somewhere to go back to, so the system's predictive Back
     * (leave the app) works the rest of the time; Android 16 requires it.
     */
    private Object backCallback;

    private void updateBack() {
        if (Build.VERSION.SDK_INT < 33 || web == null) return;
        boolean need = web.canGoBack();
        android.window.OnBackInvokedDispatcher d = getOnBackInvokedDispatcher();
        if (need && backCallback == null) {
            android.window.OnBackInvokedCallback cb = () -> { if (web.canGoBack()) web.goBack(); updateBack(); };
            backCallback = cb;
            d.registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, cb);
        } else if (!need && backCallback != null) {
            d.unregisterOnBackInvokedCallback((android.window.OnBackInvokedCallback) backCallback);
            backCallback = null;
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() { // Android 12 and older
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    // ------------------------------------------------------------ settings

    private SharedPreferences prefs() {
        return getSharedPreferences(PREFS, MODE_PRIVATE);
    }

    private JSONObject settings() {
        try {
            return new JSONObject(prefs().getString(KEY_SETTINGS, "{}"));
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    private String home() {
        return tv ? TV_DASHBOARD : DASHBOARD;
    }

    private boolean isTv() {
        UiModeManager ui = (UiModeManager) getSystemService(UI_MODE_SERVICE);
        PackageManager pm = getPackageManager();
        return (ui != null && ui.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION)
                || pm.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
                || pm.hasSystemFeature("amazon.hardware.fire_tv");
    }

    /** The remote's Menu (≡) button opens the TV screen's menu, as OK does. */
    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        if (tv && e.getKeyCode() == KeyEvent.KEYCODE_MENU && web != null && web.getUrl() != null && web.getUrl().startsWith(TV_DASHBOARD)) {
            if (e.getAction() == KeyEvent.ACTION_UP) web.evaluateJavascript("window.tornyxTvMenu && tornyxTvMenu()", null);
            return true;
        }
        return super.dispatchKeyEvent(e);
    }

    private void applyScreenOn() {
        JSONObject android = settings().optJSONObject("android");
        // A TV stays on while Tornyx is showing; the TV's own sleep timer still applies.
        boolean on = tv || (android != null && android.optBoolean("keepScreenOn", false));
        if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    private void openDashboard() {
        applyScreenOn();
        web.loadUrl(home());
        web.postDelayed(() -> { web.clearHistory(); updateBack(); }, 500); // Back from the dashboard leaves the app
    }

    /** Called from the page (js/local-backend.js and settings.js). */
    private final class Bridge {
        @JavascriptInterface
        public String getSettings() {
            JSONObject s = settings();
            JSONObject out = new JSONObject();
            try {
                out.put("exists", prefs().contains(KEY_SETTINGS));
                out.put("env", s.optJSONObject("env") != null ? s.optJSONObject("env") : new JSONObject());
                out.put("android", s.optJSONObject("android") != null ? s.optJSONObject("android") : new JSONObject());
                out.put("version", BuildConfig.VERSION_NAME);
                out.put("store", BuildConfig.STORE); // github (updates itself) or play (updates through Google Play)
            } catch (JSONException ignored) {
                // cannot happen with these values
            }
            return out.toString();
        }

        @JavascriptInterface
        public void saveSettings(String json) {
            try {
                JSONObject in = new JSONObject(json);
                JSONObject s = new JSONObject();
                s.put("env", in.optJSONObject("env") != null ? in.optJSONObject("env") : new JSONObject());
                s.put("android", in.optJSONObject("android") != null ? in.optJSONObject("android") : new JSONObject());
                prefs().edit().putString(KEY_SETTINGS, s.toString()).apply();
            } catch (JSONException e) {
                return;
            }
            runOnUiThread(MainActivity.this::openDashboard);
        }

        @JavascriptInterface
        public void closeSettings() {
            runOnUiThread(MainActivity.this::openDashboard);
        }

        /** Download a new Tornyx APK from this repository's releases and hand it to Android's installer. */
        @JavascriptInterface
        public void installUpdate(String url) {
            if (!"github".equals(BuildConfig.STORE)) { openStore(); return; } // Google Play installs updates itself
            boolean ours = false;
            if (url != null) for (String p : UPDATE_URL_PREFIXES) ours |= url.regionMatches(true, 0, p, 0, p.length());
            if (!ours || !url.endsWith(".apk")) {
                updateStatus("error", "not a Tornyx release");
                return;
            }
            if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
                runOnUiThread(() -> {
                    try {
                        startActivity(new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                Uri.parse("package:" + getPackageName())));
                    } catch (ActivityNotFoundException ignored) {
                        // no such settings screen
                    }
                    updateStatus("permission", null);
                });
                return;
            }
            http.execute(() -> downloadAndInstall(url));
        }

        /** Opens this app's Google Play page (the Play Store app, or the web page without it). */
        @JavascriptInterface
        public void openStore() {
            runOnUiThread(() -> {
                String id = getPackageName();
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + id)));
                } catch (ActivityNotFoundException e) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=" + id)));
                    } catch (ActivityNotFoundException ignored) {
                        // no browser
                    }
                }
            });
        }

        /** The phone's approximate location; answers window.__vortexLocation(id, lat, lon, error). */
        @JavascriptInterface
        public void getLocation(String id) {
            runOnUiThread(() -> locate(id));
        }

        /**
         * GET a URL without the browser's CORS rules; answers window.__vortexHttp(id, status, body, type).
         * Plain http is allowed for a Vortex server on the home network.
         */
        @JavascriptInterface
        public void httpGet(String id, String url, String headersJson) {
            http.execute(() -> {
                int status;
                String body, type = "application/json";
                HttpURLConnection c = null;
                try {
                    URL u = new URL(url);
                    if (!"https".equals(u.getProtocol()) && !"http".equals(u.getProtocol())) throw new IOException("http(s) only");
                    c = (HttpURLConnection) u.openConnection();
                    c.setConnectTimeout(15000);
                    c.setReadTimeout(15000);
                    c.setInstanceFollowRedirects(true);
                    c.setRequestProperty("User-Agent", "Tornyx-Android/" + BuildConfig.VERSION_NAME + " (+https://github.com/metman2013/Tornyx)");
                    JSONObject h = new JSONObject(headersJson == null || headersJson.isEmpty() ? "{}" : headersJson);
                    for (Iterator<String> it = h.keys(); it.hasNext(); ) {
                        String k = it.next();
                        if (!k.equalsIgnoreCase("user-agent") && !k.equalsIgnoreCase("host")) c.setRequestProperty(k, h.optString(k));
                    }
                    status = c.getResponseCode();
                    if (c.getContentType() != null) type = c.getContentType();
                    InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
                    body = in == null ? "" : read(in);
                } catch (Exception e) {
                    status = 0;
                    body = e.getClass().getSimpleName() + (e.getMessage() != null ? ": " + e.getMessage() : "");
                } finally {
                    if (c != null) c.disconnect();
                }
                String js = "window.__vortexHttp && window.__vortexHttp(" + JSONObject.quote(id) + "," + status + ","
                        + JSONObject.quote(body) + "," + JSONObject.quote(type) + ")";
                runOnUiThread(() -> web.evaluateJavascript(js, null));
            });
        }
    }

    // ------------------------------------------------------------ updates

    private void updateStatus(String state, String message) {
        String js = "window.__vortexUpdate && window.__vortexUpdate(" + JSONObject.quote(state) + ","
                + (message == null ? "null" : JSONObject.quote(message)) + ")";
        runOnUiThread(() -> web.evaluateJavascript(js, null));
    }

    private void downloadAndInstall(String url) {
        HttpURLConnection c = null;
        PackageInstaller.Session session = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(20000);
            c.setReadTimeout(30000);
            c.setInstanceFollowRedirects(true); // GitHub redirects to its download host
            c.setRequestProperty("User-Agent", "Vortex-Weather-Android/" + BuildConfig.VERSION_NAME);
            int status = c.getResponseCode();
            if (status != 200) throw new IOException("download failed (" + status + ")");
            long total = c.getContentLengthLong();

            PackageInstaller installer = getPackageManager().getPackageInstaller();
            PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
            params.setAppPackageName(getPackageName());
            int id = installer.createSession(params);
            session = installer.openSession(id);
            try (InputStream in = c.getInputStream(); OutputStream out = session.openWrite("vortex.apk", 0, total > 0 ? total : -1)) {
                byte[] buf = new byte[65536];
                long done = 0;
                int n, lastPct = -1;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                    done += n;
                    int pct = total > 0 ? (int) (done * 100 / total) : -1;
                    if (pct >= 0 && pct / 10 != lastPct / 10) {
                        lastPct = pct;
                        updateStatus("downloading", "Downloading… " + pct + "%");
                    }
                }
                session.fsync(out);
            }
            Intent result = new Intent(this, MainActivity.class).setAction(ACTION_INSTALL_STATUS);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            PendingIntent pi = PendingIntent.getActivity(this, id, result, flags);
            updateStatus("installing", null);
            session.commit(pi.getIntentSender());
            session.close();
            session = null;
        } catch (Exception e) {
            if (session != null) session.abandon();
            updateStatus("error", e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName());
        } finally {
            if (c != null) c.disconnect();
        }
    }

    @SuppressWarnings("deprecation")
    private void onInstallStatus(Intent intent) {
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null) {
                try {
                    startActivity(confirm);
                    return;
                } catch (ActivityNotFoundException ignored) {
                    // fall through to the error below
                }
            }
        }
        if (status == PackageInstaller.STATUS_SUCCESS) return; // the app restarts as the new version
        String msg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
        if (status == PackageInstaller.STATUS_FAILURE_ABORTED) msg = "cancelled";
        else if (status == PackageInstaller.STATUS_FAILURE_CONFLICT || status == PackageInstaller.STATUS_FAILURE_INCOMPATIBLE)
            msg = "it was signed with a different key. Uninstall Vortex, then install the new version from the Releases page";
        updateStatus("error", msg != null ? msg : "installation failed");
    }

    // ------------------------------------------------------------ location

    private boolean hasLocationPermission() {
        return Build.VERSION.SDK_INT < 23
                || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private void locate(String id) {
        if (!hasLocationPermission()) {
            waitingForPermission.add(id);
            if (waitingForPermission.size() == 1) requestPermissions(new String[]{Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_LOCATION);
            return;
        }
        LocationManager lm = (LocationManager) getSystemService(LOCATION_SERVICE);
        if (lm == null) { replyLocation(id, null, "Location isn't available on this device"); return; }
        Location best = null;
        for (String p : lm.getProviders(true)) {
            try {
                Location l = lm.getLastKnownLocation(p);
                if (l != null && (best == null || l.getTime() > best.getTime())) best = l;
            } catch (SecurityException | IllegalArgumentException ignored) {
                // this provider needs a permission we don't ask for
            }
        }
        if (best != null && System.currentTimeMillis() - best.getTime() < FRESH_LOCATION_MS) {
            replyLocation(id, best, null);
            return;
        }
        String provider = Build.VERSION.SDK_INT >= 31 && lm.getAllProviders().contains(LocationManager.FUSED_PROVIDER)
                ? LocationManager.FUSED_PROVIDER : LocationManager.NETWORK_PROVIDER;
        if (!lm.isProviderEnabled(provider)) {
            if (best != null) replyLocation(id, best, null);
            else replyLocation(id, null, "Location is turned off");
            return;
        }
        final Location fallback = best;
        final boolean[] done = {false};
        Handler main = new Handler(Looper.getMainLooper());
        java.util.function.Consumer<Location> finish = (l) -> {
            if (done[0]) return;
            done[0] = true;
            if (l != null) replyLocation(id, l, null);
            else if (fallback != null) replyLocation(id, fallback, null);
            else replyLocation(id, null, "Couldn't get your location");
        };
        try {
            if (Build.VERSION.SDK_INT >= 30) {
                lm.getCurrentLocation(provider, null, getMainExecutor(), finish::accept);
            } else {
                LocationListener once = new LocationListener() {
                    @Override public void onLocationChanged(Location l) { finish.accept(l); }
                    @Override public void onStatusChanged(String p, int s, Bundle b) { }
                    @Override public void onProviderEnabled(String p) { }
                    @Override public void onProviderDisabled(String p) { }
                };
                requestSingle(lm, provider, once);
                main.postDelayed(() -> lm.removeUpdates(once), 25000);
            }
            main.postDelayed(() -> finish.accept(null), 25000);
        } catch (SecurityException e) {
            finish.accept(null);
        }
    }

    @SuppressWarnings("deprecation")
    private static void requestSingle(LocationManager lm, String provider, LocationListener l) {
        lm.requestSingleUpdate(provider, l, Looper.getMainLooper());
    }

    private void replyLocation(String id, Location l, String error) {
        String js = l != null
                ? "window.__vortexLocation && window.__vortexLocation(" + JSONObject.quote(id) + "," + l.getLatitude() + "," + l.getLongitude() + ",null)"
                : "window.__vortexLocation && window.__vortexLocation(" + JSONObject.quote(id) + ",0,0," + JSONObject.quote(error) + ")";
        web.evaluateJavascript(js, null);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code != REQ_LOCATION) return;
        List<String> ids = new ArrayList<>(waitingForPermission);
        waitingForPermission.clear();
        boolean granted = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
        for (String id : ids) {
            if (granted) locate(id);
            else replyLocation(id, null, "Location permission was denied");
        }
    }

    private static String read(InputStream in) throws IOException {
        try (InputStream s = in; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[16384];
            int n, total = 0;
            while ((n = s.read(buf)) > 0) {
                total += n;
                if (total > MAX_BODY) throw new IOException("response too large");
                out.write(buf, 0, n);
            }
            return out.toString(StandardCharsets.UTF_8.name());
        }
    }

    // ------------------------------------------------------------ web view

    private final class Client extends WebViewClient {
        @Override
        public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
            updateBack();
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
            Uri u = req.getUrl();
            if (!HOST.equals(u.getHost())) return null; // everything else: the network as usual
            String path = u.getPath() == null || u.getPath().equals("/") ? "/index.html" : u.getPath();
            if (path.contains("..")) return notFound();
            String ext = path.substring(path.lastIndexOf('.') + 1).toLowerCase();
            String mime = MIME.containsKey(ext) ? MIME.get(ext) : "application/octet-stream";
            try {
                InputStream in = getAssets().open("www" + path);
                WebResourceResponse res = new WebResourceResponse(mime, "UTF-8", in);
                Map<String, String> h = new HashMap<>();
                h.put("Cache-Control", "no-cache");
                res.setResponseHeaders(h);
                return res;
            } catch (IOException e) {
                return notFound();
            }
        }

        private WebResourceResponse notFound() {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", new HashMap<>(),
                    new java.io.ByteArrayInputStream(new byte[0]));
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            Uri u = req.getUrl();
            if (HOST.equals(u.getHost())) return false;
            // Links to other sites (radar credits, account pages, NWS) open in the browser.
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, u));
            } catch (ActivityNotFoundException ignored) {
                // nothing can open it
            }
            return true;
        }
    }
}
