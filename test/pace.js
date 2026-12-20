// Measures how long the computer takes per move at each pace (two computer players, you only watch them).
const withPage = require('./shot.js');
withPage(async (mk, errors) => {
  for (const pace of ['fast', 'normal', 'slow']) {
    const p = await mk();
    await p.evaluate(pc => localStorage.setItem('kingscard.v1', JSON.stringify({ name: 'Samuel', opponents: 3, rules: { pace: pc } })), pace);
    await p.reload(); await p.waitForTimeout(400);
    await p.click('[data-go="setup"]'); await p.click('#setup-go');
    await p.waitForFunction(() => KC.table && KC.table.view && KC.table.view.phase === 'play' && !KC.table.busy, null, { timeout: 30000 });
    // let the computer players take turns while we keep going to market on ours; time each computer move
    const t0 = Date.now(); let moves = 0, last = -1;
    while (Date.now() - t0 < 26000) {
      const s = await p.evaluate(() => { const t = KC.table, h = KC.debug.host().state; return { mine: t.interactive(), call: t.view.phase === 'call' && t.view.turn === t.me && !t.busy, plays: h.pile.length + h.players.reduce((a, q) => a + q.hand.length, 0) * 0 + h.round * 0, turn: h.turn, over: h.phase === 'over', n: (window.__n = (window.__n || 0)) }; });
      if (s.over) break;
      if (s.call) await p.click('#sheet [data-shape="circle"]').catch(() => {});
      else if (s.mine) await p.click('#t-market').catch(() => {});
      if (s.turn !== last) { if (last > 0) moves++; last = s.turn; }
      await p.waitForTimeout(60);
    }
    const secs = (Date.now() - t0) / 1000;
    console.log(pace.padEnd(7), 'computer turns seen:', moves, '=> about', (secs / Math.max(1, moves)).toFixed(1), 's per turn');
    await p.close();
  }
  console.log(errors.filter(e => !/404/.test(e)).join('\n') || 'no errors');
}).catch(e => { console.error(e); process.exit(1); });
