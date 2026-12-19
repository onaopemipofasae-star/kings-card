package com.samdev.kingscard;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.os.Build;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * Keeps King's Card up to date without a trip to a download page.
 *
 * Every build on GitHub publishes three files: update.json (what the newest version is),
 * www.zip (the game itself) and KingsCard.apk (the whole app).
 *
 *  - Game changes: www.zip is downloaded in the background, checked, unpacked into the app's
 *    private storage and used from the next restart. No install needed.
 *  - App changes (anything in the Java shell): the APK is downloaded in the background, checked,
 *    and installed from inside the app. Android asks the player to confirm the first time; after
 *    that, on Android 12 and newer, later updates go in without a prompt.
 *
 * A downloaded game bundle that fails to start is thrown away on the next launch, so a bad
 * update can never lock anyone out.
 */
final class Updater {
    static final String ACTION_INSTALL_STATUS = "com.samdev.kingscard.INSTALL_STATUS";
    private static final long CHECK_EVERY_MS = 3L * 60 * 60 * 1000;

    interface Listener {
        void onUpdate(String state, String name);
    }

    private final Activity activity;
    private final Listener listener;
    private final SharedPreferences prefs;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private volatile boolean busy;
    private volatile int loadedWeb = BuildConfig.WEB_VERSION;

    Updater(Activity activity, Listener listener) {
        this.activity = activity;
        this.listener = listener;
        this.prefs = activity.getSharedPreferences("kc_update", Context.MODE_PRIVATE);
    }

    /* ---------- which copy of the game to show ---------- */

    private File otaRoot() {
        return new File(activity.getFilesDir(), "ota");
    }

    private File apkFile() {
        return new File(new File(activity.getFilesDir(), "update"), "KingsCard.apk");
    }

    /** The downloaded game folder to serve, or null to use the copy built into the app. */
    File activeWebDir() {
        int v = prefs.getInt("web_ver", 0);
        if (v <= BuildConfig.WEB_VERSION) {
            // the installed app already carries this version or a newer one
            if (v != 0) clearWeb();
            loadedWeb = BuildConfig.WEB_VERSION;
            return null;
        }
        File dir = new File(otaRoot(), String.valueOf(v));
        String state = prefs.getString("web_state", "new");
        if (!new File(dir, "index.html").isFile() || "trying".equals(state)) {
            // missing, or it was tried last time and never reported that it started: drop it
            clearWeb();
            loadedWeb = BuildConfig.WEB_VERSION;
            return null;
        }
        if ("new".equals(state)) prefs.edit().putString("web_state", "trying").apply();
        loadedWeb = v;
        return dir;
    }

    /** The page calls this once it is up and running. */
    void confirmWebOk() {
        if ("trying".equals(prefs.getString("web_state", ""))) prefs.edit().putString("web_state", "good").apply();
    }

    private void clearWeb() {
        prefs.edit().remove("web_ver").remove("web_state").apply();
        deleteTree(otaRoot());
    }

    String versionLabel() {
        return "1.0." + Math.max(BuildConfig.VERSION_CODE, loadedWeb);
    }

    /* ---------- checking and downloading ---------- */

    /** Called at launch: say so once after an app update, and offer anything already downloaded. */
    void onLaunch() {
        int seen = prefs.getInt("seen_code", 0);
        if (seen != BuildConfig.VERSION_CODE) {
            prefs.edit().putInt("seen_code", BuildConfig.VERSION_CODE).apply();
            if (seen != 0 && BuildConfig.VERSION_CODE > seen) listener.onUpdate("installed", BuildConfig.VERSION_NAME);
        }
        int apkVer = prefs.getInt("apk_ver", 0);
        if (apkVer != 0 && apkVer <= BuildConfig.VERSION_CODE) {
            prefs.edit().remove("apk_ver").remove("apk_name").apply();
            apkFile().delete();
        }
        check(false);
    }

    void check(final boolean byHand) {
        if (BuildConfig.UPDATE_BASE.isEmpty()) {
            if (byHand) listener.onUpdate("none", "");
            return;
        }
        if (busy) {
            if (byHand) listener.onUpdate("downloading", "");
            return;
        }
        long last = prefs.getLong("last_check", 0), now = System.currentTimeMillis();
        boolean due = byHand || now - last > CHECK_EVERY_MS || now < last;
        if (!due) {
            announcePending();
            return;
        }
        busy = true;
        worker.execute(new Runnable() {
            @Override
            public void run() {
                try {
                    runCheck(byHand);
                } catch (Exception e) {
                    if (byHand) listener.onUpdate("error", "");
                    else announcePending();
                } finally {
                    busy = false;
                }
            }
        });
    }

