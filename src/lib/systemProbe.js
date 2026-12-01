import os from 'node:os';
import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/**
 * THE SYSTEM PROBE - CROSS-PLATFORM
 * =================================
 *
 * WHY THIS FILE EXISTS AT ALL
 * ---------------------------
 * The probe used to be a single PowerShell script that ran
 * `powershell.exe -Command <script>` and read Win32_CimInstance,
 * user32.dll foreground-window state and nvidia-smi. Measured 2026-10-06 inside
 * the aigen_app container (Linux) that produced:
 *
 *     probe.error = "spawn powershell.exe ENOENT"
 *
 * and, because the catch returned a plausible-looking zero, the workforce
 * governor silently decided the machine was idle no matter what the Boss was
 * actually doing. A probe that cannot fail loudly is worse than no probe.
 *
 * So the probe now branches on the real platform instead of assuming Windows.
 *
 * WHAT EACH PLATFORM CAN HONESTLY REPORT
 * --------------------------------------
 *   cpuPct      - Linux /proc/stat delta (real). Windows CIM LoadPercentage.
 *   ram         - os.totalmem/os.freemem, identical and better on both.
 *   uptime      - /proc/uptime or os.uptime(). Genuine everywhere.
 *   top         - ps, on both.
 *   gpu         - nvidia-smi where it exists, otherwise null.
 *   foreground  - WINDOWS ONLY, and it is the reason this was hard.
 *
 * WHY `foreground` CANNOT BE IMPLEMENTED HERE
 * -------------------------------------------
 * "Which window has focus" is a property of the desktop session. There is no
 * Linux equivalent that a container can read: the window manager lives on the
 * HOST, not inside this container, and no X/Wayland display is connected. No
 * amount of /proc parsing will recover it.
 *
 * That matters because `foreground` is the signal the governor uses to detect
 * that the Boss is actively gaming rather than merely leaving a game running.
 * Rather than fabricate a number - which would be a lie the governor then acts
 * on - this returns a sentinel:
 *
 *     foreground: null
 *     foregroundSupported: false
 *     foregroundReason: 'foreground window detection requires a host desktop
 *                        session; this process is in a Linux container with no
 *                        display server'
 *
 * Callers must treat a null foreground as "unknown", not as "idle". See
 * detectGaming() in workforce.js.
 *
 * @see src/lib/workforce.js  detectGaming()
 * @see src/lib/resourceGovernor.js
 */

/** True when a real desktop session is attached (i.e. not the container). */
export function hasForegroundCapability() {
  if (process.platform !== 'win32') return false;
  // Windows Server Core and containers have no interactive desktop either.
  return !!process.env.USERPROFILE || !!process.env.SESSIONNAME;
}

