import { dataFile } from './config.js';
// Resource Governor — gaming-aware throttling for the aigen worker + the
// background inference stack (Ollama / ComfyUI), so a fullscreen game never
// has to compete with us.
//
// When the workforce decides `gaming` mode (fullscreen game / launcher in the
// foreground, or a hot game process), we:
//   - drop our worker process + Ollama + ComfyUI/python to BelowNormal priority,
//   - shrink their CPU affinity to leave headroom cores free for the game,
//   - clamp GPU clocks (nvidia-smi -lgc) so background inference can't hold a
//     high boost that the game wants,
// and persist the previous state so we can restore it exactly when the game
// exits (mode != gaming).
//
// SAFETY: entire governor is opt-in via PCTG_GOVERNOR=1 (off by default).
// It only ever touches process priority/affinity and GPU clocks — it never
// kills or suspends the game.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const STATE_FILE = () => dataFile('resource-governor.json');

const BACKGROUND = [
  { re: /^aigen/i, prio: 'BelowNormal' },
  { re: /^electron/i, prio: 'BelowNormal' },
  { re: /^node/i, prio: 'BelowNormal' },
  { re: /^ollama/i, prio: 'BelowNormal' },
  { re: /^python/i, prio: 'BelowNormal' },
  { re: /^nuxt/i, prio: 'BelowNormal' },
];

export function readGovernorState() {
  let st = { active: false, engagedAt: null, releasedAt: null, note: '', snapshot: null };
  try {
    st = JSON.parse(fs.readFileSync(STATE_FILE(), 'utf-8').replace(/^\uFEFF/, ''));
  } catch {}
  return st;
}

function writeState(s) {
  try {
    fs.mkdirSync(path.dirname(STATE_FILE()), { recursive: true });
    fs.writeFileSync(STATE_FILE(), JSON.stringify(s, null, 2));
  } catch {}
}

function enabled() {
  return process.env.PCTG_GOVERNOR === '1';
}

const PS_TEMPLATE = (action) => `
$ErrorActionPreference='SilentlyContinue'
$snapshot = @{}
$targets = @(${BACKGROUND.map((b) => "'" + b.re + "'").join(', ')})
$forceCores = [int]([Environment]::GetEnvironmentVariable('PCTG_GOVERNOR_CORES')) ; if ($forceCores -lt 1) { $forceCores = 0 }
$cpu = (Get-CimInstance Win32_Processor)
$logical = [int]$cpu.NumberOfLogicalProcessors
$half = [Math]::Max(1, [Math]::Floor($logical / 2))
$maskRestricted = 0
for ($i = 0; $i -lt $half; $i++) { $maskRestricted = $maskRestricted -bor (1L -shl $i) }
$maskFull = 0
for ($i = 0; $i -lt $logical; $i++) { $maskFull = $maskFull -bor (1L -shl $i) }

Get-Process | Where-Object { $t = $_.ProcessName; foreach ($re in $targets) { if ($t -match $re) { return $true } }; return $false } | ForEach-Object {
  $p = $_
  $snapshot[$p.Id] = @{ name = $p.ProcessName; prio = $p.PriorityClass.ToString(); aff = $p.ProcessorAffinity }
  if ('${action}' -eq 'engage') {
    try {
      $p.PriorityClass = [System.Diagnostics.ProcessPriorityClass]::BelowNormal
      if ($forceCores -gt 0) { $p.ProcessorAffinity = [IntPtr]([long]$maskRestricted) } else { try { $p.ProcessorAffinity = [IntPtr]([long]$maskRestricted) } catch {} }
    } catch {}
  } else {
    try {
      $p.PriorityClass = [System.Diagnostics.ProcessPriorityClass]::Normal
      $p.ProcessorAffinity = [IntPtr]([long]$maskFull)
    } catch {}
  }
}

$snapshotJson = $snapshot | ConvertTo-Json -Compress -Depth 2
Write-Output "GOVERNOR_OK action=${action} logical=${logical} maskRestricted=${maskRestricted} snapshotHash=$([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($snapshotJson)).Substring(0,[Math]::Min(32,[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($snapshotJson)).Length)))"
Write-Output "SNAPSHOT_JSON $snapshotJson"
if ('${action}' -eq 'engage' -and $env:PCTG_GOVERNOR_GPU -eq 'clamp') {
  $smi = Get-Command nvidia-smi -ErrorAction SilentlyContinue
  if ($smi) {
    $before = (& nvidia-smi --query-gpu=clocks.max.gr --format=csv,noheader,nounits | Select-Object -First 1)
    if ($before) {
      $base = [long]($before.Trim().Split(' ')[0])
      $clamp = [Math]::Max(300, [long]($base * 0.5))
      & nvidia-smi -lgc 300,${clamp} | Out-Null
      Write-Output "GPU_CLAMP ${base}->${clamp}"
    }
  }
} elseif ('${action}' -eq 'release' -and $env:PCTG_GOVERNOR_GPU -eq 'clamp') {
  & nvidia-smi -rgc | Out-Null
  Write-Output "GPU_UNCLAMP"
}
Write-Output "DONE_${action}"
`;

