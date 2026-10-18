#!/usr/bin/env node
/**
 * HOST TTS SERVICE — Kokoro voiceover for the studio container.
 *
 * WHY IT EXISTS (measured 2026-10-17): the studio runs in a Linux container, and
 * TTS failed there with `spawn python3 ENOENT`. The container has no Python at
 * all, so the interpreter was never going to appear. Meanwhile the HOST does have
 * Python 3.11 with onnxruntime, soundfile and kokoro-onnx installed, the Kokoro
 * model and voice pack are already in the repo, and a real synthesis on the host
 * produced a 320,556-byte WAV.
 *
 * So the model stays on the host and the container calls across, exactly the way
 * it already reaches ComfyUI on 8188 and Ollama on 11434. Two alternatives were
 * rejected: baking Python + onnxruntime into the image (several hundred megabytes
 * of packages added to every build and rebuild), and porting Kokoro to another
 * runtime (the model is already here and working).
 *
 * FAIL-CLOSED: a bearer token is required. This service synthesises arbitrary text
 * and writes files; it must not be an open endpoint on the host's network.
 *
 * Endpoints
 *   GET  /health          -> { ok, python, model present, voices present }
 *   POST /synth           -> { text, voice?, format? }  returns audio/wav
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.TTS_BRIDGE_PORT || 8187);
const TOKEN = process.env.TTS_BRIDGE_TOKEN || '';
const PYTHON = process.env.PYTHON_PATH || (process.platform === 'win32'
  ? 'C:\\Program Files\\Python311\\python.exe'
  : 'python3');
const SCRIPT = path.join(ROOT, 'scripts', 'kokoro_synth.py');
const MODEL = path.join(ROOT, 'voices', 'kokoro-v1.0.onnx');
const VOICES = path.join(ROOT, 'voices', 'voices-v1.0.bin');

function log(...args) {
  console.log(new Date().toISOString(), '[host-tts]', ...args);
}

if (!TOKEN) {
  log('TTS_BRIDGE_TOKEN is not set - refusing to start. This endpoint synthesises arbitrary text.');
  process.exit(2);
}

function synth(text, voice) {
  return new Promise((resolve, reject) => {
    const outPath = path.join(os.tmpdir(), `kokoro-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.wav`);
    const child = spawn(PYTHON, [
      SCRIPT,
      '--model', MODEL,
      '--voices', VOICES,
      '--voice', voice || 'bm_daniel',
      '--out', outPath,
    ], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });

    let stderr = '';
    let stdout = '';
    child.stderr.on('data', (d) => { stderr += d; });
    child.stdout.on('data', (d) => { stdout += d; });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) return reject(new Error(stderr.trim() || `kokoro_synth.py exited ${code}`));
      try {
        const buf = fs.readFileSync(outPath);
        fs.unlinkSync(outPath);
        resolve(buf);
      } catch (e) { reject(e); }
    });
    child.stdin.write(String(text));
    child.stdin.end();

    // A synthesis that hangs must not hold the connection open forever. 90s is
    // well past a normal short-form line on this hardware.
    setTimeout(() => { child.kill(); reject(new Error('TTS timed out after 90s')); }, 90000);
  });
}

const server = http.createServer(async (req, res) => {
  const auth = req.headers.authorization || '';
  if (auth !== `Bearer ${TOKEN}`) {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ error: 'Unauthorized' }));
  }

  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      ok: true,
      python: PYTHON,
      pythonExists: fs.existsSync(PYTHON),
      script: fs.existsSync(SCRIPT),
      model: fs.existsSync(MODEL),
      voices: fs.existsSync(VOICES),
    }));
  }

  if (req.method === 'POST' && req.url === '/synth') {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 20000) req.destroy(); });
    req.on('end', async () => {
      let payload = {};
      try { payload = JSON.parse(body || '{}'); } catch { /* reported below */ }
      const text = String(payload.text || '').trim();
      if (!text) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: 'text is required' }));
      }
      const started = Date.now();
      try {
        const wav = await synth(text, payload.voice);
        log(`synthesised ${text.length} chars in ${((Date.now() - started) / 1000).toFixed(1)}s -> ${wav.length} bytes`);
        res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': wav.length });
        return res.end(wav);
      } catch (e) {
        log('synthesis failed: ' + (e.message || e));
        res.writeHead(500, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: String(e.message || e).slice(0, 300) }));
      }
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

server.listen(PORT, '0.0.0.0', () => log(`listening on 0.0.0.0:${PORT} with python ${PYTHON}`));