function toNumber(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/** Clamp to a sane percentage and refuse NaN. */
function pct(v) {
  const n = toNumber(v, 0);
  return Math.max(0, Math.min(100, n));
}

/* ------------------------------------------------------------------ */
/* GPU - optional, but the reason it is missing must be truthful      */
/* ------------------------------------------------------------------ */

/**
 * WHERE THE HOST BRIDGE LIVES.
 *
 * scripts/host-gpu-heartbeat.ps1 runs on the Windows host, queries the real
 * nvidia-smi and publishes the result to a JSON file, which docker-compose mounts
 * READ-ONLY into the container. The first candidate is the container path; the
 * second is the repo path, so `npm run dev` on the host reads the same file without
 * a second mechanism.
 *
 * Host GPU passthrough (`--gpus all`) was considered and rejected: it needs the
 * NVIDIA Container Toolkit, and nvidia-ctk is not installed on this machine. The
 * bridge measures the same driver, just from the other side of the container boundary.
 *
 * HOST_GPU_BRIDGE_PATH REPLACES the list rather than being prepended to it. Measured
 * while testing this: with the variable pointing at a missing file, the repo-path
 * fallback was still found afterwards, so "point it somewhere else" did not actually
 * point it somewhere else. An override that silently falls through to the real file is
 * indistinguishable from no override, which is the same trap as a silent default.
 */
const HOST_GPU_BRIDGE_PATHS = process.env.HOST_GPU_BRIDGE_PATH
  ? [process.env.HOST_GPU_BRIDGE_PATH]
  : [
      '/app/.host-bridge/gpu.json',
      'C:/Users/simon/OneDrive/PCTECHGUY/aigen/.local/host-bridge/gpu.json',
    ];

/**
 * HARD CEILING on sample age. The heartbeat publishes its own `maxAgeSec` (30s by
 * default) and that is honoured, but never INCREASED by it - a file that claims its
 * own data is good for a week must not be able to talk the app into presenting a
 * week-old GPU utilisation figure as live.
 */
const HOST_GPU_MAX_AGE_MS = 120000;

/** The local read, unchanged: correct whenever this process IS on the GPU machine. */
async function probeGpuLocal() {
  try {
    const { stdout } = await execFileAsync(
      'nvidia-smi',
      ['--query-gpu=utilization.gpu,memory.used,memory.total,temperature.gpu', '--format=csv,noheader,nounits'],
      { timeout: 8000, maxBuffer: 256 * 1024, windowsHide: true },
    );
    const line = String(stdout || '').split('\n').find((l) => l.trim());
    if (!line) return null;
    const [util, used, total, temp] = line.split(',').map((s) => s.trim());
    return {
      utilPct: pct(util),
      memUsedMB: toNumber(used),
      memTotalMB: toNumber(total),
      tempC: toNumber(temp),
    };
  } catch {
    return null;
  }
}

/** The host's sample, with its age computed HERE rather than trusted from the file. */
async function probeGpuHostBridge() {
  for (const path of HOST_GPU_BRIDGE_PATHS) {
    let raw;
    try {
      raw = await fs.readFile(path, 'utf8');
    } catch {
      continue; // Not mounted / not present. Try the next candidate.
    }

    let doc;
    try {
      doc = JSON.parse(raw);
    } catch {
      // Should be impossible: the publisher writes a temp file then moves it into
      // place, so a torn read cannot happen. Reported rather than swallowed so a
      // future regression here is visible instead of silently reverting to "no GPU".
      console.warn(`[systemProbe] host GPU bridge at ${path} is not valid JSON; ignoring it`);
      continue;
    }

    const at = toNumber(doc?.at, 0);
    const ageMs = at > 0 ? Date.now() - at : null;
    const declaredMaxAgeMs = toNumber(doc?.maxAgeSec, 0) * 1000;
    const limitMs = declaredMaxAgeMs > 0 ? Math.min(declaredMaxAgeMs, HOST_GPU_MAX_AGE_MS) : HOST_GPU_MAX_AGE_MS;
    const stale = ageMs === null || ageMs > limitMs || ageMs < -60000;

    if (!doc?.ok || !doc?.gpu) {
      return {
        gpu: null,
        bridge: {
          path,
          reachable: true,
          reportedOk: false,
          reason: String(doc?.reason || 'the host bridge reported ok:false with no reason'),
          ageSec: ageMs === null ? null : Math.round(ageMs / 1000),
          stale,
        },
      };
    }

    const g = doc.gpu;
    return {
      gpu: {
        name: String(g.name || ''),
        driverVersion: String(g.driverVersion || ''),
        utilPct: pct(g.utilPct),
        memUsedMB: toNumber(g.memUsedMB),
        memTotalMB: toNumber(g.memTotalMB),
        memFreeMB: toNumber(g.memFreeMB),
        tempC: toNumber(g.tempC),
        source: 'host-bridge',
        ageSec: ageMs === null ? null : Math.round(ageMs / 1000),
        stale,
      },
      bridge: { path, reachable: true, reportedOk: true, ageSec: gpuAge(ageMs), stale },
    };
  }
  return { gpu: null, bridge: { path: null, reachable: false } };
}

function gpuAge(ageMs) {
  return ageMs === null ? null : Math.round(ageMs / 1000);
}

/**
 * GPU telemetry, and an honest account of its absence.
 *
 * RETURN SHAPE (unchanged for existing callers - `gpu` is still an object or null):
 *   gpu           - telemetry, or null when nothing can see a GPU
 *   gpu.source    - 'local' | 'host-bridge'
 *   gpu.stale     - true when the sample is older than the allowed window
 *   gpu.ageSec    - how old the sample is, so nothing stale is ever shown as live
 *   gpuInvisible  - why it is missing, and every location that was checked
 *
 * WHY `gpuInvisible` EXISTS. The panel used to print "No nvidia-smi detected", which
 * is a machine-level claim made from a runtime-level observation. Measured: the host
 * has an RTX 5060 Ti and a working nvidia-smi, while the container has neither the
 * binary nor /dev/nvidia*. "No nvidia-smi detected" therefore reported a real GPU as
 * absent. A missing capability must name the boundary it disappeared at.
 */
async function probeGpu() {
  const local = await probeGpuLocal();
  if (local) return { gpu: { ...local, source: 'local', ageSec: 0, stale: false }, bridge: null };

  const bridged = await probeGpuHostBridge();
  if (bridged.gpu) return bridged;

  const b = bridged.bridge || {};
  return {
    gpu: null,
    bridge: b,
    gpuInvisible: {
      reason:
        b.reachable && b.stale
          ? `the host GPU bridge was last updated ${b.ageSec}s ago, past its own limit, so the reading is unknown rather than zero`
          : b.reachable && b.reportedOk === false
            ? `the host bridge is reachable but reports no GPU: ${b.reason}`
            : 'no NVIDIA GPU is visible to THIS process - it has no local nvidia-smi and no host GPU bridge file. That is a property of the runtime, not proof the machine has no GPU.',
      checked: [
        'local nvidia-smi executable',
        ...HOST_GPU_BRIDGE_PATHS,
      ],
      bridgePath: b.path || null,
      bridgeReachable: !!b.reachable,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Linux implementation - /proc, ps, free                              */
/* ------------------------------------------------------------------ */

/**
 * CPU usage from two samples of /proc/stat, ~120ms apart.
 *
 * /proc/stat reports cumulative jiffies since boot, so a SINGLE read cannot
 * tell you current usage - it only differs from idle by however long the
 * machine has been up. Two reads and subtract is the only honest way, which is
 * why this takes a moment.
 */
async function linuxCpuPct() {
  const read = async () => {
    const { stdout } = await execFileAsync('cat', ['/proc/stat'], { timeout: 5000, maxBuffer: 256 * 1024 });
    const line = String(stdout || '').split('\n').find((l) => l.startsWith('cpu '));
    if (!line) throw new Error('no aggregate cpu line in /proc/stat');
    const parts = line.trim().split(/\s+/).slice(1).map(Number);
    // user nice system idle iowait irq softirq steal guest guest_nice
    const idle = (parts[3] || 0) + (parts[4] || 0);
    const total = parts.reduce((a, b) => a + b, 0);
    return { idle, total };
  };

  const first = await read();
  await new Promise((r) => setTimeout(r, 120));
  const second = await read();

  const totalDelta = second.total - first.total;
  const idleDelta = second.idle - first.idle;
  if (totalDelta <= 0) return 0; // No time passed between samples.
  return pct(((totalDelta - idleDelta) / totalDelta) * 100);
}

async function linuxTop() {
  try {
    // -eo pid,comm,%cpu,%mem --sort=-%cpu | head -6
    const { stdout } = await execFileAsync(
      'sh',
      ['-c', "ps -eo pid,comm,%cpu,%mem --sort=-%cpu 2>/dev/null | head -6"],
      { timeout: 8000, maxBuffer: 256 * 1024 },
    );
    const rows = String(stdout || '').split('\n').slice(1).filter((l) => l.trim());
    return rows.slice(0, 5).map((l) => {
      const [pid, name, cpu, mem] = l.trim().split(/\s+/);
      return { pid: toNumber(pid), name: name || '', cpu: pct(cpu), memPct: pct(mem) };
    });
  } catch {
    return [];
  }
}

async function probeLinux() {
  const [cpuPct, g] = await Promise.all([linuxCpuPct().catch(() => 0), probeGpu()]);
  const totalGB = toNumber(os.totalmem() / 1024 ** 3, 0);
  const freeGB = toNumber(os.freemem() / 1024 ** 3, 0);

  return {
    cpuPct,
    ramUsedGB: Math.max(0, Math.round((totalGB - freeGB) * 100) / 100),
    ramTotalGB: Math.round(totalGB * 100) / 100,
    uptimeMin: Math.round(toNumber(os.uptime() / 60, 0)),
    top: await linuxTop(),
    foreground: null,
    foregroundSupported: false,
    foregroundReason:
      'foreground window detection needs a host desktop session; this process is in a Linux container with no display server',
    gpu: g.gpu,
    gpuInvisible: g.gpuInvisible || null,
    platform: 'linux',
    at: Date.now(),
  };
}

/* ------------------------------------------------------------------ */
/* Windows implementation - the original PowerShell probe              */
/* ------------------------------------------------------------------ */

const PS_PROBE = [
  "$ErrorActionPreference='SilentlyContinue'",
  '$cpu = [int][math]::Round((Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average, 0)',
  '$os = Get-CimInstance Win32_OperatingSystem',
  '$totGB = [math]::Round($os.TotalVisibleMemorySize/1MB, 2)',
  '$freeGB = [math]::Round($os.FreePhysicalMemory/1MB, 2)',
  '$uptimeMin = [int](New-TimeSpan -Start $os.LastBootUpTime -End (Get-Date)).TotalMinutes',
  '$top = Get-Process | Sort-Object CPU -Descending | Select-Object -First 5 | ForEach-Object { @{ name = $_.ProcessName; cpu = [math]::Round($_.CPU, 1); memMB = [math]::Round($_.WorkingSet64/1MB, 1) } }',
  '$sig = \'[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(IntPtr hWnd, out int pid);\'',
  'Add-Type -MemberDefinition $sig -Name U32 -Namespace Native -ErrorAction SilentlyContinue',
  '$fg = [IntPtr]::Zero',
  '$fpid = 0',
  "try { $fg = [Native.U32]::GetForegroundWindow(); if ($fg -ne [IntPtr]::Zero) { [void][Native.U32]::GetWindowThreadProcessId($fg, [ref]$fpid) } } catch {}",
  "$fname = ''",
  "if ($fpid -gt 0) { $fname = (Get-Process -Id $fpid -ErrorAction SilentlyContinue).ProcessName }",
  '$gpu = $null',
  'if (Get-Command nvidia-smi -ErrorAction SilentlyContinue) {',
  "  $line = (& nvidia-smi --query-gpu=utilization.gpu,memory.used,memory.total,temperature.gpu --format=csv,noheader,nounits | Select-Object -First 1)",
  "  if ($line) { $parts = $line -split ','; $gpu = @{ utilPct = [int]$parts[0].Trim(); memUsedMB = [int]$parts[1].Trim(); memTotalMB = [int]$parts[2].Trim(); tempC = [int]$parts[3].Trim() } }",
  '}',
  '[pscustomobject]@{ cpuPct = $cpu; ramUsedGB = [math]::Round($totGB - $freeGB, 2); ramTotalGB = $totGB; uptimeMin = $uptimeMin; top = @($top); foreground = $fname } | ConvertTo-Json -Compress -Depth 4',
].join('\n');

async function probeWindows() {
  const { stdout } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-Command', PS_PROBE],
    { timeout: 15000, windowsHide: true, maxBuffer: 1024 * 1024 },
  );
  const parsed = JSON.parse(String(stdout || '').trim());
  const g = await probeGpu();
  return {
    cpuPct: pct(parsed.cpuPct),
    ramUsedGB: toNumber(parsed.ramUsedGB),
    ramTotalGB: toNumber(parsed.ramTotalGB),
    uptimeMin: toNumber(parsed.uptimeMin),
    top: Array.isArray(parsed.top) ? parsed.top : [],
    foreground: String(parsed.foreground || '') || null,
    foregroundSupported: true,
    foregroundReason: null,
    gpu: g.gpu,
    gpuInvisible: g.gpuInvisible || null,
    platform: 'win32',
    at: Date.now(),
  };
}

/* ------------------------------------------------------------------ */
/* Public entry point                                                  */
/* ------------------------------------------------------------------ */

let cached = null;
let cachedAt = 0;
let inflight = null;

/**
 * Read the machine's real vitals, on whatever platform this is actually
 * running.
 *
 * Unlike the old catch-all, a total failure here returns `ok: false` with the
 * reason and `stale: true` rather than a confident-looking set of zeros. The
 * governor must be able to tell "measured: 4% CPU" from "could not measure",
 * because those lead to opposite decisions.
 *
 * @param {{noCache?: boolean, maxAgeMs?: number}} opts
 */
export async function probeSystem(opts = {}) {
  const { noCache = false, maxAgeMs = 15000 } = opts;
  const now = Date.now();

  if (!noCache && cached && now - cachedAt < maxAgeMs) return cached;
  if (!noCache && inflight) return inflight;

  const run = (async () => {
    try {
      const result = process.platform === 'win32' ? await probeWindows() : await probeLinux();
      cached = { ok: true, stale: false, error: null, ...result };
      cachedAt = Date.now();
      return cached;
    } catch (error) {
      const msg = String(error?.message || error).slice(0, 300);
      // Deliberately NOT a zeroed snapshot. A previous version returned zeros
      // here, which the governor read as "machine is idle" - so a total probe
      // failure looked exactly like a healthy idle machine.
      cached = {
        ok: false,
        stale: true,
        error: msg,
        cpuPct: null,
        ramUsedGB: null,
        ramTotalGB: null,
        uptimeMin: null,
        top: [],
        foreground: null,
        foregroundSupported: false,
        foregroundReason: 'probe failed, so nothing is known',
        gpu: null,
        platform: process.platform,
        at: Date.now(),
      };
      cachedAt = Date.now();
      return cached;
    } finally {
      inflight = null;
    }
  })();

  inflight = run;
  return run;
}

/** Drop the cache. Used by tests and the force-tick paths. */
export function resetProbeCache() {
  cached = null;
  cachedAt = 0;
  inflight = null;
}