import fs from 'node:fs';
import path from 'node:path';
import PROBE_QUERIES from './citationQueries.cjs';
import { dataFile } from './config.js';

// This file contains a bridge token, never the user's ChatGPT OAuth credentials.
function connection() {
  if (process.env.VERCEL) return null;
  for (const file of [path.join(process.cwd(), '.host-bridge', 'codex.json'), dataFile('host-bridge/codex.json')]) {
    try {
      const c = JSON.parse(fs.readFileSync(file, 'utf8'));
      const url = new URL(c.url);
      if (url.protocol !== 'http:' || !['host.docker.internal', '127.0.0.1', 'localhost'].includes(url.hostname) || url.port !== '11436' || url.username || url.password) continue;
      if (typeof c.token !== 'string' || !/^[a-f0-9]{64}$/.test(c.token)) continue;
      return c;
    } catch {}
  }
  return null;
}

export function codexCitationAvailable() { return !!connection(); }

export async function probeCodexCitation(query) {
  const c = connection();
  if (!c) throw new Error('Local Codex citation connection is not configured.');
  const queryIndex = PROBE_QUERIES.indexOf(query);
  if (queryIndex < 0) throw new Error('Unknown citation query.');
  // The Windows host uses loopback; a Docker app uses the host gateway.
  const base = fs.existsSync('/.dockerenv') ? c.url : 'http://127.0.0.1:11436';
  const res = await fetch(`${base}/probe`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${c.token}` },
    body: JSON.stringify({ queryIndex }), signal: AbortSignal.timeout(145000),
  });
  const result = await res.json();
  if (!res.ok) throw new Error(result.error || `Local Codex service HTTP ${res.status}`);
  if (!result.text?.trim() || !result.model || result.provider !== 'codex') throw new Error('Incomplete Codex citation response.');
  return result;
}
