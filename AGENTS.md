<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Genie's Hard-Won Rules (added 2026-09-28 after a run of preventable mistakes)

These are not style preferences. Each one is a mistake I actually made on a live,
revenue-bearing system, and each cost real time or nearly caused real damage.
They outrank convenience. When a rule here conflicts with "just get it done",
the rule wins.

## 1. Measure data quality through the code path that will USE it
I declared "72% of the catalogue is unidentifiable" by testing the `name` field,
then nearly deleted every GPU, RAM and storage row. The consumer read
`specs.chipset` / `specs.capacity`, which were fully populated — GPU was 306/306
recoverable, not 9.
- Before claiming a data defect, identify the **exact reader** in the code and
  measure against **every field it could read** (all columns + all JSON spec
  keys), not the first field that looks plausible.
- "Empty" is not the same as "unusable". Check the dedicated columns too:
  `components.wattage` held wattage for 282/287 PSUs, making my "cannot identify
  PSUs" claim false.

## 2. Never make a DESTRUCTIVE write from a single-field or single-sample conclusion
Quarantine, deactivate, delete, deactivate-by-default — all gated behind:
- (a) measured against production data, not a guess or a 3-row sample,
- (b) cross-checked against every field the consumer actually reads,
- (c) a dry-run report I have read and can defend.
Getting this wrong deletes sellable products and can empty a category.

## 3. Windows PowerShell mangles JSON and quotes passed to native executables
`curl.exe -d $json` stripped the double quotes, so Byparr received malformed JSON
and returned `JSONDecodeError` / HTTP 500 — an error that looked like a server
bug but was entirely mine. It has now broken three separate calls (Byparr twice,
`artisan tinker` once).
- Use `Invoke-RestMethod -Body ($obj | ConvertTo-Json) -ContentType 'application/json'`,
  or write the payload to a file and post the file.
- **When a JSON/parse error appears to come from another service, suspect this
  shell before suspecting the service.**

## 4. Verify API response shapes from a live payload, never from memory
I read Byparr's `message` field (a 7-char status string) and concluded the fetch
was broken. The real page — 183,581 characters — was in `solution.response`.
- Before writing a client, make one real call and **dump the actual top-level
  keys and value lengths**. Do not assume a conventional shape.
- **A green health endpoint proves nothing about the real endpoint.** Byparr
  answered `/health` 200 while every `/v1` POST returned 500.

## 5. Silent fallbacks must announce themselves; the happy path must fail loudly
A one-character bug (a missing `.` when rebuilding `...aa97be20.1600.jpg`)
produced HTTP 403 on every attempt, and the code silently fell back to the 256px
thumbnail. Every image "succeeded" at the wrong quality for several iterations.
- Any fallback that changes the quality/completeness of a result must log a
  warning naming the fallback taken.
- Treat 403/404 on a **constructed** URL as "you built it wrong" first. Log the
  candidate list when a preferred variant fails.
- A green result that is quietly worse than intended is a failure, not a pass.

## 6. Fail-open is never safe for a customer promise
`gpuPerformanceTier()` returned `0` for an unrecognised card and the band gate
treated `0` as "no opinion" and **allowed** it into the 1080p band. An unknown
card therefore inherited whatever the customer was promised.
- Any gate enforcing a guarantee must fail **closed**. Unknown must never equal
  permitted.
- Prefer an explicit low-but-real classification over silence.

## 7. Local SQLite is not production Postgres — verify on the real DB
`where('active', 1)` works in SQLite (tinyint) and throws
`SQLSTATE 42883: operator does not exist: boolean = integer` on Postgres.
Three separate production-only defects got through a passing SQLite suite.
- Any band/tier/compatibility/pricing change must be re-verified against Neon
  before it is trusted. If the assertion is "this is a data-dependent
  guarantee", a Neon-backed test fixture is mandatory, not optional.

## 8. Assert what you verified; retract what you got wrong
Overstating a defect is as damaging as hiding one, and it burns the Boss's time
and credibility. State the measured number, the method, and the sample. When a
claim turns out wrong, say so plainly and immediately — do not quietly revise
it and move on.


# Agent Ecosystem & Self-Improvement Architecture

All agents across **pctechguyonline.com** and the **aigen-studio** ecosystem are granted full autonomous access to:

1. **Live Web Access**: Real-time web search and deep research to monitor UK GPU/CPU street prices, stock levels, competitor promotions (Scan, Overclockers UK, CyberPowerPC, PC Specialist), tech news, and gaming sentiment.
2. **AI Knowledge Databases**: Direct integration with the Brand Brain (`public/content/brand-knowledge.json`, `docs/`, `src/lib/knowledge.js`), Product Portfolio (`public/content/projects.json`), CRM Leads Pipeline (`public/leads/leads.csv`), and Web Intelligence (`public/content/web-intelligence.json`).
3. **AI Model Data & Tooling**: Local Ollama LLM models, ComfyUI visual generation pipelines, Kokoro TTS voice synthesis, and Model Intelligence benchmarks (`public/content/model-intel.json`).
4. **Available APIs for Self-Improvement**: Application endpoints (`/api/genie/chat`, `/api/rd-scout`, `/api/knowledge/models`, `/api/knowledge/raw`, `/api/agents`, `/api/schedule`, `/api/leads`) to autonomously discover product/market gaps, evaluate quality, and continuously improve skills and deliverables.
