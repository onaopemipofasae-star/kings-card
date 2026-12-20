/* King's Card — screens and flow: home, setup, friends lobby, settings, and starting a table. */
(function (root) {
  'use strict';
  var KC = root.KC, E = KC.Engine, B = KC.Bots, C = KC.Cards, S = KC.Sound, Net = KC.Net, NU = KC.NetUtil;
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  var COLORS = KC.COLORS;
  var MAX_SEATS = 6;

  var ICON = {
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
    menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M5 7h14M5 12h14M5 17h14"/></svg>',
    soundOn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor"/><path d="M15.5 9a4 4 0 010 6M18 6.5a7.5 7.5 0 010 11"/></svg>',
    soundOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>',
    x: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>'
  };

  /* ---------- saved settings (this device only) ---------- */
  var settings = { name: '', sound: true, haptics: true, opponents: 2, level: 'normal', rules: {} };
  (function load() {
    try {
      var s = JSON.parse(localStorage.getItem('kingscard.v1') || 'null');
      if (s) Object.keys(settings).forEach(function (k) { if (s[k] !== undefined) settings[k] = s[k]; });
    } catch (e) {}
    settings.rules = E.normalizeRules(settings.rules);
  })();
  function save() { try { localStorage.setItem('kingscard.v1', JSON.stringify(settings)); } catch (e) {} }
  function myName() { return settings.name || 'Player'; }

  /* ---------- small UI helpers ---------- */
  var toastTimer = 0;
  function toast(msg, top) {
    var t = $('toast');
    t.textContent = msg; t.classList.toggle('up', !!top); t.classList.add('on');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('on'); }, 2400);
  }
  var sheetOpts = null;
  function sheet(html, o) {
    sheetOpts = o || {};
    $('sheet').innerHTML = html; $('sheet').scrollTop = 0;
    $('scrim').classList.toggle('mid', !!sheetOpts.mid);
    $('scrim').classList.toggle('float', sheetOpts.floatTop != null);
    $('sheet').style.marginTop = sheetOpts.floatTop != null ? Math.max(70, sheetOpts.floatTop) + 'px' : '';
    $('scrim').classList.add('on');
  }
  function closeSheet(force) {
    if (!$('scrim').classList.contains('on')) return false;
    if (sheetOpts && sheetOpts.lock && !force) return true;
    $('scrim').classList.remove('on');
    var o = sheetOpts; sheetOpts = null;
    if (o && o.onClose) o.onClose();
    return true;
  }
  $('scrim').addEventListener('click', function (e) { if (e.target === $('scrim')) closeSheet(); });
  KC.UI = { toast: toast, sheet: sheet, closeSheet: closeSheet };

  var current = 'home';
  function show(id) {
    document.querySelectorAll('.screen').forEach(function (s) { s.classList.toggle('on', s.id === 's-' + id); });
    var leaving = current; current = id;
    if (leaving === 'friends' && id !== 'friends') stopBrowsing();
    if (id === 'friends') startBrowsing();
    if (id === 'history') renderHistory();
    if (id === 'home') { renderHome(); setTimeout(function () { if (current === 'home') offerUpdate(); }, 500); }
  }

  function segment(el, options, value, onPick) {
    el.innerHTML = options.map(function (o) { return '<button data-v="' + o[0] + '"' + (o[0] === value ? ' class="on"' : '') + '>' + o[1] + '</button>'; }).join('');
    el.querySelectorAll('button').forEach(function (b) {
      b.onclick = function () {
        S.unlock(); S.play('tap');
        el.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); });
        var v = b.dataset.v; onPick(isNaN(+v) ? v : +v);
      };
    });
  }
  function bindSwitch(el, value, onChange) {
    el.setAttribute('aria-checked', value ? 'true' : 'false');
    el.onclick = function () {
      var v = el.getAttribute('aria-checked') !== 'true';
      el.setAttribute('aria-checked', v ? 'true' : 'false');
      S.unlock(); S.play('tap'); onChange(v);
    };
  }
  function setSoundIcons() {
    ['home-sound', 't-sound'].forEach(function (id) { $(id).innerHTML = settings.sound ? ICON.soundOn : ICON.soundOff; });
  }
  function toggleSound() {
    settings.sound = !settings.sound; save(); S.setEnabled(settings.sound); setSoundIcons();
    S.unlock(); S.play('tap');
    toast(settings.sound ? 'Sound on' : 'Sound off', current === 'table');
  }

  /* ---------- house rules form ---------- */
  var RULE_ROWS = [
    { k: 'holdOn', n: 1, t: 'Hold on', d: 'Play a 1 and you go again.' },
    { k: 'pickTwo', n: 2, t: 'Pick two', d: 'The next player takes two from the market.' },
    { k: 'pickThree', n: 5, t: 'Pick three', d: 'The next player takes three.' },
    { k: 'suspension', n: 8, t: 'Suspension', d: 'The next player misses a turn.' },
    { k: 'generalMarket', n: 14, t: 'General market', d: 'Everyone else takes one. You go again.' },
    { k: 'callLast', t: 'Call last card yourself', d: 'Tap Last card before you go down to one. Forget, and you take two.' }
  ];
  var KO_TEXT = {
    off: 'Off. Each round stands alone.',
    count: 'When someone checks up, everyone counts their cards. The heaviest hands go out and the rest play the next stage.',
    playon: 'Play every card and you are through. The round carries on until only the losers are left holding cards.'
  };
  var FINISH_TEXT = {
    any: 'Any card that fits can be your last card, action cards included.',
    noturn: 'You may check up on a 2 or a 5, but not on a 20 or a card that hands the turn back to you (1, 8, 14).',
    plain: 'Plain numbers only. If your last card is a 1, 2, 5, 8, 14 or 20, you go to market instead.'
  };
  var DEFEND_TEXT = {
    off: 'Off. A pick cannot be answered.',
    block: 'Answer a 2 with your own 2, or a 5 with a 5, and it ends there. Nobody picks.',
    pass: 'Answer a 2 with your own 2, or a 5 with a 5, and the next player takes the lot.'
  };
  function rulesForm(el, rules, onChange, readOnly) {
    var ko = rules.knockout !== 'off';
    var h = '<div class="panel"' + (readOnly ? ' style="pointer-events:none"' : '') + '>';
    h += '<div class="rule"><div class="tx"><b>Cards each</b><span class="d">Dealt to every player at the start.</span></div><div class="step"><button data-step="-1" aria-label="Fewer cards">−</button><output>' + rules.handSize + '</output><button data-step="1" aria-label="More cards">+</button></div></div>';
    RULE_ROWS.forEach(function (r) {
      h += '<div class="rule">' + (r.n ? '<span class="num-chip">' + r.n + '</span>' : '') + '<div class="tx"><b>' + r.t + '</b><span class="d">' + r.d + '</span></div><button class="sw" role="switch" data-k="' + r.k + '" aria-label="' + r.t + '"' + (readOnly ? ' disabled' : '') + '></button></div>';
    });
    h += '<div class="rule col"><div class="tx"><b>Defending a pick</b><span class="d">' + DEFEND_TEXT[rules.defend] + '</span></div><div class="seg" data-seg="defend"></div></div>';
    h += '<div class="rule col"><div class="tx"><b>Checking up</b><span class="d">' + FINISH_TEXT[rules.finish] + '</span></div><div class="seg" data-seg="finish"></div></div>';
    h += '<div class="rule' + (rules.finish === 'plain' ? ' hide' : '') + '"><div class="tx"><b>Last card still bites</b><span class="d">Check up on a 2, 5 or 14 and the others still take their cards before the count.</span></div><button class="sw" role="switch" data-k="finishPenalty" aria-label="Last card still bites"' + (readOnly ? ' disabled' : '') + '></button></div>';
    h += '<div class="rule col"><div class="tx"><b>When the market runs out</b><span class="d">The pile is shuffled back in by itself, or the round stops and everyone counts cards. Fewest points wins, stars count double.</span></div><div class="seg" data-seg="marketOut"></div></div>';
    h += '<div class="rule col"><div class="tx"><b>Knockout</b><span class="d">' + KO_TEXT[rules.knockout] + (ko ? ' Stages deal themselves until one champion is left. Players who are out can watch or leave.' : '') + '</span></div><div class="seg" data-seg="knockout"></div></div>';
    h += '<div class="rule col' + (ko ? '' : ' hide') + '"><div class="tx"><b>Out each stage</b><span class="d">How many players are knocked out every time.</span></div><div class="seg" data-seg="knockN"></div></div>';
    h += '<div class="rule col' + (ko ? ' hide' : '') + '"><div class="tx"><b>Rounds to win</b></div><div class="seg" data-seg="roundsToWin"></div></div>';
    h += '<div class="rule col"><div class="tx"><b>Game pace</b><span class="d">How quickly cards are played and the computer answers. Slow gives everyone time to follow each move.</span></div><div class="seg" data-seg="pace"></div></div>';
    h += '<div class="rule col"><div class="tx"><b>Turn timer</b><span class="d">When time is up you go to market.</span></div><div class="seg" data-seg="turnSeconds"></div></div>';
    h += '</div>';
    el.innerHTML = h;
    function changed() { if (onChange) onChange(rules); }
    el.querySelectorAll('.sw').forEach(function (sw) {
      bindSwitch(sw, rules[sw.dataset.k], function (v) { rules[sw.dataset.k] = v; changed(); });
    });
    el.querySelectorAll('[data-step]').forEach(function (b) {
      b.onclick = function () {
        rules.handSize = Math.max(3, Math.min(7, rules.handSize + (+b.dataset.step)));
        el.querySelector('.step output').textContent = rules.handSize; S.play('tap'); changed();
      };
    });
    function redraw() { changed(); rulesForm(el, rules, onChange, readOnly); }
    segment(el.querySelector('[data-seg="finish"]'), [['any', 'Any card'], ['noturn', 'Not 20, 1, 8, 14'], ['plain', 'Numbers only']], rules.finish, function (v) { rules.finish = v; redraw(); });
    segment(el.querySelector('[data-seg="defend"]'), [['off', 'Off'], ['block', 'Ends there'], ['pass', 'Passes on']], rules.defend, function (v) { rules.defend = v; redraw(); });
    segment(el.querySelector('[data-seg="knockout"]'), [['off', 'Off'], ['count', 'Count cards'], ['playon', 'Play on']], rules.knockout, function (v) { rules.knockout = v; redraw(); });
    segment(el.querySelector('[data-seg="knockN"]'), [[1, '1'], [2, '2'], [3, '3']], rules.knockN, function (v) { rules.knockN = v; changed(); });
    segment(el.querySelector('[data-seg="marketOut"]'), [['reshuffle', 'Shuffle the pile'], ['count', 'Count cards']], rules.marketOut, function (v) { rules.marketOut = v; changed(); });
    segment(el.querySelector('[data-seg="roundsToWin"]'), [[1, '1'], [2, '2'], [3, '3'], [5, '5']], rules.roundsToWin, function (v) { rules.roundsToWin = v; changed(); });
    segment(el.querySelector('[data-seg="pace"]'), [['slow', 'Slow'], ['normal', 'Normal'], ['fast', 'Fast']], rules.pace, function (v) { rules.pace = v; changed(); });
    segment(el.querySelector('[data-seg="turnSeconds"]'), [[0, 'Off'], [10, '10s'], [20, '20s'], [30, '30s']], rules.turnSeconds, function (v) { rules.turnSeconds = v; changed(); });
  }
  function copyRules(r) { return JSON.parse(JSON.stringify(r)); }

  /* ---------- home ---------- */
  function renderHome() {
    $('home-nm').textContent = myName();
    $('home-av').textContent = myName().charAt(0).toUpperCase();
  }
  function askName(then) {
    sheet('<h3>Your name</h3><p class="sub">This is what friends see at the table.</p><div class="field"><input id="nm-in" maxlength="14" autocomplete="off" placeholder="Your name" value="' + esc(settings.name) + '"></div><div class="stack"><button class="btn btn-gold" id="nm-ok">Save name</button></div>', { mid: true });
    var inp = $('nm-in');
    function ok() {
      var v = inp.value.trim().slice(0, 14);
      if (!v) { toast('Type a name first', true); return; }
      settings.name = v; save(); closeSheet(true); renderHome(); $('set-name').value = v;
      if (then) then();
    }
    $('nm-ok').onclick = ok;
    inp.onkeydown = function (e) { if (e.key === 'Enter') ok(); };
    setTimeout(function () { try { inp.focus(); } catch (e) {} }, 250);
  }

  /* ---------- history: every result, and when it was played ---------- */
  var MODE_TEXT = { solo: 'Against the computer', host: 'Hotspot, you hosted', guest: 'Hotspot, you joined' };
  function renderHistory() {
    var H = KC.History, list = H.load(), el = $('hist-body');
    if (!list.length) {
      el.innerHTML = '<div class="panel"><div class="empty-state">No games yet. Every game you finish is written down here with the time, who played and the scores.</div></div>';
      return;
    }
    var s = H.stats(list);
    var h = '<p class="hist-sum"><b>' + s.games + '</b> ' + (s.games === 1 ? 'game' : 'games') + ' finished, <b>' + s.won + '</b> won' +
      (s.games ? ' (' + Math.round(100 * s.won / s.games) + '%)' : '') + '.' +
      (s.best > 1 ? ' Best run: ' + s.best + ' wins in a row.' : '') + '</p>';
    var day = null, now = Date.now();
    list.slice().reverse().forEach(function (e) {
      var label = H.dayLabel(e.t, now);
      if (label !== day) { if (day !== null) h += '</div>'; h += '<div class="label">' + label + '</div><div class="panel">'; day = label; }
      var d = H.describe(e);
      var who = (e.players || []).slice().sort(function (a, b) { return a.pts - b.pts; }).map(function (p) {
        return '<i class="' + (p.me ? 'me' : '') + (p.out ? ' gone' : '') + '">' + (p.me ? 'You' : esc(p.n)) + ' ' + p.pts + '</i>';
      }).join(', ');
      var how = (MODE_TEXT[e.mode] || '') + (e.ko && e.ko !== 'off' ? ', knockout' : e.need > 1 ? ', first to ' + e.need : '') +
        (e.reason === 'count' ? ', market finished' : '');
      h += '<div class="hist-row"><time>' + H.timeLabel(e.t) + '</time><div class="tx"><b>' + esc(d.title) + '</b>' +
        '<div class="who">' + who + (who ? ' points left' : '') + '</div><div class="how">' + how + '</div></div>' +
        '<em class="pill ' + ({ gold: 'gold', red: 'red', green: '' }[d.tone] !== undefined ? { gold: 'gold', red: 'red', green: '' }[d.tone] : 'plain') + '">' + d.tag + '</em></div>';
    });
    h += '</div><p class="note">Kept on this phone only. The lowest points left is the best hand; a crossed-out name was knocked out.</p>' +
      '<div class="foot"><button class="btn btn-ghost" id="hist-clear">Clear history</button></div>';
    el.innerHTML = h;
    $('hist-clear').onclick = function () {
      S.play('tap');
      sheet('<h3>Clear history?</h3><p class="sub">All ' + list.length + ' saved results on this phone will be removed. This cannot be undone.</p><div class="stack"><button class="btn btn-danger" id="hc-yes">Clear history</button><button class="btn btn-ghost" id="hc-no">Keep it</button></div>', { mid: true });
      $('hc-yes').onclick = function () { H.clear(); closeSheet(true); renderHistory(); toast('History cleared'); };
      $('hc-no').onclick = function () { closeSheet(true); };
    };
  }

  /* ---------- how to play ---------- */
  function howHtml() {
    var R = E.DEFAULT_RULES;
    function ex(card, title, text) { return '<div class="ex"><div class="mini">' + C.face(card, null) + '</div><div><b>' + title + '</b><span>' + text + '</span></div></div>'; }
    var h = '';
    h += '<h3>The aim</h3><p>Be the first to play every card in your hand. When your last card goes down, that is check up.</p>';
    h += '<h3>The pack</h3><p>54 cards: five shapes, plus five wild 20s. There are no 6s or 9s. Tables of five or six play with two packs.</p><div class="shape-line">' + E.SHAPES.map(function (s) { return '<i>' + C.shapeIcon(s) + '</i>'; }).join('') + '</div>';
    h += '<h3>Your turn</h3><p>Tap a card that matches the top card by shape or by number. If nothing fits, or you would rather keep your cards, tap the market to take one. That ends your turn.</p>';
    h += '<h3>Action cards</h3>';
    h += ex({ s: 'circle', n: 1 }, 'Hold on', 'You play again straight away.');
    h += ex({ s: 'triangle', n: 2 }, 'Pick two', 'The next player takes two, unless they defend with their own 2. Your house decides whether a defence ends it there or passes four to the next person.');
    h += ex({ s: 'cross', n: 5 }, 'Pick three', 'The same idea with three cards, defended with a 5.');
    h += ex({ s: 'star', n: 8 }, 'Suspension', 'The next player misses a turn. With two players, you go again.');
    h += ex({ s: 'square', n: 14 }, 'General market', 'Every other player takes one card and you play again.');
    h += ex({ s: 'whot', n: 20 }, 'The 20', 'Goes on anything. You name the shape the next player must follow.');
    h += '<h3>Last card and check up</h3><p>Your house decides which card may be the last one: any card, anything except a 20 or a card that hands the turn back (1, 8, 14), or plain numbers only. If your last card is not allowed, you go to market.</p><p>The table hears it when someone is down to one card. If your house makes players call it themselves, tap Last card before you play down to one, or take two from the market.</p>';
    h += '<h3>When the market runs out</h3><p>Either the pile is shuffled back in by itself, or the round stops and everyone counts what they hold. Fewest points wins. Stars count double (the small number inside the star) and a 20 counts 20.</p>';
    h += '<h3>Knockout</h3><p>Turn on Knockout to play down to one champion. With Count cards, a stage ends at check up and the heaviest hands go out. With Play on, everyone who plays all their cards is through and the last ones holding cards go out. The next stage deals itself. If you are out you can stay and watch, or leave.</p>';
    h += '<h3>Playing with friends</h3><p>One person hosts. Everyone joins the host\'s hotspot or the same Wi-Fi, then opens Play with friends. No internet or data is needed.</p>';
    return h;
  }

  /* ---------- starting a table ---------- */
  var host = null, role = null; // role: 'solo' | 'host' | 'guest'

  function openTable(view, opts) {
    if (KC.table) KC.table.destroy();
    var t = KC.table = new KC.TableView(opts);
    show('table');
    t.mount(view);
    return t;
  }

  function leaveTable() {
    if (role === 'guest') { try { Net.send({ t: 'bye' }); Net.close(); } catch (e) {} }
    if (role === 'host') closeHostedTable();
    if (host) { host.stop(); host = null; }
    if (KC.table) { KC.table.destroy(); KC.table = null; }
    role = null;
    KC.speed = 1;
    closeSheet(true);
    show('home');
  }

  function pickBotNames(n, taken) {
    var pool = B.NAMES.filter(function (x) { return taken.indexOf(x) < 0; });
    E.shuffle(pool, Math.random);
    return pool.slice(0, n);
  }

  function startSolo() {
    S.unlock();
    var seats = [{ kind: 'local', name: myName(), color: 0 }];
    pickBotNames(settings.opponents, [myName()]).forEach(function (nm, i) {
      seats.push({ kind: 'bot', name: nm, level: settings.level, color: i + 1 });
    });
    role = 'solo';
    host = new KC.Host(seats, copyRules(settings.rules));
    var t = openTable(E.viewFor(host.state, 0), {
      canControl: true, solo: true,
      send: function (a) { host.act(0, a); },
      onNext: function () { host.startRound(); },
      onLeave: leaveTable
    });
    host.attach(0, function (m) { t.push(m); });
    setTimeout(function () { if (host) host.startRound(); }, 350);
  }

  function tableMenu() {
    if (host && role === 'solo') host.pause(true);
    var h = '<h3>Table menu</h3><div class="stack"><button class="btn btn-gold" id="tm-resume">Back to the game</button><button class="btn btn-ghost" id="tm-how">How to play</button><button class="btn btn-danger" id="tm-leave">Leave the table</button></div>';
    if (role === 'host') h += '<p class="note">You are the host. If you leave, the table closes for everyone.</p>';
    sheet(h, { onClose: resumeTable });
    $('tm-resume').onclick = function () { S.play('tap'); closeSheet(true); };
    $('tm-how').onclick = function () { sheetOpts = null; sheet('<div class="how">' + howHtml() + '</div><div class="stack"><button class="btn btn-gold" id="tm-ok">Back to the game</button></div>', { onClose: resumeTable }); $('tm-ok').onclick = function () { closeSheet(true); }; };
    $('tm-leave').onclick = function () { S.play('tap'); sheetOpts = null; leaveTable(); };
  }
  function resumeTable() {
    if (host && role === 'solo') host.pause(false);
    if (KC.table && !KC.table.busy) KC.table.settle();
  }

  /* ---------- friends: browsing for tables ---------- */
  var found = {}, pruneTimer = 0, joinTimer = 0;
  function startBrowsing() {
    found = {};
    renderFound();
    var note = $('fr-note');
    if (!Net) {
      note.innerHTML = 'This device cannot open or find tables.';
      $('fr-host').disabled = true; $('fr-join').disabled = true;
      return;
    }
    note.innerHTML = Net.kind === 'tabs'
      ? '<b>You are in the web preview.</b> Hotspot and Wi-Fi play needs the Android app. Here, a table can only be joined from another tab in this same browser.'
      : 'Everyone must be on the same hotspot or Wi-Fi. No internet or data is used.';
    Net.onFound = function (h) {
      if (!h.info || h.info.app !== 'kingscard') return;
      found[h.id] = { h: h, at: Date.now() };
      renderFound();
    };
    Net.discoverStart();
    clearInterval(pruneTimer);
    pruneTimer = setInterval(function () {
      var now = Date.now(), ch = false;
      Object.keys(found).forEach(function (k) { if (now - found[k].at > 4000) { delete found[k]; ch = true; } });
      if (ch) renderFound();
    }, 1500);
  }
  function stopBrowsing() {
    clearInterval(pruneTimer);
    if (Net) { Net.onFound = null; try { Net.discoverStop(); } catch (e) {} }
  }
  function renderFound() {
    var el = $('fr-list'), keys = Object.keys(found);
    if (!keys.length) {
      el.innerHTML = '<div class="empty-state"><div class="radar"></div>Looking for tables. Ask the host to open one, then it shows up here.</div>';
      return;
    }
    el.innerHTML = keys.map(function (k) {
      var i = found[k].h.info, full = i.players >= i.max, busy = !i.open;
      return '<div class="seat-row"><span class="av" style="--c:' + COLORS[0] + '">' + esc(String(i.name).charAt(0).toUpperCase()) + '</span><div class="tx"><b>' + esc(i.name) + '\'s table</b><span class="d">' + i.players + ' of ' + i.max + ' seats' + (busy ? ', game in progress' : '') + '</span></div>' +
        '<button class="pill-btn" data-join="' + esc(k) + '"' + (full || busy ? ' disabled style="opacity:.4"' : '') + '>Join</button></div>';
    }).join('');
    el.querySelectorAll('[data-join]').forEach(function (b) {
      b.onclick = function () { var f = found[b.dataset.join]; if (f) joinTable(f.h.ip, f.h.port); };
    });
  }

  /* ---------- friends: hosting ---------- */
  var lobby = null; // { seats:[{kind,name,cid,level}], rules, inGame }
  function beaconInfo() {
    return { app: 'kingscard', v: 1, name: myName(), players: lobby.seats.length, max: MAX_SEATS, open: !lobby.inGame && lobby.seats.length < MAX_SEATS };
  }
  function hostTable() {
    S.unlock();
    lobby = { seats: [{ kind: 'local', name: myName() }], rules: copyRules(settings.rules), inGame: false, pending: {} };
    var r;
    try { r = Net.hostStart(beaconInfo()); } catch (e) { r = { ok: false }; }
    if (!r || !r.ok) { lobby = null; toast('Could not open a table. Turn on your hotspot or Wi-Fi and try again.'); return; }
    lobby.ip = r.ip;
    role = 'host';
    Net.onJoin = function (cid) { lobby.pending[cid] = true; };
    Net.onMsg = function (cid, m) {
      if (!lobby) return;
      if (m.t === 'hello') {
        if (lobby.inGame || lobby.seats.length >= MAX_SEATS) { Net.hostSend(cid, { t: 'full', why: lobby.inGame ? 'The game has already started.' : 'That table is full.' }); return; }
        if (lobby.seats.some(function (s) { return s.cid === cid; })) return;
        lobby.seats.push({ kind: 'remote', cid: cid, name: String(m.name || 'Guest').slice(0, 14) });
        S.play('turn');
        syncLobby();
      } else if (m.t === 'act' && host) {
        var seat = seatOfCid(cid);
        if (seat >= 0) host.act(seat, m.a || {});
      } else if (m.t === 'bye') {
        Net.onLeave(cid);
      }
    };
    Net.onLeave = function (cid) {
      if (!lobby) return;
      var seat = seatOfCid(cid);
      if (seat < 0) return;
      if (lobby.inGame && host) { lobby.seats[seat].kind = 'bot'; lobby.seats[seat].cid = null; host.toBot(seat); } // also covers a knocked-out guest who stops watching
      else { lobby.seats.splice(seat, 1); syncLobby(); }
    };
    show('lobby');
    renderLobby();
  }
  function seatOfCid(cid) {
    for (var i = 0; i < lobby.seats.length; i++) if (lobby.seats[i].cid === cid) return i;
    return -1;
  }
  function lobbyWire(you) {
    return { t: 'lobby', host: myName(), you: you, rules: lobby.rules, seats: lobby.seats.map(function (s) { return { name: s.name, kind: s.kind === 'bot' ? 'bot' : 'human' }; }) };
  }
  function syncLobby() {
    lobby.seats.forEach(function (s, i) { if (s.kind === 'remote') Net.hostSend(s.cid, lobbyWire(i)); });
    try { Net.hostSetInfo(beaconInfo()); } catch (e) {}
    if (current === 'lobby') renderLobby();
  }
  function closeHostedTable() {
    if (!lobby) return;
    lobby.seats.forEach(function (s) { if (s.kind === 'remote') { try { Net.hostSend(s.cid, { t: 'closed' }); } catch (e) {} } });
    var n = Net;
    setTimeout(function () { try { n.hostStop(); } catch (e) {} }, 150);
    Net.onJoin = Net.onMsg = Net.onLeave = null;
    lobby = null;
  }

  function renderLobby() {
    var isHost = role === 'host';
    var L = isHost ? lobby : guestLobby;
    if (!L) return;
    $('lobby-title').textContent = isHost ? 'Your table' : L.host + '\'s table';
    var code = $('lobby-code');
    if (isHost) {
      var c = NU.codeFromIp(L.ip);
      code.innerHTML = c
        ? '<div class="k">Table code</div><div class="code">' + c + '</div><p>Friends on your hotspot or Wi-Fi open Play with friends. Your table appears on its own. If it does not, they type this code.</p>'
        : '<div class="k">Your table is open</div><div class="code">Open</div><p>' + (Net.kind === 'tabs' ? 'Web preview: join from another tab in this browser. Real hotspot play needs the Android app.' : 'Friends on the same hotspot or Wi-Fi will see this table under Play with friends.') + '</p>';
    } else {
      code.innerHTML = '<div class="k">You are in</div><div class="code">Seated</div><p>' + esc(L.host) + ' sets the rules and deals the cards. Stay on this screen.</p>';
    }
    var h = '';
    L.seats.forEach(function (s, i) {
      var mine = isHost ? i === 0 : i === L.you;
      var d = i === 0 ? 'Host' : s.kind === 'bot' ? 'Computer' : 'Joined';
      h += '<div class="seat-row"><span class="av' + (s.kind === 'bot' ? ' bot' : '') + '" style="--c:' + COLORS[i % 6] + '">' + esc(s.name.charAt(0).toUpperCase()) + '</span><div class="tx"><b>' + esc(s.name) + (mine ? ' (you)' : '') + '</b><span class="d">' + d + '</span></div>' +
        (isHost && i > 0 ? '<button class="x-btn" data-kick="' + i + '" aria-label="Remove ' + esc(s.name) + '">' + ICON.x + '</button>' : '') + '</div>';
    });
    if (L.seats.length < MAX_SEATS) {
      h += '<div class="seat-row empty"><span class="av"></span><div class="tx"><b>' + (MAX_SEATS - L.seats.length) + ' open ' + (MAX_SEATS - L.seats.length === 1 ? 'seat' : 'seats') + '</b><span class="d">' + (isHost ? 'Waiting for friends' : 'Others can still join') + '</span></div>' +
        (isHost ? '<button class="pill-btn" id="lobby-bot">Add computer</button>' : '') + '</div>';
    }
    $('lobby-seats').innerHTML = h;
    rulesForm($('lobby-rules'), L.rules, isHost ? function () { settings.rules = copyRules(lobby.rules); save(); syncLobbyQuiet(); } : null, !isHost);
    var foot = $('lobby-foot');
    if (isHost) {
      foot.innerHTML = '<button class="btn btn-gold" id="lobby-go"' + (L.seats.length < 2 ? ' disabled' : '') + '>' + (L.seats.length < 2 ? 'Waiting for players' : 'Deal the cards') + '</button>';
      $('lobby-go').onclick = startHosted;
      var ab = $('lobby-bot');
      if (ab) ab.onclick = function () {
        var nm = pickBotNames(1, lobby.seats.map(function (s) { return s.name; }))[0];
        lobby.seats.push({ kind: 'bot', name: nm, level: settings.level });
        S.play('tap'); syncLobby();
      };
      $('lobby-seats').querySelectorAll('[data-kick]').forEach(function (b) {
        b.onclick = function () {
          var i = +b.dataset.kick, s = lobby.seats[i];
          if (s.kind === 'remote') { Net.hostSend(s.cid, { t: 'closed', why: 'The host removed you from the table.' }); var cid = s.cid; setTimeout(function () { try { Net.hostKick(cid); } catch (e) {} }, 120); }
          lobby.seats.splice(i, 1); S.play('tap'); syncLobby();
        };
      });
    } else {
      foot.innerHTML = '<button class="btn btn-ink" disabled>Waiting for ' + esc(L.host) + ' to deal</button>';
    }
  }
  // rules changed: tell guests without redrawing our own form (keeps the scroll position)
  function syncLobbyQuiet() {
    lobby.seats.forEach(function (s, i) { if (s.kind === 'remote') Net.hostSend(s.cid, lobbyWire(i)); });
  }

  function startHosted() {
    if (!lobby || lobby.seats.length < 2) return;
    S.unlock();
    lobby.inGame = true;
    try { Net.hostSetInfo(beaconInfo()); } catch (e) {}
    var seats = lobby.seats.map(function (s, i) { return { kind: s.kind, name: s.name, level: s.level || 'normal', color: i }; });
    if (host) host.stop();
    host = new KC.Host(seats, copyRules(lobby.rules));
    lobby.seats.forEach(function (s, i) {
      if (s.kind !== 'remote') return;
      var cid = s.cid;
      Net.hostSend(cid, { t: 'begin', host: myName(), view: E.viewFor(host.state, i) });
      host.attach(i, function (m) { Net.hostSend(cid, { t: 'g', m: m }); });
    });
    var t = openTable(E.viewFor(host.state, 0), {
      canControl: true, hostName: myName(),
      send: function (a) { host.act(0, a); },
      onNext: function () { host.startRound(); },
      onLeave: leaveTable
    });
    host.attach(0, function (m) { t.push(m); });
    setTimeout(function () { if (host) host.startRound(); }, 600);
  }

  /* ---------- friends: joining ---------- */
  var guestLobby = null;
  function joinTable(ip, port) {
    S.unlock();
    if (!settings.name) { askName(function () { joinTable(ip, port); }); return; }
    toast('Joining the table…');
    role = 'guest'; guestLobby = null;
    var opened = false;
    Net.onOpen = function () { opened = true; clearTimeout(joinTimer); Net.send({ t: 'hello', name: myName(), v: 1 }); };
    Net.onData = function (m) {
      if (m.t === 'lobby') {
        guestLobby = m;
        if (current !== 'table') { show('lobby'); renderLobby(); }
      } else if (m.t === 'begin') {
        var t = openTable(m.view, {
          canControl: false, hostName: m.host,
          send: function (a) { Net.send({ t: 'act', a: a }); },
          onNext: function () {}, onLeave: leaveTable
        });
        t.hostName = m.host;
      } else if (m.t === 'g') {
        if (KC.table) KC.table.push(m.m);
      } else if (m.t === 'full' || m.t === 'closed') {
        var why = m.why || 'The host closed the table.';
        dropGuest(why);
      }
    };
    Net.onClose = function () { if (role === 'guest') dropGuest(opened ? 'Lost the table. The host closed it, or the connection dropped.' : 'Could not reach that table.'); };
    clearTimeout(joinTimer);
    joinTimer = setTimeout(function () { if (!opened && role === 'guest') dropGuest('Could not reach that table. Check you are on the host\'s hotspot or Wi-Fi.'); }, 7000);
    try { Net.connect(ip, port); } catch (e) { dropGuest('Could not reach that table.'); }
  }
  function dropGuest(why) {
    clearTimeout(joinTimer);
    if (role !== 'guest') return;
    role = null; guestLobby = null;
    try { Net.close(); } catch (e) {}
    Net.onOpen = Net.onData = Net.onClose = null;
    if (KC.table) { KC.table.destroy(); KC.table = null; }
    closeSheet(true);
    show('friends');
    toast(why);
  }
  function leaveLobby() {
    if (role === 'host') { closeHostedTable(); role = null; show('friends'); }
    else if (role === 'guest') { try { Net.send({ t: 'bye' }); } catch (e) {} role = null; guestLobby = null; try { Net.close(); } catch (e) {} show('friends'); }
    else show('home');
  }

  /* ---------- wiring ---------- */
  document.querySelectorAll('[data-back]').forEach(function (b) { b.innerHTML = ICON.back; b.onclick = function () { S.play('tap'); show('home'); }; });
  $('lobby-back').innerHTML = ICON.back; $('lobby-back').onclick = function () { S.play('tap'); leaveLobby(); };
  $('t-menu').innerHTML = ICON.menu; $('t-menu').onclick = function () { S.unlock(); S.play('tap'); tableMenu(); };
  $('home-sound').onclick = toggleSound; $('t-sound').onclick = toggleSound;
  document.querySelectorAll('[data-go]').forEach(function (b) {
    b.onclick = function () {
      S.unlock(); S.play('tap');
      var to = b.dataset.go;
      if (to === 'friends' && !settings.name) { askName(function () { show('friends'); }); return; }
      show(to);
    };
  });
  $('home-name').onclick = function () { S.unlock(); S.play('tap'); askName(); };
  $('setup-go').onclick = startSolo;
  $('fr-host').onclick = hostTable;
  $('fr-join').onclick = function () {
    var v = $('fr-code').value.trim();
    if (!v) { toast('Type the code shown on the host\'s phone'); return; }
    if (!Net) return;
    if (Net.kind === 'tabs') { toast('Codes work in the Android app. Pick a table from the list.'); return; }
    var ip = NU.ipFromCode(v, Net.localIp());
    if (!ip) { toast('That code does not look right. Check you are on the host\'s hotspot or Wi-Fi.'); return; }
    joinTable(ip, NU.PORT);
  };

  segment($('setup-opps'), [[1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5']], settings.opponents, function (v) { settings.opponents = v; save(); });
  segment($('setup-level'), [['easy', 'Easy'], ['normal', 'Sharp'], ['hard', 'Ruthless']], settings.level, function (v) { settings.level = v; save(); });
  rulesForm($('setup-rules'), settings.rules, function () { save(); });

  $('how-body').innerHTML = '<div class="panel pad">' + howHtml() + '</div>';
  $('set-name').value = settings.name;
  $('set-name').oninput = function () { settings.name = this.value.trim().slice(0, 14); save(); };
  bindSwitch($('set-sound'), settings.sound, function (v) { settings.sound = v; save(); S.setEnabled(v); setSoundIcons(); });
  bindSwitch($('set-haptic'), settings.haptics, function (v) { settings.haptics = v; save(); S.setHaptics(v); if (v) S.haptic(30); });
  S.setEnabled(settings.sound); S.setHaptics(settings.haptics); setSoundIcons();

  $('hero-crown').innerHTML = C.crownIcon('#E9B44C', '#7D1424');
  $('hero-cards').innerHTML = [{ s: 'star', n: 8 }, { s: 'circle', n: 14 }, { s: 'whot', n: 20 }].map(function (c) { return '<div class="hc">' + C.face(c, E.DEFAULT_RULES) + '</div>'; }).join('');
  renderHome();
  document.addEventListener('pointerdown', function () { S.unlock(); }, { passive: true });

  /* ---------- updates (Android app only) ----------
     The app fetches new versions by itself. Game changes arrive as a small download and apply on
     the next restart; a new app build is downloaded in the background and installed from here. */
  var Br = root.KCBridge, pendingUpdate = null, askedByHand = false;
  function versionText() { try { return Br && Br.appVersion ? Br.appVersion() : ''; } catch (e) { return ''; } }
  function offerUpdate() {
    if (!pendingUpdate || current === 'table' || current === 'lobby') return; // never interrupt a game
    if ($('scrim').classList.contains('on')) return;
    var u = pendingUpdate;
    if (u.kind === 'web') {
      sheet('<h3>Update ready</h3><p class="sub">Version ' + esc(u.name) + ' has been downloaded. Restart the game to use it.</p><div class="stack"><button class="btn btn-gold" id="up-go">Restart now</button><button class="btn btn-ghost" id="up-later">Later</button></div>', { mid: true });
      $('up-go').onclick = function () { pendingUpdate = null; closeSheet(true); try { Br.applyWebUpdate(); } catch (e) {} };
    } else {
      sheet('<h3>New version downloaded</h3><p class="sub">King\'s Card ' + esc(u.name) + ' is ready to install. Your settings are kept.</p><div class="stack"><button class="btn btn-gold" id="up-go">Install now</button><button class="btn btn-ghost" id="up-later">Later</button></div>', { mid: true });
      $('up-go').onclick = function () { closeSheet(true); toast('Installing. The game will close for a moment.'); try { Br.installUpdate(); } catch (e) {} };
    }
    $('up-later').onclick = function () { closeSheet(true); };
  }
  KC.onUpdate = function (state, name) {
    var d = $('set-ver-d');
    if (state === 'web-ready' || state === 'apk-ready') {
      pendingUpdate = { kind: state === 'web-ready' ? 'web' : 'apk', name: name || '' };
      if (d) d.textContent = 'Version ' + (name || '') + ' is downloaded and ready.';
      $('set-update').textContent = state === 'web-ready' ? 'Restart' : 'Install';
      offerUpdate();
    } else if (state === 'downloading') {
      if (d) d.textContent = 'Downloading version ' + (name || '') + '…';
      if (askedByHand) toast('Downloading the update…');
    } else if (state === 'none') {
      if (askedByHand) toast('You have the latest version');
    } else if (state === 'error') {
      if (askedByHand) toast('Could not check for updates. Are you online?');
    } else if (state === 'installed') {
      toast('Updated to ' + (name || 'the new version'));
    } else if (state === 'install-failed') {
      toast('The update could not be installed. ' + (name || ''));
    }
    if (state !== 'downloading') askedByHand = false;
  };
  (function setupVersion() {
    var v = versionText();
    $('set-ver').textContent = v ? 'King\'s Card ' + v : 'King\'s Card (web preview)';
    var b = $('set-update');
    if (!Br || !Br.checkUpdate) { b.style.display = 'none'; $('set-ver-d').textContent = 'Updates arrive on their own in the Android app.'; return; }
    b.onclick = function () {
      S.play('tap');
      if (pendingUpdate) { offerUpdate(); return; }
      askedByHand = true; toast('Checking for updates…');
      try { Br.checkUpdate(); } catch (e) {}
    };
    // tell the app this version started properly, so a broken download can never lock anyone out
    try { if (Br.webReady) Br.webReady(); } catch (e) {}
  })();

  /* Android back button. Returns true when the app handled it. */
  KC.onBack = function () {
    if (closeSheet()) return true;
    if (current === 'table') { tableMenu(); return true; }
    if (current === 'lobby') { leaveLobby(); return true; }
    if (current !== 'home') { show('home'); return true; }
    return false;
  };

  // Test hooks (used by the automated play-test, harmless otherwise).
  KC.debug = { settings: settings, host: function () { return host; }, show: show };
})(window);