    /** Something downloaded earlier is still waiting: say so again. */
    private boolean announcePending() {
        int apkVer = prefs.getInt("apk_ver", 0);
        if (apkVer > BuildConfig.VERSION_CODE && apkFile().isFile()) {
            listener.onUpdate("apk-ready", prefs.getString("apk_name", ""));
            return true;
        }
        int webVer = prefs.getInt("web_ver", 0);
        if (webVer > loadedWeb && "new".equals(prefs.getString("web_state", ""))) {
            listener.onUpdate("web-ready", "1.0." + webVer);
            return true;
        }
        return false;
    }

    private void runCheck(boolean byHand) throws Exception {
        String base = BuildConfig.UPDATE_BASE;
        JSONObject m = new JSONObject(new String(fetch(base + "update.json", 256 * 1024), StandardCharsets.UTF_8));
        prefs.edit().putLong("last_check", System.currentTimeMillis()).apply();
        int code = m.getInt("versionCode");
        String name = m.optString("versionName", "1.0." + code);
        int nativeApi = m.optInt("nativeApi", 1);
        int web = m.optInt("web", code);

        if (nativeApi > BuildConfig.NATIVE_API && code > BuildConfig.VERSION_CODE) {
            // the app itself changed: fetch the APK
            File apk = apkFile();
            if (prefs.getInt("apk_ver", 0) != code || !apk.isFile()) {
                listener.onUpdate("downloading", name);
                apk.getParentFile().mkdirs();
                File part = new File(apk.getParentFile(), "KingsCard.apk.part");
                download(base + m.getString("apk"), part, 80L * 1024 * 1024);
                if (!sha256(part).equalsIgnoreCase(m.getString("apkSha256"))) {
                    part.delete();
                    throw new IllegalStateException("apk checksum");
                }
                apk.delete();
                if (!part.renameTo(apk)) throw new IllegalStateException("apk rename");
                prefs.edit().putInt("apk_ver", code).putString("apk_name", name).apply();
            }
            listener.onUpdate("apk-ready", name);
            return;
        }

        int have = Math.max(loadedWeb, prefs.getInt("web_ver", 0));
        if (web > have && nativeApi <= BuildConfig.NATIVE_API) {
            listener.onUpdate("downloading", name);
            File root = otaRoot();
            root.mkdirs();
            File zip = new File(root, "www.zip.part");
            download(base + m.getString("webZip"), zip, 30L * 1024 * 1024);
            if (!sha256(zip).equalsIgnoreCase(m.getString("webSha256"))) {
                zip.delete();
                throw new IllegalStateException("web checksum");
            }
            File tmp = new File(root, web + ".tmp");
            deleteTree(tmp);
            unzip(zip, tmp);
            zip.delete();
            if (!new File(tmp, "index.html").isFile()) {
                deleteTree(tmp);
                throw new IllegalStateException("web bundle has no index.html");
            }
            File dir = new File(root, String.valueOf(web));
            deleteTree(dir);
            if (!tmp.renameTo(dir)) throw new IllegalStateException("web rename");
            // keep the folder in use this session; older ones go
            File[] kids = root.listFiles();
            if (kids != null) {
                for (File k : kids) {
                    if (!k.getName().equals(String.valueOf(web)) && !k.getName().equals(String.valueOf(loadedWeb))) deleteTree(k);
                }
            }
            prefs.edit().putInt("web_ver", web).putString("web_state", "new").apply();
            listener.onUpdate("web-ready", name);
            return;
        }

        if (!announcePending() && byHand) listener.onUpdate("none", "");
    }

    /* ---------- installing a downloaded APK ---------- */

