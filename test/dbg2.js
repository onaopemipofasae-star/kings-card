const withPage = require('./shot.js');
withPage(async (mk, errors) => {
  const p = await mk();
  p.on('response', r => { if (r.status() === 404) console.log('404', r.url()); });
  await p.reload(); await p.waitForTimeout(500);
  await p.click('[data-go="setup"]'); await p.waitForTimeout(300);
  await p.click('#setup-go'); await p.waitForTimeout(6500);
  console.log(await p.evaluate(() => { const t = KC.table, h = KC.debug.host().state; return JSON.stringify({ me: t.me, hand: t.hand.length, viewHand: t.view.hand.length, baseY: t.baseY, H: t.H, cw: t.cw, opp: Object.keys(t.opp).map(k => k + ':' + t.opp[k].length), counts: h.players.map(p => p.hand.length), mine: document.querySelectorAll('.card.mine').length, tr: [...document.querySelectorAll('.card.mine')].slice(0,2).map(e => e.style.transform + ' z' + e.style.zIndex) }); }));
  console.log(errors.join('\n'));
});
