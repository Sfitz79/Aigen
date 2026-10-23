import { generateText, extractJson } from './llm.js';

/**
 * MiniMax H3 constraints, measured from the live node source (comfy_extras/nodes_minimax_h3.py)
 * and the installed model on 2026-10-19:
 *   - 24 fps; frame counts snap UP to the 17k+5 grid (124 = ~5 s).
 *   - Trained range is ~124-362 frames (5.2-15.1 s); longer is untested, so scene
 *     durations are capped at 15 s and the whole reel at 60 s.
 *   - Canvas is 768 short edge / 768*1344 max area, per-axis multiples of 32.
 */
export const H3 = Object.freeze({
  fps: 24,
  frameGrid: 17,
  frameOffset: 5,
  maxSecondsPerScene: 15,
  minSecondsPerScene: 1,
  maxTotalSeconds: 60,
  canvasShortEdge: 768,
  canvasMaxPixels: 768 * 1344,
});

/** Frames for a scene, snapped UP to the model's 17k+5 grid. */
export function h3FrameCount(seconds) {
  let n = Math.max(5, Math.round(Number(seconds) * H3.fps));
  while (n % H3.frameGrid !== H3.frameOffset) n += 1;
  return n;
}

/** Snap a requested size to the H3 canvas (multiples of 32, area capped). */
export function h3Canvas(width, height) {
  let w = Math.max(32, Math.round(Number(width) / 32) * 32);
  let h = Math.max(32, Math.round(Number(height) / 32) * 32);
  const area = w * h;
  if (area > H3.canvasMaxPixels) {
    const scale = Math.sqrt(H3.canvasMaxPixels / area);
    w = Math.max(32, Math.round((w * scale) / 32) * 32);
    h = Math.max(32, Math.round((h * scale) / 32) * 32);
  }
  return [w, h];
}

function parseClock(value) {
  const s = String(value ?? '').trim();
  if (!s) return null;
  const mmss = s.match(/^(\d+):(\d{1,2}(?:\.\d+)?)$/);
  if (mmss) return Number(mmss[1]) * 60 + Number(mmss[2]);
  const num = Number(s.replace(/s$/i, ''));
  return Number.isFinite(num) ? num : null;
}

const RE = {
  scene: /^scene\s+(\d+)\s*(?:\(([^)]*)\)|[-–:—]\s*(.+))?\s*:?\s*$/i,
  range: /^([\d:.]+)\s*(?:-|–|—|to)\s*([\d:.]+)\s*s?$/i,
  shot: /^shot\s*:\s*/i,
  overlay: /^text\s*overlay\s*:\s*/i,
  voiceover: /^(?:voice\s*-?\s*over(?:\s*script)?|voice|narration(?:\s*script)?|script)\s*[—–:-]\s*/i,
  music: /^music(?:\s*(?:style|brief|prompt|direction))?\s*(?:\([^)]*\))?\s*[—–:-]\s*/i,
  title: /^title\s*[—–:-]\s*/i,
  brandLine: /^(?:brand\s*line|footer|tagline)\s*[—–:-]\s*/i,
};

/**
 * Parse the canonical storyboard format without an LLM:
 *   Scene 1 (0-5s):
 *   Shot: ...
 *   Text Overlay: ...
 *   Voiceover Script: ...
 *   Music Style: ...
 * Returns null when the text does not look like that format.
 */
export function parseStoryboardText(text) {
  const lines = String(text || '').split(/\r?\n/);
  const scenes = [];
  let current = null;
  let mode = null;
  let title = '';
  let brandLine = '';
  let voiceover = '';
  let musicBrief = '';

  const append = (line) => {
    if (current && mode === 'shot') current.shot += (current.shot ? ' ' : '') + line;
    else if (current && mode === 'overlay') current.overlay += (current.overlay ? ' ' : '') + line;
    else if (mode === 'voiceover') voiceover += (voiceover ? '\n' : '') + line;
    else if (mode === 'music') musicBrief += (musicBrief ? ' ' : '') + line;
    else if (mode === 'title') title += (title ? ' ' : '') + line;
    else if (mode === 'brandLine') brandLine += (brandLine ? ' ' : '') + line;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const sceneMatch = line.match(RE.scene);
    if (sceneMatch) {
      current = { n: Number(sceneMatch[1]), start: null, end: null, shot: '', overlay: '' };
      const parenthetical = sceneMatch[2] || sceneMatch[3] || '';
      const rangeMatch = parenthetical.match(RE.range);
      if (rangeMatch) {
        current.start = parseClock(rangeMatch[1]);
        current.end = parseClock(rangeMatch[2]);
      }
      scenes.push(current);
      mode = null;
      continue;
    }

    const shotMatch = line.match(RE.shot);
    if (shotMatch && current) {
      current.shot = line.slice(shotMatch[0].length).trim();
      mode = 'shot';
      continue;
    }
    const overlayMatch = line.match(RE.overlay);
    if (overlayMatch && current) {
      current.overlay = line.slice(overlayMatch[0].length).trim();
      mode = 'overlay';
      continue;
    }
    const voiceMatch = line.match(RE.voiceover);
    if (voiceMatch) {
      voiceover = line.slice(voiceMatch[0].length).trim();
      mode = 'voiceover';
      continue;
    }
    const musicMatch = line.match(RE.music);
    if (musicMatch) {
      musicBrief = line.slice(musicMatch[0].length).trim();
      mode = 'music';
      continue;
    }
    const titleMatch = line.match(RE.title);
    if (titleMatch) {
      title = line.slice(titleMatch[0].length).trim();
      mode = 'title';
      continue;
    }
    const brandMatch = line.match(RE.brandLine);
    if (brandMatch) {
      brandLine = line.slice(brandMatch[0].length).trim();
      mode = 'brandLine';
      continue;
    }

    append(line);
  }

  if (!scenes.length) return null;
  if (!scenes.some((s) => s.shot || s.overlay) && !voiceover) return null;
  return { title, brandLine, scenes, voiceover, musicBrief, source: 'format' };
}

