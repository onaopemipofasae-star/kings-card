// Renders the launcher icon PNGs for old Android versions from the same artwork as the vector icon.
const { chromium } = require('playwright-core');
const fs = require('fs'), path = require('path');
const art = `
  <g transform="rotate(12 54 56)"><rect x="41" y="32" width="30" height="42" rx="4.5" fill="#7D1424" stroke="#E9B44C" stroke-width="1.5"/></g>
  <g transform="rotate(-9 52 52)">
    <rect x="37" y="31" width="30" height="42" rx="4.5" fill="#F7EEDA"/>
    <path fill="#7D1424" d="M43,55.06L42.46,48.22L47.68,52.18L52,45.34L56.32,52.18L61.54,48.22L61,55.06Z"/>
    <rect fill="#7D1424" x="43" y="56.14" width="18" height="2.16"/>
    <circle fill="#7D1424" cx="52" cy="44.26" r="1.17"/><circle fill="#7D1424" cx="42.1" cy="47.32" r="1"/><circle fill="#7D1424" cx="61.9" cy="47.32" r="1"/>
  </g>`;
// legacy icons show the middle 72 of the 108 canvas
const svg = (round) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="18 18 72 72" width="100%" height="100%">
  <defs><clipPath id="c">${round ? '<circle cx="54" cy="54" r="34"/>' : '<rect x="21" y="21" width="66" height="66" rx="15"/>'}</clipPath></defs>
  <g clip-path="url(#c)"><rect x="18" y="18" width="72" height="72" fill="#141C5C"/><circle cx="54" cy="54" r="30" fill="#1B2577"/>${art}</g></svg>`;
(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', args: ['--no-sandbox'] });
  const sizes = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
  for (const [d, px] of Object.entries(sizes)) {
    for (const round of [false, true]) {
      const p = await b.newPage({ viewport: { width: px, height: px } });
      await p.setContent(`<body style="margin:0;background:transparent">${svg(round)}</body>`);
      const dir = path.join(__dirname, '../android/app/src/main/res/mipmap-' + d); fs.mkdirSync(dir, { recursive: true });
      await p.screenshot({ path: path.join(dir, round ? 'ic_launcher_round.png' : 'ic_launcher.png'), omitBackground: true });
      await p.close();
    }
  }
  const p = await b.newPage({ viewport: { width: 384, height: 384 } });
  await p.setContent(`<body style="margin:0;background:#222">${svg(false)}</body>`);
  await p.screenshot({ path: path.join(__dirname, '../shots/icon.png') });
  await b.close();
})();