    void installApk() {
        final File apk = apkFile();
        if (!apk.isFile()) {
            listener.onUpdate("install-failed", "The download is missing.");
            return;
        }
        worker.execute(new Runnable() {
            @Override
            public void run() {
                PackageInstaller.Session session = null;
                try {
                    PackageInstaller installer = activity.getPackageManager().getPackageInstaller();
                    PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                    params.setAppPackageName(activity.getPackageName());
                    params.setSize(apk.length());
                    if (Build.VERSION.SDK_INT >= 31) {
                        // lets Android skip its confirm screen once this app is the one that installed itself
                        params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
                    }
                    int id = installer.createSession(params);
                    session = installer.openSession(id);
                    InputStream in = new FileInputStream(apk);
                    OutputStream out = session.openWrite("KingsCard.apk", 0, apk.length());
                    try {
                        byte[] buf = new byte[65536];
                        int n;
                        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                        session.fsync(out);
                    } finally {
                        out.close();
                        in.close();
                    }
                    Intent back = new Intent(activity, MainActivity.class)
                            .setAction(ACTION_INSTALL_STATUS)
                            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
                    int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                    PendingIntent pi = PendingIntent.getActivity(activity, id, back, flags);
                    session.commit(pi.getIntentSender());
                    session.close();
                } catch (Exception e) {
                    if (session != null) {
                        try { session.abandon(); } catch (Exception ignored) { }
                    }
                    listener.onUpdate("install-failed", "");
                }
            }
        });
    }

    /** Android reports back on the install here (through MainActivity.onNewIntent). */
    void onInstallStatus(Intent intent) {
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null) {
                try {
                    activity.startActivity(confirm);
                } catch (Exception e) {
                    listener.onUpdate("install-failed", "");
                }
            }
        } else if (status != PackageInstaller.STATUS_SUCCESS) {
            String why = status == PackageInstaller.STATUS_FAILURE_ABORTED ? "You can install it later from Settings."
                    : status == PackageInstaller.STATUS_FAILURE_STORAGE ? "The phone is short of space." : "";
            listener.onUpdate("install-failed", why);
        }
    }

    void shutdown() {
        worker.shutdownNow();
    }

    /* ---------- helpers ---------- */

    private static HttpURLConnection open(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(12000);
        c.setReadTimeout(25000);
        c.setInstanceFollowRedirects(true);
        c.setRequestProperty("User-Agent", "KingsCard/" + BuildConfig.VERSION_NAME);
        c.setRequestProperty("Accept", "*/*");
        return c;
    }

    private static byte[] fetch(String url, int max) throws Exception {
        HttpURLConnection c = open(url);
        try {
            if (c.getResponseCode() != 200) throw new IllegalStateException("http " + c.getResponseCode());
            InputStream in = c.getInputStream();
            java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) {
                bo.write(buf, 0, n);
                if (bo.size() > max) throw new IllegalStateException("too large");
            }
            in.close();
            return bo.toByteArray();
        } finally {
            c.disconnect();
        }
    }

    private static void download(String url, File to, long max) throws Exception {
        HttpURLConnection c = open(url);
        try {
            if (c.getResponseCode() != 200) throw new IllegalStateException("http " + c.getResponseCode());
            InputStream in = c.getInputStream();
            OutputStream out = new FileOutputStream(to);
            try {
                byte[] buf = new byte[65536];
                int n;
                long total = 0;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                    total += n;
                    if (total > max) throw new IllegalStateException("too large");
                }
            } finally {
                out.close();
                in.close();
            }
        } finally {
            c.disconnect();
        }
    }

    private static String sha256(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        InputStream in = new FileInputStream(f);
        try {
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
        } finally {
            in.close();
        }
        StringBuilder sb = new StringBuilder();
        for (byte b : md.digest()) sb.append(String.format("%02x", b));
        return sb.toString();
    }

    private static void unzip(File zip, File into) throws Exception {
        into.mkdirs();
        String rootPath = into.getCanonicalPath() + File.separator;
        ZipInputStream zin = new ZipInputStream(new FileInputStream(zip));
        try {
            ZipEntry e;
            byte[] buf = new byte[65536];
            long total = 0;
            while ((e = zin.getNextEntry()) != null) {
                File out = new File(into, e.getName());
                // never write outside the target folder
                if (!(out.getCanonicalPath() + (e.isDirectory() ? File.separator : "")).startsWith(rootPath)) throw new IllegalStateException("bad zip entry");
                if (e.isDirectory()) {
                    out.mkdirs();
                    continue;
                }
                out.getParentFile().mkdirs();
                OutputStream os = new FileOutputStream(out);
                try {
                    int n;
                    while ((n = zin.read(buf)) > 0) {
                        os.write(buf, 0, n);
                        total += n;
                        if (total > 60L * 1024 * 1024) throw new IllegalStateException("zip too large");
                    }
                } finally {
                    os.close();
                }
            }
        } finally {
            zin.close();
        }
    }

    private static void deleteTree(File f) {
        if (f == null || !f.exists()) return;
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteTree(k);
        f.delete();
    }
}
