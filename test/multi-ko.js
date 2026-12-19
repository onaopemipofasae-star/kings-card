// Host + guest + one computer in a knockout. Checks the guest's screen stays in step, including while knocked out and watching.
const withPage = require('./shot.js');
const out = '/home/claude/kc/shots/';
async function step(p) {
  const st = await p.evaluate(() => {
    const t = KC.table, v = t && t.view; if (!v) return { none: true };
    const me = v.players[t.me];
    return { over: v.phase === 'over' && !t.busy, mine: t.interactive(), call: v.phase === 'call' && v.turn === t.me && !t.busy, sheet: document.getElementById('scrim').classList.contains('on'),
      can: KC.Engine.playable(v, v.hand).map(c => c.id), match: v.matchWinner, out: me.out, stage: v.stage, status: document.getElementById('t-status').textContent, title: (document.querySelector('#sheet h3') || {}).textContent };
  });
  if (st.none) return st;
  if (st.call && st.sheet) { await p.click('#sheet [data-shape="star"]'); return st; }
  if (st.mine) { if (st.can.length) await p.evaluate(id => KC.table.cards[id].click(), st.can[0]); else await p.click('#t-market'); }
  return st;
}
withPage(async (mk, errors) => {
  const h = await mk(), g = await mk();
  // the two tabs share storage, so each one loads its own settings before the next is written
  await h.evaluate(() => localStorage.setItem('kingscard.v1', JSON.stringify({ name: 'Samuel', rules: { knockout: 'count', knockN: 1, handSize: 3 } })));
  await h.reload(); await h.waitForTimeout(500);
  await g.evaluate(() => localStorage.setItem('kingscard.v1', JSON.stringify({ name: 'Adunni' })));
  await g.reload(); await g.waitForTimeout(500);
  await h.click('[data-go="friends"]'); await h.click('#fr-host'); await h.waitForTimeout(400);
  await g.click('[data-go="friends"]'); await g.waitForTimeout(1600); await g.click('#fr-list [data-join]'); await g.waitForTimeout(700);
  await h.click('#lobby-bot'); await h.waitForTimeout(300);
  await g.evaluate(() => document.querySelector('#s-lobby .scroll').scrollTo(0, 99999)); await g.waitForTimeout(200);
  await g.screenshot({ path: out + 'mk-guest-lobby-rules.png' });
  await h.click('#lobby-go');
  await h.waitForTimeout(6000); console.log('started | host:', (await step(h)).status, '| guest:', (await step(g)).status);
  const t0 = Date.now(); let last = '', shots = 0;
  while (Date.now() - t0 < 330000) {
    const a = await step(h), b = await step(g);
    const line = (a.stage || '') + ' | host: ' + (a.over ? 'OVER ' + a.title : a.status) + ' | guest: ' + (b.over ? 'OVER ' + b.title : b.status);
    if ((a.over && a.sheet) && line !== last) { last = line; console.log(line); await h.waitForTimeout(500); shots++; await h.screenshot({ path: out + 'mk-host-' + shots + '.png' }); await g.screenshot({ path: out + 'mk-guest-' + shots + '.png' }); }
    if ((a.out || b.out) && !a.over && shots < 9 && !last.includes('WATCH')) { last += 'WATCH'; await g.screenshot({ path: out + 'mk-guest-watch.png' }); await h.screenshot({ path: out + 'mk-host-watch.png' }); console.log('watching | host: ' + a.status + ' | guest: ' + b.status); }
    if (a.match != null && a.over && b.over) { console.log('champion seat', a.match, '| guest agrees:', b.match === a.match); break; }
    await h.waitForTimeout(200);
  }
  const real = await h.evaluate(() => { const s = KC.debug.host().state; return s.players.map(p => p.name + (p.out ? ':out' : ':in')); });
  const gv = await g.evaluate(() => KC.table.view.players.map(p => p.name + (p.out ? ':out' : ':in')));
  console.log('host state ', real.join(' ')); console.log('guest view ', gv.join(' '));
  console.log(errors.filter(e => !/404/.test(e)).join('\n') || 'no errors');
}).catch(e => { console.error(e); process.exit(1); });
