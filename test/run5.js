const withPage = require('./shot.js');
const out = '/home/claude/kc/shots/';
withPage(async (mk, errors) => {
  const p = await mk(); await p.waitForTimeout(1200);
  await p.screenshot({ path: out + 'c-home.png' });
  await p.click('[data-go="setup"]'); await p.waitForTimeout(400); await p.screenshot({ path: out + 'c-setup.png' });
  await p.evaluate(() => document.querySelector('#s-setup .scroll').scrollTo(0, 99999)); await p.waitForTimeout(300); await p.screenshot({ path: out + 'c-setup2.png' });
  await p.click('#s-setup [data-back]'); await p.click('[data-go="how"]'); await p.waitForTimeout(400);
  await p.evaluate(() => document.querySelector('#s-how .scroll').scrollTo(0, 330)); await p.waitForTimeout(300); await p.screenshot({ path: out + 'c-how.png' });
  await p.click('#s-how [data-back]'); await p.click('[data-go="settings"]'); await p.waitForTimeout(400); await p.screenshot({ path: out + 'c-settings.png' });
  await p.click('#s-settings [data-back]'); await p.click('[data-go="friends"]'); await p.waitForTimeout(500); await p.screenshot({ path: out + 'c-name.png' });
  console.log(errors.filter(e => !/404/.test(e)).join('\n') || 'no errors');
}).catch(e => { console.error(e); process.exit(1); });
