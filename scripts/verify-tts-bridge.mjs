/*
 * verify:tts-bridge - proves the studio can actually synthesise a voiceover.
 *
 * WHY THIS EXISTS. Measured 2026-10-17/18: every in-container Kokoro synthesis
 * failed with `spawn python3 ENOENT` because the studio's Linux image has no
 * Python at all. The health panel stayed green because it only checked that the
 * MODEL FILE was present (kokoroReady()), never that the interpreter existed or
 * that a synthesis could complete - the exact "green result that is quietly
 * worse than intended" failure the AGENTS.md rules warn about. The lane is now
 * the host bridge (src/lib/tts.js synthViaBridge -> scripts/host-tts-service.cjs
 * on 8187), and this script exercises the REAL function the app calls, not a
 * copy: it discovers the token exactly as production does, POSTs to the bridge,
 * and asserts a RIFF/WAV came back.
 *
 * It is deliberately a LIVE check. If the bridge is not running this FAILS with
 * the reason and the fix, because a voiceover that silently produces nothing is
 * the bug this exists to catch.
 *
 * Run: npm run verify:tts-bridge
 * (requires the host TTS service: scripts/host-tts-service.cjs on 8187)
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { synthViaBridge, TTS_BRIDGE_URL, TTS_BRIDGE_TOKEN, ttsProvider } from '../src/lib/tts.js';

console.log(`provider=${ttsProvider()} bridge=${TTS_BRIDGE_URL}`);

// 1. The bridge URL must be a real absolute URL with an explicit port. An unset
//    URL would make fetch() throw a TypeError that reads like a network fault
//    rather than "the config is missing".
assert.ok(/^https?:\/\//.test(TTS_BRIDGE_URL), `TTS_BRIDGE_URL is not an absolute URL: ${JSON.stringify(TTS_BRIDGE_URL)}`);
assert.ok(/:\d+$/.test(TTS_BRIDGE_URL), `TTS_BRIDGE_URL must carry an explicit port: ${TTS_BRIDGE_URL}`);

// Token discovery, mirroring tts.js exactly (env, then the two documented files),
// so a mismatch is reported HERE rather than as an opaque 401 from the service.
function bridgeToken() {
  if (process.env.TTS_BRIDGE_TOKEN) return process.env.TTS_BRIDGE_TOKEN;
  for (const candidate of [
    process.env.TTS_BRIDGE_TOKEN_FILE,
    '/app/.local/tts-bridge-token.txt',
    path.join(os.homedir(), '.aigen', 'tts-bridge-token.txt'),
  ].filter(Boolean)) {
    try {
      const value = readFileSync(candidate, 'utf8').trim();
      if (value) return value;
    } catch {
      /* try the next location */
    }
  }
  return '';
}

const token = TTS_BRIDGE_TOKEN || bridgeToken();

// 2. Health first, so a refused connection is reported as "the service is down"
//    rather than as a failed synthesis.
let healthOk = false;
try {
  assert.ok(token, 'no TTS bridge token available - set TTS_BRIDGE_TOKEN or write ~/.aigen/tts-bridge-token.txt');
  const res = await fetch(`${TTS_BRIDGE_URL}/health`, { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(res.status, 200, `bridge /health returned HTTP ${res.status} (401 means the token does not match the running service)`);
  const health = await res.json();
  assert.equal(health.ok, true, 'bridge /health did not report ok:true');
  assert.equal(health.pythonExists, true, `the bridge cannot find its Python interpreter: ${health.python}`);
  assert.equal(health.script, true, 'the bridge cannot find scripts/kokoro_synth.py');
  assert.equal(health.model, true, 'the bridge cannot find voices/kokoro-v1.0.onnx');
  assert.equal(health.voices, true, 'the bridge cannot find voices/voices-v1.0.bin');
  console.log(`health OK: python=${health.pythonExists} script=${health.script} model=${health.model} voices=${health.voices}`);
  healthOk = true;
} catch (error) {
  fail(
    `TTS bridge is not answering at ${TTS_BRIDGE_URL}/health: ${error.message}\n` +
      '  Fix: start it with the token set, e.g.\n' +
      '    $env:TTS_BRIDGE_TOKEN = (Get-Content ~/.aigen/tts-bridge-token.txt -Raw).Trim(); node scripts/host-tts-service.cjs\n' +
      '  (It is registered to autostart via scripts/start-tunnel-services.ps1.)'
  );
}
assert.ok(healthOk, 'health check did not complete');

// 3. The real thing: synthesise through the production function and check the
//    bytes. synthViaBridge already rejects a non-RIFF body; the size assertion
//    here stops a 1-byte "WAV" passing.
const text = 'PCTG voiceover bridge verification. One, two, three.';
const started = Date.now();
let wav;
try {
  wav = await synthViaBridge(text, 'bm_daniel');
} catch (error) {
  fail(`synthViaBridge failed: ${error.message}`);
}
assert.ok(wav && wav.length > 1000, `synthesis returned ${wav ? wav.length : 0} bytes - too small to be real audio`);
assert.equal(wav.subarray(0, 4).toString('ascii'), 'RIFF', 'synthesis did not return a RIFF/WAV');
assert.equal(wav.subarray(8, 12).toString('ascii'), 'WAVE', 'RIFF container is not a WAVE');

console.log(`PASS voiceover synthesised through src/lib/tts.js: ${wav.length} bytes RIFF/WAVE in ${((Date.now() - started) / 1000).toFixed(1)}s (bridge ${TTS_BRIDGE_URL}).`);

function fail(message) {
  console.error(`\nFAIL ${message}\n`);
  process.exit(1);
}
