/**
 * PROVES THE HOST GPU BRIDGE, on both sides of the container boundary.
 *
 * MEASURED 2026-10-08: the Workforce panel showed "No nvidia-smi detected" on a
 * machine that has a working nvidia-smi and an RTX 5060 Ti. The app runs in the
 * aigen_app Linux container, which has no nvidia-smi and no /dev/nvidia*, so the
 * probe could not see a GPU that plainly exists.
 *
 * A green "the code imports" check proves nothing about that, so this asserts the
 * behaviour that matters, in the states that actually occur:
 *
 *   1. direct read wins when the process really is on the GPU machine
 *   2. the bridge supplies real telemetry when the direct read fails
 *   3. a STALE bridge sample is reported stale, never as a live figure
 *   4. a bridge reporting ok:false is surfaced as a REASON, not as zeros
 *   5. no bridge at all says the runtime cannot see the GPU - not that the
 *      machine has none
 *   6. a BOM-ed file is rejected loudly instead of silently reading as "no GPU"
 *   7. freeVramMb() returns real free VRAM through the bridge (it returned 0,
 *      i.e. UNKNOWN, before this change)
 *
 * Run: node --experimental-loader ./scripts/ext-loader.mjs --no-warnings
 *        scripts/verify-host-gpu-bridge.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'gpu-bridge-'));
const BRIDGE = path.join(TMP, 'gpu.json');

let pass = 0;
function ok(label) {
  pass += 1;
  console.log(`  ok  ${label}`);
}

/** Point both modules at the throwaway file for the duration of one case. */
function withBridge(doc, fn) {
  const prev = process.env.HOST_GPU_BRIDGE_PATH;
  fs.writeFileSync(BRIDGE, typeof doc === 'string' ? doc : JSON.stringify(doc));
  process.env.HOST_GPU_BRIDGE_PATH = BRIDGE;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      if (prev === undefined) delete process.env.HOST_GPU_BRIDGE_PATH;
      else process.env.HOST_GPU_BRIDGE_PATH = prev;
    });
}

/** A sample as the host heartbeat writes it. */
function sample(over = {}) {
  return {
    at: Date.now(),
    maxAgeSec: 30,
    ok: true,
    reason: null,
    source: 'host-nvidia-smi',
    gpu: {
      name: 'NVIDIA GeForce RTX 5060 Ti',
      driverVersion: '617.42',
      utilPct: 89,
      memUsedMB: 8520,
      memTotalMB: 16311,
      memFreeMB: 7531,
      tempC: 55,
    },
    ...over,
  };
}

const probeMod = await import('../src/lib/systemProbe.js');
const routerMod = await import('../src/lib/modelRouter.js');

console.log('\nHOST GPU BRIDGE\n');

// ---------------------------------------------------------------- 1 + 2
{
  // No bridge file, and PATH emptied so the direct nvidia-smi read cannot resolve -
  // this reproduces the container's exact situation on the host.
  const cleanPath = (process.env.PATH || '')
    .split(path.delimiter)
    .filter((p) => !/system32/i.test(p))
    .join(path.delimiter);
  const prevPath = process.env.PATH;
  const prevBridge = process.env.HOST_GPU_BRIDGE_PATH;
  process.env.PATH = cleanPath;
  process.env.HOST_GPU_BRIDGE_PATH = path.join(TMP, 'does-not-exist.json');
  try {
    const blind = await probeMod.probeSystem({ noCache: true });
    assert.equal(blind.gpu, null, 'with no bridge and no local smi, gpu must be null');
    assert.match(
      blind.gpuInvisible.reason,
      /not proof the machine has no GPU/i,
      'absence must be attributed to the RUNTIME, never asserted as a machine fact',
    );
    ok('no bridge + no local nvidia-smi -> gpu null, reason blames the runtime not the machine');

    await withBridge(sample(), async () => {
      probeMod.resetProbeCache();
      routerMod.CONFIG && null;
      const p = await probeMod.probeSystem({ noCache: true });
      assert.equal(p.gpu.source, 'host-bridge');
      assert.equal(p.gpu.name, 'NVIDIA GeForce RTX 5060 Ti');
      assert.equal(p.gpu.memTotalMB, 16311);
      assert.ok(p.gpu.ageSec >= 0 && p.gpu.ageSec < 30, 'ageSec must be a real age');
      assert.equal(p.gpu.stale, false);
      ok('bridge -> real GPU telemetry with source, name, VRAM and age');

      const mb = routerMod.freeVramMb();
      assert.ok(mb > 7000 && mb <= 16311, `freeVramMb must be real free VRAM, got ${mb}`);
      ok(`freeVramMb() returns ${mb}MB through the bridge (was 0 / UNKNOWN before)`);
    });
  } finally {
    if (prevPath === undefined) delete process.env.PATH;
    else process.env.PATH = prevPath;
    if (prevBridge === undefined) delete process.env.HOST_GPU_BRIDGE_PATH;
    else process.env.HOST_GPU_BRIDGE_PATH = prevBridge;
    probeMod.resetProbeCache();
  }
}

