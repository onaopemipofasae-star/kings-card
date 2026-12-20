// Plays games, then checks the History screen: an entry per result, with a time, players and scores.
const withPage = require('./shot.js');
const out = '/home/claude/kc/shots/';
async function playOut(p, maxS) {
  const t0 = Date.now();
  while (Date.now() - t0 < maxS * 1000) {
    const st = await p.evaluate(() => { const t = KC.table, v = t && t.view; if (!v) return null; return { over: v.phase === 'over' && !t.busy, mine: t.interactive(), call: v.phase === 'call' && v.turn === t.me && !t.busy, sheet: document.getElementById('scrim').classList.contains('on'), can: KC.Engine.playable(v, v.hand).map(c => c.id), match: v.matchWinner, ko: v.rules.knockout }; });
    if (!st) return;
    if (st.over && st.sheet) { if (st.match != null) return; await p.waitForFunction(() => KC.table.view.phase !== 'over' || KC.table.busy, null, { timeout: 30000 }); continue; }
    if (st.call && st.sheet) { await p.click('#sheet [data-shape="circle"]'); await p.waitForTimeout(200); continue; }
    if (st.mine) { if (st.can.length) await p.evaluate(id => KC.table.cards[id].click(), st.can[0]); else await p.click('#t-market'); await p.waitForTimeout(150); }
    else await p.waitForTimeout(120);
  }
}
withPage(async (mk, errors) => {
  const p = await mk();
  // a few older results so the day grouping shows (the two games below are played for real)
  await p.evaluate(() => {
    const d = 86400000, n = Date.now();
    localStorage.setItem('kingscard.history.v1', JSON.stringify([
      { t: n - 3 * d - 4e6, mode: 'host', ko: 'off', round: 1, need: 1, final: true, reason: 'checkup', win: 'Samuel', meWon: true, players: [{ n: 'Samuel', me: true, pts: 0 }, { n: 'Fathia', pts: 14 }, { n: 'Tunde', bot: true, pts: 27 }] },
      { t: n - d - 2e6, mode: 'solo', ko: 'off', round: 1, need: 1, final: true, reason: 'count', win: 'Bisi', meWon: false, players: [{ n: 'Samuel', me: true, pts: 31 }, { n: 'Bisi', bot: true, pts: 9 }] }
    ]));
    localStorage.setItem('kingscard.v1', JSON.stringify({ name: 'Samuel', opponents: 1, rules: { pace: 'fast', handSize: 3 } }));
  });
  await p.reload(); await p.waitForTimeout(500);
  await p.screenshot({ path: out + 'h-home.png' });
  await p.click('[data-go="setup"]'); await p.click('#setup-go'); await p.waitForTimeout(3000);
  await playOut(p, 150);
  await p.click('#res-leave'); await p.waitForTimeout(500);
  // second game: a knockout
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('kingscard.v1')); s.opponents = 2; s.rules.knockout = 'count'; localStorage.setItem('kingscard.v1', JSON.stringify(s)); });
  await p.reload(); await p.waitForTimeout(500);
  await p.click('[data-go="setup"]'); await p.click('#setup-go'); await p.waitForTimeout(3000);
  await playOut(p, 220);
  await p.click('#res-leave'); await p.waitForTimeout(500);
  const list = await p.evaluate(() => KC.History.load());
  console.log('entries:', list.length);
  list.slice(2).forEach(e => console.log(' ', new Date(e.t).toISOString().slice(11, 19), e.mode, e.ko, e.stage || '', 'final=' + e.final, 'meWon=' + e.meWon, 'meOut=' + !!e.meOut, 'watched=' + !!e.watched, '|', KC_describe(e), '|', e.players.map(q => (q.me ? 'You' : q.n) + ':' + q.pts + (q.out ? '(out)' : '')).join(' ')));
  function KC_describe(e) { return ''; }
  console.log('titles:', await p.evaluate(() => KC.History.load().map(e => KC.History.describe(e).title + ' [' + KC.History.describe(e).tag + ']')));
  console.log('stats:', JSON.stringify(await p.evaluate(() => KC.History.stats(KC.History.load()))));
  await p.click('[data-go="history"]'); await p.waitForTimeout(500);
  await p.screenshot({ path: out + 'h-history.png' });
  console.log('summary:', await p.textContent('.hist-sum'));
  console.log('days:', await p.$$eval('#hist-body .label', e => e.map(x => x.textContent)));
  await p.evaluate(() => document.querySelector('#s-history .scroll').scrollTo(0, 99999)); await p.waitForTimeout(200);
  await p.click('#hist-clear'); await p.waitForTimeout(300); await p.click('#hc-no'); await p.waitForTimeout(200);
  console.log('after "Keep it":', await p.evaluate(() => KC.History.load().length));
  await p.click('#hist-clear'); await p.waitForTimeout(300); await p.click('#hc-yes'); await p.waitForTimeout(300);
  console.log('after clear:', await p.evaluate(() => KC.History.load().length), '|', (await p.textContent('#hist-body')).slice(0, 40));
  console.log(errors.filter(e => !/404/.test(e)).join('\n') || 'no errors');
}).catch(e => { console.error(e); process.exit(1); });
