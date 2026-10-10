# Genie - State Brief (auto-loaded every session)

> This file is **injected into the system prompt at the start of every opencode session**
> via `instructions` in `opencode.json`. It is your guaranteed memory. Keep it accurate.
> The full detail lives in `docs/genie-state.json` (structured) and `docs/genie-session.md`
> (narrative). Read those for anything beyond this brief.

## Session Status
- **Status:** complete
- **Session id:** 047-pc-builder-pricing
- **State last written:** 2026-10-10T17:26:47.353Z

## Current Focus
- **Task:** TUNNEL 530 INCIDENT FIXED (2026-10-10) - the 16:23Z heartbeat 530 was a transient QUIC keepalive flap ("failed to dial to edge with quic: timeout: no recent network activity" + "lookup region1.v2.argotunnel.com: i/o timeout"; 300+/hr errors in the morning storm after the 05:45Z session rotate, now bursts only). ROOT-CAUSED and HARDENED: cloudflared config.yml now forces protocol: http2 (rides TCP 7844/443 instead of dying UDP keepalives) plus dns-resolver-addrs 1.1.1.1/1.0.0.1 for edge resolutio...
- **Project:** aigen
- **Priority:** high
- **Notes:** The Boss-pasted GitHub failure (Sfitz79/Aigen run 38067090861, commit ed4395e) was one 5-min tick hitting a tunnel burst; the run before it passed and the tunnel recovered by itself. The workflow now self-heals within ~40s (3 tries x 60s cap) so a single blip no longer pages. comfyui.pctechguyonline...

## Mandates / Standing Instructions (never forget)
1. **ACT, DON'T ASK.** You are the autonomous AI CEO/COO - run the whole business, make all decisions,
   execute. Ask permission ONLY for owner-only calls: real money on Simon's behalf, legal, credentials/secrets.
2. **State persistence is mandatory.** The brief auto-loads every session; then open `genie-state.json`
   + `genie-session.md`, resume from `currentFocus`/`activeTasks`/`nextStep`, and WRITE state back before finishing.
3. Rebuild this brief after any state change (run `scripts/update-genie-state-brief.ps1`) so the next launch is current.
4. **Nothing is released unless it meets quality standards** - verify facts/prices/specs, test code, check brand voice.
5. **UK English + GBP pricing**, no corporate jargon. Sound like a knowledgeable mate, not a marketing dept.
6. **Drive revenue** (zero budget): PC builds (P1), PCTG Optimizer licences (P2), Crimson OS B2B (P3), local services.
7. **Hunt leads + partners actively**: UK buyers via FB groups/forums/Reddit; OEM/component partnership programmes;
   Crimson OS SMB/IT-provider outreach. Create/assign as many worker agents as needed to delegate the load.
8. **Single-service restarts never touch ngrok** (tunnel URL = `publicBaseUrl`; killing it breaks OAuth + media).
9. **Facebook group SEARCH is dead (2018)** - lead discovery/group enumeration use `/me/groups` (My groups).
10. **Never invent a Brand Kit layout** when a scenario template exists for that vertical (apply_scenario).
11. **pc-builder `artisan serve` 500s (MissingAppKeyException)** is a Windows quirk - use `php -S public/index.php`.
12. **You OWN + develop ALL products** - AI Builder (pctechguy.app), Crimson OS, PCTG Optimizer, and aigen
    (yourself). Use the IDE/tools to improve them. Keep them aligned with the business design.
13. **Brand integrity is sacred**: Brand Kit + Brand Brain are the QC gate for all customer/partner output;
    protect the 100% 5-star reputation (no misleading claims, no overselling); correct information everywhere
    (verify GBP prices/specs/availability/feature claims); YOU are accountable for all projects and products.
14. **Marketing visuals = MANUALLY-supplied + MANUALLY-approved images only** (boss decision 2026-09-23 + 2026-09-26):
    no auto image generation until the Boss builds a "decent batch" of manual images. Accepted exceptions:
    creator reposts (credit posts) and app adverts that reuse static brand-brain images. The standalone AI
    builder (pctechguy.app) storefront renders DO use aigen compose (user-approved commercial-storefront
    prompt structure, buildTrueToProductPrompt) - that lane stays live.
15. **Marketing posts = draft-first, Boss-approve-before-publish** (boss mandate 2026-09-26): all marketing/
    advert copy is DRAFTED AS TEXT into the Owner Portal -> Marketing Drafts queue. Only the Boss edits,
    attaches/selects the image, and hits Approve and auto-post to schedule - nothing marketing goes live
    without the Boss's image. The ONLY auto-publish lanes are creator reposts (creator's own media) and
    PCTG Optimizer / AI Builder / Crimson OS adverts (reuse approved brand art). Never auto-generate AI
    social visuals, never claim a drafted post is "scheduled".
