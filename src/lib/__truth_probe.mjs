import fs from 'node:fs';
import path from 'node:path';
const root = process.cwd();

function scan(pattern, label) {
  console.log(`\n===== ${label} =====`);
  for (const dir of ['src/lib', 'src/app/api']) {
    const base = path.join(root, dir);
    if (!fs.existsSync(base)) continue;
    const walk = (d) => {
      for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
        const full = path.join(d, ent.name);
        if (ent.isDirectory()) { if (!['node_modules', '.next'].includes(ent.name)) walk(full); continue; }
        if (!/\.(js|mjs|jsx|ts|tsx)$/.test(ent.name)) continue;
        try {
          const txt = fs.readFileSync(full, 'utf8');
          const lines = txt.split('\n');
          for (let i = 0; i < lines.length; i++) {
            if (new RegExp(pattern, 'i').test(lines[i])) {
              console.log(`  ${path.relative(root, full).replace(/\\/g, '/')}:L${i + 1}: ${lines[i].trim()}`);
            }
          }
        } catch {}
      }
    };
    walk(base);
  }
}

scan('Posted to:|Posted:|published to:|Posted to \\$|Published to|posted to facebook|posted to instagram|posted to (?:both )?facebook|facebook and instagram|instagram and facebook', 'A) claim-strings that reach the Genie reply');

scan('\`\`\`\\n[^`]*facebook[^`]*instagram', 'B) block-quoted studio output containing both platforms in ONE text');

scan('scheduledAt: null|accounts: \\[\\]|accounts\\]: \\[\\]|connectedAccounts|mixpostAccounts|\\/api\\/v1\\/accounts|checkAccounts', 'C) mixpost accounts wiring');

scan("platforms: parsed\\.args\\?\\.['\"( ]?[\\'\"( ]?platforms[\\'\"( ]?[\\'\"( ]?\\]? \\|\\| [\\'\"\\[\\[]facebook[\\'\"\\[\\[]", 'D) default-platform fallback in chat (claims FB/IG even when args empty)');
