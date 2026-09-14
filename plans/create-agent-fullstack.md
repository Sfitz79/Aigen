# Create Agent Fullstack - ACTION PLAN (CORRECTED)

**Date:** 2026-09-01
**Status:** PLAN INVALIDATED - NEEDS RECONCILIATION WITH REAL CODEBASE

---

## IMPORTANT CORRECTION

The previously approved plan was written against a **nonexistent codebase**. It referenced
Kotlin files (`AgentController.kt`, `MCP.kt`, `MemorySummary.kt`), role inference, MCP tool
permissions, Redis caching, and connection pooling — **none of which exist in this project.**

**Verified facts:**
- This is a **Next.js / React** application (`aigen-studio`), not Kotlin.
- Zero `.kt` files exist in the repository.
- There is no Kotlin agent backend, no MCP, no Redis, no `inferUserRole` function.
- The project is a **fully local AI marketing studio** for pctechguyonline.com using
  Ollama (text), ComfyUI (image/video), and Kokoro (TTS).

**Conclusion:** The approved plan cannot be implemented as written. It must be replaced.

---

## What ACTUALLY exists for "agents"

The real agent infrastructure in this codebase:

- **`.agents/*.md`** — Agent prompt files (markdown) that define specialized agent roles:
  - `copywriter_social.md` — social media copywriter
  - `persona_builder.md`
  - `platform_formatter.md`
  - `reddit_community.md`
  - `seo_specialist.md`
  - `video_scriptwriter.md`
- **`src/lib/run_social.js`** — CLI runner that loads an agent prompt (`--agent`), generates
  platform-specific content via Ollama, and can publish.
- **`src/lib/autoPilot.js`** — Auto-pilot loop (campaign + publish tick).
- **`src/lib/genieTools.js`** — The "Marketing Genie" tool catalog + dispatcher (23 tools).
- **`src/lib/llm.js`** — Ollama / cloud text generation.

There is currently **no user-facing fullstack (UI + API) feature** to create/manage agents.

---

## Proposed grounded plan: "Create Agent — Fullstack UI + API"

Build the end-to-end agent feature so users can create, list, view, edit and delete agent
prompt files entirely from the app, and run them — instead of hand-editing `.agents/*.md`.

### Backend (API routes)
1. `src/app/api/agents/route.js` — `GET` (list agents) + `POST` (create agent) → writes `.agents/<name>.md`
2. `src/app/api/agents/[name]/route.js` — `GET` (view), `PUT` (update), `DELETE` (delete)
3. Validation: name sanitisation, platform whitelist, reuse existing agent conventions

### Library
4. `src/lib/agents.js` — shared read/write/list helpers + validation for `.agents/*.md`

### Frontend (UI)
5. An "Agents" page under `src/app/` listing agents with create/edit/delete
6. A form to define an agent (name, role, platform guidelines, tone, rules)
7. A "Run" action that calls the existing `run_social.js` flow via an API route

---

## Next step

Pick the interpretation that matches what you want:

1. **Build the fullstack Agent manager UI + API** (the grounded plan above) — my recommendation.
2. Something else — tell me exactly what "create agent fullstack" should do.

The previous plan has been **withdrawn** — please re-confirm the scope before I proceed.
