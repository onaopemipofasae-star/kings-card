/* King's Card — the table host.
   Owns the real game state, runs the computer players and the turn timer, and tells each seat
   only what that seat may see. The same host serves a solo game and a hotspot game. */
(function (root) {
  'use strict';
  var KC = root.KC = root.KC || {};
  var E = KC.Engine, B = KC.Bots;

  /* How long each event takes to show on screen (ms). The table view animates with these,
     and the host uses them to wait before the next computer move. */
  var T = KC.T = {
    shuffle: 1300, dealCard: 140, dealEnd: 500, start: 800, play: 820, turn: 320,
    fx: 1450, fxWhot: 500, drawBase: 300, drawCard: 330, need: 1350,
    reshuffle: 1200, last: 1250, caught: 1400, count: 1400, win: 1700, safe: 1500
  };
  var NEXT_STAGE_MS = 9000; // a knockout deals its next stage by itself after this long
  KC.speed = 1;             // above 1 fast-forwards (used when you are out and only watching the computer)
  // The host's "Game pace" rule stretches or shrinks every wait at the table, for everyone alike.
  var PACE = { slow: 1.4, normal: 1, fast: 0.62 };
  KC.tempo = 1;
  KC.setPace = function (pace) { KC.tempo = PACE[pace] || 1; };
  /* One number for "how long is a beat right now": pace, and fast-forward while you only watch. */
  KC.beat = function () { return (KC.tempo || 1) / (KC.speed || 1); };

  function estimate(events) {
    var ms = 0;
    events.forEach(function (e) {
      if (e.t === 'shuffle') ms += T.shuffle;
      else if (e.t === 'deal') ms += e.order.length * T.dealCard + T.dealEnd;
      else if (e.t === 'start') ms += T.start;
      else if (e.t === 'play') ms += T.play;
      else if (e.t === 'fx') ms += e.k === 'whot' ? T.fxWhot : T.fx;
      else if (e.t === 'draw') ms += T.drawBase + Math.min(e.cards.length, 6) * T.drawCard;
      else if (e.t === 'need') ms += T.need;
      else if (e.t === 'reshuffle') ms += T.reshuffle;
      else if (e.t === 'last') ms += T.last;
      else if (e.t === 'caught') ms += T.caught;
      else if (e.t === 'count') ms += T.count;
      else if (e.t === 'win') ms += T.win;
      else if (e.t === 'safe') ms += T.safe;
      else if (e.t === 'turn') ms += T.turn;
    });
    return ms * KC.beat();
  }
  KC.estimate = estimate;

  /* seats: [{ kind:'local'|'remote'|'bot', name, level, color }] */
  function Host(seats, rules, seed) {
    this.state = E.createGame(seats, rules, seed == null ? (Date.now() & 0x7fffffff) : seed);
    this.listeners = {};
    this.mem = new B.Memory(seats.length);
    this.timer = null;
    this.nextTimer = null;
    this.busyUntil = 0;
    this.paused = false;
    this.stopped = false;
  }

  Host.prototype.attach = function (seat, fn) { this.listeners[seat] = fn; };
  Host.prototype.detach = function (seat) { delete this.listeners[seat]; };

  Host.prototype.emit = function (events, before) {
    var st = this.state, self = this;
    KC.setPace(st.rules.pace);
    this.mem.observe(events, before);
    var wait = estimate(events);
    this.busyUntil = Date.now() + wait;
    var human = st.phase !== 'over' && st.players[st.turn].kind !== 'bot';
    var turnMs = human && st.rules.turnSeconds ? st.rules.turnSeconds * 1000 : 0;
    var auto = st.phase === 'over' && st.rules.knockout !== 'off' && st.matchWinner == null;
    Object.keys(this.listeners).forEach(function (k) {
      var seat = +k;
      self.listeners[k]({ t: 'ev', events: E.eventsFor(events, seat), view: E.viewFor(st, seat), turnMs: turnMs, nextIn: auto ? NEXT_STAGE_MS : 0 });
    });
    this.schedule();
    if (auto) this.queueNextStage(wait + NEXT_STAGE_MS);
  };

  /* Knockouts run on their own: the next stage is dealt without anyone pressing a button. */
  Host.prototype.queueNextStage = function (ms) {
    var self = this;
    clearTimeout(this.nextTimer);
    this.nextTimer = setTimeout(function () {
      self.nextTimer = null;
      if (!self.stopped && !self.paused && self.state.phase === 'over' && self.state.matchWinner == null) self.startRound();
    }, ms);
  };

  Host.prototype.startRound = function () {
    clearTimeout(this.nextTimer); this.nextTimer = null;
    if (this.state.matchWinner != null) {
      // a fresh game: everyone is back in
      this.state.players.forEach(function (p) { p.wins = 0; p.out = false; p.done = false; });
      this.state.matchWinner = null;
    }
    this.emit(E.startRound(this.state), null);
  };

  Host.prototype.schedule = function () {
    var self = this, st = this.state;
    clearTimeout(this.timer); this.timer = null;
    if (this.stopped || this.paused || st.phase === 'over' || st.phase === 'idle') return;
    var P = st.players[st.turn];
    var wait = Math.max(0, this.busyUntil - Date.now());
    if (P.kind === 'bot') {
      // long enough to see what the last player did before the computer answers
      var think = (st.phase === 'call' ? 750 : 1100 + Math.random() * 1000) * KC.beat();
      this.timer = setTimeout(function () { self.botMove(); }, wait + think);
    } else if (st.rules.turnSeconds) {
      this.timer = setTimeout(function () { self.timeUp(); }, wait + st.rules.turnSeconds * 1000 + 400);
    }
  };

  Host.prototype.botMove = function () {
    var st = this.state, seat = st.turn, P = st.players[seat];
    if (st.phase === 'over' || P.kind !== 'bot') return;
    var view = E.viewFor(st, seat);
    var action = B.choose(view, P.level, this.mem);
    if (action.type === 'play' && st.rules.callLast && view.hand.length === 2 && B.remembersLastCard(P.level)) {
      E.apply(st, seat, { type: 'last' });
    }
    this.run(seat, action);
  };

  Host.prototype.timeUp = function () {
    var st = this.state, seat = st.turn;
    if (st.phase === 'over') return;
    if (st.phase === 'call') {
      this.run(seat, { type: 'call', shape: B.chooseShape(E.viewFor(st, seat), 'normal', this.mem, Math.random) });
    } else {
      this.run(seat, { type: 'draw' });
    }
  };

  Host.prototype.run = function (seat, action) {
    var st = this.state;
    var before = { top: st.top, called: st.called };
    var r = E.apply(st, seat, action);
    if (!r.ok) return r;
    if (r.events.length) this.emit(r.events, before);
    return r;
  };

  /* A move from a person (local or over the network). */
  Host.prototype.act = function (seat, action) {
    if (this.stopped) return;
    var r = this.run(seat, action);
    if (!r.ok && this.listeners[seat]) this.listeners[seat]({ t: 'no', error: r.error });
    else if (action.type === 'last' && this.listeners[seat]) this.listeners[seat]({ t: 'armed' });
  };

  /* A player dropped off the hotspot: the computer takes over their cards. */
  Host.prototype.toBot = function (seat) {
    var P = this.state.players[seat];
    if (!P || P.kind === 'bot') return;
    P.kind = 'bot'; P.level = 'normal';
    this.detach(seat);
    var st = this.state, self = this;
    Object.keys(this.listeners).forEach(function (k) {
      self.listeners[k]({ t: 'left', seat: seat, view: E.viewFor(st, +k) });
    });
    this.schedule();
  };

  Host.prototype.pause = function (v) {
    this.paused = !!v;
    var st = this.state;
    if (v) { clearTimeout(this.timer); this.timer = null; clearTimeout(this.nextTimer); this.nextTimer = null; }
    else {
      this.busyUntil = Math.max(this.busyUntil, Date.now()); this.schedule();
      if (st.phase === 'over' && st.rules.knockout !== 'off' && st.matchWinner == null) this.queueNextStage(4000);
    }
  };

  Host.prototype.stop = function () { this.stopped = true; clearTimeout(this.timer); clearTimeout(this.nextTimer); this.listeners = {}; };

  KC.Host = Host;
})(typeof window !== 'undefined' ? window : globalThis);
