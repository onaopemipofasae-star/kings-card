/* King's Card — local network play.
   In the Android app this talks to the native bridge (KCBridge), which runs a small server on the
   host phone and finds tables on the same hotspot or Wi-Fi.
   In a web browser there is no local network access, so a same-device stand-in is used instead
   (two browser tabs can play each other): that is for trying the lobby, not for real hotspot play. */
(function (root) {
  'use strict';
  var KC = root.KC = root.KC || {};
  var PORT = 47600;

  function safeParse(s) { try { return JSON.parse(s); } catch (e) { return null; } }

  /* ---------- Android bridge ---------- */
  function nativeNet(bridge) {
    var net = {
      kind: 'native',
      onJoin: null, onMsg: null, onLeave: null,           // host side
      onFound: null, onOpen: null, onData: null, onClose: null, // client side
      localIp: function () { try { return bridge.localIp() || ''; } catch (e) { return ''; } },
      hostStart: function (info) {
        var port = bridge.hostStart(JSON.stringify(info));
        return port > 0 ? { ok: true, port: port, ip: net.localIp() } : { ok: false };
      },
      hostSetInfo: function (info) { bridge.hostSetInfo(JSON.stringify(info)); },
      hostStop: function () { bridge.hostStop(); },
      hostSend: function (cid, obj) { bridge.hostSend(cid, JSON.stringify(obj)); },
      hostKick: function (cid) { bridge.hostKick(cid); },
      discoverStart: function () { bridge.discoverStart(); },
      discoverStop: function () { bridge.discoverStop(); },
      connect: function (ip, port) { bridge.clientConnect(ip, port || PORT); },
      send: function (obj) { bridge.clientSend(JSON.stringify(obj)); },
      close: function () { bridge.clientClose(); }
    };
    // Calls coming up from Java.
    root.KCNative = {
      hostJoin: function (cid, ip) { if (net.onJoin) net.onJoin(cid, ip); },
      hostMsg: function (cid, line) { var m = safeParse(line); if (m && net.onMsg) net.onMsg(cid, m); },
      hostLeave: function (cid) { if (net.onLeave) net.onLeave(cid); },
      found: function (ip, port, info) { var m = safeParse(info); if (m && net.onFound) net.onFound({ id: ip + ':' + port, ip: ip, port: port, info: m }); },
      clientOpen: function () { if (net.onOpen) net.onOpen(); },
      clientMsg: function (line) { var m = safeParse(line); if (m && net.onData) net.onData(m); },
      clientClose: function (why) { if (net.onClose) net.onClose(why || ''); },
      back: function () { return KC.onBack ? KC.onBack() : false; },
      update: function (state, name) { if (KC.onUpdate) KC.onUpdate(state, name); }
    };
    return net;
  }

  /* ---------- Same-device stand-in for browsers ---------- */
  function tabNet() {
    var ch;
    try { ch = new BroadcastChannel('kings-card-tables'); } catch (e) { return null; }
    var myId = 'h' + Math.random().toString(36).slice(2, 8);
    var hosting = false, info = null, beacon = null, clients = {}, nextCid = 1;
    var discovering = false, connected = null, myCid = null;
    var net = {
      kind: 'tabs',
      onJoin: null, onMsg: null, onLeave: null, onFound: null, onOpen: null, onData: null, onClose: null,
      localIp: function () { return 'this device'; },
      hostStart: function (i) {
        hosting = true; info = i;
        beacon = setInterval(function () { ch.postMessage({ k: 'beacon', host: myId, info: info }); }, 900);
        ch.postMessage({ k: 'beacon', host: myId, info: info });
        return { ok: true, port: PORT, ip: 'this device' };
      },
      hostSetInfo: function (i) { info = i; },
      hostStop: function () {
        if (!hosting) return;
        hosting = false; clearInterval(beacon);
        ch.postMessage({ k: 'gone', host: myId }); clients = {};
      },
      hostSend: function (cid, obj) { if (clients[cid]) ch.postMessage({ k: 'h2c', to: clients[cid], m: obj }); },
      hostKick: function (cid) { if (clients[cid]) { ch.postMessage({ k: 'kick', to: clients[cid] }); delete clients[cid]; } },
      discoverStart: function () { discovering = true; },
      discoverStop: function () { discovering = false; },
      connect: function (hostId) {
        myCid = 'c' + Math.random().toString(36).slice(2, 8);
        connected = hostId;
        ch.postMessage({ k: 'conn', host: hostId, from: myCid });
      },
      send: function (obj) { if (connected) ch.postMessage({ k: 'c2h', host: connected, from: myCid, m: obj }); },
      close: function () { if (connected) ch.postMessage({ k: 'bye', host: connected, from: myCid }); connected = null; }
    };
    ch.onmessage = function (ev) {
      var d = ev.data || {};
      if (hosting && d.host === myId) {
        if (d.k === 'conn') {
          var cid = nextCid++; clients[cid] = d.from;
          ch.postMessage({ k: 'open', to: d.from });
          if (net.onJoin) net.onJoin(cid, 'this device');
        } else if (d.k === 'c2h' || d.k === 'bye') {
          var id = Object.keys(clients).filter(function (c) { return clients[c] === d.from; })[0];
          if (!id) return;
          if (d.k === 'c2h') { if (net.onMsg) net.onMsg(+id, d.m); }
          else { delete clients[id]; if (net.onLeave) net.onLeave(+id); }
        }
      }
      if (d.k === 'beacon' && discovering && d.host !== myId && net.onFound) {
        net.onFound({ id: d.host, ip: d.host, port: PORT, info: d.info });
      }
      if (connected && d.to === myCid) {
        if (d.k === 'open' && net.onOpen) net.onOpen();
        else if (d.k === 'h2c' && net.onData) net.onData(d.m);
        else if (d.k === 'kick') { connected = null; if (net.onClose) net.onClose('removed'); }
      }
      if (connected && d.k === 'gone' && d.host === connected) { connected = null; if (net.onClose) net.onClose('closed'); }
    };
    root.addEventListener('pagehide', function () { net.hostStop(); net.close(); });
    return net;
  }

  /* A table code is the last two parts of the host's address as one number,
     so friends can type five digits instead of an IP address. */
  function codeFromIp(ip) {
    var p = String(ip).split('.');
    if (p.length !== 4) return '';
    return String((+p[2]) * 256 + (+p[3]));
  }
  function ipFromCode(code, myIp) {
    code = String(code).trim();
    if (/^\d+\.\d+\.\d+\.\d+$/.test(code)) return code;
    var n = parseInt(code, 10), mine = String(myIp).split('.');
    if (isNaN(n) || n < 0 || n > 65535 || mine.length !== 4) return null;
    return mine[0] + '.' + mine[1] + '.' + (n >> 8) + '.' + (n & 255);
  }

  var net = root.KCBridge ? nativeNet(root.KCBridge) : tabNet();
  KC.Net = net;
  KC.NetUtil = { codeFromIp: codeFromIp, ipFromCode: ipFromCode, PORT: PORT };
})(typeof window !== 'undefined' ? window : globalThis);
