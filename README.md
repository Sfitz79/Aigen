# Aigen Local Studio

The primary studio runs in Docker on this PC. Both https://aigen.pctechguy.app and https://studio.pctechguyonline.com reach it through Cloudflare tunnels. See [local Codex citations](docs/local-codex-citations.md) for the personal ChatGPT connection.

A fully local, free and unlimited AI creation app: marketing copy, images, video and narration — running on your own hardware via **Ollama** (text), **ComfyUI** (images/video) and **Kokoro** (text-to-speech). No API keys, no credits, no internet needed once installed.

## One-click launch

Double-click `start-all.bat` (or the Aigen Studio desktop shortcut). It starts the local Docker app and supporting services, the Cloudflare tunnel, and the personal Codex citation connection. The public studio address reaches this PC; use `start-all.ps1 -Dev` for local development.

## Requirements

- **Node 20 LTS** recommended (`nvm install 20 && nvm use 20`) — project config enforces Node >=20.11.1 and npm >=10.
- **Ollama** at `http://127.0.0.1:11434` with a model pulled, e.g. `ollama pull qwen2.5:14b-instruct`
- **ComfyUI** at `http://127.0.0.1:8188` (portable edition, `run_nvidia_gpu.bat`)
- **Python 3.11** with `pip install kokoro-onnx` and the Kokoro model files in `voices/` (`kokoro-v1.0.onnx` + `voices-v1.0.bin` from the thewh1teagle/kokoro-onnx releases). Optional: a Fish Audio API key for the cloud S2-pro voice.
- Models in your ComfyUI `models/` folders (see below)
- **FFmpeg** in PATH (for video composition, subtitles, and BGM mixing)

## Run the app

The primary studio runs locally in Docker. Both **https://aigen.pctechguy.app** and **https://studio.pctechguyonline.com** tunnel to this PC on port 3000. The local Codex connection is disabled in any separate Vercel deployment.

For local dev:

```bash
npm install
npm run dev
```

Open http://localhost:3000 (use `start-all.ps1 -Dev` to boot the local dev server the same way the launcher does). In WebStorm just run `npm run dev` in the built-in terminal.

## First-run checklist

1. **Text / Marketing** — works out of the box once Ollama is running. Change the model in *Settings*.
2. **Images** — the *Flux* preset loads `workflows/image-flux.json` (works with `flux1-schnell-fp8.safetensors` in `ComfyUI/models/checkpoints/`). The *SD1.5/SDXL* preset loads `workflows/image-sd.json` for any SD checkpoint. Checkpoint name is set in Settings.
3. **Video** — `workflows/video.json` is a **Wan 2.1 T2V core-node workflow** (`UNETLoader` / `CLIPLoader` / `VAELoader` / `EmptyHunyuanLatentVideo` / `KSampler` / `VAEDecode` / `SaveWEBM`) — no custom nodes required. Uses `wan2.1_t2v_1.3B_bf16.safetensors` in `models/diffusion_models/`, `umt5_xxl_fp8_e4m3fn_scaled.safetensors` in `models/text_encoders/` and `wan_2.1_vae.safetensors` in `models/vae/`.
4. **Audio — Speech** — text-to-speech via local Kokoro (default on, 20 voices). Change the provider/voice in *Settings → Genie voice* and test with the **Test voice** button. Optional Fish Audio S2-pro cloud voices need an API key + reference ID in Settings.
5. **Audio — Music** — needs a ComfyUI music workflow (Stable Audio Open, AudioLDM, Tango…). `workflows/audio.json` is a placeholder; replace it with your exported workflow (see below).
6. **Stock Footage** (optional) — add `PEXELS_API_KEY` and/or `PIXABAY_API_KEY` in `.env.local` or Settings to enable stock footage search and download as a supplement or fallback for ComfyUI-generated clips.
7. **Video Upload** (optional) — add `UPLOAD_POST_API_KEY` to auto-publish generated videos to TikTok, YouTube Shorts and Instagram Reels.

## Using your own ComfyUI workflows (recommended for music/audio)

1. In ComfyUI, build the graph you want and run it once to confirm it works.
2. Right-click the canvas → **Save (API Format)**.
3. Save the JSON into `workflows/audio.json` etc. (or paste it straight into the **Custom Workflow** tab).
4. Optionally keep placeholders `{{prompt}}`, `{{negative}}`, `{{seed}}`, `{{ckpt}}`, `{{vae}}`, `{{steps}}`, `{{width}}`, `{{height}}`, `{{length}}`, `{{unet}}`, `{{clip}}` so the app auto-fills them. Without placeholders, the app best-effort injects your prompt into the first text-encoder, randomizes sampler seeds, and sets checkpoint/vae names.

## How it works

