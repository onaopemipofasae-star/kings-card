// Plays thousands of computer-only games and checks the rules never break.
const KC = require('../www/js/engine.js');
require('../www/js/bots.js');
const E = KC.Engine, B = KC.Bots;

function check(state, where) {
  const ids = new Set();
  const add = c => { if (ids.has(c.id)) throw new Error('duplicate card ' + c.id + ' at ' + where); ids.add(c.id); };
  state.players.forEach(p => p.hand.forEach(add));
  state.market.forEach(add); state.pile.forEach(add); if (state.top) add(state.top);
  if (ids.size !== 54 * state.packs) throw new Error('card count ' + ids.size + ' at ' + where);
  state.players.forEach(p => { if (p.out && p.hand.length && state.phase !== 'over') throw new Error('a knocked-out player holds cards at ' + where); });
  if (state.phase === 'play' && !E.isIn(state.players[state.turn])) throw new Error('turn went to a player who is not in, at ' + where);
  if (state.phase !== 'over' && state.rules.marketOut === 'reshuffle' && !state.market.length && state.pile.length && state.reshuffles < 6) throw new Error('market left empty at ' + where);
}

function playRound(state, levels, rng, stats) {
  const mem = new B.Memory(state.players.length);
  const aliveBefore = E.aliveCount(state.players);
  let events = E.startRound(state);
  mem.observe(events, null);
  check(state, 'deal');
  state.players.forEach(p => { if (p.hand.length !== (p.out ? 0 : state.rules.handSize)) throw new Error('uneven deal'); });
  let steps = 0;
  while (state.phase !== 'over') {
    if (++steps > 6000) throw new Error('round did not end');
    const seat = state.turn;
    const view = E.viewFor(state, seat);
    const before = { top: state.top, called: state.called, pending: state.pending };
    const act = B.choose(view, levels[seat], mem, rng);
    if (act.type === 'play' && state.rules.callLast && view.hand.length === 2 && B.remembersLastCard(levels[seat], rng)) {
      E.apply(state, seat, { type: 'last' });
    }
    const r = E.apply(state, seat, act);
    if (!r.ok) throw new Error('bot made an illegal move: ' + r.error + ' ' + JSON.stringify(act));
    r.events.forEach(e => { const k = e.t + (e.k ? ':' + e.k : ''); stats.ev[k] = (stats.ev[k] || 0) + 1; });
    // a defended pick under the "ends there" rule must leave nobody owing cards
    if (state.rules.defend === 'block' && before.pending && act.type === 'play' && state.pending) throw new Error('blocked pick still pending');
    if (state.rules.defend === 'off' && before.pending && act.type === 'play') throw new Error('defended with defence off');
    const other = E.eventsFor(r.events, (seat + 1) % state.players.length);
    other.forEach(e => { if (e.t === 'draw' && e.p === seat && e.cards.some(c => c)) throw new Error('leaked draw'); });
    mem.observe(r.events, before);
    check(state, 'step ' + steps);
  }
  if (state.winReason === 'checkup' && !E.canFinishOn(state.rules, state.top.n)) throw new Error('checked up on a card this house does not allow: ' + state.top.id + ' (' + state.rules.finish + ')');
  stats.steps += steps; stats.rounds++;
  stats.reason[state.winReason] = (stats.reason[state.winReason] || 0) + 1;
  if (state.rules.knockout !== 'off') {
    const gone = aliveBefore - E.aliveCount(state.players);
    const want = Math.min(state.rules.knockN, aliveBefore - 1);
    if (gone !== want) throw new Error('knockout removed ' + gone + ' players, expected ' + want + ' (' + state.rules.knockout + ', ' + state.winReason + ')');
  }
  return state.winner;
}

const ruleSets = [
  {},
  { defend: 'pass' },
  { defend: 'off', finishOnAction: false, callLast: true },
  { finish: 'noturn', finishPenalty: true },
  { finish: 'plain', defend: 'pass' },
  { finish: 'any', finishPenalty: true, defend: 'pass', marketOut: 'count' },
  { marketOut: 'count', handSize: 7 },
  { holdOn: false, pickTwo: false, pickThree: false, suspension: false, generalMarket: false, handSize: 3 },
  { handSize: 7, callLast: true, marketOut: 'count', finishOnAction: false }
];
const stats = { steps: 0, rounds: 0, reason: {}, ev: {} };
const winsByLevel = { easy: 0, normal: 0, hard: 0 };
let seed = 1;
const t0 = Date.now();
for (const rules of ruleSets) {
  for (let n = 2; n <= 6; n++) {
    for (let g = 0; g < 300; g++) {
      const rng = E.makeRng(seed * 31 + 7);
      const levels = [];
      for (let i = 0; i < n; i++) levels.push(['easy', 'normal', 'hard'][(i + g) % 3]);
      const state = E.createGame(levels.map((l, i) => ({ name: 'B' + i, kind: 'bot', level: l })), rules, seed++);
      const w = playRound(state, levels, rng, stats);
      winsByLevel[levels[w]]++;
    }
  }
}
console.log('single rounds', stats.rounds, 'avg turns', (stats.steps / stats.rounds).toFixed(1));
console.log('ended by', stats.reason);

// knockouts: play every stage until one champion is left
const ko = { games: 0, stages: 0, names: {} };
for (const style of ['count', 'playon']) for (const knockN of [1, 2, 3]) for (const marketOut of ['reshuffle', 'count']) for (let n = 2; n <= 6; n++) {
  for (let g = 0; g < 60; g++) {
    const rng = E.makeRng(seed * 17 + 3);
    const levels = []; for (let i = 0; i < n; i++) levels.push(['easy', 'normal', 'hard'][(i + g) % 3]);
    const state = E.createGame(levels.map((l, i) => ({ name: 'B' + i, kind: 'bot', level: l })), { knockout: style, knockN, marketOut, defend: g % 2 ? 'block' : 'pass', finish: ['any', 'noturn', 'plain'][g % 3], finishPenalty: g % 4 < 2 }, seed++);
    let stages = 0; const want = E.stagesLeft(n, knockN);
    while (state.matchWinner == null) {
      if (++stages > 10) throw new Error('knockout did not finish');
      playRound(state, levels, rng, stats);
      ko.names[state.stage] = (ko.names[state.stage] || 0) + 1;
    }
    if (stages !== want) throw new Error('knockout took ' + stages + ' stages, expected ' + want);
    if (state.stage !== 'Final') throw new Error('last stage was called ' + state.stage);
    if (E.aliveCount(state.players) !== 1 || state.players[state.matchWinner].out) throw new Error('no single champion');
    ko.games++; ko.stages += stages;
  }
}
console.log('knockouts', ko.games, 'stages', ko.stages, JSON.stringify(ko.names));
console.log('events', JSON.stringify(stats.ev));
console.log('wins by level (mixed tables)', winsByLevel, 'ms', Date.now() - t0);
console.log('ALL CHECKS PASSED');