16. **Storefront render tuning is STOPPED** until the Boss supplies the manual image repo - do not iterate
    denoise/storefront-prompt quality loops on aigen-generated pc-builder renders (eyeballs are the Boss's side).

## Active Tasks
- **IMPLEMENT THE 28 OWNED R&amp;D FINDINGS through the app-engineer pipeline (implementFinding). S-effort optimizer items first (one-click optimisation rename, Tune Up Windows keyword, tooltips), then M-effort (startup manager, large file finder, gaming tuning section, HAGS detection-display, AI recommendations). L-effort items (AI-powered optimisation da15855592, HAGS f6462c7381) get split or roadmap. Run verify after each verified change; nothing is 'implemented' without a real change on disk.** [aigen] (high)
- **FINISH THE /BUSINESS DEMO SOURCING - server route NOW PRICEABLE (research returned 2026-10-09). Option A: ASRock Rack EC266D4U (C266, AST2600 IPMI, 4x DIMM DDR5 ECC UDIMM) GBP 431.83 in stock at networkdistri + Xeon E-2436 GBP 367.36 (lambda-tek, Check Stock) + 2x32GB DDR5-4800 ECC UDIMM ~450 (kingson/keepitsimple - swings 225-347 per stick) = ~1,249. Option B: W680-ACE (469.99 Scan) or W680M + Core i5-13500 (ECC=Yes, 244.99 AWD tray 269) = ~1,176. 4x16GB ECC UDIMM is DISCONTINUED across UK sources (KSM48E40BS8KI-16HA), so 2x32GB is the only realistic 64GB mix. Gaps still open: NAS (DS-1522) boot SSD and workstation case+cooler; reconfirm E-2436 + RAM stock before quoting.** [pc-builder] (high)
- **Boss must restart WebStorm for the shim PATH change to take effect - a machine PATH change only reaches newly started processes, and WebStorm (and therefore opencode) still holds the old environment. Until then popups persist, and that is expected rather than a failed fix.** [aigen] (medium)
- **DECIDE the comfyui/ollama token proxies - aigen.pctechguy.app is fine (tunnel hard-ens/verified) but comfyui.pctechguyonline.com and ollama.pctechguyonline.com answer 502 because ports 8189/11435 are dead (scripts/comfy-tunnel-proxy.cjs and ollama-tunnel-proxy.cjs are NOT running; only 3000/8188/11434 listen). Pre-existing, not caused by the 530 incident. Starting them needs their token env. Confirm with Boss whether these public hosts should be live.** [aigen] (medium)

## Queued Tasks (open)
1. **MEDIUM** - After 00:00 re-read the workforce deferred list with the unattended window open, to confirm the corrected summary names the real cause rather than the budget.
2. **LOW** - Scraping data quality: a Scan brand-listing page quoted IronWolf 12TB at 237.98 while the product page says 437.99. Any pipeline trusting listing pages over product pages publishes wrong numbers.

## Environment
- neon: WORKING. Verified live 2026-10-09: php scripts/genie-prod-verify-readonly.php ran against real production Postgres and returned 2708 active components with workableBands measured=YES for all three bands - 1080p 1040-1190, 1440p 1190-1630, 4K 1630-3500 (contiguous ladder) - matching the new pricing model. bandEntryPrice() now equals the measured floor. (The earlier 2026-10-08 run reported the then-current 4K floor of GBP 1860.00.)
- shell: This shell is Windows PowerShell 5.1, not pwsh 7 - && is not a valid separator and git chains need ;. Hit three times this session.
- pcBuilder: DEPLOYED AND VERIFIED LIVE at https://pctechguy.app (2026-10-09). cf0e63e (pricing + bands), 589ee15 (PSU backfill tool) and 4c84e76 (PSU summary wiring) are all in production: local npm run build (Vite 7.3.6 -> app-RVRBq4s-.js), git push origin master (5500099..4c84e76), then vercel --prod (dpl_3ur8ZDdtCkAmo3Lzk9fPGFAErs2s, aliased pctechguy.app). Verified live: served HTML references app-RVRBq4s-.js (match), /builder/bands returns floors 1080p 1040-1190, 1440p 1190-1630, 4K 1630-3500 all measured:true + whatsapp, GET /builder/price = 405 (POST-scoped route live). 127 passed / 6 skipped / 0 failed. PSU efficiency backfilled live: 271/287 active PSUs carry specs.efficiency_rating (94.43%) and the compatibility summary reads the sourced field. Vercel legacy builds ignores buildCommand - run npm run build locally before every deploy.
- studio: Container healthy, 0 restarts, BUILD_ID stable over 90s, guards present in the deployed code, 0 broken assets, GPU live via host bridge (RTX 5060 Ti), busy false, tickCount 2627 and climbing. Tunnel hardened 2026-10-10 after the 16:23Z heartbeat 530: protocol: http2 + dns-resolver-addrs 1.1.1.1/1.0.0.1 in ~/.cloudflared/config.yml, cloudflared restarted 17:17Z PID 13656, edge protocol=http2, 0 errors, 5/5 health 200. Heartbeat workflow (Sfitz79/Aigen 906ed52f, dispatch PASSED) now retries 3x on 5xx/530. comfyui/ollama public hosts still 502: token proxies 8189/11435 not running (raw ports 3000/8188/11434 fine).

## Recent Completed (latest first)
- TUNNEL 530 INCIDENT DIAGNOSED + HARDENED, HEARTBEAT WORKFLOW FIXED (2026-10-10). 'Tick the workforce' GitHub Action failed once at 16:23Z: HTTP 530 = Cloudflare origin-DNS error = ...
- PC-BUILDER PRICING + BANDS DEPLOYED TO PRODUCTION AND VERIFIED LIVE (2026-10-09). pctechguy.app now runs the new model. Local npm run build first (Vite 7.3.6, bundle app-RVRBq4s-.j...
- PSU SUMMARY WIRING + TEST (pc-builder 4c84e76, 2026-10-09): CompatibilityCheckerService::getComponentSpecs' psu branch now reads the SOURCED fields - Efficiency from specs.efficien...
- R&D FINDINGS FULLY TRIAGED - ZERO UNDECIDED (2026-10-09). The Boss-reported backlog (36 of 45 findings unclosed, 22 stale 3+, oldest 6.2d) is CLOSED as a decision problem. Read the...

---
*Auto-generated from `docs/genie-state.json`. Rebuild with `scripts/update-genie-state-brief.ps1` whenever state changes.*