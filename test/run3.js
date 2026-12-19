// Two "phones" (browser tabs): one hosts, one joins, a computer fills the third seat. Both play to the end.
const withPage = require('./shot.js');
const out = '/home/claude/kc/shots/'; require('fs').mkdirSync(out, { recursive: true });
async function setName(p, name, extra) { await p.evaluate(([n, e]) => { localStorage.setItem('kingscard.v1', JSON.stringify(Object.assign({ name: n, sound: true, haptics: true, opponents: 2, level: 'normal', rules: e || {} }))); }, [name, extra]); await p.reload(); await p.waitForTimeout(500); }
async function step(p) {
  const st = await p.evaluate(() => {
    const t = KC.table, v = t && t.view; if (!v) return { none: true };
    const sheet = document.getElementById('scrim').classList.contains('on');
    return { over: v.phase === 'over' && !t.busy, mine: t.interactive(), call: v.phase === 'call' && v.turn === t.me && !t.busy, sheet, hand: v.hand.length, can: KC.Engine.playable(v, v.hand).map(c => c.id), rules: v.rules, round: v.round, wins: v.players.map(p => p.wins), match: v.matchWinner };
  });
  if (st.none) return st;
  if (st.call && st.sheet) { await p.click('#sheet [data-shape="star"]'); return st; }
  if (st.mine) {
    if (st.can.length) {
      if (st.rules.callLast && st.hand === 2) await p.click('#t-last');
      await p.evaluate(id => KC.table.cards[id].click(), st.can[0]);
    } else await p.click('#t-market');
  }
  return st;
}
withPage(async (mk, errors) => {
  const h = await mk(), g = await mk();
  await setName(h, 'Samuel', { roundsToWin: 2, callLast: true, turnSeconds: 20 }); await setName(g, 'Adunni');
  await h.click('[data-go="friends"]'); await h.waitForTimeout(300);
  await h.screenshot({ path: out + 'm-friends.png' });
  await h.click('#fr-host'); await h.waitForTimeout(500);
  await g.click('[data-go="friends"]'); await g.waitForTimeout(1800);
  await g.screenshot({ path: out + 'm-guest-list.png' });
  await g.click('[data-join]'); await g.waitForTimeout(900);
  await h.click('#lobby-bot'); await h.waitForTimeout(400);
  await h.screenshot({ path: out + 'm-host-lobby.png' });
  await g.screenshot({ path: out + 'm-guest-lobby.png' });
  console.log('guest lobby seats:', await g.$$eval('#lobby-seats .seat-row b', e => e.map(x => x.textContent)));
  await h.click('#lobby-go');
  await h.waitForTimeout(9000);
  await h.screenshot({ path: out + 'm-host-table.png' }); await g.screenshot({ path: out + 'm-guest-table.png' });
  const t0 = Date.now(); let done = false, rounds = 0, shotTimer = false;
  while (Date.now() - t0 < 420000 && !done) {
    const a = await step(h), b = await step(g);
    if (!shotTimer && (a.mine || b.mine)) { shotTimer = true; await h.waitForTimeout(600); await g.screenshot({ path: out + 'm-guest-turn.png' }); }
    if (a.over && a.sheet && b.over && b.sheet) {
      rounds++;
      await h.waitForTimeout(800);
      await h.screenshot({ path: out + 'm-host-result' + rounds + '.png' }); await g.screenshot({ path: out + 'm-guest-result' + rounds + '.png' });
      console.log('round', a.round, 'wins', a.wins, 'match', a.match, '| guest sees', b.wins, b.match);
      if (a.match != null) { done = true; break; }
      await h.click('#res-next'); await h.waitForTimeout(1500);
    }
    await h.waitForTimeout(220);
  }
  // consistency: both screens agree with the host's real state
  const real = await h.evaluate(() => { const s = KC.debug.host().state; return { top: s.top.id, counts: s.players.map(p => p.hand.length), market: s.market.length }; });
  const gv = await g.evaluate(() => { const v = KC.table.view; return { top: v.top.id, counts: v.players.map(p => p.count), market: v.market, shown: Object.keys(KC.table.opp).map(k => KC.table.opp[k].length), hand: KC.table.hand.length }; });
  console.log('host state', JSON.stringify(real)); console.log('guest view', JSON.stringify(gv));
  // guest leaves: host should hand the seat to the computer
  await g.click('#res-leave'); await g.waitForTimeout(800);
  console.log('guest screen after leaving:', await g.evaluate(() => document.querySelector('.screen.on').id));
  console.log('host seats after guest left:', await h.evaluate(() => KC.debug.host().state.players.map(p => p.name + ':' + p.kind)));
  console.log('done', done, 'secs', ((Date.now() - t0) / 1000).toFixed(0));
  console.log(errors.filter(e => !/404/.test(e)).join('\n') || 'no errors');
}).catch(e => { console.error(e); process.exit(1); });
