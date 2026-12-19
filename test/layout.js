// The hand must stay at the bottom after a top-of-screen message and a screen resize or rotation
// (regression test: the layout once measured itself off the message bubble and jumped to the top).
const withPage = require('./shot.js');
const out = '/home/claude/kc/shots/'; require('fs').mkdirSync(out, { recursive: true });
withPage(async (mk, errors) => {
  const p = await mk();
  await p.evaluate(() => localStorage.setItem('kingscard.v1', JSON.stringify({ name: 'Dele', opponents: 2, rules: { knockout: 'count' } })));
  await p.reload(); await p.waitForTimeout(600);
  await p.click('[data-go="setup"]'); await p.click('#setup-go'); await p.waitForTimeout(6500);
  const read = () => p.evaluate(() => { const t = KC.table; const ys = t.hand.map(c => t.cards[c.id]._p.y); return { H: t.H, W: t.W, land: t.land, baseY: Math.round(t.baseY), handY: Math.round(Math.min.apply(null, ys)), meTop: document.getElementById('t-me').getBoundingClientRect().top | 0 }; });
  let bad = 0;
  const check = async (label) => { const g = await read(); const ok = g.handY > g.H * 0.55 && g.meTop > g.H * 0.4; if (!ok) bad++; console.log((ok ? 'ok  ' : 'BAD ') + label, JSON.stringify(g)); };
  await check('portrait, fresh');
  await p.evaluate(() => { KC.UI.toast('Market finished. The pile is shuffled back in.', true); window.dispatchEvent(new Event('resize')); });
  await p.waitForTimeout(500); await check('portrait, after a top message + resize');
  await p.evaluate(() => { document.documentElement.style.setProperty('--sat', '34px'); document.documentElement.style.setProperty('--sab', '0px'); window.dispatchEvent(new Event('resize')); });
  await p.waitForTimeout(500); await check('portrait, with a camera cut-out inset');
  await p.screenshot({ path: out + 'fix-portrait.png' });
  await p.setViewportSize({ width: 800, height: 360 });
  await p.evaluate(() => { document.documentElement.style.setProperty('--sat', '0px'); document.documentElement.style.setProperty('--sal', '34px'); KC.UI.toast('Sound on', true); window.dispatchEvent(new Event('resize')); });
  await p.waitForTimeout(700); await check('rotated on its side, top message showing');
  await p.screenshot({ path: out + 'fix-land.png' });
  await p.setViewportSize({ width: 360, height: 800 });
  await p.evaluate(() => { document.documentElement.style.setProperty('--sal', '0px'); window.dispatchEvent(new Event('resize')); });
  await p.waitForTimeout(700); await check('rotated back upright');
  console.log(bad ? 'LAYOUT FAILED' : 'LAYOUT OK');
  console.log(errors.filter(e => !/404/.test(e)).join('\n') || 'no errors');
  if (bad) process.exit(1);
}).catch(e => { console.error(e); process.exit(1); });