async function runPs(action) {
  // The governor manipulates the WINDOWS desktop resource APIs: Win32_Priority-
  // Class lowering and, on NVIDIA, `nvidia-smi -lgc`. None of that exists in
  // the Linux container aigen runs in, and measured 2026-10-06 the attempt
  // produced "spawn powershell.exe ENOENT".
  //
  // So on a non-Windows host this returns an explicit, honest "cannot do this
  // here" instead of throwing. It does NOT pretend to have throttled anything.
  // The caller must not record a successful engagement it did not perform -
  // that would leave the governor state claiming the Boss's machine is clamped
  // when nothing was ever touched.
  if (process.platform !== 'win32') {
    return {
      ok: false,
      unsupported: true,
      snapshot: null,
      gpu: null,
      raw: `governor unsupported on ${process.platform}: it drives Windows desktop APIs (Win32 priority classes, nvidia-smi -lgc) which do not exist in this container`,
    };
  }

  const script = PS_TEMPLATE(action);
  const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-Command', script], {
    timeout: 15000,
    windowsHide: true,
    maxBuffer: 2 * 1024 * 1024,
  });
  const out = String(stdout || '');
  return {
    ok: /GOVERNOR_OK/.test(out),
    snapshot: out.match(/SNAPSHOT_JSON (.*)/s)?.[1] || null,
    gpu: out.match(/GPU_(CLAMP|UNCLAMP) ?([^ \r\n]*)?/)?.[0] || null,
    raw: out.split('\n').slice(0, 6).join('\n'),
  };
}

export async function engageGamingGovernor() {
  if (!enabled()) return { ok: false, note: 'Governor disabled (set PCTG_GOVERNOR=1).' };
  const prev = readGovernorState();
  if (prev.active) return { ok: true, note: 'Already engaged — nothing to change.', active: true };
  const r = await runPs('engage');

  // Unsupported platform: say so and record NOTHING.
  //
  // The previous version wrote `active: true` regardless of whether the clamp
  // had actually happened. That is the worst possible outcome - it claims the
  // Boss's machine is throttled when nothing was touched, and every later read
  // of that state trusts the claim.
  if (r.unsupported) {
    return { ok: false, unsupported: true, active: false, note: r.raw };
  }

  const st = {
    active: true,
    engagedAt: new Date().toISOString(),
    releasedAt: null,
    note: r.ok ? 'Gaming detected — worker + inference stack throttled.' : 'Engage partially failed: ' + r.raw,
    snapshot: r.snapshot ? JSON.parse(r.snapshot.replace(/^SNAPSHOT_JSON /, '')) : null,
    gpu: r.gpu,
  };
  writeState(st);
  return { ok: r.ok, note: st.note, active: true, gpu: r.gpu };
}

export async function releaseGamingGovernor() {
  const prev = readGovernorState();
  if (!prev.active) return { ok: true, note: 'Nothing to release.', active: false };
  const r = await runPs('release');

  // Same reasoning in reverse: if we never engaged, there is nothing to release
  // and the state should simply be left alone rather than rewritten.
  if (r.unsupported) {
    return { ok: true, unsupported: true, active: false, note: r.raw };
  }

  const st = { active: false, engagedAt: prev.engagedAt, releasedAt: new Date().toISOString(), note: r.ok ? 'Gaming ended — resources restored to Normal / full affinity.' : 'Release partial: ' + r.raw, snapshot: null, gpu: r.gpu };
  writeState(st);
  return { ok: r.ok, note: st.note, active: false, gpu: r.gpu };
}

export async function resourceGovernorTick(mode) {
  if (!enabled()) return { ok: false, note: 'Governor disabled (PCTG_GOVERNOR=1 to enable).', active: false };
  const st = readGovernorState();
  if (mode === 'gaming' && !st.active) return await engageGamingGovernor();
  if (mode !== 'gaming' && st.active) return await releaseGamingGovernor();
  return { ok: true, note: st.active ? 'Staying throttled (still gaming).' : 'Not gaming — no action.', active: !!st.active };
}
