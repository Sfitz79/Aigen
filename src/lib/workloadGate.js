/**
 * Compute scheduling and GPU gate policy.
 *
 * CEO MANDATE, 2026-10-05:
 *   Workers, Heads and Managers adhere to a set schedule. BUT workers may complete
 *   NON-HEAVY-USAGE coding, research, analysis and planning during the Boss's
 *   computer-use time, via a GAMING GATE that the CEO checks hourly and can
 *   designate.
 *
 * WHERE THIS SITS. scripts/comfy-window-gate.ps1 already owns the VRAM half: it
 * decides when ComfyUI is stopped so a big model can load, it detects a burst from
 * Ollama's /api/ps rather than a timer, and it has safety rails that must never be
 * relaxed (never stop ComfyUI mid-render; only stop inside the unattended window).
 * That script is NOT modified by this change.
 *
 * This module supplies the other half, which the gate did not have: a CLASSIFICATION
 * of work by cost. Without it, "light work during the Boss's computer-use time" is
 * unenforceable, because nothing can tell light work from heavy work.
 *
 * THE LINE, decided by the CEO because the Boss delegated it:
 *
 *   HEAVY - anything that trains or generates images/video, or loads a model over
 *           ~10GB. These are VRAM-dominant and will degrade or OOM the Boss's own
 *           use of the machine, so they are blocked inside the Boss's window unless
 *           the CEO has explicitly designated a slot.
 *   LIGHT - code edits, web research, document analysis, planning, small-model
 *           inference. Cheap, short-lived, and does not contend for VRAM.
 *
 * The threshold is deliberately conservative: 10GB of a 16GB card leaves headroom
 * for the Boss's own session. It is a policy value, not a measurement, and is
 * exported so the CEO can change it in one place.
 */

/** VRAM ceiling above which a model load counts as HEAVY. ~10GB of a 16GB card. */
export const HEAVY_MODEL_VRAM_MB = 10 * 1024;

/** The Boss's own computer-use hours. Light work is allowed in here; heavy is not. */
export const DEFAULT_BOSS_WINDOW = { startHour: 9, endHour: 22 };

export const WORKLOAD = {
  LIGHT: 'light',
  HEAVY: 'heavy',
};

const HEAVY_HINTS = [
  'comfy', 'comfyui', 'image', 'img2img', 'txt2img', 'upscale', 'video', 'render',
  'sdxl', 'flux', 'wan2', 'ltx', 'animate', 'interpolat', 'lora', 'checkpoint',
  'vae', 'training', 'finetune', 'lora training', 'dream', 'controlnet', 'ipadapter',
  'aigc', 'render3d', 'compositor', 'ffmpeg', 'transcode',
];

const LIGHT_HINTS = [
  'code', 'review', 'refactor', 'plan', 'planning', 'research', 'search', 'docs',
  'documentation', 'analysis', 'analyse', 'analyze', 'seo', 'aeo', 'copy', 'schema',
  'test', 'lint', 'git', 'diff', 'readme', 'changelog', 'email', 'report', 'summary',
  'translate', 'extract', 'classify', 'sentiment', 'draft', 'brief',
];

/** Ollama /api/ps rows, or an equivalent list, for a residency check. */
export function modelVramMb(model) {
  const n = Number(model?.sizeVramMb ?? model?.size_vram ?? model?.vram ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** True when any resident model is heavy. */
export function heavyModelResident(running = []) {
  return (Array.isArray(running) ? running : []).some((m) => modelVramMb(m) >= HEAVY_MODEL_VRAM_MB);
}

/**
 * Classify a unit of work.
 * @returns {{ class: 'light'|'heavy', reason: string }}
 */
export function classifyWork({ kind = '', title = '', detail = '' } = {}) {
  const hay = `${kind} ${title} ${detail}`.toLowerCase();
  const heavy = HEAVY_HINTS.find((h) => hay.includes(h));
  if (heavy) return { class: WORKLOAD.HEAVY, reason: `matched heavy activity "${heavy}"` };
  const light = LIGHT_HINTS.find((h) => hay.includes(h));
  if (light) return { class: WORKLOAD.LIGHT, reason: `matched light activity "${light}"` };
  // UNKNOWN FAILS TOWARDS LIGHT, not heavy: the Boss asked for light work to be
  // allowed in his window, so an unrecognised task should not silently stall. It is
  // still recorded as unclassified so the hourly CEO review can see the drift.
  return { class: WORKLOAD.LIGHT, reason: 'unclassified - defaults to light, flagged for hourly review' };
}

/** Hours since midnight for a Date. */
export function hourOfDay(d = new Date()) {
  const h = d.getHours();
  return h;
}

/** True when the Boss is expected to be using the machine. Handles windows crossing midnight. */
export function inBossWindow(hour = hourOfDay(), win = DEFAULT_BOSS_WINDOW) {
  const { startHour, endHour } = win || DEFAULT_BOSS_WINDOW;
  if (startHour === endHour) return true;
  if (startHour < endHour) return hour >= startHour && hour < endHour;
  // window wraps midnight, e.g. 22 -> 07
  return hour >= startHour || hour < endHour;
}

/**
 * The gate decision.
 *
 * Rules, in order:
 *   1. HEAVY inside the Boss's window -> BLOCKED unless the CEO has designated a slot.
 *   2. LIGHT inside the Boss's window -> ALLOWED. This is the mandate.
 *   3. Outside the Boss's window -> ALLOWED (the unattended window).
 *   4. Never ALLOW heavy while a heavy model is already resident - that would
 *      compound the VRAM pressure rather than relieve it.
 */
export function gateDecision({ hour = hourOfDay(), win = DEFAULT_BOSS_WINDOW, designatedHeavy = false, heavyResident = false, work = {} } = {}) {
  const { class: cls, reason } = classifyWork(work);
  const bossWindow = inBossWindow(hour, win);

  if (cls === WORKLOAD.HEAVY) {
    if (bossWindow && !designatedHeavy) {
      return { allow: false, class: cls, reason: `heavy work blocked during the Boss's computer-use window (${win.startHour}:00-${String(win.endHour).padStart(2, '0')}:00); ${reason}. The CEO can designate a slot.`, requiresDesignation: true };
    }
    if (heavyResident) {
      return { allow: false, class: cls, reason: `heavy work blocked: a model over ${HEAVY_MODEL_VRAM_MB}MB is already resident in VRAM; ${reason}.`, requiresDesignation: true };
    }
    return { allow: true, class: cls, reason: bossWindow ? `heavy work ALLOWED by CEO designation; ${reason}.` : `heavy work allowed outside the Boss's window; ${reason}.`, requiresDesignation: false };
  }

  return {
    allow: true,
    class: cls,
    reason: bossWindow
      ? `light work allowed during the Boss's computer-use window; ${reason}.`
      : `light work allowed outside the Boss's window; ${reason}.`,
    requiresDesignation: false,
  };
}

/**
 * A CEO-designated heavy slot. Designations are explicit and bounded - the Boss
 * delegated this to the CEO, so it is recorded rather than inferred, and it expires
 * so a designation cannot quietly become permanent.
 */
export function makeDesignation({ hours = 1, reason = '' } = {}) {
  const ttl = Math.min(Math.max(1, Number(hours) || 1), 4); // never longer than 4h
  return { active: true, expiresAt: Date.now() + ttl * 3600 * 1000, hours: ttl, reason, madeBy: 'CEO' };
}

export function isDesignationLive(d) {
  return Boolean(d && d.active && Number(d.expiresAt) > Date.now());
}