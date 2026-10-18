import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CONFIG } from '@/lib/config';

function symbolsToWords(text) {
  return String(text || '')
    .replace(/&/g, ' and ')
    .replace(/@/g, ' at ')
    .replace(/%/g, ' percent ')
    .replace(/\$/g, ' dollars ')
    .replace(/£/g, ' pounds ')
    .replace(/€/g, ' euros ')
    .replace(/©/g, ' copyright ')
    .replace(/®/g, ' registered ')
    .replace(/™/g, ' trademark ')
    .replace(/\+/g, ' plus ')
    .replace(/=/g, ' equals ')
    .replace(/#/g, ' number ')
    .replace(/_/g, ' ')
    .replace(/~/g, ' approximately ')
    .replace(/\|/g, ' ')
    .replace(/</g, ' less than ')
    .replace(/>/g, ' greater than ')
    .replace(/\//g, ' ')
    .replace(/\\/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripForTTS(text) {
  return symbolsToWords(text)
    .replace(/[\u{1F600}-\u{1F9FF}]/gu, '')
    .replace(/[\u{2600}-\u{26FF}]/gu, '')
    .replace(/[\u{2700}-\u{27BF}]/gu, '')
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, '')
    .replace(/[\u{FE00}-\u{FE0F}]/gu, '')
    .replace(/[\u{200D}]/gu, '')
    .replace(/[\u{20E3}]/gu, '')
    .replace(/[\u{E0020}-\u{E007F}]/gu, '')
    .replace(/[\ud800-\udfff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export const PYTHON = process.env.PYTHON_PATH || (process.platform === 'win32' ? 'C:\\Program Files\\Python311\\python.exe' : 'python3');

/**
 * HOST TTS BRIDGE — how the container speaks to the engine.
 *
 * MEASURED 2026-10-18: TTS failed with `spawn python3 ENOENT`. The studio runs in
 * a Linux container that has NO Python installed at all, so the interpreter was
 * never going to appear and every retry was a certainty. Meanwhile the HOST has
 * Python 3.11 with onnxruntime, soundfile and kokoro-onnx, the Kokoro model and
 * voice pack are in the repo, and scripts/host-tts-service.cjs on 8187 synthesised
 * a real 220,204-byte WAV in 4.2 seconds.
 *
 * So the engine stays on the host and the container calls across, the same way it
 * already reaches ComfyUI on 8188 and Ollama on 11434. `host.docker.internal`
 * resolves inside the container and NOT on the host, which is the whole reason
 * config.js picks one and why picking the wrong one gives a connection error that
 * reads like the service is down.
 */
const inContainer = () => {
  try {
    return existsSync('/.dockerenv') || String(process.env.CONTAINER || '') === '1';
  } catch {
    return false;
  }
};

export const TTS_BRIDGE_URL =
  process.env.TTS_BRIDGE_URL || (inContainer() ? 'http://host.docker.internal:8187' : 'http://127.0.0.1:8187');

export const TTS_BRIDGE_TOKEN =
  process.env.TTS_BRIDGE_TOKEN || process.env.TTS_BRIDGE_TOKEN_FILE || '';

/** Read the token from disk when the environment does not carry it. */
function bridgeToken() {
  if (process.env.TTS_BRIDGE_TOKEN) return process.env.TTS_BRIDGE_TOKEN;
  for (const candidate of [
    process.env.TTS_BRIDGE_TOKEN_FILE,
    '/app/.local/tts-bridge-token.txt',
    `${os.homedir()}/.aigen/tts-bridge-token.txt`,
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

const KOKORO_MODEL = 'kokoro-v1.0.onnx';
const KOKORO_VOICES_FILE = 'voices-v1.0.bin';

export const KOKORO_VOICES = [
  { id: 'bf_emma', label: 'Emma (British · female)' },
  { id: 'bf_isabella', label: 'Isabella (British · female)' },
  { id: 'bf_lily', label: 'Lily (British · female)' },
  { id: 'bf_alice', label: 'Alice (British · female)' },
  { id: 'bm_george', label: 'George (British · male)' },
  { id: 'bm_daniel', label: 'Jarvis (British · male)' },
  { id: 'bm_fable', label: 'Fable (British · male)' },
  { id: 'bm_lewis', label: 'Lewis (British · male)' },
  { id: 'af_heart', label: 'Heart (American · female)' },
  { id: 'af_bella', label: 'Bella (American · female)' },
  { id: 'af_nicole', label: 'Nicole (American · female)' },
  { id: 'af_sarah', label: 'Sarah (American · female)' },
  { id: 'af_sky', label: 'Sky (American · female)' },
  { id: 'af_river', label: 'River (American · female)' },
  { id: 'af_nova', label: 'Nova (American · female)' },
  { id: 'am_michael', label: 'Michael (American · male)' },
  { id: 'am_adam', label: 'Adam (American · male)' },
  { id: 'am_eric', label: 'Eric (American · male)' },
  { id: 'am_liam', label: 'Liam (American · male)' },
  { id: 'am_fenrir', label: 'Fenrir (American · male)' },
];

export function ttsProvider(override = '') {
  return String(override || CONFIG.ttsProvider || 'kokoro').toLowerCase();
}

export function ttsVoice() {
  return CONFIG.kokoroVoice || 'bm_daniel';
}

export function kokoroReady() {
  return (
    existsSync(path.join(process.cwd(), 'voices', KOKORO_MODEL)) &&
    existsSync(path.join(process.cwd(), 'voices', KOKORO_VOICES_FILE))
  );
}

function runPython(script, args, text, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const child = spawn(PYTHON, [script, ...args], { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (d) => (stderr += d));
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('TTS timed out.'));
    }, timeoutMs);
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `tts exited with code ${code}`));
    });
    child.stdin.write(String(text));
    child.stdin.end();
  });
}

/**
 * Ask the host to synthesise. Returns the WAV bytes.
 *
 * Every failure mode here is loud on purpose. A voiceover that silently produced
 * an empty file, or quietly swapped engines, would be the exact class of bug this
 * lane keeps hitting: green in the UI, wrong underneath.
 */
export async function synthViaBridge(text, voice) {
  const token = bridgeToken();
  if (!token) {
    throw new Error(
      `The host voiceover bridge needs a token and none is available. Set TTS_BRIDGE_TOKEN, or write it to ~/.aigen/tts-bridge-token.txt. Bridge: ${TTS_BRIDGE_URL}`
    );
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120000);
  try {
    const res = await fetch(`${TTS_BRIDGE_URL}/synth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ text, voice }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Host voiceover bridge returned HTTP ${res.status}. ${detail.slice(0, 160)}`);
    }
    const buffer = Buffer.from(await res.arrayBuffer());
    // A WAV always starts RIFF. Anything else is an error page that arrived with
    // a 200, which is precisely the shape of failure that goes unnoticed.
    if (buffer.length < 1000 || buffer.subarray(0, 4).toString('ascii') !== 'RIFF') {
      throw new Error(`Host voiceover bridge returned ${buffer.length} bytes that are not a WAV file.`);
    }
    return buffer;
  } finally {
    clearTimeout(timer);
  }
}

