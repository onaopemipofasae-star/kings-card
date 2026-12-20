/* King's Card — rules engine.
   Pure game logic: no DOM, no timers. Runs on the host (and in tests under Node).
   The state is plain JSON so it can be inspected, saved or sent. */
(function (root) {
  'use strict';
  var KC = root.KC = root.KC || {};

  var SHAPES = ['circle', 'triangle', 'cross', 'square', 'star'];
  var SHAPE_KEY = { circle: 'c', triangle: 't', cross: 'x', square: 'q', star: 's' };
  var NUMBERS = {
    circle: [1, 2, 3, 4, 5, 7, 8, 10, 11, 12, 13, 14],
    triangle: [1, 2, 3, 4, 5, 7, 8, 10, 11, 12, 13, 14],
    cross: [1, 2, 3, 5, 7, 10, 11, 13, 14],
    square: [1, 2, 3, 5, 7, 10, 11, 13, 14],
    star: [1, 2, 3, 4, 5, 7, 8]
  };
  var WILD = 'whot';
  // Safety net only: if the pile has been shuffled back this many times the cards are all stuck
  // in people's hands, so the round is settled by counting.
  var MAX_RESHUFFLES = 6;

  var DEFAULT_RULES = {
    handSize: 5,            // cards dealt to each player (3-7)
    holdOn: true,           // 1  - play again
    pickTwo: true,          // 2  - next player takes two
    pickThree: true,        // 5  - next player takes three
    suspension: true,       // 8  - next player misses a turn
    generalMarket: true,    // 14 - everyone else takes one, you play again
    defend: 'block',        // answering a 2 with a 2 (or a 5 with a 5): 'off' | 'block' (it ends there) | 'pass' (next player takes the lot)
    finish: 'any',          // which card may check up: 'any' | 'noturn' (not 20, 1, 8, 14) | 'plain' (plain numbers only)
    finishPenalty: false,   // checking up on a 2, 5 or 14 still makes the others take their cards before the count
    callLast: false,        // must you call "Last card" yourself (else take two)
    marketOut: 'reshuffle', // 'reshuffle' | 'count' when the market runs out
    roundsToWin: 1,         // used when knockout is off
    turnSeconds: 0,         // 0 = no timer
    knockout: 'off',        // 'off' | 'count' (count cards at check up) | 'playon' (play on until the losers are left)
    knockN: 1,              // players knocked out each stage
    pace: 'normal'          // how quickly the table moves: 'slow' | 'normal' | 'fast'
  };

  /* One pack is 54 cards. Big tables (five or six players) use two packs so the market lasts. */
  function buildDeck(packs) {
    var deck = [];
    for (var k = 0; k < (packs || 1); k++) {
      var tag = k ? '_' + k : '';
      SHAPES.forEach(function (s) {
        NUMBERS[s].forEach(function (n) {
          deck.push({ id: SHAPE_KEY[s] + n + tag, s: s, n: n });
        });
      });
      for (var i = 1; i <= 5; i++) deck.push({ id: 'w' + i + tag, s: WILD, n: 20 });
    }
    return deck;
  }
  function packsFor(players) { return players >= 5 ? 2 : 1; }

  // Small seeded generator so a game can be replayed exactly.
  function makeRng(seed) {
    var a = (seed >>> 0) || 0x9e3779b9;
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function shuffle(arr, rng) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  function cardPoints(c) {
    if (c.s === WILD) return 20;
    return c.s === 'star' ? c.n * 2 : c.n;
  }
  function handPoints(hand) {
    return hand.reduce(function (t, c) { return t + cardPoints(c); }, 0);
  }

  function isAction(rules, n) {
    return n === 20 ||
      (n === 1 && rules.holdOn) || (n === 2 && rules.pickTwo) || (n === 5 && rules.pickThree) ||
      (n === 8 && rules.suspension) || (n === 14 && rules.generalMarket);
  }
  function actionName(rules, n) {
    if (n === 20) return 'whot';
    if (n === 1 && rules.holdOn) return 'holdon';
    if (n === 2 && rules.pickTwo) return 'pick2';
    if (n === 5 && rules.pickThree) return 'pick3';
    if (n === 8 && rules.suspension) return 'suspend';
    if (n === 14 && rules.generalMarket) return 'market';
    return null;
  }

  /* May this number be the card you check up on?
     'any'    every card
     'noturn' not the 20, and not cards that hand the turn back to you (1, 8, 14)
     'plain'  plain numbers only: no action card at all */
  function canFinishOn(rules, n) {
    if (rules.finish === 'plain') return !isAction(rules, n);
    if (rules.finish === 'noturn') {
      return !(n === 20 || (n === 1 && rules.holdOn) || (n === 8 && rules.suspension) || (n === 14 && rules.generalMarket));
    }
    return true;
  }

  /* Fill in missing rules, and read rule sets saved by older versions. */
  function normalizeRules(rules) {
    var r = {};
    rules = rules || {};
    Object.keys(DEFAULT_RULES).forEach(function (k) { r[k] = rules[k] !== undefined ? rules[k] : DEFAULT_RULES[k]; });
    if (rules.defend === undefined && rules.stackPicks !== undefined) r.defend = rules.stackPicks ? 'pass' : 'off';
    if (rules.finish === undefined && rules.finishOnAction !== undefined) r.finish = rules.finishOnAction ? 'any' : 'plain';
    if (['any', 'noturn', 'plain'].indexOf(r.finish) < 0) r.finish = 'any';
    if (['off', 'block', 'pass'].indexOf(r.defend) < 0) r.defend = 'block';
    if (['off', 'count', 'playon'].indexOf(r.knockout) < 0) r.knockout = 'off';
    if (['slow', 'normal', 'fast'].indexOf(r.pace) < 0) r.pace = 'normal';
    r.knockN = Math.max(1, Math.min(3, r.knockN | 0));
    r.handSize = Math.max(3, Math.min(7, r.handSize | 0));
    return r;
  }

  /* Can this card go on the pile right now?
     `S` needs: phase, top, called, pending, rules. Works on a full state or a seat's view. */
  function canPlay(S, card, handLen) {
    if (S.phase !== 'play' || !S.top) return false;
    if (S.pending) {
      if (S.rules.defend === 'off') return false;
      if (card.n !== (S.pending.k === 'pick2' ? 2 : 5)) return false;
    } else if (card.n === 20) {
      // the wild card goes on anything
    } else if (S.top.n === 20) {
      if (card.s !== S.called) return false;
    } else if (card.s !== S.top.s && card.n !== S.top.n) {
      return false;
    }
    if (handLen === 1 && !canFinishOn(S.rules, card.n)) return false; // go to market instead
    return true;
  }

  function playable(S, hand) {
    return hand.filter(function (c) { return canPlay(S, c, hand.length); });
  }

  /* A player is "in" while they still have cards to play this stage:
     not knocked out of the game, and not already through (finished their cards in a play-on stage). */
  function isIn(p) { return !p.out && !p.done; }
  function inCount(players) { return players.filter(isIn).length; }
  function aliveCount(players) { return players.filter(function (p) { return !p.out; }).length; }

  /* The seat `steps` players round the table from `from`, skipping anyone who is not in. */
  function nextSeat(state, from, steps) {
    var P = state.players, n = P.length, s = from, guard = 0;
    steps = steps === undefined ? 1 : steps;
    while (steps > 0 && guard < n * 4) {
      s = (s + 1) % n; guard++;
      if (isIn(P[s])) steps--;
    }
    return s;
  }

  /* How many stages a knockout still needs, and what to call the coming one. */
  function stagesLeft(alive, k) {
    var c = 0;
    while (alive > 1) { alive -= Math.min(k, alive - 1); c++; }
    return c;
  }
  function stageName(alive, k, round) {
    var left = stagesLeft(alive, k);
    if (left <= 1) return 'Final';
    if (left === 2) return 'Semi-final';
    if (left === 3) return 'Quarter-final';
    return 'Round ' + round;
  }

  function createGame(players, rules, seed) {
    return {
      rules: normalizeRules(rules),
      seed: seed >>> 0,
      players: players.map(function (p, i) {
        return { seat: i, name: p.name, kind: p.kind || 'bot', level: p.level || 'normal', color: p.color || 0,
          hand: [], wins: 0, armed: false, out: false, done: false };
      }),
      market: [], pile: [], top: null, called: null,
      turn: 0, pending: null, phase: 'idle',
      round: 0, starter: 0, stall: 0, reshuffles: 0, packs: 1,
      target: 0, stage: null, finishOrder: [],
      winner: null, matchWinner: null, lastTotals: null, winReason: null
    };
  }

  function rngFor(state) {
    // one generator per round, re-seeded so a round can be replayed
    if (!state._rng) state._rng = makeRng(state.seed + state.round * 7919);
    return state._rng;
  }

  function startRound(state) {
    var ev = [], P = state.players, ko = state.rules.knockout !== 'off';
    state.round += 1;
    delete state._rng;
    var rng = rngFor(state);
    P.forEach(function (p) { p.hand = []; p.armed = false; p.done = false; if (!ko) p.out = false; });
    var alive = aliveCount(P);
    state.target = ko ? Math.min(state.rules.knockN, alive - 1) : 0;
    state.stage = ko ? stageName(alive, state.rules.knockN, state.round) : null;
    state.packs = packsFor(alive);
    var deck = shuffle(buildDeck(state.packs), rng);
    state.pile = []; state.called = null; state.pending = null; state.finishOrder = [];
    state.winner = null; state.lastTotals = null; state.winReason = null; state.stall = 0; state.reshuffles = 0;
    if (P[state.starter].out) state.starter = nextSeat(state, state.starter, 1);
    ev.push({ t: 'shuffle', round: state.round, cards: deck.length, stage: state.stage, alive: alive });

    var seats = [state.starter];
    for (var i = 1; i < alive; i++) seats.push(nextSeat(state, seats[i - 1], 1));
    var order = [];
    for (var k = 0; k < state.rules.handSize; k++) {
      seats.forEach(function (seat) {
        var c = deck.pop();
        P[seat].hand.push(c);
        order.push({ p: seat, card: c });
      });
    }
    ev.push({ t: 'deal', order: order });

    // Flip the start card. A wild card cannot start, so bury it and flip again.
    var idx = deck.length - 1;
    while (deck[idx].s === WILD) idx--;
    var start = deck.splice(idx, 1)[0];
    state.top = start;
    state.market = deck;
    state.turn = state.starter;
    state.phase = 'play';
    ev.push({ t: 'start', card: start });
    ev.push(turnEvent(state));
    return ev;
  }

  function turnEvent(state) {
    return { t: 'turn', p: state.turn, pending: state.pending ? { k: state.pending.k, n: state.pending.n } : null };
  }

  function refill(state, ev, auto) {
    state.market = shuffle(state.pile, rngFor(state));
    state.pile = [];
    if (state.market.length >= 4) state.reshuffles += 1; // a card or two trickling back does not count
    ev.push({ t: 'reshuffle', n: state.market.length, auto: !!auto });
  }

  /* The market never sits empty: the pile goes straight back in without anyone asking. */
  function topUp(state, ev) {
    if (state.phase !== 'over' && !state.market.length && state.rules.marketOut === 'reshuffle' &&
        state.pile.length && state.reshuffles < MAX_RESHUFFLES) refill(state, ev, true);
  }

  // Draw n cards for a seat. Returns false if the round ended while drawing.
  function drawCards(state, seat, n, why, ev) {
    var got = [];
    function flush() { if (got.length) { ev.push({ t: 'draw', p: seat, cards: got, why: why }); got = []; } }
    for (var i = 0; i < n; i++) {
      if (!state.market.length) {
        if (state.rules.marketOut === 'count') { flush(); settle(state, ev, 'count', null, 'market'); return false; }
        if (!state.pile.length) break; // every card is in someone's hand
        if (state.reshuffles >= MAX_RESHUFFLES) { flush(); settle(state, ev, 'count', null, 'stuck'); return false; }
        flush();
        refill(state, ev, false);
      }
      var c = state.market.pop();
      state.players[seat].hand.push(c);
      got.push(c);
    }
    var drew = got.length > 0;
    flush();
    state.stall = drew ? 0 : state.stall + 1;
    topUp(state, ev);
    return true;
  }

  /* House rule: checking up on a 2, 5 or 14 still costs the others their cards before the count. */
  function lastCardBites(state, seat, card, defending, ev) {
    var kind = actionName(state.rules, card.n);
    function take(who, n, why) {
      var got = [];
      for (var i = 0; i < n; i++) {
        if (!state.market.length) {
          if (state.rules.marketOut !== 'reshuffle' || !state.pile.length) break;
          refill(state, ev, true);
        }
        var c = state.market.pop();
        state.players[who].hand.push(c); got.push(c);
      }
      if (got.length) ev.push({ t: 'draw', p: who, cards: got, why: why });
    }
    if (kind === 'pick2' || kind === 'pick3') {
      var add = kind === 'pick2' ? 2 : 3;
      if (defending && state.rules.defend === 'block') { state.pending = null; return; } // a defence that ends the pick bites nobody
      var n = (state.pending && state.pending.k === kind ? state.pending.n : 0) + add;
      var target = nextSeat(state, seat, 1);
      state.pending = null;
      if (target === seat) return;
      ev.push({ t: 'fx', k: kind, p: seat, target: target, n: n, defend: defending });
      take(target, n, kind);
    } else if (kind === 'market') {
      ev.push({ t: 'fx', k: 'market', p: seat });
      var s = seat;
      for (var k = 0; k < state.players.length; k++) {
        s = nextSeat(state, s, 1);
        if (s === seat) break;
        take(s, 1, 'general');
      }
    }
  }

  function totals(state) {
    return state.players.map(function (p) { return handPoints(p.hand); });
  }

  /* End the round (or knockout stage) and work out who won and who is out.
     reason: 'checkup' someone played every card | 'count' the market finished | 'playon' only the losers were left. */
  function settle(state, ev, reason, firstSeat, why) {
    var P = state.players, rules = state.rules, t = totals(state);
    state.phase = 'over';
    state.pending = null;
    state.winReason = reason;
    state.lastTotals = t;
    var hands = P.map(function (p) { return p.hand.slice(); });
    var out = [], winner = firstSeat;

    function byLowest(a, b) { return t[a.seat] - t[b.seat] || a.hand.length - b.hand.length || a.seat - b.seat; }
    if (winner == null && state.finishOrder.length) winner = state.finishOrder[0];
    if (winner == null) winner = P.filter(isIn).sort(byLowest)[0].seat;
    if (reason === 'count') ev.push({ t: 'count', why: why || 'market' });

    if (rules.knockout === 'off') {
      P[winner].wins += 1;
      if (P[winner].wins >= rules.roundsToWin) state.matchWinner = winner;
    } else {
      // whoever still holds cards is at risk; the heaviest hands go out
      var rng = rngFor(state);
      var risk = P.filter(function (p) { return isIn(p) && p.hand.length > 0; });
      risk.forEach(function (p) { p._tie = rng(); });
      risk.sort(function (a, b) { return t[b.seat] - t[a.seat] || b.hand.length - a.hand.length || a._tie - b._tie; });
      risk.slice(0, Math.min(state.target, risk.length)).forEach(function (p) { p.out = true; out.push(p.seat); });
      risk.forEach(function (p) { delete p._tie; });
      var alive = P.filter(function (p) { return !p.out; });
      if (alive.length === 1) state.matchWinner = alive[0].seat;
    }
    state.winner = winner;
    state.starter = winner; // the winner leads the next round
    var left = aliveCount(P);
    ev.push({
      t: 'win', p: winner, reason: reason, totals: t, hands: hands,
      out: out, safe: state.finishOrder.slice(), stage: state.stage,
      next: rules.knockout !== 'off' && state.matchWinner == null ? stageName(left, rules.knockN, state.round + 1) : null,
      champion: rules.knockout !== 'off' ? state.matchWinner : null
    });
    if (state.matchWinner != null) ev.push({ t: 'match', p: state.matchWinner });
  }

  function advance(state, steps, ev) {
    state.turn = nextSeat(state, state.turn, steps);
    ev.push(turnEvent(state));
  }

  /* Apply one action. Returns { ok, events } or { ok:false, error }.
     Actions: {type:'play', cardId} {type:'draw'} {type:'call', shape} {type:'last'} */
  function apply(state, seat, action) {
    var r = act(state, seat, action);
    if (r.ok && r.events.length) {
      // keep the market stocked, and make sure the refill shows before the next player's turn
      var extra = [];
      topUp(state, extra);
      if (extra.length) {
        var last = r.events[r.events.length - 1];
        if (last && last.t === 'turn') r.events.splice(r.events.length - 1, 0, extra[0]); else r.events.push(extra[0]);
      }
    }
    return r;
  }

  function act(state, seat, action) {
    var ev = [];
    var P = state.players[seat];
    if (!P) return { ok: false, error: 'No such seat' };
    if (state.phase === 'over' || state.phase === 'idle') return { ok: false, error: 'The round is over' };
    if (state.turn !== seat) return { ok: false, error: 'Wait for your turn' };

    if (action.type === 'last') {
      P.armed = true;
      return { ok: true, events: [] };
    }

    if (action.type === 'call') {
      if (state.phase !== 'call') return { ok: false, error: 'Nothing to call' };
      if (SHAPES.indexOf(action.shape) < 0) return { ok: false, error: 'Unknown shape' };
      state.called = action.shape;
      state.phase = 'play';
      ev.push({ t: 'need', p: seat, shape: action.shape });
      advance(state, 1, ev);
      return { ok: true, events: ev };
    }

    if (state.phase !== 'play') return { ok: false, error: 'Choose a shape first' };

    if (action.type === 'draw') {
      var n = 1, why = 'market';
      if (state.pending) { n = state.pending.n; why = state.pending.k; state.pending = null; }
      P.armed = false;
      if (!drawCards(state, seat, n, why, ev)) return { ok: true, events: ev };
      if (state.stall >= inCount(state.players) * 2) {
        // nobody can play and there is nothing left to draw
        settle(state, ev, 'count', null, 'stuck');
        return { ok: true, events: ev };
      }
      advance(state, 1, ev);
      return { ok: true, events: ev };
    }

    if (action.type === 'play') {
      var idx = -1;
      for (var i = 0; i < P.hand.length; i++) if (P.hand[i].id === action.cardId) { idx = i; break; }
      if (idx < 0) return { ok: false, error: 'You do not hold that card' };
      var card = P.hand[idx];
      if (!canPlay(state, card, P.hand.length)) return { ok: false, error: 'That card cannot be played' };

      var defending = !!state.pending;
      P.hand.splice(idx, 1);
      state.pile.push(state.top);
      state.top = card;
      state.called = null;
      state.stall = 0;
      ev.push({ t: 'play', p: seat, card: card, left: P.hand.length, defend: defending });

      var finished = !P.hand.length;
      if (finished) {
        if (state.rules.knockout !== 'playon') {
          if (state.rules.finishPenalty) lastCardBites(state, seat, card, defending, ev);
          settle(state, ev, 'checkup', seat);
          return { ok: true, events: ev };
        }
        // Play-on knockout: this player is through, the rest carry on until only the losers are left.
        P.done = true; P.armed = false;
        state.finishOrder.push(seat);
        ev.push({ t: 'safe', p: seat, place: state.finishOrder.length });
        if (inCount(state.players) <= state.target) {
          settle(state, ev, 'playon', state.finishOrder[0]);
          return { ok: true, events: ev };
        }
      } else if (P.hand.length === 1) {
        if (state.rules.callLast && !P.armed) {
          ev.push({ t: 'caught', p: seat });
          if (!drawCards(state, seat, 2, 'penalty', ev)) return { ok: true, events: ev };
        } else {
          ev.push({ t: 'last', p: seat });
        }
      }
      P.armed = false;

      var kind = actionName(state.rules, card.n);
      if (kind === 'whot') {
        state.pending = null;
        state.phase = 'call';
        ev.push({ t: 'fx', k: 'whot', p: seat });
        return { ok: true, events: ev };
      }
      if (kind === 'holdon') {
        ev.push({ t: 'fx', k: 'holdon', p: seat });
        if (finished) advance(state, 1, ev); else ev.push(turnEvent(state));
        return { ok: true, events: ev };
      }
      if (kind === 'pick2' || kind === 'pick3') {
        var add = kind === 'pick2' ? 2 : 3;
        if (defending && state.rules.defend === 'block') {
          // The pick ends here. The card on top is now an ordinary 2 (or 5) for the next player.
          state.pending = null;
          ev.push({ t: 'fx', k: 'block', p: seat, n: add });
          advance(state, 1, ev);
          return { ok: true, events: ev };
        }
        var prev = state.pending && state.pending.k === kind ? state.pending.n : 0;
        state.pending = { k: kind, n: prev + add };
        ev.push({ t: 'fx', k: kind, p: seat, target: nextSeat(state, seat, 1), n: state.pending.n, defend: defending });
        advance(state, 1, ev);
        return { ok: true, events: ev };
      }
      if (kind === 'suspend') {
        ev.push({ t: 'fx', k: 'suspend', p: seat, target: nextSeat(state, seat, 1) });
        advance(state, 2, ev); // with two players this comes straight back
        return { ok: true, events: ev };
      }
      if (kind === 'market') {
        ev.push({ t: 'fx', k: 'market', p: seat });
        var others = [], s = seat;
        for (var k = 0; k < state.players.length; k++) {
          s = nextSeat(state, s, 1);
          if (s === seat || others.indexOf(s) >= 0) break;
          others.push(s);
        }
        for (var m = 0; m < others.length; m++) {
          if (!drawCards(state, others[m], 1, 'general', ev)) return { ok: true, events: ev };
        }
        state.stall = 0;
        if (finished) advance(state, 1, ev); else ev.push(turnEvent(state));
        return { ok: true, events: ev };
      }
      advance(state, 1, ev);
      return { ok: true, events: ev };
    }
    return { ok: false, error: 'Unknown action' };
  }

  /* What one seat is allowed to see. Other hands become counts. */
  function viewFor(state, seat) {
    var me = seat >= 0 ? state.players[seat] : null;
    return {
      you: seat,
      rules: state.rules,
      round: state.round,
      stage: state.stage,
      target: state.target,
      phase: state.phase,
      turn: state.turn,
      top: state.top,
      called: state.called,
      pending: state.pending ? { k: state.pending.k, n: state.pending.n } : null,
      market: state.market.length,
      pile: state.pile.length,
      packs: state.packs,
      hand: me ? me.hand.slice() : [],
      armed: me ? me.armed : false,
      players: state.players.map(function (p) {
        return { seat: p.seat, name: p.name, kind: p.kind, color: p.color, count: p.hand.length, wins: p.wins, out: p.out, done: p.done };
      }),
      winner: state.winner, matchWinner: state.matchWinner, winReason: state.winReason,
      totals: state.lastTotals
    };
  }

  /* Hide other players' cards inside an event list before it leaves the host. */
  function eventsFor(events, seat) {
    return events.map(function (e) {
      if (e.t === 'deal') {
        return { t: 'deal', order: e.order.map(function (o) { return { p: o.p, card: o.p === seat ? o.card : null }; }) };
      }
      if (e.t === 'draw' && e.p !== seat) {
        return { t: 'draw', p: e.p, why: e.why, cards: e.cards.map(function () { return null; }) };
      }
      return e;
    });
  }

  KC.Engine = {
    SHAPES: SHAPES, NUMBERS: NUMBERS, WILD: WILD, DEFAULT_RULES: DEFAULT_RULES,
    buildDeck: buildDeck, packsFor: packsFor, makeRng: makeRng, shuffle: shuffle,
    cardPoints: cardPoints, handPoints: handPoints, normalizeRules: normalizeRules,
    isAction: isAction, actionName: actionName, canFinishOn: canFinishOn, canPlay: canPlay, playable: playable,
    isIn: isIn, inCount: inCount, aliveCount: aliveCount, stageName: stageName, stagesLeft: stagesLeft,
    createGame: createGame, startRound: startRound, apply: apply,
    viewFor: viewFor, eventsFor: eventsFor, nextSeat: nextSeat
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = KC;
})(typeof window !== 'undefined' ? window : globalThis);
