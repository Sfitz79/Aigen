# Genie - State Brief (auto-loaded every session)

> This file is **injected into the system prompt at the start of every opencode session**
> via `instructions` in `opencode.json`. It is your guaranteed memory. Keep it accurate.
> The full detail lives in `docs/genie-state.json` (structured) and `docs/genie-session.md`
> (narrative). Read those for anything beyond this brief.

## Session Status
- **Status:** complete
- **Session id:** 047-pc-builder-pricing
- **State last written:** 2026-10-09T16:40:00.000Z

## Current Focus
- **Task:** PC-BUILDER PRICING MODEL + PUBLISHED BAND RE-MEASUREMENT - the build under review now charges parts + GBP 250 build & delivery + 5% margin + 3% PayPal as one all-in total, and every published band was re-measured against live Neon and moved down to match. Two live double-charge bugs fixed.
- **Project:** pc-builder
- **Priority:** high
- **Notes:** Boss directive: charge the price we publish, and show the customer ONE number. Pricing now: total = (parts + GBP 250 build & delivery) x 1.05 margin / 0.97 merchant, replacing the bare +10% margin. TWO LIVE BUGS double-counted the folded GBP 250: BuilderController::price() showed System 1,504.35 but...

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
- **BUILD AND COMMIT. The Owner Portal fix, its proof script, the new check.mjs section-10 invariants, the package.json verify:draft-publish gate, and the src/proxy.js chunk-4475 matcher fix are all still UNCOMMITTED alongside unrelated dirty files. Run npm run build before committing - the approve path is a customer-facing button and the proxy change touches every request. Stage by hand; do not sweep in .idea/*, public/content/model-intel.json, scripts/install-workforce-heartbeat.ps1, scripts/local-studio-tunnel.mjs, src/lib/config.js, src/lib/buildRef.js, src/lib/genieTools.js, src/lib/mediaUrl.js, src/lib/runtimeStore.js, src/components/studio/StudioContext.js or deployment/self-hosted/docker-compose.yml.** [aigen] (high)
- **COMMIT THE PC-BUILDER PRICING + BAND CHANGES. The working tree holds the new pricing model, the two double-charge fixes, the collapsed single-total UI, the re-measured RESOLUTION_BANDS, the updated tests/probe and the landing-slider fix - all uncommitted in pc-builder. Run php artisan test (expect 124 passed) and npm run build before committing.** [pc-builder] (high)
- **Boss must restart WebStorm for the shim PATH change to take effect - a machine PATH change only reaches newly started processes, and WebStorm (and therefore opencode) still holds the old environment. Until then popups persist, and that is expected rather than a failed fix.** [aigen] (medium)
- **Cloudflare tunnel logged repeated "lookup region1.v2.argotunnel.com: i/o timeout" before shutdown - confirm the studio tunnel is still stable after the restart, since both public hosts depend on it.** [aigen] (low)

## Queued Tasks (open)
1. **MEDIUM** - PSU efficiency backfill on production Neon is now UNBLOCKED and verified: 287 active PSUs, 265 with specs IS NULL or empty, 0 with efficiency_rating. The scrape supplies 3245 values across 6 tiers. Only the data write remains; it is additive (filling a null specs field with a value the scrape already carried) and reversible.
2. **HIGH** - Xeon E-2436 on ASUS PRO WS W680M-ACE SE is still unconfirmed BY THE MANUFACTURER. The ASUS spec pages (US, UK and the manual PDF) list only Core 14th/13th/12th gen, Pentium Gold and Celeron - Xeon E-2400 is NOT named, and ASUS says to refer to the CPU support list on asus.com. This is a manufacturer question, not a price question.
3. **MEDIUM** - Finish business demo sourcing. NAS verified subtotal 2585.87 blocked only on the boot SSD; workstation 7649.92 blocked on case + cooler. The SERVER IS NOW PRICEABLE - see the ECC retraction - but blocked on the CPU pairing above, and 2x32GB ECC UDIMM at 1319.99 each is 2639.98 for 64GB, which alone dwarfs the CPU+board at 848.26.
4. **MEDIUM** - After 00:00 re-read the workforce deferred list with the unattended window open, to confirm the corrected summary names the real cause rather than the budget.
5. **LOW** - Scraping data quality: a Scan brand-listing page quoted IronWolf 12TB at 237.98 while the product page says 437.99. Any pipeline trusting listing pages over product pages publishes wrong numbers.
6. **LOW** - Wire the psus modular and form_factor fields now written by the seeder, and replace CompatibilityCheckerService.php:228 demo-key efficiency lookup (always N/A) with the sourced field.

## Environment
- neon: WORKING. Verified live 2026-10-09: php scripts/genie-prod-verify-readonly.php ran against real production Postgres and returned 2708 active components with workableBands measured=YES for all three bands - 1080p 1040-1190, 1440p 1190-1630, 4K 1630-3500 (contiguous ladder) - matching the new pricing model. bandEntryPrice() now equals the measured floor. (The earlier 2026-10-08 run reported the then-current 4K floor of GBP 1860.00.)
- shell: This shell is Windows PowerShell 5.1, not pwsh 7 - && is not a valid separator and git chains need ;. Hit three times this session.
- pcBuilder: 5500099 live at https://pctechguy.app. 124 passed / 6 skipped / 0 failed. Pricing is now (parts + GBP 250 build & delivery) x 1.05 / 0.97 and the published bands are 1080p 1040-1190, 1440p 1190-1630, 4K 1630-3500. Vercel legacy builds still ignores buildCommand - run npm run build locally before every deploy. These pricing/band changes are NOT committed yet.
- studio: Container healthy, 0 restarts, BUILD_ID stable over 90s, guards present in the deployed code, 0 broken assets, GPU live via host bridge (RTX 5060 Ti), busy false, tickCount 2627 and climbing.

## Recent Completed (latest first)
- PC-BUILDER PRICING + BANDS (2026-10-09): the build summary charged the GBP 250 build & delivery twice (BuilderController::price() and Api\BuildRecommendationController both added i...
- APP LICENCE ENFORCEMENT (2026-10-09): closed four bypasses and fixed the tier mismatch. The app knew only basic/full/pro while the shop sold pro/standard/repair + five modules, so ...
- LANDING PAGE HONESTY: removed free direct downloads of both paid binaries (the Download now section handed over the product being sold), corrected a FALSE Trustpilot 4.8/5 claim to...
- REPO HYGIENE: the optimizer .gitignore ignored node_modules but not dist/ - 671 MB of packaged binaries were one git add -A from being committed. The Electron app is a separate rep...

---
*Auto-generated from `docs/genie-state.json`. Rebuild with `scripts/update-genie-state-brief.ps1` whenever state changes.*