- `src/app/api/generate-text/route.js` — POSTs to Ollama `/api/generate`
- `src/app/api/generate-media/route.js` — loads a workflow template, injects prompt/seed/checkpoint, POSTs to ComfyUI `/prompt`
- `src/app/api/generate-tts/route.js` — text-to-speech via Kokoro/Fish, saves a WAV/MP3 into `public/generated/`
- `src/lib/tts.js` — shared TTS (Kokoro local + Fish Audio), used by the genie voice, audio tab and advert pipeline
- `src/app/api/media-result/route.js` — polls ComfyUI `/history/{prompt_id}`; keeps returning `transient` while ComfyUI is busy instead of erroring
- `src/app/api/asset/route.js` — proxies ComfyUI `/view` so images/video load without CORS issues
- `src/lib/footage.js` — stock footage search and download from Pexels/Pixabay APIs
- `src/lib/videoPipeline.js` — full video composition pipeline: clips + TTS + subtitles + BGM → final video
- `src/lib/subtitles.js` — SRT generation, parsing, and subtitle wrapping utilities
- `src/lib/socialMeta.js` — AI-generated social media metadata (title, caption, hashtags per platform)
- `src/lib/searchTerms.js` — LLM-powered search term generation for stock footage keywords
- `src/lib/aeo.js` — Answer Engine Optimisation: JSON-LD schemas, FAQ, Speakable, content structure helpers
- `src/components/JsonLd.js` — reusable JSON-LD schema components for AEO
- `src/components/FAQSection.js` — FAQ section with structured data for AI answer engines
- The frontend also opens a live WebSocket to ComfyUI (`/ws?clientId=…`) for real-time node/progress feedback; polling is the reliable fallback.

## Configuration

Edit `.env.local`:

```
OLLAMA_URL=http://127.0.0.1:11434
OLLAMA_MODEL=qwen2.5:14b-instruct
COMFYUI_URL=http://127.0.0.1:8188
IMAGE_CHECKPOINT=flux1-schnell-fp8.safetensors
VIDEO_CHECKPOINT=wan2.1_t2v_1.3B_bf16.safetensors
VIDEO_VAE=wan_2.1_vae.safetensors
AUDIO_CHECKPOINT=

# Stock footage (free API keys)
PEXELS_API_KEY=
PIXABAY_API_KEY=

# Video upload to TikTok/YouTube/Instagram
UPLOAD_POST_API_KEY=

# Video composition
BGM_VOLUME=0.15
VIDEO_WIDTH=1920
VIDEO_HEIGHT=1080

# Optional: require a login before anyone can use the studio.
AUTH_PASSWORD=my-secret-password
```

Backend URLs, models and checkpoints can also be changed live in the app's **Settings** panel (saved to localStorage).

## URLs, login & sharing on your network

- Every studio tab is a real URL: `/home`, `/hub`, `/image`, `/social`, … so you can deep-link, bookmark and use forward/back.
- Set `AUTH_PASSWORD` in `.env.local` (or in **Settings → Public access**) and restart — visitors are asked to sign in before anything loads. Generation still runs on this PC — the browser only talks to the app.

## Video Pipeline Features

The app includes a full video composition pipeline adapted from MoneyPrinterTurbo patterns:

- **Stock footage sourcing** — search Pexels/Pixabay for relevant HD clips, auto-download and deduplicate
- **Subtitle overlay** — generate SRT from script, burn in with configurable font, position, colour, outline
- **Background music mixing** — mix BGM tracks with configurable volume and fade-out
- **Video composition** — assemble clips, resize to target aspect, overlay subtitles, mix audio
- **Social metadata** — AI-generated titles, captions and hashtags for TikTok/YouTube/Instagram
- **Auto-publish** — upload finished videos to TikTok, YouTube Shorts and Instagram Reels
- **Batch generation** — create multiple video variations for A/B testing

## Answer Engine Optimisation (AEO)

The app includes built-in AEO features to optimise content for AI answer engines (ChatGPT, Perplexity, Google AI Overviews):

- **JSON-LD Schema components** — Organization, Article, FAQ, Product, HowTo, BreadcrumbList, Speakable
- **FAQ Section** — expandable FAQ with structured data for AI citation
- **Speakable markup** — marks content sections for voice assistant readout
- **Answer-first content** — helpers to structure content with direct answers in the first paragraph
- **SEO audit with AEO checks** — audits now flag missing FAQ schema, Speakable markup, and answer-first structure
- **llms.txt** — AI-friendly site overview at `/llms.txt` for LLM crawlers
- **robots.txt** — explicitly allows GPTBot, PerplexityBot, ClaudeBot, Google-Extended

## Troubleshooting

- **"Cannot reach Ollama"** — start it (`ollama serve`) and make sure the model is pulled.
- **"Cannot reach ComfyUI"** — start ComfyUI first; check the port in Settings.
- **"ComfyUI rejected the workflow"** — your template references nodes/models that aren't installed. Read the error text, then replace the workflow via the Custom Workflow tab or `workflows/*.json`.
- **TTS error** — make sure `pip install kokoro-onnx` ran and `kokoro-v1.0.onnx` + `voices-v1.0.bin` exist in `voices/`.
- **No output appears** — check ComfyUI's console for errors and confirm the workflow's final node saves a file (SaveImage / SaveWEBM / audio save node).
- **FFmpeg errors** — make sure FFmpeg is installed and in your PATH, or set `FFMPEG_PATH` in `.env.local`.

## Connecting TikTok
Follow these steps to connect your TikTok account:
1. Go to Settings > Social Media Integration.
2. Click 'Connect' next to TikTok.

## Configuring PCPitstop Feed
1. Go to Settings > Community Integration.
2. Enter the URL and directory for your PCPitstop feed.

## Asset Management Recommendation

Consider implementing a Content Delivery Network (CDN) for large static asset folders like `public/generated` and `public/uploads` to improve loading performance and reduce server load. Additionally, explore image and media optimization strategies (e.g., compression, responsive images) for assets stored in these directories.

