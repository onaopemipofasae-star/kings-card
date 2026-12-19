// Guest leaves mid-game; host carries on with the computer in that seat. Also checks which files 404.
const withPage = require('./shot.js');
const out = '/home/claude/kc/shots/';
withPage(async (mk, errors) => {
  const h = await mk(), g = await mk();
  h.on('response', r => { if (r.status() === 404) console.log('404', r.url()); });
  for (const [p, n] of [[h, 'Samuel'], [g, 'Adunni']]) { await p.evaluate(n => localStorage.setItem('kingscard.v1', JSON.stringify({ name: n })), n); await p.reload(); await p.waitForTimeout(400); }
  await h.click('[data-go="friends"]'); await h.click('#fr-host'); await h.waitForTimeout(400);
  await g.click('[data-go="friends"]'); await g.waitForTimeout(1500); await g.click('[data-join]'); await g.waitForTimeout(700);
  await h.click('#lobby-go'); await h.waitForTimeout(7000);
  await g.click('#t-menu'); await g.waitForTimeout(400); await g.screenshot({ path: out + 'm-menu.png' });
  await g.click('#tm-leave'); await g.waitForTimeout(900);
  console.log('guest now on:', await g.evaluate(() => document.querySelector('.screen.on').id));
  await h.waitForTimeout(600); await h.screenshot({ path: out + 'm-host-after-leave.png' });
  console.log('host seats:', await h.evaluate(() => KC.debug.host().state.players.map(p => p.name + ':' + p.kind)));
  // host leaves => table closes; a second guest trying to join gets nothing
  await h.click('#t-menu'); await h.waitForTimeout(300); await h.click('#tm-leave'); await h.waitForTimeout(600);
  console.log('host now on:', await h.evaluate(() => document.querySelector('.screen.on').id));
  // host closing the lobby kicks a waiting guest back
  await h.click('[data-go="friends"]'); await h.click('#fr-host'); await h.waitForTimeout(400);
  await g.click('[data-go="friends"]'); await g.waitForTimeout(1800); await g.click('#fr-list [data-join]'); await g.waitForTimeout(700);
  console.log('guest in lobby:', await g.evaluate(() => document.querySelector('.screen.on').id));
  await h.click('#lobby-back'); await g.waitForTimeout(900);
  console.log('guest after host closed:', await g.evaluate(() => document.querySelector('.screen.on').id), '| toast:', await g.textContent('#toast'));
  console.log(errors.filter(e => !/404/.test(e)).join('\n') || 'no errors');
}).catch(e => { console.error(e); process.exit(1); });
