# Revenue Operations — Business State (single source of truth)

> Auto-view of PcTechGuyOnline revenue ops as of **2026-09-21**. Consolidates live
> state from the Studio (.local/* + public/leads), the Genie state file, and today's
> outreach quality-gate work. Read this for "what's the business state right now?"
> then drill into the specialised docs for depth.

## 1. Revenue engines (priority order)

| # | Engine | Status | What's live | Owner dependency |
|---|--------|--------|-------------|------------------|
| P1 | Custom gaming PCs / parts (core) | ACTIVE | Buyer-intent leads staged, market pulse refreshed, builder embedded, advert pipeline | None moving now |
| P2 | PCTG System Optimizer licences | STAGED | Licence plays doc, no sales yet | Product pitch outbound |
| P3 | Crimson OS B2B | STAGED | B2B targets + outreach pack ready | Simon sends applications |
| — | Local services / repair | — | Brand assets, service lines defined | — |

## 2. Lead pipeline (the demand side)

- **Leads file (`public/leads/leads.csv`):** 58 rows filed (incl. 17 still ranked/worked).
- **Workforce lead sweep:** last run 2026-09-20 18:37 — scanned 105 posts, 0 new (RSS
  feeds scanned; Reddit 0 (OAuth off)); FB groups error (`(#100) nonexisting field (groups)`),
  same Meta scope limitation.
- **Email inbox scan:** configured, scanning every ~30–60m; 80 seen/79 dupes + 1 newsletter —
  the junk is being caught by the `isBulkEmail` gate.
- **IG comment sweep:** no comments on recent posts (normal).

## 3. Outreach engine (the response side)

- **71 staged items total → after today's quality gate: 56 ready, 11 gated as junk,
  4 pre-skipped.**
- Quality gate (NEW 2026-09-21, `src/lib/outreach.js`): `classifyJunk()` flags
  newsletter senders, MIME/CSS scrapes, security notices, no-reply addresses. Owner-portal
  now exposes a **review queue** with per-item Send/Skip/Restore + batch Send approved +
  Re-run gate. Verified end-to-end.
- **Healthy truth:** 56 ready items are ALL `manual` channel (Reddit/forum replies) —
  **0 are currently auto-sendable** (no WhatsApp/Messenger/email contacts awaiting send).
  Reddit connection would enable the 42 Reddit thread replies + 2 intro-comment auto-posts.
- **Brand-critical bug found + fixed (2026-09-21):** the pitch generator was copying
  model numbers as budgets ("RX 6700 XT" → "around GBP 6700", "AM4 in 2026" → "GBP 2026",
  "Ryzen 5 3600" → "GBP 3600"). Fix shipped: budget regex now requires a currency/budget
  keyword, plus a post-generation guard drops any pitch quoting a price that isn't within
  0.5–1.5× the parsed budget. Existing 56 staged messages still contain the baked-in wrong
  figures — they're MANUAL (nothing sent) and now flagged for owner review in the portal
  queue; regenerate/skip before anything can go to Reddit.
- `lastSendAt: null` — **nothing has ever been auto-sent.** Good: avoids junk. But zero
  sends means zero outreach activity yet; Reddit connection + review queue is the unlock.

## 4. Auto-pilot / campaigns

- 15 campaigns generated; last auto-campaign scheduled nothing (0 posts out).
- Duty cycle healthy: market-pulse (24 items, 13 price signals), ideation (65 ideas on
  file), self-plan, partnership-prep all ticking. R&D scout: 60 findings (26 implemented).
- Company standup: 10 departments, 16 members, 0 open tasks, 1 active goal (QA sign-off
  on AI Builder + Crimson OS).

## 5. Distribution channels

| Channel | State |
|---------|-------|
| Facebook/IG/Messenger/WhatsApp/X | CONNECTED (verified) |
| TikTok | Keys set + scope-code fix live; portal scopes + consent pending (owner) |
| Threads | Keys set, consent pending |
| LinkedIn | Keys set, not configured |
| Reddit | Blocked (see blockers) — 56 staged replies waiting |
| HotUKDeals / RSS | Feed scanning live |

## 6. Open blockers (all owner-side, none code-side)

1. **Reddit script app** — IP gate looked lifted (scopes + prefs/apps = 200 today, 2026-09-21),
   but stored client is a web app (password grant → `unauthorized_client`). Simon must create
   a **script app** at reddit.com/prefs/apps, paste id/secret into Studio Settings, and set the
   Reddit username (`PCTG_UK`) in Settings (only password is saved today).
2. **Facebook group leads** — needs FB console whitelist of ngrok redirect + re-consent
   (group discovery is effectively dead at Meta level regardless).
3. **TikTok posting** — portal scopes/redirect registration (owner).
4. **Docker Desktop service stopped** — needed only when running the self-hosted stack.
5. **pc-builder Neon DB** — creds are in Vercel (correct, not missing).

## 7. Knowledge & QC (must-not-break)

- Brand brain, TOS/warranty (docs/tos-warranty.md), competitor ops playbook
  (docs/competitive-executive-operations.md, internal), manual brain (22 entries, valid),
  codebase knowledge (codebase.json repaired 2026-09-21 — one corrupt line was silently
  killing agent coding context).
- Quality bar: UK English, GBP, verified specs/prices, no invented figures. The outreach
  price-hallucination bug is exactly the class of bug QC must catch.

## 8. Today's improvements shipped (2026-09-21)

1. Outreach quality gate (ll junk classified) + owner-portal review/send/skip approval flow.
2. Hallucinated-price generation fixed at source (regex + post-gen guard).
3. `npm run check` (offline integrity) + `npm run check:live` (non-mutating smoke test,
   hardened to not implement findings / run jobs).
4. codebase.json corruption repaired.
5. Reddit block re-probed: IP gate lifted; remaining gap is purely the script-app + username
   (owner-side).
6. **Repricer + price-defence oven baked in (follow-up — all 56 staged messages repriced):
   `repriceReadyMessages()` regenerates any ready message quoting a price that isn't
   defensible against the parsed budget (kills hidden "model-number-as-£" hallucinations
   like £6700/£5600). `parseBudgetFromSnippet()` (shared with generatePitch) now handles
   £1,169.21 decimals, £2k-2.5k ranges and ignores "£30 off" voucher amounts; when a budget
   signal has no parseable figure ("more than £8xx" truncated), pitches must NOT quote any
   price. `sendApprovedItems()` now throws the price gate in front of every send (blocked +
   never sent), not just junk. Owner Portal got a "Reprice check" button + the audit is wired
   permanently into `npm run check` ("no ready message quotes a defensibility-conflicting
   price"). VERIFIED: all 56 ready messages now 0 indefensible-price entries, 19 quote a
   budget-backed price / 37 quote none; `npm run check` PASSED; /owner-portal 200.**

## 9. The one thing to unlock next

**Reddit.** Script-app creation is now likely unblocked (probe today). With a script app +
saved username, 42 Reddit replies + 2 comment auto-posts go live and the 56-manual queue
becomes actionable. Everything else (leads, campaigns, distribution) is healthy or waiting
on one of the owner-side items above.