export async function synthKokoro(text, { voice, outPath } = {}) {
  if (!outPath) throw new Error('Kokoro synthesis requires an output path.');
  if (!kokoroReady()) {
    throw new Error(`Kokoro model files missing in voices/. Need ${KOKORO_MODEL} + ${KOKORO_VOICES_FILE} (from thewh1teagle/kokoro-onnx releases).`);
  }
  const validVoices = KOKORO_VOICES.map((v) => v.id);
  const chosenVoice = voice && validVoices.includes(voice) ? voice : ttsVoice();
  const clean = stripForTTS(text);

  // In a container there is no python3 to spawn, so go straight to the bridge
  // rather than failing on an ENOENT the operator cannot act on.
  if (inContainer()) {
    console.warn(`[tts] no local Python in this container - synthesising on the host bridge at ${TTS_BRIDGE_URL}`);
    const wav = await synthViaBridge(clean, chosenVoice);
    writeFileSync(outPath, wav);
    return { path: outPath, ext: 'wav', contentType: 'audio/wav', via: 'host-bridge' };
  }

  try {
    await runPython(
      'scripts/kokoro_synth.py',
      ['--model', path.join(process.cwd(), 'voices', KOKORO_MODEL), '--voices', path.join(process.cwd(), 'voices', KOKORO_VOICES_FILE), '--voice', chosenVoice, '--out', outPath],
      clean
    );
    return { path: outPath, ext: 'wav', contentType: 'audio/wav', via: 'local-python' };
  } catch (error) {
    // ENOENT is the interpreter being absent, which is a host-bridge case, not a
    // synthesis failure. Anything else is a real error and is NOT papered over.
    if (error?.code === 'ENOENT' || /ENOENT/.test(String(error?.message))) {
      console.warn(`[tts] FALLBACK: no Python interpreter at ${PYTHON} - synthesising on the host bridge at ${TTS_BRIDGE_URL} instead.`);
      const wav = await synthViaBridge(clean, chosenVoice);
      writeFileSync(outPath, wav);
      return { path: outPath, ext: 'wav', contentType: 'audio/wav', via: 'host-bridge' };
    }
    throw error;
  }
}

export async function synthFish(text, { voice, model, outPath } = {}) {
  const apiKey = CONFIG.fishApiKey;
  if (!apiKey) throw new Error('Fish Audio is not configured. Add an API key in Settings → Genie voice.');
  const referenceId = voice || CONFIG.fishVoice || '';
  if (!referenceId) throw new Error('Fish Audio needs a voice. Paste a reference ID (voice id from fish.audio, e.g. the id in a voice model URL).');
  const res = await fetch('https://api.fish.audio/v1/tts', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: stripForTTS(text),
      reference_id: referenceId,
      model: model || CONFIG.fishModel || 's2-pro',
      format: 'mp3',
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Fish Audio error (${res.status}): ${errText.slice(0, 300)}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (outPath) {
    writeFileSync(outPath, buf);
    return { path: outPath, ext: 'mp3', contentType: 'audio/mpeg' };
  }
  return { buffer: buf, ext: 'mp3', contentType: 'audio/mpeg' };
}

export async function synthText(text, { provider, voice, model, outPath } = {}) {
  const p = ttsProvider(provider);
  if (p === 'fish') return synthFish(text, { voice, model, outPath });
  if (p === 'kokoro') return synthKokoro(text, { voice, outPath });
  throw new Error(`Unknown TTS provider "${p}" (use "kokoro" or "fish").`);
}
