import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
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

export async function synthKokoro(text, { voice, outPath } = {}) {
  if (!outPath) throw new Error('Kokoro synthesis requires an output path.');
  if (!kokoroReady()) {
    throw new Error(`Kokoro model files missing in voices/. Need ${KOKORO_MODEL} + ${KOKORO_VOICES_FILE} (from thewh1teagle/kokoro-onnx releases).`);
  }
  const validVoices = KOKORO_VOICES.map((v) => v.id);
  const chosenVoice = voice && validVoices.includes(voice) ? voice : ttsVoice();
  await runPython(
    'scripts/kokoro_synth.py',
    ['--model', path.join(process.cwd(), 'voices', KOKORO_MODEL), '--voices', path.join(process.cwd(), 'voices', KOKORO_VOICES_FILE), '--voice', chosenVoice, '--out', outPath],
    stripForTTS(text)
  );
  return { path: outPath, ext: 'wav', contentType: 'audio/wav' };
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
