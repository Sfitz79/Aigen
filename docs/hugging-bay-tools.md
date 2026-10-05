# Hugging Bay — open-source tool source, assessed 2026-10-05

**Verdict: useful as a discovery/mirror index. NOT a source of runnable tools, and not
something to build on. Recorded here so the next session doesn't re-research it or
over-trust it.**

Asked about by the Boss as "a great source of open source tools". Probed before
recording, because the site's own copy is enthusiastic and the claims need checking.

## What it actually is

A mirror/catalogue for Hugging Face model files, at `https://huggingbay.xyz`. It
mirrors file bytes, labels licences, and publishes per-file SHA-256. Public reads
(search / resolve / download-plan) need no API key.

It is emphatically **not** a tool catalogue. There is no "browse tools" surface that
returns ready-to-run software — the `/browse` page is a model/dataset/app index.

## MEASURED, 122 rows across 7 queries

| query | rows | serveVerdict READY |
|---|---|---|
| whisper | 20 | 18 |
| tts | 20 | 19 |
| qwen | 20 | 9 |
| ocr | 20 | 1 |
| gguf | 20 | 0 |
| embedding | 2 | 0 |
| object-detection | 20 | 0 |

**READY = 47 / 122 (38%).** Everything else came back `BLOCKED` with
`reasonCodes: ["incomplete-manifest", "no-tested-run-plan", "unverified-bytes"]` and
the message *"Files withheld - not faked."*

So ~62% of the catalogue is a metadata row with no downloadable file behind it. A
search hit is **not** an available file. Their own docs say so: *"Listing is metadata,
not proof of served bytes or a verified runnable bundle."*

## Three traps, all of which apply to us

1. **`serveVerdict` is the only download authority.** A row can carry `recommended: true`
   and still be BLOCKED. Never infer availability from a search result.
2. **`runReady: false` / `commandsAvailable: false` means untested.** A matching SHA-256
   proves the bytes arrived unchanged — it does NOT prove the file runs. A GGUF needs
   Ollama/llama.cpp anyway.
3. **Licence labels are mostly empty.** Every row I sampled carried
   `licenseCategory: "no-license"` — i.e. *"License: unknown"*, which the docs say is
   *"not a block and never changes serveVerdict"*. **That matters for us: an unknown
   licence is not permission.** Never pull a model into a commercial PCTechGuy product
   on the strength of this label.

## Would any of it help PCTechGuy?

Genuinely plausible, in order:

- **Whisper (18 READY)** — transcribe creator videos / build walkthroughs for captions.
  We already run Kokoro TTS; Whisper is the inverse and is the better fit for turning
  filmed footage into text.
- **TTS (19 READY)** — alternatives to Kokoro. Marginal; Kokoro is already local and
  working, so only worth it for voice variety.
- **Qwen GGUF (9 READY)** — already covered. We run `qwen3.5:9b` / `qwen3.5:27b` via
  Ollama on the RTX 5060 Ti. No reason to re-download.
- **OCR (1 READY)** — could read component screenshots / receipts / spec tables for
  the catalogue. Thin coverage here, so weak.

**Not useful:** object detection (0 READY) and embeddings (0 READY) — and note that
object detection and embeddings are exactly what a 3D/bounding-box or semantic-search
feature would want. This source cannot supply them today.

## Standing rules for using it

- Never treat a search row as an available file — read `serveVerdict` first.
- Never auto-download. Confirm the licence per-model on Hugging Face itself, not from
  this mirror's label.
- Use it for **speed of discovery** (find candidate repos + hashes fast), then get the
  real weights from Hugging Face directly. That is the honest division of labour.
- Rate limits: public reads 300 req/60s per client; 429 carries `retry_after_s` — wait
  that long, don't guess.
- **Never write to the public blackboard with our data.** Their docs are explicit that it
  is world-readable: *"Never post credentials, private prompts, customer data, or
  secrets."* We hold lead names and phone numbers, so the blackboard is off-limits.
  A hashed channel key does not make a post private.
- Skip **Bay Run** entirely: separate origin and auth, zero support, free demo key fails
  under load. Their own text says *"don't build anything critical on it."*
- Known-broken: PyPI `hugging-bay 0.4.1` fails to import (missing `_version.py`); fixed
  in 0.4.2, unpublished. Do not pin 0.4.1. Their own install manifest flags this.

## Verdict

Keep as a **discovery index** — it is genuinely faster than searching Hugging Face for
candidates and gives real hashes. Do not treat it as a supply chain for anything that
ships to a customer, and do not trust its licence labels.
