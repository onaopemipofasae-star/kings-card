package com.samdev.kingscard;

import android.app.Activity;
import android.content.Context;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Local-network play for King's Card, exposed to the game page as "KCBridge".
 *
 * The host phone runs a small TCP server and shouts its table on the hotspot / Wi-Fi with UDP
 * broadcasts once a second. Other phones listen for those shouts and connect. Messages are one
 * line of JSON each. Nothing here touches the internet.
 */
public class LanBridge {
    static final int PORT = 47600;         // game traffic (TCP)
    static final int BEACON_PORT = 47601;  // "a table is open" shouts (UDP broadcast)
    static final int HEARTBEAT_MS = 6000;  // an empty line keeps the link alive
    static final int DEAD_AFTER_MS = 20000;

    private final Activity activity;
    private final WebView web;
    private final ExecutorService pool = Executors.newCachedThreadPool();

    // host side
    private volatile ServerSocket server;
    private volatile boolean hosting;
    private volatile String beaconInfo = "{}";
    private volatile int hostPort = PORT;
    private final Map<Integer, Peer> peers = new ConcurrentHashMap<>();
    private final AtomicInteger nextId = new AtomicInteger(1);

    // guest side
    private volatile boolean discovering;
    private volatile DatagramSocket listenSocket;
    private volatile Peer hostLink;
    private WifiManager.MulticastLock multicastLock;

    private Updater updater;
    private Runnable reloadGame;

    LanBridge(Activity activity, WebView web) {
        this.activity = activity;
        this.web = web;
    }

    void attach(Updater updater, Runnable reloadGame) {
        this.updater = updater;
        this.reloadGame = reloadGame;
    }

    /* ---------- version and updates ---------- */

    @JavascriptInterface
    public String appVersion() {
        return updater == null ? "" : updater.versionLabel();
    }

    /** The page reports that it started properly (see Updater: a bundle that never says this is dropped). */
    @JavascriptInterface
    public void webReady() {
        if (updater == null) return;
        updater.confirmWebOk();
        updater.onLaunch(); // the page can hear us now: report a finished update and look for a new one
    }

    @JavascriptInterface
    public void checkUpdate() {
        if (updater != null) updater.check(true);
    }

    @JavascriptInterface
    public void applyWebUpdate() {
        if (reloadGame != null) reloadGame.run();
    }

    @JavascriptInterface
    public void installUpdate() {
        if (updater != null) updater.installApk();
    }

    /** One connected phone. Writes go through their own thread so a slow link never blocks the game. */
    private static final class Peer {
        final int id;
        final Socket socket;
        final OutputStream out;
        final ExecutorService writer = Executors.newSingleThreadExecutor();
        volatile boolean closed;

        Peer(int id, Socket socket) throws Exception {
            this.id = id;
            this.socket = socket;
            socket.setTcpNoDelay(true);
            socket.setKeepAlive(true);
            socket.setSoTimeout(DEAD_AFTER_MS);
            this.out = socket.getOutputStream();
        }