const LLM_SYSTEM = `You convert a video storyboard written by a non-technical marketing owner into strict JSON for an automated video renderer.
Output ONLY JSON with this exact shape:
{
  "title": "string",
  "brandLine": "string (a footer/tagline that should stay on screen, or empty)",
  "scenes": [
    { "n": 1, "start": 0, "end": 5, "shot": "what the camera sees, written as a video generation prompt", "overlay": "the on-screen caption text exactly as supplied, or empty" }
  ],
  "voiceover": "the full spoken script, preserving the supplied wording and paragraph breaks",
  "musicBrief": "the music style/direction brief exactly as supplied, or empty"
}
Rules:
- start/end are seconds (numbers). Scene durations must be 1-15 seconds; the whole video must be 60 seconds or less.
- KEEP the owner's exact wording for overlays, voiceover and music brief. Do not rewrite, embellish or add claims.
- "shot" may be lightly cleaned into a camera/motion description, but must not invent products, specs or prices.
- Never output markdown.`;

async function llmParseStoryboard(text) {
  const raw = await generateText({
    system: LLM_SYSTEM,
    prompt: `Storyboard:\n\n${text}`,
    json: true,
    temperature: 0.2,
    maxTokens: 4000,
  });
  const parsed = extractJson(raw);
  if (!parsed || !Array.isArray(parsed.scenes)) return null;
  return {
    title: String(parsed.title || ''),
    brandLine: String(parsed.brandLine || ''),
    scenes: parsed.scenes.map((s, i) => ({
      n: Number(s.n) || i + 1,
      start: s.start,
      end: s.end,
      shot: String(s.shot || ''),
      overlay: String(s.overlay || ''),
    })),
    voiceover: String(parsed.voiceover || ''),
    musicBrief: String(parsed.musicBrief || ''),
    source: 'llm',
  };
}

/**
 * Normalise + validate a parsed storyboard. Durations come from the supplied
 * start/end (or the LLM numbers); scene starts are recomputed contiguously so
 * overlays and clips line up exactly. Fails closed with a human-readable reason.
 */
export function validateStoryboard(parsed) {
  if (!parsed || !Array.isArray(parsed.scenes) || !parsed.scenes.length) {
    throw new Error('No scenes were found in the storyboard. Use blocks like "Scene 1 (0-5s):" with "Shot:" and "Text Overlay:" lines.');
  }
  let clock = 0;
  const scenes = parsed.scenes.map((scene, index) => {
    const n = Number(scene.n) || index + 1;
    let seconds = null;
    const start = parseClock(scene.start);
    const end = parseClock(scene.end);
    if (start !== null && end !== null && end > start) seconds = end - start;
    if (seconds === null) {
      throw new Error(`Scene ${n} has no duration. Give each scene a range such as "(0-5s)".`);
    }
    if (seconds < H3.minSecondsPerScene) {
      throw new Error(`Scene ${n} is ${seconds.toFixed(1)}s. Each scene must be at least ${H3.minSecondsPerScene}s.`);
    }
    if (seconds > H3.maxSecondsPerScene + 0.01) {
      throw new Error(`Scene ${n} is ${seconds.toFixed(1)}s. MiniMax H3 tops out at ${H3.maxSecondsPerScene}s per shot, so split it into two scenes.`);
    }
    const rounded = Math.round(seconds * 100) / 100;
    const from = Math.round(clock * 100) / 100;
    clock += rounded;
    return {
      n,
      seconds: rounded,
      start: from,
      end: Math.round(clock * 100) / 100,
      shot: String(scene.shot || '').trim(),
      overlay: String(scene.overlay || '').trim(),
    };
  });

  const totalSeconds = Math.round(clock * 100) / 100;
  if (totalSeconds > H3.maxTotalSeconds + 0.01) {
    throw new Error(`The storyboard is ${totalSeconds}s. The Master Video Maker renders up to ${H3.maxTotalSeconds}s per video, so trim or split it.`);
  }
  if (scenes.some((s) => !s.shot)) {
    throw new Error('Every scene needs a "Shot:" line describing what the camera sees. That line becomes the video prompt.');
  }
  return {
    title: String(parsed.title || '').trim(),
    brandLine: String(parsed.brandLine || '').trim(),
    scenes,
    voiceover: String(parsed.voiceover || '').trim(),
    musicBrief: String(parsed.musicBrief || '').trim(),
    totalSeconds,
    source: parsed.source || 'unknown',
  };
}

/** Parse + validate. The canonical format is parsed locally; free-form text goes to the LLM. */
export async function parseStoryboard(text) {
  const body = String(text || '').trim();
  if (!body) throw new Error('Paste a storyboard first - there is nothing to render.');
  let parsed = parseStoryboardText(body);
  if (!parsed) {
    parsed = await llmParseStoryboard(body).catch(() => null);
    if (!parsed) {
      throw new Error('Could not read that storyboard. Use "Scene 1 (0-5s):" blocks with "Shot:" and "Text Overlay:" lines, then a "Voiceover Script:" and "Music Style:" section.');
    }
  }
  return validateStoryboard(parsed);
}
