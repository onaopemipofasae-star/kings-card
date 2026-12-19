const withPage = require('./shot.js');
withPage(async (mk, errors) => {
  const p = await mk();
  await p.evaluate(() => localStorage.setItem('kingscard.v1', JSON.stringify({ name: 'Samuel', rules: { finishOnAction: false } })));
  await p.reload(); await p.waitForTimeout(500);
  await p.click('[data-go="setup"]'); await p.waitForTimeout(300);
  console.log('old saved rule shows as:', await p.$eval('[data-seg="finish"] .on', e => e.textContent));
  await p.click('[data-seg="finish"] [data-v="noturn"]'); await p.waitForTimeout(200);
  await p.$eval('[data-seg="finish"]', e => e.scrollIntoView({ block: 'center' })); await p.waitForTimeout(200);
  await p.screenshot({ path: '/home/claude/kc/shots/rules-finish.png' });
  console.log('saved:', await p.evaluate(() => JSON.parse(localStorage.getItem('kingscard.v1')).rules.finish), '| bites row hidden:', await p.$eval('[data-k="finishPenalty"]', e => e.closest('.rule').classList.contains('hide')));
  console.log(errors.filter(e => !/404/.test(e)).join('\n') || 'no errors');
});
