// Writes update.json: the file every installed copy of King's Card reads to learn about a new version.
// Run by the GitHub build after KingsCard.apk and www.zip exist.
const fs = require('fs'), crypto = require('crypto');
const sha = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const n = +(process.env.GITHUB_RUN_NUMBER || 1);
const manifest = {
  versionCode: n,
  versionName: '1.0.' + n,
  web: n,                                            // version of the game files in www.zip
  nativeApi: +fs.readFileSync('android/native-api.txt', 'utf8').trim(), // phones below this need the APK
  apk: 'KingsCard.apk', apkSha256: sha('KingsCard.apk'), apkSize: fs.statSync('KingsCard.apk').size,
  webZip: 'www.zip', webSha256: sha('www.zip'), webSize: fs.statSync('www.zip').size
};
fs.writeFileSync('update.json', JSON.stringify(manifest, null, 2) + '\n');
console.log(manifest);