        void send(final String line) {
            if (closed) return;
            try {
                writer.execute(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            out.write((line + "\n").getBytes(StandardCharsets.UTF_8));
                            out.flush();
                        } catch (Exception e) {
                            close();
                        }
                    }
                });
            } catch (Exception ignored) {
            }
        }

        void close() {
            closed = true;
            try { socket.close(); } catch (Exception ignored) { }
            writer.shutdown();
        }
    }

    /* ---------- calls into the page ---------- */

    private void js(String fn, Object... args) {
        StringBuilder sb = new StringBuilder("window.KCNative&&KCNative.").append(fn).append('(');
        for (int i = 0; i < args.length; i++) {
            if (i > 0) sb.append(',');
            Object a = args[i];
            if (a instanceof Number) sb.append(a);
            else sb.append(JSONObject.quote(String.valueOf(a)));
        }
        sb.append(");");
        final String code = sb.toString();
        activity.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try { web.evaluateJavascript(code, null); } catch (Exception ignored) { }
            }
        });
    }

    /* ---------- shared ---------- */

    @JavascriptInterface
    public void vibrate(int ms) {
        try {
            Vibrator v = (Vibrator) activity.getSystemService(Context.VIBRATOR_SERVICE);
            if (v == null) return;
            int d = Math.max(5, Math.min(ms, 400));
            if (Build.VERSION.SDK_INT >= 26) v.vibrate(VibrationEffect.createOneShot(d, VibrationEffect.DEFAULT_AMPLITUDE));
            else v.vibrate(d);
        } catch (Exception ignored) {
        }
    }

    /** This phone's address on the hotspot or Wi-Fi (never the mobile-data address). */
    @JavascriptInterface
    public String localIp() {
        String best = "";
        int bestScore = 0;
        try {
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                String name = ni.getName().toLowerCase();
                int score;
                if (name.startsWith("wlan") || name.startsWith("ap") || name.startsWith("swlan") || name.startsWith("softap") || name.startsWith("wl")) score = 3;
                else if (name.startsWith("eth") || name.startsWith("usb") || name.startsWith("rndis") || name.startsWith("bt")) score = 2;
                else if (name.startsWith("rmnet") || name.startsWith("ccmni") || name.startsWith("pdp") || name.startsWith("tun") || name.startsWith("dummy") || name.startsWith("v4-") || name.startsWith("clat")) continue;
                else score = 1;
                for (InetAddress a : Collections.list(ni.getInetAddresses())) {
                    if (a instanceof Inet4Address && a.isSiteLocalAddress() && score > bestScore) {
                        best = a.getHostAddress();
                        bestScore = score;
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return best;
    }

    private List<InetAddress> broadcastAddresses() {
        List<InetAddress> out = new ArrayList<>();
        try {
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                for (InterfaceAddress ia : ni.getInterfaceAddresses()) {
                    InetAddress b = ia.getBroadcast();
                    if (b != null && ia.getAddress() != null && ia.getAddress().isSiteLocalAddress()) out.add(b);
                }
            }
            out.add(InetAddress.getByName("255.255.255.255"));
        } catch (Exception ignored) {
        }
        return out;
    }

    /* ---------- hosting a table ---------- */

    /** Opens the table. Returns the port, or -1 if it could not be opened. */
    @JavascriptInterface
    public synchronized int hostStart(String infoJson) {
        hostStop();
        beaconInfo = infoJson == null ? "{}" : infoJson;
        ServerSocket ss = null;
        for (int p = PORT; p < PORT + 6 && ss == null; p++) {
            try {
                ServerSocket s = new ServerSocket();
                s.setReuseAddress(true);
                s.bind(new InetSocketAddress(p));
                ss = s;
                hostPort = p;
            } catch (Exception ignored) {
            }
        }
        if (ss == null) return -1;
        server = ss;
        hosting = true;
        final ServerSocket listening = ss;
        pool.execute(new Runnable() { @Override public void run() { acceptLoop(listening); } });
        pool.execute(new Runnable() { @Override public void run() { beaconLoop(listening); } });
        pool.execute(new Runnable() { @Override public void run() { heartbeatLoop(listening); } });
        return hostPort;
    }

    @JavascriptInterface
    public void hostSetInfo(String infoJson) {
        if (infoJson != null) beaconInfo = infoJson;
    }

    @JavascriptInterface
    public synchronized void hostStop() {
        hosting = false;
        ServerSocket s = server;
        server = null;
        if (s != null) { try { s.close(); } catch (Exception ignored) { } }
        for (Peer p : peers.values()) p.close();
        peers.clear();
    }

    @JavascriptInterface
    public void hostSend(int id, String line) {
        Peer p = peers.get(id);
        if (p != null) p.send(line);
    }

    @JavascriptInterface
    public void hostKick(int id) {
        Peer p = peers.remove(id);
        if (p != null) p.close();
    }

    private void acceptLoop(ServerSocket ss) {
        while (hosting && server == ss) {
            try {
                Socket sock = ss.accept();
                final Peer peer = new Peer(nextId.getAndIncrement(), sock);
                peers.put(peer.id, peer);
                String ip = sock.getInetAddress() == null ? "" : sock.getInetAddress().getHostAddress();
                js("hostJoin", peer.id, ip);
                pool.execute(new Runnable() { @Override public void run() { readPeer(peer); } });
            } catch (Exception e) {
                if (!hosting || server != ss) return;
            }
        }
    }

    private void readPeer(Peer peer) {
        try {
            BufferedReader in = new BufferedReader(new InputStreamReader(peer.socket.getInputStream(), StandardCharsets.UTF_8));
            String line;
            while ((line = in.readLine()) != null) {
                if (line.isEmpty()) continue; // heartbeat
                if (line.length() > 65536) break;
                js("hostMsg", peer.id, line);
            }
        } catch (SocketTimeoutException ignored) {
            // nothing heard for a long time: treat the phone as gone
        } catch (Exception ignored) {
        }
        peer.close();
        if (peers.remove(peer.id) != null) js("hostLeave", peer.id);
    }

    private void beaconLoop(ServerSocket ss) {
        DatagramSocket sock = null;
        try {
            sock = new DatagramSocket();
            sock.setBroadcast(true);
            while (hosting && server == ss) {
                byte[] data = ("{\"kc\":1,\"port\":" + hostPort + ",\"info\":" + beaconInfo + "}").getBytes(StandardCharsets.UTF_8);
                for (InetAddress b : broadcastAddresses()) {
                    try { sock.send(new DatagramPacket(data, data.length, b, BEACON_PORT)); } catch (Exception ignored) { }
                }
                Thread.sleep(1000);
            }
        } catch (Exception ignored) {
        } finally {
            if (sock != null) sock.close();
        }
    }

    private void heartbeatLoop(ServerSocket ss) {
        try {
            while (hosting && server == ss) {
                Thread.sleep(HEARTBEAT_MS);
                for (Peer p : peers.values()) p.send("");
            }
        } catch (Exception ignored) {
        }
    }

    /* ---------- finding and joining a table ---------- */

    @JavascriptInterface
    public synchronized void discoverStart() {
        if (discovering) return;
        discovering = true;
        try {
            WifiManager wm = (WifiManager) activity.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm != null && multicastLock == null) {
                multicastLock = wm.createMulticastLock("kingscard");
                multicastLock.setReferenceCounted(false);
            }
            if (multicastLock != null) multicastLock.acquire();
        } catch (Exception ignored) {
        }
        pool.execute(new Runnable() { @Override public void run() { listenLoop(); } });
    }

    @JavascriptInterface
    public synchronized void discoverStop() {
        discovering = false;
        DatagramSocket s = listenSocket;
        listenSocket = null;
        if (s != null) s.close();
        try { if (multicastLock != null && multicastLock.isHeld()) multicastLock.release(); } catch (Exception ignored) { }
    }

    private void listenLoop() {
        DatagramSocket sock = null;
        try {
            sock = new DatagramSocket(null);
            sock.setReuseAddress(true);
            sock.setBroadcast(true);
            sock.bind(new InetSocketAddress(BEACON_PORT));
            sock.setSoTimeout(1500);
            listenSocket = sock;
            byte[] buf = new byte[2048];
            while (discovering && listenSocket == sock) {
                DatagramPacket pkt = new DatagramPacket(buf, buf.length);
                try {
                    sock.receive(pkt);
                } catch (SocketTimeoutException t) {
                    continue;
                }
                try {
                    JSONObject o = new JSONObject(new String(pkt.getData(), 0, pkt.getLength(), StandardCharsets.UTF_8));
                    if (o.optInt("kc") != 1) continue;
                    JSONObject info = o.optJSONObject("info");
                    if (info == null) continue;
                    js("found", pkt.getAddress().getHostAddress(), o.optInt("port", PORT), info.toString());
                } catch (Exception ignored) {
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (sock != null) sock.close();
        }
    }

    @JavascriptInterface
    public void clientConnect(final String ip, final int port) {
        clientClose();
        pool.execute(new Runnable() {
            @Override
            public void run() {
                Peer link = null;
                try {
                    Socket s = new Socket();
                    s.connect(new InetSocketAddress(ip, port), 5000);
                    link = new Peer(0, s);
                    hostLink = link;
                    js("clientOpen");
                    final Peer mine = link;
                    pool.execute(new Runnable() {
                        @Override
                        public void run() {
                            try {
                                while (!mine.closed && hostLink == mine) {
                                    Thread.sleep(HEARTBEAT_MS);
                                    mine.send("");
                                }
                            } catch (Exception ignored) {
                            }
                        }
                    });
                    BufferedReader in = new BufferedReader(new InputStreamReader(s.getInputStream(), StandardCharsets.UTF_8));
                    String line;
                    while ((line = in.readLine()) != null) {
                        if (line.isEmpty()) continue;
                        js("clientMsg", line);
                    }
                } catch (Exception ignored) {
                }
                boolean wasCurrent = link == null || hostLink == link;
                if (link != null) link.close();
                if (wasCurrent) {
                    hostLink = null;
                    js("clientClose", "lost");
                }
            }
        });
    }

    @JavascriptInterface
    public void clientSend(String line) {
        Peer p = hostLink;
        if (p != null) p.send(line);
    }

    @JavascriptInterface
    public void clientClose() {
        Peer p = hostLink;
        hostLink = null; // cleared first so the reader thread stays quiet about a link we closed on purpose
        if (p != null) p.close();
    }

    void shutdown() {
        try { hostStop(); } catch (Exception ignored) { }
        try { discoverStop(); } catch (Exception ignored) { }
        try { clientClose(); } catch (Exception ignored) { }
        pool.shutdownNow();
    }
}
