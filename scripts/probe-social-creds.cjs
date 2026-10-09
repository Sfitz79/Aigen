const keys = Object.keys(process.env).filter((k) => /REDDIT|FACEBOOK|INSTAGRAM|TIKTOK|THREADS|WHATSAPP|X_|TOKEN|SECRET/i.test(k));
console.log('=== SOCIAL / CREDENTIAL ENV IN CONTAINER ===');
if (!keys.length) console.log('  (none set in the container environment)');
for (const k of keys.sort()) {
  const v = process.env[k] || '';
  // Never print a secret - only whether it is present and how long.
  console.log(`  ${k.padEnd(28)} ${v ? 'set (' + v.length + ' chars)' : 'EMPTY'}`);
}

const fs = require('node:fs');
console.log('\n=== TOKEN STORE FILES ===');
const dir = '/app/.local';
const files = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
const interesting = files.filter((f) => /token|social|auth|credential|blip/i.test(f));
if (!interesting.length) console.log('  (none)');
for (const f of interesting) {
  let size = 0;
  try { size = fs.statSync(dir + '/' + f).size; } catch {}
  console.log(`  ${f.padEnd(28)} ${size} bytes`);
}