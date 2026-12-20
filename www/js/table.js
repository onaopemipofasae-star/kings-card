/* King's Card — the table.
   Shows one seat's view of the game and animates every event the host sends:
   dealing, plays, market trips, call-outs and the result. It never decides rules itself.
   Lays itself out for a phone held upright or on its side. */
(function (root) {
  'use strict';
  var KC = root.KC, E = KC.Engine, T = KC.T, C = KC.Cards, S = KC.Sound;
  var $ = function (id) { return document.getElementById(id); };
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms * KC.beat()); }); }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  var COLORS = KC.COLORS = ['#E9B44C', '#F2613F', '#35C493', '#6EC6FF', '#C79BFF', '#F7EEDA'];
  // Where the other players sit (left to right = clockwise from you).
  // Upright: fractions of the play area. On its side: fractions of the whole screen.
  var SLOTS = {
    1: [[.5, .075]],
    2: [[.26, .085], [.74, .085]],
    3: [[.15, .18], [.5, .05], [.85, .18]],
    4: [[.12, .2], [.36, .05], [.64, .05], [.88, .2]],
    5: [[.115, .205], [.265, .06], [.5, .025], [.735, .06], [.885, .205]]
  };
  var SLOTS_SIDE = {
    1: [[.5, .14]],
    2: [[.23, .2], [.77, .2]],
    3: [[.09, .44], [.5, .14], [.91, .44]],
    4: [[.09, .46], [.3, .15], [.7, .15], [.91, .46]],
    5: [[.08, .5], [.25, .16], [.5, .14], [.75, .16], [.92, .5]]
  };
  var ORDER = { circle: 0, triangle: 1, cross: 2, square: 3, star: 4, whot: 5 };
  var NUMWORD = { 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten' };

  function TableView(opts) {
    this.o = opts || {};
    this.root = $('s-table'); this.layer = $('t-cards');
    this.queue = Promise.resolve(); this.busy = 0;
    this.cards = {}; this.opp = {}; this.pileEls = []; this.hand = [];
    this.view = null; this.me = 0; this.marketCount = 0; this.awaiting = false;
    this.lastWin = null; this.turnMs = 0; this.nextIn = 0; this.dead = false; this.wasMyTurn = false;
    this.countdown = 0;
    var self = this;
    this._resize = function () { if (!self.view || self.dead) return; self.measure(); self.relayoutAll(); };
    root.addEventListener('resize', this._resize);
    $('t-market').onclick = function () { self.tapMarket(); };
    $('t-last').onclick = function () { self.tapLast(); };
  }

  TableView.prototype.destroy = function () {
    this.dead = true;
    KC.speed = 1;
    clearInterval(this.countdown);
    root.removeEventListener('resize', this._resize);
    this.layer.innerHTML = ''; $('t-seats').innerHTML = '';
    $('t-market').onclick = null; $('t-last').onclick = null;
    stopConfetti();
  };

  /* ---------- geometry ---------- */
  TableView.prototype.measure = function () {
    var r = this.root.getBoundingClientRect();
    var W = this.W = r.width, H = this.H = r.height;
    // Room taken by the camera cut-out and system bars, read from a hidden probe whose padding is
    // exactly those insets. (Never read this off a visible element: its position can change.)
    var ps = getComputedStyle($('safe-probe'));
    var sat = Math.max(0, parseFloat(ps.paddingTop) || 0);
    var sab = Math.max(0, parseFloat(ps.paddingBottom) || 0);
    if (sat > r.height * 0.25) sat = 0;
    if (sab > r.height * 0.25) sab = 0;
    var land = this.land = W > H * 1.15;
    this.root.classList.toggle('land', land);
    var cw;
    if (land) {
      this.playTop = sat;
      cw = Math.max(54, Math.min((H - sat) * 0.295 / 1.4, W * 0.115, 124));
      this.cs = 1;
      this.cy = sat + (H - sat) * 0.405;
      this.mx = W / 2 - cw * 0.74; this.px = W / 2 + cw * 0.74;
      this.baseY = H - sab - 12 - cw * 0.7;
      this.fanScale = 0.34;
    } else {
      this.playTop = sat + 58;
      var area = H - this.playTop;
      cw = Math.max(58, Math.min(W * 0.25, area * 0.142, 122));
      this.cs = 1.15; // the market and pile are drawn a little larger than hand cards
      // with four or five players across the top, the middle sits a little lower to clear their cards
      this.cy = this.playTop + area * (this.view.players.length >= 5 ? 0.495 : 0.47);
      this.mx = W * 0.32; this.px = W * 0.68;
      this.baseY = H - sab - 18 - cw * 0.7;
      this.fanScale = 0.36;
    }
    this.cw = cw; this.ch = cw * 1.4;
    this.root.style.setProperty('--cw', cw + 'px'); this.root.style.setProperty('--ch', this.ch + 'px');
    var m = $('t-market'), p = $('t-pile');
    m.style.left = this.mx + 'px'; m.style.top = this.cy + 'px';
    p.style.left = this.px + 'px'; p.style.top = this.cy + 'px';
    m.style.transform = p.style.transform = 'scale(' + this.cs + ')';
    var mat = $('t-mat');
    mat.style.left = W / 2 + 'px'; mat.style.top = this.cy + 'px';
    mat.style.setProperty('--rw', (land ? this.cw * 5.2 : W * 0.96) + 'px');
    mat.style.setProperty('--rh', this.ch * (land ? 1.7 : 2.9) + 'px');
    $('t-banner').style.top = (this.cy - 56) + 'px';
    this.chooserTop = land ? Math.max(8, sat + 6) : this.cy - this.ch * 0.9;
    var need = $('t-need');
    if (land) { need.style.left = (this.px + this.cw * 0.5 + 12) + 'px'; need.style.top = (this.cy - 17) + 'px'; }
    else { need.style.left = this.px + 'px'; need.style.top = (this.cy + this.ch * this.cs / 2 + 10) + 'px'; }
    this.placeSeats();
  };

  TableView.prototype.seatXY = function (seat) {
    var n = this.view.players.length;
    var rel = ((seat - this.me) % n + n) % n;
    if (rel === 0) return { x: this.W / 2, y: this.baseY, top: false };
    if (this.land) {
      var q = SLOTS_SIDE[n - 1][rel - 1];
      return { x: q[0] * this.W, y: this.playTop + q[1] * (this.H - this.playTop), top: q[1] < 0.3 };
    }
    var s = SLOTS[n - 1][rel - 1];
    return { x: s[0] * this.W, y: this.playTop + s[1] * (this.H - this.playTop) + 30, top: false };
  };

  TableView.prototype.placeSeats = function () {
    var self = this;
    this.view.players.forEach(function (p) {
      if (p.seat === self.me) return;
      var el = self.seatEl(p.seat), xy = self.seatXY(p.seat);
      if (!el) return;
      el.style.left = xy.x + 'px'; el.style.top = xy.y + 'px';
    });
  };

  TableView.prototype.seatEl = function (seat) { return this.root.querySelector('.seat[data-seat="' + seat + '"]'); };

  /* ---------- setup ---------- */
  TableView.prototype.mount = function (view) {
    this.view = view; this.me = view.you;
    var seats = $('t-seats'); seats.innerHTML = '';
    var self = this;
    view.players.forEach(function (p) {
      if (p.seat === self.me) return;
      var d = document.createElement('div');
      d.className = 'seat'; d.dataset.seat = p.seat;
      d.innerHTML = '<svg class="ring" viewBox="0 0 60 60"><circle cx="30" cy="30" r="27"/></svg>' +
        '<div class="av' + (p.kind === 'bot' ? ' bot' : '') + '" style="--c:' + COLORS[p.color % 6] + '">' + esc(p.name.charAt(0).toUpperCase()) + '</div>' +
        '<div class="ct">0</div><div class="nm">' + esc(p.name) + '</div><div class="wins"></div><div class="st"></div><div class="tag"><span></span></div>';
      seats.appendChild(d);
    });
    var meP = view.players[this.me];
    $('t-meav').innerHTML = '<svg class="ring" viewBox="0 0 50 50"><circle cx="25" cy="25" r="22.5"/></svg>' +
      '<div class="av" style="--c:' + COLORS[meP.color % 6] + '">' + esc(meP.name.charAt(0).toUpperCase()) + '</div><div class="me-wins"></div>';
    $('t-market').querySelectorAll('.stk').forEach(function (s) { s.innerHTML = C.back(); });
    this.clearCards();
    this.measure();
    KC.setPace(view.rules.pace); this.applyBeat();
    this.updateSeats(); this.updateMarket(); this.layoutMeRow(1);
    $('t-status').textContent = ''; $('t-round').textContent = '';
  };

  TableView.prototype.clearCards = function () {
    this.layer.innerHTML = '';
    this.cards = {}; this.opp = {}; this.pileEls = []; this.hand = [];
    var self = this;
    if (this.view) this.view.players.forEach(function (p) { self.opp[p.seat] = []; });
    this.setNeed(null);
  };

  /* ---------- card elements ---------- */
  TableView.prototype.mk = function (card, at) {
    var el = document.createElement('div');
    el.className = 'card notrans';
    el.innerHTML = '<div class="in"><div class="bk">' + C.back() + '</div><div class="fc"></div></div>';
    if (card) this.setFace(el, card);
    this.layer.appendChild(el);
    this.place(el, at || { x: this.mx, y: this.cy, r: 0, s: this.cs, z: 400 });
    void el.offsetWidth;
    el.classList.remove('notrans');
    return el;
  };
  TableView.prototype.setFace = function (el, card) {
    el._card = card;
    el.querySelector('.fc').innerHTML = C.face(card, this.view.rules);
  };
  TableView.prototype.place = function (el, p) {
    el._p = p;
    el.style.transform = 'translate3d(' + (p.x - this.cw / 2).toFixed(1) + 'px,' + (p.y - this.ch / 2).toFixed(1) + 'px,0) rotate(' + (p.r || 0).toFixed(1) + 'deg) scale(' + (p.s || 1) + ')';
    if (p.z != null) el.style.zIndex = p.z;
  };
  TableView.prototype.drop = function (el, fade) {
    if (!el) return;
    if (fade) { el.classList.add('gone'); setTimeout(function () { el.remove(); }, 320); } else el.remove();
  };

  /* ---------- layouts ---------- */
  TableView.prototype.handRows = function (n) {
    if (this.land) {
      // on its side the hand is one row between the two bottom corners
      var a = Math.max(this.cw * 2, this.W - 2 * Math.max(150, this.W * 0.2) - this.cw);
      return { rows: 1, per: n, avail: a };
    }
    var avail = this.W - 40 - this.cw;
    var maxPer = Math.max(4, Math.floor(avail / (this.cw * 0.36)) + 1);
    var rows = Math.min(3, Math.ceil(n / maxPer)) || 1;
    return { rows: rows, per: Math.ceil(n / rows), avail: avail };
  };

  TableView.prototype.layoutHand = function () {
    var self = this, n = this.hand.length;
    this.hand.sort(function (a, b) { return ORDER[a.s] - ORDER[b.s] || a.n - b.n || (a.id < b.id ? -1 : 1); });
    var g = this.handRows(n), cw = this.cw, ch = this.ch;
    var myTurn = this.interactive();
    var can = {};
    if (myTurn) E.playable(this.view, this.view.hand).forEach(function (c) { can[c.id] = true; });
    for (var r = 0; r < g.rows; r++) {
      var row = this.hand.slice(r * g.per, (r + 1) * g.per), k = row.length;
      var gap = k > 1 ? Math.min(cw * 1.04, g.avail / (k - 1)) : 0;
      var rowY = this.baseY - (g.rows - 1 - r) * ch * 0.5;
      var curve = g.rows === 1 ? Math.min(4.5, 30 / Math.max(k, 1)) : 1.4;
      if (this.land) curve *= 0.6;
      row.forEach(function (c, i) {
        var mid = (k - 1) / 2, d = i - mid;
        var el = self.cards[c.id]; if (!el) return;
        var lift = can[c.id] ? ch * 0.14 : 0;
        self.place(el, { x: self.W / 2 + d * gap, y: rowY + d * d * (g.rows === 1 ? 1.0 : 0.3) - lift, r: d * curve, s: 1, z: 200 + r * 40 + i });
        el.classList.add('mine', 'up');
        el.classList.toggle('can', !!can[c.id]);
        el.classList.toggle('dim', myTurn && !can[c.id]);
      });
    }
    this.layoutMeRow(g.rows);
  };

  TableView.prototype.layoutMeRow = function (rows) {
    var el = $('t-me');
    if (this.land) { el.style.top = ''; return; } // on its side the row sits in the bottom corners (CSS)
    el.style.top = (this.baseY - this.ch / 2 - (rows - 1) * this.ch * 0.5 - this.ch * 0.14 - 50) + 'px';
  };

  TableView.prototype.layoutOpp = function (seat) {
    var els = this.opp[seat] || [], xy = this.seatXY(seat), self = this;
    var pips = this.view.rules.roundsToWin > 1 && this.view.rules.knockout === 'off';
    var n = Math.min(els.length, 7), mid = (n - 1) / 2, fs = this.fanScale, step = this.cw * fs * 0.3;
    var cx = xy.x, cyy = xy.y + (pips ? 80 : 72) + this.ch * fs * 0.12;
    if (xy.top) { cx = xy.x + 40 + (n * step) / 2 + this.cw * fs * 0.5; cyy = xy.y + 2; } // beside the avatar
    els.forEach(function (el, i) {
      var k = Math.min(i, 6) - mid;
      self.place(el, { x: cx + k * step, y: cyy + Math.abs(k) * 1.2, r: k * 5, s: fs, z: 30 + i });
      el.classList.remove('mine', 'up', 'can', 'dim');
    });
    this.updateCount(seat);
  };

  TableView.prototype.updateCount = function (seat) {
    if (seat === this.me) return;
    var el = this.seatEl(seat); if (!el) return;
    var ct = el.querySelector('.ct'), n = (this.opp[seat] || []).length;
    if (ct.textContent !== String(n)) {
      ct.textContent = n; ct.classList.add('bump');
      setTimeout(function () { ct.classList.remove('bump'); }, 160);
    }
    ct.classList.toggle('one', n === 1);
  };

  TableView.prototype.pilePos = function (el, z) {
    if (!el._j) el._j = { dx: rnd(-5, 5), dy: rnd(-4, 4), r: rnd(-13, 13) };
    return { x: this.px + el._j.dx, y: this.cy + el._j.dy, r: el._j.r, s: this.cs, z: z };
  };

  TableView.prototype.relayoutAll = function () {
    var self = this;
    this.layoutHand();
    Object.keys(this.opp).forEach(function (s) { if (+s !== self.me) self.layoutOpp(+s); });
    this.pileEls.forEach(function (el, i) { self.place(el, self.pilePos(el, 50 + i)); });
  };

  TableView.prototype.updateMarket = function () {
    var m = $('t-market'), v = this.view, n = this.marketCount;
    m.classList.toggle('out', n <= 0);
    m.classList.toggle('low', n > 0 && n < 4);
    var owe = v && v.pending && v.turn === this.me && this.interactive();
    m.classList.toggle('owe', !!owe);
    $('t-cap').textContent = owe ? 'Take ' + v.pending.n : 'Market ' + Math.max(0, n);
  };

  /* Round pips, and who is out or through in a knockout. */
  TableView.prototype.updateSeats = function () {
    var v = this.view, need = v.rules.roundsToWin, self = this, ko = v.rules.knockout !== 'off';
    function pips(w) {
      var o = ''; if (ko || need < 2) return o;
      for (var i = 0; i < need; i++) o += '<i' + (i < w ? ' class="on"' : '') + '></i>';
      return o;
    }
    v.players.forEach(function (p) {
      if (p.seat === self.me) { var mw = self.root.querySelector('.me-wins'); if (mw) mw.innerHTML = pips(p.wins); return; }
      var el = self.seatEl(p.seat); if (!el) return;
      el.querySelector('.wins').innerHTML = pips(p.wins);
      el.classList.toggle('out', !!p.out);
      el.classList.toggle('safe', !!p.done && !p.out);
      el.querySelector('.st').textContent = p.out ? 'Out' : p.done ? 'Through' : '';
      el.querySelector('.av').classList.toggle('bot', p.kind === 'bot');
    });
    var left = E.aliveCount(v.players);
    $('t-round').textContent = ko && v.stage ? v.stage + ', ' + left + ' left'
      : need > 1 && v.round ? 'Round ' + v.round + ', first to ' + need : '';
  };

  TableView.prototype.setNeed = function (shape) {
    var el = $('t-need');
    if (!shape) { el.classList.remove('show'); return; }
    el.innerHTML = C.shapeIcon(shape) + '<span>Play a ' + C.SHAPE_NAME[shape].toLowerCase() + '</span>';
    el.classList.add('show');
  };

  TableView.prototype.setActive = function (seat) {
    var self = this;
    this.root.querySelectorAll('.seat').forEach(function (el) {
      el.classList.toggle('active', +el.dataset.seat === seat);
      el.classList.remove('t'); el.querySelector('.ring').classList.remove('timed');
    });
    var mine = $('t-meav'); mine.classList.toggle('active', seat === self.me);
    var r = mine.querySelector('.ring'); if (r) r.classList.remove('timed');
  };

  TableView.prototype.tag = function (seat, text, ms) {
    if (seat === this.me) return;
    var el = this.seatEl(seat); if (!el) return;
    var t = el.querySelector('.tag');
    t.firstChild.textContent = text; t.classList.add('show');
    clearTimeout(t._h); t._h = setTimeout(function () { t.classList.remove('show'); }, ms || 1400);
  };
  TableView.prototype.hit = function (seat) {
    var el = seat === this.me ? null : this.seatEl(seat);
    if (el) { el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit'); }
    else { S.haptic(40); }
  };

  TableView.prototype.who = function (seat) { return seat === this.me ? 'You' : this.view.players[seat].name; };

  TableView.prototype.banner = function (who, say, o) {
    o = o || {};
    var b = $('t-banner');
    b.className = 'banner' + (o.gold ? ' gold' : '');
    b.querySelector('.who').textContent = who || '';
    b.querySelector('.say').innerHTML = (o.icon || '') + '<span>' + esc(say) + '</span>';
    b.style.setProperty('--bd', ((o.ms || 1000) * KC.beat()) + 'ms');
    void b.offsetWidth;
    b.classList.add('go');
  };

  /* ---------- incoming messages ---------- */
  TableView.prototype.push = function (msg) {
    var self = this;
    if (this.dead) return;
    if (msg.t === 'no') { this.awaiting = false; S.play('invalid'); KC.UI.toast(msg.error); this.settle(); return; }
    if (msg.t === 'armed') { this.awaiting = false; return; }
    if (msg.t === 'left') {
      this.queue = this.queue.then(function () {
        var p = msg.view.players[msg.seat];
        KC.UI.toast(p.name + (p.out ? ' left the table.' : ' left. The computer is playing their cards.'), true);
        self.view = msg.view;
        self.updateSeats();
      });
      return;
    }
    if (msg.t !== 'ev') return;
    this.awaiting = false;
    this.busy++;
    this.queue = this.queue.then(function () { return self.run(msg); }).catch(function (e) { if (root.console) console.error(e); })
      .then(function () { self.busy--; if (!self.busy && !self.dead) self.settle(); });
  };

  TableView.prototype.run = async function (msg) {
    var ev = msg.events;
    // rules and names can only be read from a view, so adopt the new one before animating a fresh round
    if (ev.length && ev[0].t === 'shuffle') { this.view = msg.view; this.updateSeats(); }
    KC.setPace(msg.view.rules.pace);
    this.applyBeat();
    if (this.choosing) { this.choosing = false; KC.UI.closeSheet(true); } // the timer chose for us
    this.lockHand();
    for (var i = 0; i < ev.length; i++) {
      if (this.dead) return;
      await this.show(ev[i]);
    }
    this.view = msg.view; this.turnMs = msg.turnMs || 0; this.nextIn = msg.nextIn || 0;
    this.reconcile();
    for (var k = 0; k < ev.length; k++) if (ev[k].t === 'win') this.record(ev[k]);
  };

  /* Write the finished round or stage into this phone's history, with the time it ended. */
  TableView.prototype.record = function (w) {
    if (!KC.History) return;
    var v = this.view, me = this.me, ko = v.rules.knockout !== 'off';
    var outNow = ko && w.out.indexOf(me) >= 0;
    var watched = ko && v.players[me].out && !outNow; // already knocked out before this stage
    var decided = v.matchWinner != null;
    var winner = ko && decided ? v.matchWinner : v.winner;
    try {
      KC.History.add({
        t: Date.now(),
        mode: this.o.solo ? 'solo' : this.o.canControl ? 'host' : 'guest',
        ko: v.rules.knockout, stage: w.stage || null, round: v.round, need: v.rules.roundsToWin,
        final: decided, reason: w.reason, win: v.players[winner].name,
        meWon: ko ? decided && v.matchWinner === me : v.winner === me,
        meOut: outNow, watched: watched,
        players: v.players.filter(function (p) { return !ko || !p.out || w.out.indexOf(p.seat) >= 0; }).map(function (p) {
          return { n: p.name, me: p.seat === me, bot: p.kind === 'bot', pts: w.totals[p.seat], left: (w.hands[p.seat] || []).length, out: w.out.indexOf(p.seat) >= 0, wins: p.wins };
        })
      });
    } catch (e) {}
  };

  /* Cards glide at the table's pace too (the CSS reads these). */
  TableView.prototype.applyBeat = function () {
    var b = KC.beat();
    this.root.style.setProperty('--fly', Math.round(640 * b) + 'ms');
    this.root.style.setProperty('--flip', Math.round(460 * b) + 'ms');
  };

  TableView.prototype.lockHand = function () {
    this.hand.forEach(function (c) { var el = this.cards[c.id]; if (el) el.classList.remove('can', 'dim'); }, this);
    $('t-market').classList.remove('hot', 'owe');
  };

  TableView.prototype.show = async function (e) {
    var self = this, me = this.me, el, i;
    switch (e.t) {
      case 'shuffle': {
        KC.UI.closeSheet(true); stopConfetti(); clearInterval(this.countdown);
        this.clearCards(); this.lastWin = null; this.marketCount = e.cards || 54; this._pz = 0; this.updateMarket();
        this.view.players.forEach(function (pl) { self.updateCount(pl.seat); });
        this.setActive(-1); $('t-status').textContent = e.stage ? e.stage + '. Shuffling' : 'Shuffling';
        $('t-status').classList.remove('you');
        S.play('shuffle');
        if (e.stage) this.banner(e.alive + ' players left', e.stage, { ms: T.shuffle - 100, gold: true });
        var mid = { x: this.W / 2, y: this.cy };
        var tmp = [];
        for (i = 0; i < 8; i++) tmp.push(this.mk(null, { x: mid.x, y: mid.y, r: 0, s: self.cs, z: 300 + i }));
        for (var k = 0; k < 2; k++) {
          tmp.forEach(function (c, j) { self.place(c, { x: mid.x + (j % 2 ? 1 : -1) * self.cw * 0.62, y: mid.y - (j >> 1) * 2, r: (j % 2 ? 1 : -1) * rnd(4, 9), s: self.cs, z: 300 + j }); });
          await sleep(210);
          tmp.forEach(function (c, j) { self.place(c, { x: mid.x, y: mid.y - j, r: 0, s: self.cs, z: 300 + (k ? j : 8 - j) }); });
          await sleep(210);
        }
        tmp.forEach(function (c) { self.place(c, { x: self.mx, y: self.cy, r: 0, s: self.cs, z: 300 }); });
        await sleep(T.shuffle - 840 - 60);
        tmp.forEach(function (c) { c.remove(); });
        await sleep(60);
        break;
      }
      case 'deal': {
        $('t-status').textContent = 'Dealing';
        for (i = 0; i < e.order.length; i++) {
          var o = e.order[i];
          el = this.mk(o.p === me ? o.card : null);
          this.marketCount--;
          if (o.p === me) { this.hand.push(o.card); this.cards[o.card.id] = el; this.layoutHand(); }
          else { this.opp[o.p].push(el); this.layoutOpp(o.p); }
          S.play('slide');
          if (i % 6 === 0) this.updateMarket();
          await sleep(T.dealCard);
        }
        this.updateMarket();
        await sleep(T.dealEnd);
        break;
      }
      case 'start': {
        el = this.mk(e.card); this.marketCount--; this.updateMarket();
        this.pileEls.push(el); this.cards[e.card.id] = el;
        this.place(el, this.pilePos(el, 50)); el.classList.add('up');
        S.play('card');
        await sleep(T.start);
        break;
      }
      case 'turn': this.setActive(e.p); await sleep(T.turn); break; // a beat to see whose turn it is
      case 'play': {
        if (e.p === me) {
          el = this.cards[e.card.id];
          this.hand = this.hand.filter(function (c) { return c.id !== e.card.id; });
          S.haptic(14);
        } else {
          el = this.opp[e.p].pop();
        }
        if (!el) el = this.mk(e.card, this.seatXY(e.p));
        if (e.p !== me) this.setFace(el, e.card);
        this.cards[e.card.id] = el;
        el.classList.remove('mine', 'can', 'dim');
        el.classList.add('up');
        this.pileEls.push(el);
        var z = 50 + this.pileEls.length + (this._pz = (this._pz || 0) + 1);
        this.place(el, this.pilePos(el, 600));
        (function (card, zz) { setTimeout(function () { card.style.zIndex = zz; }, 620 * KC.beat()); })(el, z);
        if (e.p === me) this.layoutHand(); else this.layoutOpp(e.p);
        this.setNeed(null);
        setTimeout(function () { S.play('card'); }, 300 * KC.beat());
        while (this.pileEls.length > 6) { var old = this.pileEls.shift(); if (old._card) delete this.cards[old._card.id]; this.drop(old, true); }
        await sleep(T.play);
        break;
      }
      case 'fx': {
        if (e.k === 'whot') { S.play('whot'); await sleep(T.fxWhot); break; }
        if (e.k === 'block') {
          S.play('defend');
          this.banner(this.who(e.p), 'Defended!', { ms: T.fx - 40 });
          await sleep(T.fx);
          break;
        }
        var say = { holdon: 'Hold on!', suspend: 'Suspension!', market: 'General market!' }[e.k];
        if (e.k === 'pick2') say = e.n > 2 ? 'Pick ' + (NUMWORD[e.n] || e.n) + '!' : 'Pick two!';
        if (e.k === 'pick3') say = e.n > 3 ? 'Pick ' + (NUMWORD[e.n] || e.n) + '!' : 'Pick three!';
        S.play(e.defend ? 'defend' : e.k);
        if (e.defend) setTimeout(function () { S.play(e.k); }, 230);
        this.banner(this.who(e.p) + (e.defend ? ' passed it on' : ''), say, { ms: T.fx - 40 });
        if (e.target != null) {
          setTimeout(function () {
            self.hit(e.target);
            self.tag(e.target, e.k === 'suspend' ? 'Misses a turn' : 'Take ' + e.n);
          }, 300);
          if (e.target === me) S.haptic(e.k === 'suspend' ? 30 : 55);
        }
        if (e.k === 'pick3' || (e.n || 0) >= 4) { this.layer.classList.remove('shake-all'); void this.layer.offsetWidth; this.layer.classList.add('shake-all'); }
        await sleep(T.fx);
        break;
      }
      case 'draw': {
        await sleep(T.drawBase);
        var n = e.cards.length;
        if (e.why !== 'market' && e.p !== me) this.tag(e.p, '+' + n, 1200);
        for (i = 0; i < n; i++) {
          var c = e.cards[i];
          el = this.mk(e.p === me ? c : null);
          this.marketCount--; this.updateMarket();
          if (e.p === me) { this.hand.push(c); this.cards[c.id] = el; this.layoutHand(); }
          else { this.opp[e.p].push(el); this.layoutOpp(e.p); }
          if (i < 6) { S.play('slide'); await sleep(T.drawCard); }
        }
        break;
      }
      case 'need': {
        this.setNeed(e.shape);
        S.play('need');
        this.banner(this.who(e.p), 'I need ' + C.SHAPE_NAME[e.shape].toLowerCase(), { ms: T.need - 40, icon: C.shapeIcon(e.shape, '#F7EEDA', '#7D1424') });
        await sleep(T.need);
        break;
      }
      case 'reshuffle': {
        S.play('reshuffle');
        KC.UI.toast('Market finished. The pile is shuffled back in.', true);
        var keep = this.pileEls.pop();
        this.pileEls.forEach(function (c) { self.place(c, { x: self.mx, y: self.cy, r: 0, s: self.cs, z: 40 }); c.classList.remove('up'); if (c._card) delete self.cards[c._card.id]; self.drop(c, true); });
        this.pileEls = keep ? [keep] : [];
        await sleep(T.reshuffle - 200);
        this.marketCount = e.n; this.updateMarket();
        await sleep(200);
        break;
      }
      case 'last': {
        S.play('last');
        this.banner(this.who(e.p), 'Last card!', { ms: T.last - 40 });
        this.tag(e.p, 'Last card', 2200);
        await sleep(T.last);
        break;
      }
      case 'caught': {
        S.play('caught');
        this.banner(this.who(e.p), 'No call. Take two!', { ms: T.caught - 40 });
        this.hit(e.p);
        await sleep(T.caught);
        break;
      }
      case 'safe': {
        // play-on knockout: this player has played every card and goes through
        S.play(e.p === me ? 'win' : 'last');
        if (e.p === me) { S.haptic(90); confetti(); }
        this.banner(this.who(e.p), e.p === me ? 'You are through!' : 'Through!', { ms: T.safe - 40, gold: true });
        var se = this.seatEl(e.p);
        if (se) { se.classList.add('safe'); se.querySelector('.st').textContent = 'Through'; }
        await sleep(T.safe);
        break;
      }
      case 'count': {
        S.play('count');
        this.banner(e.why === 'stuck' ? 'No cards left to take' : 'The market is finished', 'Count the cards', { ms: T.count - 40 });
        await sleep(T.count);
        break;
      }
      case 'win': {
        this.lastWin = e;
        this.setActive(-1);
        var ko = this.view.rules.knockout !== 'off';
        var lost = ko ? e.out.indexOf(me) >= 0 : e.p !== me;
        var champ = ko && e.champion === me;
        var good = ko ? (champ || (!lost && !this.view.players[me].out)) : e.p === me;
        S.play(good ? 'win' : 'lose');
        if (ko ? champ || (good && e.p === me) : good) { S.haptic(120); confetti(); }
        var say = e.reason === 'checkup' ? 'Check up!' : e.reason === 'playon' ? 'Stage over' : 'Fewest points';
        if (ko && e.champion != null) say = 'Champion!';
        this.banner(ko && e.champion != null ? this.who(e.champion) : e.reason === 'playon' ? e.stage : this.who(e.p), say, { ms: T.win - 40, gold: true });
        await sleep(T.win);
        break;
      }
    }
  };

  /* Make the screen agree with the host's view (heals anything an animation missed). */
  TableView.prototype.reconcile = function () {
    var v = this.view, self = this;
    var want = {}; v.hand.forEach(function (c) { want[c.id] = c; });
    this.hand.slice().forEach(function (c) {
      if (!want[c.id]) { self.drop(self.cards[c.id]); delete self.cards[c.id]; }
    });
    var have = {}; this.hand = this.hand.filter(function (c) { if (want[c.id]) { have[c.id] = 1; return true; } return false; });
    v.hand.forEach(function (c) { if (!have[c.id]) { self.cards[c.id] = self.mk(c); self.hand.push(c); } });
    v.players.forEach(function (p) {
      if (p.seat === self.me) return;
      var els = self.opp[p.seat] = self.opp[p.seat] || [];
      while (els.length > p.count) self.drop(els.pop());
      while (els.length < p.count) els.push(self.mk(null, self.seatXY(p.seat)));
      self.layoutOpp(p.seat);
    });
    if (v.top) {
      var topEl = this.pileEls[this.pileEls.length - 1];
      if (!topEl || !topEl._card || topEl._card.id !== v.top.id) {
        var el = this.mk(v.top, { x: this.px, y: this.cy, r: 0, s: this.cs, z: 99 });
        el.classList.add('up'); this.pileEls.push(el); this.place(el, this.pilePos(el, 99));
      }
    }
    this.marketCount = v.market;
    this.setNeed(v.phase !== 'over' && v.top && v.top.n === 20 ? v.called : null);
    this.updateSeats();
    // watching the computer finish a knockout you are out of: run it faster
    var meP = v.players[this.me];
    KC.speed = this.o.solo && v.phase !== 'over' && (meP.out || meP.done) ? 2.6 : 1;
    this.applyBeat();
  };

  /* Runs when all animation has finished: decide what the player may do now. */
  TableView.prototype.settle = function () {
    var v = this.view; if (!v) return;
    var me = this.me, st = $('t-status'), mk = $('t-market'), meP = v.players[me];
    var myTurn = v.turn === me && v.phase !== 'over' && v.phase !== 'idle';
    this.layoutHand(); this.updateMarket();
    st.classList.toggle('you', myTurn);
    $('t-last').classList.remove('show', 'called');
    mk.classList.remove('hot');
    if (v.phase === 'over') { st.textContent = ''; this.setActive(-1); this.showResult(); this.wasMyTurn = false; return; }
    this.setActive(v.turn);
    this.startTimer(v.turn);
    if (!myTurn) {
      st.textContent = meP.out ? 'You are out. Watching ' + this.who(v.turn)
        : meP.done ? 'You are through. Watching the rest'
          : this.who(v.turn) + (v.phase === 'call' ? ' is choosing a shape' : ' is playing');
      this.wasMyTurn = false;
      return;
    }
    if (!this.wasMyTurn) { S.play('turn'); S.haptic(10); }
    this.wasMyTurn = true;
    if (v.phase === 'call') { st.textContent = 'Choose the shape you need'; this.askShape(); return; }
    var options = E.playable(v, v.hand);
    if (v.pending) {
      var num = v.pending.k === 'pick2' ? 2 : 5;
      st.textContent = options.length ? 'Take ' + v.pending.n + ', or defend with your ' + num : 'Take ' + v.pending.n + ' from the market';
      mk.classList.add('hot');
    } else if (!options.length) {
      st.textContent = v.hand.length === 1 && !E.canFinishOn(v.rules, v.hand[0].n) ? 'No check up on that card. Go to market' : 'Nothing fits. Go to market';
      mk.classList.add('hot');
    } else {
      st.textContent = 'Your turn';
    }
    if (v.rules.callLast && v.hand.length === 2 && options.length) {
      $('t-last').classList.add('show');
      if (v.armed || this.armed) $('t-last').classList.add('called');
    }
  };

  TableView.prototype.startTimer = function (seat) {
    if (!this.turnMs) return;
    var host = seat === this.me ? $('t-meav') : this.seatEl(seat);
    if (!host) return;
    host.classList.add('t');
    var ring = host.querySelector('.ring');
    ring.classList.remove('timed'); void ring.offsetWidth;
    ring.querySelector('circle').style.animationDuration = this.turnMs + 'ms';
    ring.classList.add('timed');
  };

  TableView.prototype.interactive = function () {
    var v = this.view;
    return !!v && !this.busy && !this.awaiting && v.turn === this.me && v.phase === 'play';
  };

  /* ---------- player input ---------- */
  TableView.prototype.onCard = function (el) {
    var card = el._card, v = this.view;
    if (!card || !el.classList.contains('mine')) return;
    S.unlock();
    if (!this.interactive()) { if (v && v.turn !== this.me) this.nope(el, 'Wait for your turn'); return; }
    if (!E.canPlay(v, card, v.hand.length)) {
      var why = v.pending ? 'Take ' + v.pending.n + ' from the market' + (v.rules.defend !== 'off' ? ', or defend with a ' + (v.pending.k === 'pick2' ? 2 : 5) : '')
        : (v.hand.length === 1 && !E.canFinishOn(v.rules, card.n)) ? 'Your house does not allow a check up on that card. Go to market'
          : v.top.n === 20 ? 'You need a ' + C.SHAPE_NAME[v.called].toLowerCase() + ' or a 20'
            : 'Match the ' + C.SHAPE_NAME[v.top.s].toLowerCase() + ' or the ' + v.top.n;
      this.nope(el, why);
      return;
    }
    this.awaiting = true; this.armed = false;
    this.o.send({ type: 'play', cardId: card.id });
  };
  TableView.prototype.nope = function (el, why) {
    S.play('invalid'); S.haptic(25);
    el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake');
    KC.UI.toast(why);
  };
  TableView.prototype.tapMarket = function () {
    S.unlock();
    if (!this.interactive()) return;
    this.awaiting = true; this.armed = false;
    S.play('tap');
    this.o.send({ type: 'draw' });
  };
  TableView.prototype.tapLast = function () {
    if (!this.interactive()) return;
    this.armed = true;
    $('t-last').classList.add('called'); $('t-last').textContent = 'Called';
    S.play('last'); S.haptic(20);
    this.o.send({ type: 'last' });
    var b = $('t-last'); setTimeout(function () { b.textContent = 'Last card'; }, 2500);
  };
  TableView.prototype.askShape = function () {
    var self = this, v = this.view;
    var counts = {}; v.hand.forEach(function (c) { counts[c.s] = (counts[c.s] || 0) + 1; });
    var h = '<h3>I need…</h3><p class="sub">Name the shape the next player must follow.</p><div class="shape-grid">';
    E.SHAPES.forEach(function (s) {
      h += '<button data-shape="' + s + '" aria-label="' + C.SHAPE_NAME[s] + '"><span class="n">' + (counts[s] || '') + '</span>' + C.shapeIcon(s) + C.SHAPE_NAME[s] + '</button>';
    });
    h += '</div>';
    KC.UI.sheet(h, { lock: true, floatTop: this.chooserTop });
    this.choosing = true;
    document.querySelectorAll('#sheet [data-shape]').forEach(function (b) {
      b.onclick = function () {
        if (self.awaiting) return;
        self.awaiting = true; self.choosing = false;
        S.play('tap');
        KC.UI.closeSheet(true);
        self.o.send({ type: 'call', shape: b.dataset.shape });
      };
    });
  };

  /* ---------- result ---------- */
  function listNames(names) {
    if (names.length < 2) return names.join('');
    return names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
  }

  TableView.prototype.showResult = function () {
    var v = this.view, w = this.lastWin, self = this;
    if (!w) return;
    var ko = v.rules.knockout !== 'off';
    var final = v.matchWinner != null, mine = v.winner === this.me;
    var nameOf = function (seat) { return seat === self.me ? 'You' : esc(v.players[seat].name); };
    var name = esc(v.players[v.winner].name);
    var title, sub;
    if (ko) {
      var outNames = w.out.map(nameOf);
      if (final) {
        title = v.matchWinner === this.me ? 'You are the champion' : esc(v.players[v.matchWinner].name) + ' is the champion';
        sub = 'Last one standing. ' + (outNames.length ? listNames(outNames) + (outNames.length === 1 && outNames[0] !== 'You' ? ' goes' : ' go') + ' out in the final.' : '');
      } else {
        title = w.out.indexOf(this.me) >= 0 ? 'You are out' : (w.stage || 'Stage') + ' over';
        sub = (w.reason === 'checkup' ? nameOf(w.p) + (w.p === this.me ? ' checked up. ' : ' checked up. ') : w.reason === 'count' ? 'The market finished. ' : '') +
          (w.reason === 'playon' ? (w.out.length === 1 ? 'Last one left holding cards: ' : 'Last ones left holding cards: ')
            : 'The heaviest ' + (w.out.length === 1 ? 'hand goes' : 'hands go') + ' out: ') + listNames(outNames) + '.';
      }
    } else {
      title = final && v.rules.roundsToWin > 1 ? (mine ? 'You win the game' : name + ' wins the game') : (mine ? 'You win the round' : name + ' wins the round');
      if (v.rules.roundsToWin === 1) title = mine ? 'You win!' : name + ' wins';
      sub = w.reason === 'checkup' ? 'Check up. First to play every card.' : 'The market finished, so the fewest points wins.';
    }
    // in a knockout only the players who took part in this stage are listed
    var seats = v.players.map(function (p) { return p.seat; }).filter(function (s) {
      return !ko || !v.players[s].out || w.out.indexOf(s) >= 0;
    });
    var rank = function (s) { return w.out.indexOf(s) >= 0 ? 2 : 0; };
    seats.sort(function (a, b) {
      return rank(a) - rank(b) || (a === v.winner ? -1 : 0) - (b === v.winner ? -1 : 0) || w.totals[a] - w.totals[b];
    });
    var h = '<div class="result"><div class="crown">' + C.crownIcon('#E9B44C', '#7D1424') + '</div><h3>' + title + '</h3><p class="sub">' + sub + '</p>';
    if (!ko && v.rules.roundsToWin > 1) {
      h += '<div class="score-line">' + v.players.map(function (p) { return '<span>' + (p.seat === self.me ? 'You' : esc(p.name)) + ' <b>' + p.wins + '</b></span>'; }).join('') + '<span>first to ' + v.rules.roundsToWin + '</span></div>';
    }
    seats.forEach(function (seat) {
      var p = v.players[seat], hand = (w.hands[seat] || []).slice().sort(function (a, b) { return E.cardPoints(b) - E.cardPoints(a); });
      var minis = hand.slice(0, 10).map(function (c) { return '<i>' + C.face(c, null) + '</i>'; }).join('') + (hand.length > 10 ? '&nbsp;+' + (hand.length - 10) : '');
      var isOut = ko && w.out.indexOf(seat) >= 0;
      var pill = !ko ? '' : final && seat === v.matchWinner ? '<em class="pill gold">Champion</em>' : isOut ? '<em class="pill red">Out</em>' : '<em class="pill">Through</em>';
      h += '<div class="res-row' + ((ko ? !isOut : seat === v.winner) ? ' win' : '') + (isOut ? ' lost' : '') + '"><span class="av sm' + (p.kind === 'bot' ? ' bot' : '') + '" style="--c:' + COLORS[p.color % 6] + '">' + esc(p.name.charAt(0).toUpperCase()) + '</span>' +
        '<div class="tx"><b>' + (seat === self.me ? 'You' : esc(p.name)) + pill + '</b><div class="minis">' + (hand.length ? minis : 'No cards left') + '</div></div>' +
        '<div class="pts">' + w.totals[seat] + '<small>' + (w.totals[seat] === 1 ? 'point' : 'points') + '</small></div></div>';
    });
    h += '<div class="stack">';
    var auto = ko && !final && w.next;
    if (auto) h += '<p class="note next-note" id="res-count"></p>';
    if (this.o.canControl) h += '<button class="btn btn-gold" id="res-next">' + (final ? 'Play again' : auto ? 'Deal the ' + w.next.toLowerCase() + ' now' : 'Deal the next round') + '</button>';
    else if (!auto) h += '<p class="note" style="text-align:center;margin:0">Waiting for ' + esc(this.o.hostName || 'the host') + ' to deal again.</p>';
    h += '<button class="btn btn-ghost" id="res-leave">Leave the table</button></div></div>';
    KC.UI.sheet(h, { mid: true, lock: true });
    var nx = $('res-next'); if (nx) nx.onclick = function () { S.play('tap'); clearInterval(self.countdown); KC.UI.closeSheet(true); self.o.onNext(); };
    $('res-leave').onclick = function () { S.play('tap'); clearInterval(self.countdown); KC.UI.closeSheet(true); self.o.onLeave(); };
    clearInterval(this.countdown);
    if (auto) {
      var left = Math.max(1, Math.round((this.nextIn || 9000) / 1000)), stay = w.out.indexOf(this.me) >= 0 || v.players[this.me].out;
      var tick = function () {
        var el = $('res-count'); if (!el) { clearInterval(self.countdown); return; }
        el.textContent = 'The ' + w.next.toLowerCase() + ' starts in ' + left + (stay ? '. You can stay and watch.' : '');
        if (left > 0) left--;
      };
      tick(); this.countdown = setInterval(tick, 1000);
    }
  };

  /* ---------- confetti ---------- */
  var confRaf = 0;
  function stopConfetti() {
    cancelAnimationFrame(confRaf); confRaf = 0;
    var c = $('confetti'); if (c && c.getContext) c.getContext('2d').clearRect(0, 0, c.width, c.height);
  }
  function confetti() {
    var c = $('confetti'), r = c.getBoundingClientRect(), d = Math.min(2, root.devicePixelRatio || 1);
    c.width = r.width * d; c.height = r.height * d;
    var g = c.getContext('2d'); g.scale(d, d);
    var cols = ['#E9B44C', '#F7EEDA', '#F2613F', '#35C493', '#93202F'], P = [];
    for (var i = 0; i < 130; i++) {
      P.push({ x: r.width / 2 + rnd(-40, 40), y: r.height * 0.45, vx: rnd(-7, 7), vy: rnd(-15, -4), w: rnd(5, 10), h: rnd(8, 15), a: rnd(0, 6.3), va: rnd(-.3, .3), c: cols[i % cols.length] });
    }
    var t0 = performance.now();
    cancelAnimationFrame(confRaf);
    (function step(t) {
      var el = t - t0;
      g.clearRect(0, 0, r.width, r.height);
      P.forEach(function (p) {
        p.vy += 0.32; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.a += p.va;
        g.save(); g.translate(p.x, p.y); g.rotate(p.a); g.globalAlpha = Math.max(0, 1 - el / 2800);
        g.fillStyle = p.c; g.fillRect(-p.w / 2, -p.h / 2 * Math.abs(Math.cos(p.a * 1.7)), p.w, p.h * Math.abs(Math.cos(p.a * 1.7)) + 1);
        g.restore();
      });
      if (el < 2800) confRaf = requestAnimationFrame(step); else g.clearRect(0, 0, r.width, r.height);
    })(t0);
  }

  // One listener for every card: taps land on the card under the finger.
  document.addEventListener('click', function (ev) {
    var t = ev.target.closest ? ev.target.closest('.card.mine') : null;
    if (t && KC.table && !KC.table.dead) KC.table.onCard(t);
  });

  KC.TableView = TableView;
})(window);
