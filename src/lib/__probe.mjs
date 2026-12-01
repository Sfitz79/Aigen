import fs from 'node:fs';
import path from 'node:path';

const root = 'C:\\Users\\simon\\OneDrive\\PCTECHGUY\\aigen';
const targets = [
  'src\\app\\api\\genie\\chat\\route.js',
  'src\\app\\api\\studio\\publish\\route.js',
  'src\\lib\\publisher.js',
  'src\\lib\\genieTools.js',
  'src\\lib\\studioPublish.js',
];
const pats = [
  'Posted to', 'posted to', 'Published to', 'published to',
  'Facebook & Instagram', 'Facebook and Instagram', 'instagram', 'facebook-page',
  'posts created', 'posts scheduled', 'scheduledPost', 'platformResults',
  'results.map', 'r.ok', 'postedOn', 'scheduledFor', 'platforms',
];

for (const t of targets) {
  const fp = path.join(root, t);
  if (!fs.existsSync(fp)) { console.log(`### ${t} — MISSING`); continue; }
  const lines = fs.readFileSync(fp, 'utf8').split('\n');
  const hits = [];
  lines.forEach((line, i) => {
    if (pats.some((p) => line.includes(p))) hits.push(`  L${i + 1}: ${line.trim()}`);
  });
  console.log(`\n### ${t} — ${hits.length} hits`);
  console.log(hits.slice(0, 30).join('\n'));
}
