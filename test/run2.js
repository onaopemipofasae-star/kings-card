const withPage = require('./shot.js');
const out = '/home/claude/kc/shots/'; require('fs').mkdirSync(out, { recursive: true });
const opp = +(process.argv[2] || 3), tag = process.argv[3] || 'a';
withPage(async (mk, errors) => {
  const p = await mk();
  await p.waitForTimeout(900);
  await p.screenshot({ path: out + tag + '-home.png' });
  await p.click('[data-go="setup"]'); await p.waitForTimeout(300);
  await p.click('#setup-opps [data-v="' + opp + '"]');
  await p.click('#setup-go');
  await p.waitForTimeout(7500 + opp * 600);
  await p.screenshot({ path: out + tag + '-table.png' });
  let shots = 0, seenBanner = 0, turns = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < 240000) {
    const st = await p.evaluate(() => {
      const t = KC.table, v = t && t.view; if (!v) return null;
      const banner = document.getElementById('t-banner').classList.contains('go') && getComputedStyle(document.getElementById('t-banner')).opacity > 0.9;
      const sheet = document.getElementById('scrim').classList.contains('on');
      return { over: v.phase === 'over', mine: t.interactive(), call: v.phase === 'call' && v.turn === t.me && !t.busy, banner, sheet, hand: v.hand.length,
        can: KC.Engine.playable(v, v.hand).map(c => c.id) };
    });
    if (!st) break;
    if (st.banner && seenBanner < 4) { seenBanner++; await p.screenshot({ path: out + tag + '-banner' + seenBanner + '.png' }); await p.waitForTimeout(900); }
    if (st.over && st.sheet) { await p.waitForTimeout(1200); await p.screenshot({ path: out + tag + '-result.png' }); break; }
    if (st.call && st.sheet) { if (shots < 1) { shots++; await p.waitForTimeout(350); await p.screenshot({ path: out + tag + '-shape.png' }); } await p.click('#sheet [data-shape="circle"]'); await p.waitForTimeout(300); continue; }
    if (st.mine) {
      turns++;
      if (turns === 2) await p.screenshot({ path: out + tag + '-myturn.png' });
      if (st.hand >= 9) await p.screenshot({ path: out + tag + '-bighand.png' });
      if (st.can.length) {
        await p.evaluate(id => { const el = KC.table.cards[id]; el.click(); }, st.can[0]);
      } else await p.click('#t-market');
      await p.waitForTimeout(250);
    } else await p.waitForTimeout(200);
  }
  console.log('turns', turns, 'secs', ((Date.now() - t0) / 1000).toFixed(0));
  console.log(errors.filter(e => !/404/.test(e)).join('\n') || 'no errors');
}).catch(e => { console.error(e); process.exit(1); });
