const withPage = require('./shot.js');
const out = '/home/claude/kc/shots/'; require('fs').mkdirSync(out, { recursive: true });
withPage(async (mk, errors) => {
  const p = await mk();
  await p.waitForTimeout(900);
  await p.screenshot({ path: out + '01-home.png' });
  await p.click('[data-go="setup"]'); await p.waitForTimeout(400);
  await p.screenshot({ path: out + '02-setup.png' });
  await p.click('#setup-opps [data-v="3"]');
  await p.click('#setup-go');
  await p.waitForTimeout(1500); await p.screenshot({ path: out + '03-shuffle.png' });
  await p.waitForTimeout(1500); await p.screenshot({ path: out + '04-dealing.png' });
  await p.waitForTimeout(3500); await p.screenshot({ path: out + '05-table.png' });
  console.log('status:', await p.textContent('#t-status'));
  console.log(errors.join('\n') || 'no errors');
}).catch(e => { console.error(e); process.exit(1); });
