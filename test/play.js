// Auto-plays a solo game in a headless phone. usage: node test/play.js <opponents> <tag> <WxH> '<rules json>' [maxSeconds]
const withPage = require('./shot.js');
const out = '/home/claude/kc/shots/'; require('fs').mkdirSync(out, { recursive: true });
const opp = +(process.argv[2] || 3), tag = process.argv[3] || 'p';
const [vw, vh] = (process.argv[4] || '360x800').split('x').map(Number);
const rules = JSON.parse(process.argv[5] || '{}'), maxS = +(process.argv[6] || 240);
withPage(async (mk, errors) => {
  const p = await mk();
  await p.evaluate(([r, o]) => localStorage.setItem('kingscard.v1', JSON.stringify({ name: 'Samuel', opponents: o, level: 'normal', rules: r })), [rules, opp]);
  await p.reload(); await p.waitForTimeout(900);
  await p.screenshot({ path: out + tag + '-home.png' });
  await p.click('[data-go="setup"]'); await p.waitForTimeout(300);
  await p.click('#setup-go');
  await p.waitForTimeout(7000 + opp * 600);
  await p.screenshot({ path: out + tag + '-table.png' });
  let seen = {}, turns = 0, results = 0;
  const t0 = Date.now();
  const snap = async (k) => { if (!seen[k]) { seen[k] = 1; await p.screenshot({ path: out + tag + '-' + k + '.png' }); } };
  while (Date.now() - t0 < maxS * 1000) {
    const st = await p.evaluate(() => {
      const t = KC.table, v = t && t.view; if (!v) return null;
      const b = document.getElementById('t-banner');
      const me = v.players[t.me];
      return { over: v.phase === 'over' && !t.busy, mine: t.interactive(), call: v.phase === 'call' && v.turn === t.me && !t.busy,
        banner: b.classList.contains('go') && getComputedStyle(b).opacity > 0.9 ? b.textContent : '', sheet: document.getElementById('scrim').classList.contains('on'),
        hand: v.hand.length, can: KC.Engine.playable(v, v.hand).map(c => c.id), match: v.matchWinner, out: me.out, done: me.done, stage: v.stage, speed: KC.speed,
        pending: !!v.pending, alive: KC.Engine.aliveCount(v.players) };
    });
    if (!st) break;
    if (st.banner) { const k = 'banner-' + st.banner.replace(/[^a-z]/gi, '').slice(-14); await snap(k); }
    if ((st.out || st.done) && !st.over) await snap('watching');
    if (st.over && st.sheet) {
      results++;
      await p.waitForTimeout(700); await p.screenshot({ path: out + tag + '-result' + results + '.png' });
      console.log('result', results, 'stage', st.stage, 'alive', st.alive, 'champion', st.match, 'meOut', st.out, 'title:', await p.textContent('#sheet h3'));
      if (st.match != null || rules.knockout === undefined || rules.knockout === 'off') break;
      // knockout: wait for the next stage to deal itself
      await p.waitForFunction(() => KC.table.view.phase !== 'over' || KC.table.busy, null, { timeout: 30000 });
      continue;
    }
    if (st.call && st.sheet) { await snap('shape'); await p.click('#sheet [data-shape="circle"]'); await p.waitForTimeout(300); continue; }
    if (st.mine) {
      turns++;
      if (turns === 2) await snap('myturn');
      if (st.hand >= 9) await snap('bighand');
      if (st.pending) await snap('pending');
      if (st.can.length) await p.evaluate(id => KC.table.cards[id].click(), st.can[0]); else await p.click('#t-market');
      await p.waitForTimeout(250);
    } else await p.waitForTimeout(180);
  }
  console.log('turns', turns, 'secs', ((Date.now() - t0) / 1000).toFixed(0), 'shots', Object.keys(seen).join(','));
  console.log(errors.filter(e => !/404/.test(e)).join('\n') || 'no errors');
}, { viewport: { width: vw, height: vh } }).catch(e => { console.error(e); process.exit(1); });
