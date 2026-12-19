/* King's Card — computer players.
   A bot sees only what a person at the table would see: its own hand, the pile,
   how many cards everyone holds, and what it remembers about who went to market on which shape. */
(function (root) {
  'use strict';
  var KC = root.KC = root.KC || {};
  var E = KC.Engine;

  var NAMES = ['Chidi', 'Amaka', 'Tunde', 'Zainab', 'Emeka', 'Bisi', 'Musa', 'Ngozi', 'Femi', 'Kemi', 'Obinna', 'Halima'];

  function Memory(seats) {
    this.voids = [];
    for (var i = 0; i < seats; i++) this.voids.push({});
  }
  /* Watch the table. Someone who goes to market by choice probably lacks the shape on top. */
  Memory.prototype.observe = function (events, before) {
    var self = this;
    events.forEach(function (e) {
      if (e.t === 'draw' && e.why === 'market' && before && before.top) {
        var shape = before.top.n === 20 ? before.called : before.top.s;
        self.voids[e.p] = {};
        if (shape) self.voids[e.p][shape] = true;
      } else if (e.t === 'draw') {
        self.voids[e.p] = {}; // fresh cards: forget what we assumed
      } else if (e.t === 'play' && e.card.s !== E.WILD) {
        delete self.voids[e.p][e.card.s];
      } else if (e.t === 'shuffle') {
        self.voids = self.voids.map(function () { return {}; });
      }
    });
  };

  function countBy(hand, key) {
    var m = {};
    hand.forEach(function (c) { m[c[key]] = (m[c[key]] || 0) + 1; });
    return m;
  }

  function givesAnotherTurn(rules, n, seats) {
    return (n === 1 && rules.holdOn) || (n === 14 && rules.generalMarket) || (n === 8 && rules.suspension && seats === 2);
  }

  function scoreCard(view, card, level, mem, rng) {
    var rules = view.rules;
    var seats = E.inCount(view.players); // players still holding cards this stage
    var rest = view.hand.filter(function (c) { return c.id !== card.id; });
    if (!rest.length) return 1e6;
    var next = E.nextSeat({ players: view.players }, view.you, 1);
    var nextCount = view.players[next].count;
    var minOpp = Infinity;
    view.players.forEach(function (p) { if (p.seat !== view.you && E.isIn(p)) minOpp = Math.min(minOpp, p.count); });

    var s = 0;
    var follow = rest.filter(function (c) { return c.n === 20 || c.s === card.s || c.n === card.n; }).length;
    var act = E.actionName(rules, card.n);

    s += follow * 2.5;
    s += E.cardPoints(card) / 5; // shed heavy cards early

    if (givesAnotherTurn(rules, card.n, seats)) {
      // another turn is only good if we can use it
      var canFollow = rest.some(function (c) {
        if (!rules.finishOnAction && rest.length === 1 && E.isAction(rules, c.n)) return false;
        return c.n === 20 || c.s === card.s || c.n === card.n;
      });
      s += canFollow ? 12 : -9;
    }
    if (act === 'pick2') s += nextCount <= 2 ? 26 : 7;
    if (act === 'pick3') s += nextCount <= 2 ? 30 : 8;
    if (act === 'suspend') s += nextCount <= 2 ? 20 : 4;
    if (act === 'market') s += minOpp <= 2 ? 16 : 4;
    if (act === 'whot') {
      // the wild card is an escape route: keep it unless it is time to finish or we are in danger
      var wilds = view.hand.filter(function (c) { return c.n === 20; }).length;
      if (rest.length <= 1) s += 14;
      else if (minOpp <= 1) s += 6;
      else if (wilds > 1 || view.hand.length > 7) s -= 2; // no point hoarding them
      else s -= 14;
    }
    if (level === 'hard' && mem && act !== 'whot') {
      if (mem.voids[next] && mem.voids[next][card.s]) s += 6; // they went to market on this shape before
    }
    // keep attack cards for when someone is about to finish, but not once the hand is getting heavy
    if (level === 'hard' && (act === 'pick2' || act === 'pick3') && minOpp > 3 && rest.length > 2 && rest.length < 6) s -= 3;

    var noise = level === 'hard' ? 1.5 : 6;
    return s + rng() * noise;
  }

  /* Decide a move for the seat this view belongs to. */
  function choose(view, level, mem, rng) {
    rng = rng || Math.random;
    if (view.phase === 'call') return { type: 'call', shape: chooseShape(view, level, mem, rng) };
    var options = E.playable(view, view.hand);
    if (!options.length) return { type: 'draw' };
    if (level === 'easy') {
      // plays whatever fits, and sometimes wastes the wild card
      return { type: 'play', cardId: options[Math.floor(rng() * options.length)].id };
    }
    var best = null, bestScore = -Infinity;
    options.forEach(function (c) {
      var sc = scoreCard(view, c, level, mem, rng);
      if (sc > bestScore) { bestScore = sc; best = c; }
    });
    return { type: 'play', cardId: best.id };
  }

  function chooseShape(view, level, mem, rng) {
    var hand = view.hand.filter(function (c) { return c.s !== E.WILD; });
    if (!hand.length || level === 'easy' && rng() < 0.35) {
      return E.SHAPES[Math.floor(rng() * E.SHAPES.length)];
    }
    var by = countBy(hand, 's');
    var next = E.nextSeat({ players: view.players }, view.you, 1);
    var best = null, bestScore = -Infinity;
    E.SHAPES.forEach(function (sh) {
      var sc = (by[sh] || 0) * 10;
      if (level === 'hard' && mem && mem.voids[next] && mem.voids[next][sh]) sc += 4;
      sc += rng();
      if (sc > bestScore) { bestScore = sc; best = sh; }
    });
    return best;
  }

  /* Does this bot remember to call "Last card"? */
  function remembersLastCard(level, rng) {
    var miss = level === 'easy' ? 0.22 : level === 'normal' ? 0.07 : 0;
    return (rng || Math.random)() >= miss;
  }

  KC.Bots = { NAMES: NAMES, Memory: Memory, choose: choose, chooseShape: chooseShape, remembersLastCard: remembersLastCard };
})(typeof window !== 'undefined' ? window : globalThis);
