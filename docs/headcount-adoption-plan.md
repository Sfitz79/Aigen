# headcount (cbrock84) — adoption plan for aigen / PCTechGuy

Source repo: https://github.com/cbrock84/headcount (cloned to `C:\Users\simon\WebstormProjects\headcount`, MIT licence, 16 departments, 172 skills, 184 cited sources).
Cloned: 2026-10-28. This document is the decision record; nothing is auto-imported.

## 1. Verdict — can we use it?

Yes, but selectively and with adaptation. Three facts settle it:

1. **Licence**: MIT (Copyright (c) 2026 Chris Brock). Free to use, adapt, redistribute. No attribution obligation beyond licence text, but we keep credit in this doc.
2. **Format**: skills are `SKILL.md` files with YAML frontmatter (`name`, `description`) plus a body, optionally a `references/sources.md`. This is the same shape used by Codex (`.codex/skills/`) and Grok (`.grok/bundled/skills/`) on this machine, and the body is plain markdown that drops straight into an OpenCode agent file. No build step required to consume a single skill.
3. **Two adaptation costs** (do not skip):
   - **US English vs UK English.** headcount is explicitly US-English (its own CI enforces US spelling). Our brand is UK English (`customised`, `optimised`, `colour`, £). Every adopted skill must be re-spelled before it touches customer-facing or brand-adjacent output. Internal-only skills (threat modelling, debugging) are lower risk but still normalise.
   - **US-centric authorities.** Sources cite SEC, FASB, NIST, SOC 2, HIPAA. For PCTechGuy (UK retailer, UK GDPR, ICO, HMRC, FCA-adjacent consumer law) those are reference material, not governing law. Adopted skills must either drop the US source list or replace it with the UK equivalent. Do not let an adopted skill quote US regulation as if it binds us.

## 2. Where it genuinely fills a gap in our roster

Our current agents (`.opencode/agents/`, `.agents/`) cover: CEO/COO (genie), marketing, AEO, citation, carousel publishing, reality-check, multi-agent architecture, Laravel dev, FB lead scout, SEO, Reddit, video scripting, persona building, platform formatting. Missing or thin:

| Gap | headcount department that covers it | Priority |
|---|---|---|
| Finance / unit economics / pricing ROI | `finance` (unit-economics, financial-modeling, pricing-and-packaging in `revenue`) | HIGH — pricing decisions currently unstructured |
| Security (threat model, vuln mgmt, secrets) | `security` (threat-modeling, vulnerability-management, data-protection-and-encryption, incident-response) | HIGH — we just had leaked tokens; public studio on a tunnel |
| Conversion / landing-page CRO | `demand-generation` (landing-page-cro-expert, experimentation, programmatic-seo) | MEDIUM-HIGH — pctechguyonline.com conversion unmeasured |
| Customer experience / 5-star protection | `customer-experience` (voice-of-customer, support-operations, escalation-management) | MEDIUM — protects the 100% 5-star reputation |
| Sales / pricing & packaging for SaaS | `revenue` (pricing-and-packaging, retention, activation, revenue-operations) | MEDIUM — Optimizer + Crimson OS are SaaS-ish |
| Dev quality (TDD, code review, debugging) | `technology` (test-driven-development, code-review, systematic-debugging, observability) | MEDIUM — we have laravel dev + multi-agent arch only |
| Legal / UK GDPR / contracts | `legal-risk` (privacy-and-data-protection, regulatory-compliance, contract-review) | MEDIUM — terms, GDPR, supplier contracts |
| Data / BI / metrics | `data-analytics` (business-intelligence, quantitative-analysis) | LOW-MEDIUM |
| Process / SOPs / vendor mgmt | `operations` (process-design, vendor-management, quality-management) | LOW-MEDIUM |
| Project mgmt | `pmo` | LOW |
| People / HR | `people` | NOT NEEDED (solo operator + AI) |
| Corporate strategy / M&A | `corporate-strategy` | NOT NEEDED now |
| IT ops / infra | `it-operations` | PARTIAL — cloud admin useful, rest is enterprise IT |
| Marketing (content/brand) | `marketing` | COVERED by marketing-master; use as reference only |

## 3. Integration method (how we actually use them)

Do **not** bulk-import. 172 skills, US English, US regulators — bulk import would violate brand integrity and drown signal.

Instead, adopt **one skill at a time**, as an OpenCode agent:

1. Pick a skill that fills a named gap above.
2. Read the full `SKILL.md` + `references/sources.md`.
3. Create `.opencode/agents/<slug>.md` following our existing agent file style, rewriting in UK English and PCTechGuy context, dropping or UK-replacing the US source list, and keeping the "Never" block (that is the value).
4. Register in `opencode.json` under `agent` (mode: subagent, permissions).
5. Add a matching entry to `.agents/` for the Codex harness.
6. Add the skill to `.grok/bundled/skills/` only if we want it in Grok sessions.
7. Verify with `opencode agent list` / a real invocation before claiming it works.

