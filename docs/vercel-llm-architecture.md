# AIGen on Vercel — LLM + Local-Model Architecture Decision

Researched live 2026-09-30. Sources are official Vercel documentation unless stated.

## The problem, stated precisely

`aigen` runs on Vercel (Next.js App Router, Node runtime, Fluid Compute). Several lanes
default to a local Ollama instance on the Boss's machine at `127.0.0.1:11434`.

**A Vercel Function cannot reach `127.0.0.1`.** That address, inside a function, *is the
function's own container*. A request to `http://127.0.0.1:11434` from production does not
reach the laptop — it reaches the lambda, where nothing is listening. This is not a
networking bug and no amount of retrying will fix it. Confirmed empirically: with
`LLM_PROVIDER` unset, the code silently defaulted to `ollama` and produced no usable
output rather than failing loudly.

Consequence: every "local model is free, so use local" instinct is wrong **for production**.
Local Ollama is a *development* dependency. The production dependency must be reachable
from the public internet, always on, or from Vercel's own control plane.

## Measured evidence

`gemini-2.5-flash` via `LLM_PROVIDER=gemini`, tested live in production:

| Call | Result |
|---|---|
| `generateContent`, tiny prompt | HTTP 200 |
| SSE `streamGenerateContent`, tiny prompt | HTTP 200 |
| `/api/generate-text` x4 | 2x HTTP 200, 2x HTTP 502 (upstream 503 "high demand") |
| `/api/gpt/persona` | HTTP 500 — 503 then 429 quota |

A direct small call recovered after ~90 s cooldown. So: **key valid, network valid, model
valid — the failures are upstream capacity and per-minute quota, not our code.** This is
exactly the failure mode a second provider fixes and a retry loop alone does not.

## Options, researched

### Option A — Vercel AI Gateway (recommended primary)

`https://vercel.com/docs/ai-gateway`

- Callable from **any** environment over HTTPS, so it is not Vercel-locked in effect.
- From Vercel it authenticates with **OIDC** — no static API key to store or rotate.
- Provides **provider routing and ordered fallback** in one place, so a Gemini 503/429
  becomes an automatic hop to the next provider instead of a 500.
- Central credentials, request logs, and **budgets** (spend caps) — directly addresses the
  "no runaway LLM spend" requirement.
- Zero markup over provider pricing; BYOK supported.
- OpenAI-compatible endpoint shape, so the client change is small.

Cost: usage-priced per provider, no gateway fee.

### Option B — second hosted provider directly (cheapest fallback)

Add one non-Gemini provider (OpenRouter, Groq, Cerebras, or OpenAI) with its own key and
try it on Gemini 429/503. This is the smallest possible change and needs no gateway.

Cost: a second provider account/key, usage-priced. Weakness: our code owns the fallback
logic, so it must be maintained, and it gives us no central logs or budget cap.

### Option C — always-on VPS running Ollama

A small VPS (Hetzner/Contabo/DigitalOcean, roughly £4–6/month) running `ollama serve`
behind a reverse proxy with a bearer token and TLS. Vercel calls it over HTTPS.

Pros: unlimited local-ish inference, no per-token cost, no vendor rate limit.
Cons: real monthly cost (we are otherwise near-zero-budget), you maintain patching,
TLS, uptime and auth; cold model load after idle; a VPS outage becomes a product outage.

### Option D — tunnel the Boss's laptop (development only, NOT production)

| Tool | Reality |
|---|---|
| **Cloudflare Tunnel** | Free, any port, custom domain, `cloudflared` makes an outbound connection so CGNAT is irrelevant. ToS §2.8 restricts disproportionate non-HTML serving — fine for LLM JSON, not for media. Free/Pro caps proxied **uploads at 100 MB**. Cloudflare terminates TLS, so it can read traffic — put an auth policy in front. |
| **Tailscale Funnel** | Ports **443, 8443, 10000 only**, `*.ts.net` hostnames only (no custom domain on free), TLS-only, "non-configurable bandwidth limits", 3 funnel nodes/tailnet. **Wrong tool for a production API dependency.** |
| **ngrok** | Already running for the local ops engine. Free tier gets an ephemeral/random host and aggressive rate limits — unusable as a production endpoint. |

Any tunnel makes the laptop a **single point of failure that only exists while Simon's
machine is powered, awake, un-sleeping, and online**. That is not a production dependency.
It is fine as a developer convenience and for the pc-builder 3D render lane.

## Decision

1. **Production LLM = Vercel AI Gateway as the router**, with Gemini primary and at least
   one further provider in the fallback chain. Zero extra fixed cost, removes the single-
   provider outage class, gains budgets and logs.
2. **Local Ollama stays a development default only.** If `LLM_PROVIDER=ollama` is reached in
   production, it must fail *loudly and legibly* ("Ollama is unreachable from Vercel") and
   never silently return empty output. Silent-empty is how this defect hid.
3. **No tunnel becomes a production dependency.** Keep ngrok/cloudflared for local ops.
4. **VPS Ollama (Option C) is deferred** and revisited only if gateway + fallback costs ever
   exceed roughly £6/month of inference, which is unlikely at current volume.
5. **Persona must never 500.** A labelled deterministic persona is acceptable for an
   internal marketing tool; an opaque 500 is not. Note the asymmetry with my own rule
   #6: fail-closed applies to *customer promises* (pricing, specs, FPS guarantees), not to
   an internal draft generator. A degraded result must say so in its own payload.

## Vercel platform limits worth knowing (measured from docs, 2026-09-30)

| | Hobby | Pro |
|---|---|---|
| Function max duration | 300s (hard max) | 300s default, **800s** max, **1800s** beta |
| Memory | 2 GB | 4 GB |
| Function bundle | 250 MB | 250 MB (500 MB Python, 5 GB "large functions") |
| Regions | single (`iad1`) | multi-region, up to 3 |

- Exceeding duration returns **504 `FUNCTION_INVOCATION_TIMEOUT`**, not a 500 — so a
  genuine timeout and a genuine bug are distinguishable by status code.
- Vercel's own guidance for AI apps is **stream**, and use Vercel Workflow for anything
  longer than a single request. Our SSE path already matches the streaming advice.
- Duration precedence when tuning is: function code `maxDuration` > `vercel.json` > dashboard
  > Fluid Compute defaults. Setting it in two places at once is a silent-conflict trap.
- `/tmp` is per-instance and ephemeral, so it is a valid runtime scratch area and an invalid
  persistence layer. That is why the filesystem routes now write there — it stops the 500s
  without pretending the data survives.