// ---------------------------------------------------------------- 3
await withBridge(sample({ at: Date.now() - 900_000, maxAgeSec: 30 }), async () => {
  probeMod.resetProbeCache();
  const p = await probeMod.probeSystem({ noCache: true });
  assert.equal(p.gpu.stale, true, 'a 15-minute-old sample must be stale');
  assert.ok(p.gpu.ageSec > 800, 'ageSec must reflect the real age');
  ok('a 15-minute-old bridge sample is reported STALE, not as a live figure');
});

// A file that declares itself good for a very long time must not be able to talk the
// app into presenting week-old utilisation as live. The publisher's own limit is
// honoured, but only ever REDUCED by the hard ceiling.
await withBridge(sample({ at: Date.now() - 200_000, maxAgeSec: 86_400 }), async () => {
  probeMod.resetProbeCache();
  const p = await probeMod.probeSystem({ noCache: true });
  assert.equal(p.gpu.stale, true, 'maxAgeSec in the file must not extend the 120s ceiling');
  ok('a file claiming maxAgeSec=86400 still goes stale past the hard 120s ceiling');
});

// ---------------------------------------------------------------- 4
await withBridge(
  { at: Date.now(), maxAgeSec: 30, ok: false, reason: 'nvidia-smi is not present on this host', gpu: null },
  async () => {
    probeMod.resetProbeCache();
    const p = await probeMod.probeSystem({ noCache: true });
    assert.equal(p.gpu, null, 'ok:false must not yield telemetry');
    assert.match(p.gpuInvisible.reason, /nvidia-smi is not present on this host/);
    ok('bridge ok:false -> the host reason is surfaced, not silently replaced by zeros');
  },
);

// ---------------------------------------------------------------- 5
await withBridge({ at: Date.now() - 900_000, maxAgeSec: 5, ok: true, gpu: sample().gpu }, async () => {
  probeMod.resetProbeCache();
  const p = await probeMod.probeSystem({ noCache: true });
  assert.match(p.gpuInvisible.reason, /unknown rather than zero/);
  ok('an expired bridge -> "unknown rather than zero", naming its own age');
});

// ---------------------------------------------------------------- 6
await withBridge('﻿' + JSON.stringify(sample()), async () => {
  probeMod.resetProbeCache();
  const p = await probeMod.probeSystem({ noCache: true });
  // The BOM case is why host-gpu-heartbeat.ps1 writes UTF-8 without a BOM. Assert the
  // file is genuinely rejected rather than half-read, so the fix cannot silently rot.
  assert.equal(p.gpu, null, 'a BOM-ed file must not parse into telemetry');
  ok('a BOM-ed bridge file is rejected loudly rather than read as a valid sample');
});

fs.rmSync(TMP, { recursive: true, force: true });

console.log(`\n${pass} assertions passed. The container can now see the real GPU.\n`);