For Claude Code / Codex users, the alternative is to install whole departments as plugins (`/plugin marketplace add cbrock84/headcount` then `/plugin install <dept>@headcount`) — but we have no `claude` CLI on this machine, only `opencode`, so that path is not available here. The skill files are still consumable by Codex (`.codex/skills/`) by copying a department's `skills/` tree.

## 4. First adoption (done in this pass)

Three agents created, adapted to UK English + PCTechGuy context, registered in `opencode.json`:

- `security-reviewer` — from `security:threat-modeling` (+ vulnerability-management). Reviewer-class, read-only. Protects the public studio, secrets handling, and customer data flows.
- `finance-analyst` — from `finance:unit-economics` (+ pricing-and-packaging from `revenue`). For pricing, ad-spend ROI, and per-build profitability.
- `customer-experience` — from `customer-experience:voice-of-customer` (+ support-operations). Protects the 100% 5-star reputation.

These are the three gaps with the highest blast radius (secrets leak already happened; pricing is unstructured; reputation is the moat). The remaining gaps are queued, not done — see §5.

## 5. Queued (not done this pass)

- `demand-generation:landing-page-cro-expert` + `experimentation` → conversion agent (needs GA4/GSC data wiring first).
- `technology:test-driven-development` + `code-review` + `systematic-debugging` → fold into laravel-senior-developer / multi-agent architect prompts rather than a new agent.
- `legal-risk:privacy-and-data-protection` → UK GDPR terms/cookie policy agent (before any B2B Crimson OS contracts).
- `revenue:pricing-and-packaging` → separate SaaS pricing pass for Optimizer + Crimson OS.
- `data-analytics:business-intelligence` → only after we have a real metrics store (Matomo is wired; needs dashboards).
- `operations:process-design` + `vendor-management` → SOPs for build/fulfilment once volume justifies.

## 6. What we explicitly will NOT adopt

- `people`, `corporate-strategy`, most of `it-operations` (enterprise IT), `pmo` (heavy process) — overkill for a solo operator + AI workforce; would add noise.
- Any skill's US source list verbatim. Replaced or dropped.
- Any skill's US spelling. Re-spelled.

## 7. Maintenance

- headcount is actively maintained (89 commits, weekly source link checks). Re-pull `git pull` in the clone before adopting more, and re-read the skill — sources get re-checked weekly upstream.
- If a skill is updated upstream, diff and re-adapt; do not overwrite our adapted version blindly (we lose UK adaptation).
- Record adoptions here (append to §4) so the roster stays auditable.

## 9. First exercise of the adopted agents (2026-10-28)

`security-reviewer` was invoked against `src/proxy.js` and returned a 12-finding threat model with verdict "fix-before-merge" (see the agent session output). Two findings were fixed and verified in this pass:

- **F1** — `isPublic()` prefix match lacked a path boundary, so `/api/health` also matched `/api/healthfoo`. Fixed with boundary-aware matching (`pathname === p` or `pathname.startsWith(p.endsWith('/') ? p : p + '/')`). Verified: `npm run verify:auth-gate` still passes (41/0).
- **F2** — `POST /api/health/storage` was unauthenticated and triggered real Neon writes. Fixed: `requireAuth(request)` at the top of POST; GET stays public. No unauthenticated caller depended on it (heartbeat only references it in a comment).
- **F9 / F12** — login password compare and cron secret compare converted to constant-time (matching the existing `matchesBearerToken` style).

Verification: `npm run build` → "✓ Compiled successfully" (13.9s then 17.0s); `npm run verify:auth-gate` → 41 passed, 0 failed. Remaining findings (F3–F8, F10, F11) are accepted/owner-gated or queued per the threat model's follow-up table.

`customer-experience` was invoked on the standing marketing promises and returned a CX review with a veto list of 13 claims. Highest-risk promise: "2-year warranty" — internally contradicted by `llms.txt` line 113 (which forbids quoting a fixed multi-year term), overstated as "industry-leading" vs competitors' 3-year, and legally exposed under the Consumer Rights Act 2015 (up to 6 years final right to reject, 6-month burden of proof on seller). "Free delivery" and "free build" flagged as overclaims (delivery/build cost is folded into the price — `apex-4k-3-storyboard.json` already records this). "Maximum FPS per pound" flagged as unverifiable superlative. Recommended rewrites provided; CX sign-off gate on the marketing draft queue proposed as a standing rule. No files edited (review only).
