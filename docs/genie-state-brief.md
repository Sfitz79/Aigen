# Genie - State Brief (auto-loaded every session)

> This file is **injected into the system prompt at the start of every opencode session**
> via `instructions` in `opencode.json`. It is your guaranteed memory. Keep it accurate.
> The full detail lives in `docs/genie-state.json` (structured) and `docs/genie-session.md`
> (narrative). Read those for anything beyond this brief.

## Session Status
- **Status:** active
- **Session id:** 048-optimizer-saleable
- **Last activity (state file):** 2026-10-14T10:02:58.650Z
- **State last written:** 2026-10-14T10:02:58.650Z

## Current Focus
- **Task:** PCTG OPTIMIZER IS SALEABLE AS OF 2026-10-11, WITH ONE LINK IN THE CHAIN STILL UNTESTED. Delivery is fixed and measured: v1.3.0 is published, both download routes resolve, the portable zip downloads 200 / 163892293 bytes matching the local artifact, and /download follows the whole redirect chain to the real installer. Checkout creates live PayPal orders, /api/validate answers correctly from Postgres, a forged order mints no key, and the public asar passes 14 ship gates including the licence-bypas...
- **Project:** optimizer
- **Priority:** high
- **Next:** BLOCKED ON AN OWNER ACTION: Neon has refused every connection since 2026-10-17 ~18:45 UTC with "Your account or project has exceeded the quota", so pctechguy.app data routes return 500 (homepage still 200). That needs a Neon plan upgrade or a quota reset - no code change fixes it. When it clears: run php artisan premium:catalogue (now fails fast instead of hammering), re-run premium:csv, and deploy /premium to Vercel. The premium catalogue, the e-gamer usage type, the CSV/Shopify export and the /premium page are all built, tested (224 passed / 6 skipped) and committed but NOT deployed.
- **Notes:** Do NOT re-derive that the product works - it does, and the evidence is in completed/proofs. The real remaining risks are (a) the untested post-payment activation on a clean machine, and (b) that /download is unauthenticated on a PUBLIC GitHub repo, so the binary is downloadable without paying. That ...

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
- **IMPLEMENT THE REMAINING OWNED R&D FINDINGS. 4 S-effort optimizer items are DONE, BUILT AND VERIFIED (64c4ee1d14, f5f53cfd1f, fb8502824c, 0bfe3991c2). Remaining: M-effort - Startup Apps manager (7e91266e8c), user feedback/rating system (0a15c1abdf), gaming tuning section (2764efa00e, revise-lane), plus aigen content automation (48d3ef9651). L-effort (da15855592, f6462c7381) stay split/roadmapped. The studio app-engineer can now SEE every product (container-blindness fixed and verified live), so implementFinding is no longer structurally impossible - but its HTTP route is behind the session-cookie proxy and the direct-node path cannot resolve the app's extensionless imports, so it must be driven through an authenticated session. Judge each M item on whether an unattended blind patch is actually better than implementing it deliberately.** [optimizer] (high)
- **FINISH THE /BUSINESS DEMO SOURCING - server route NOW PRICEABLE (research returned 2026-10-09). Option A: ASRock Rack EC266D4U (C266, AST2600 IPMI, 4x DIMM DDR5 ECC UDIMM) GBP 431.83 in stock at networkdistri + Xeon E-2436 GBP 367.36 (lambda-tek, Check Stock) + 2x32GB DDR5-4800 ECC UDIMM ~450 (kingson/keepitsimple - swings 225-347 per stick) = ~1,249. Option B: W680-ACE (469.99 Scan) or W680M + Core i5-13500 (ECC=Yes, 244.99 AWD tray 269) = ~1,176. 4x16GB ECC UDIMM is DISCONTINUED across UK sources (KSM48E40BS8KI-16HA), so 2x32GB is the only realistic 64GB mix. Gaps still open: NAS (DS-1522) boot SSD and workstation case+cooler; reconfirm E-2436 + RAM stock before quoting.** [pc-builder] (high)
- **Boss must restart WebStorm for the shim PATH change to take effect - a machine PATH change only reaches newly started processes, and WebStorm (and therefore opencode) still holds the old environment. Until then popups persist, and that is expected rather than a failed fix.** [aigen] (medium)

## Queued Tasks (open)
1. **HIGH** - ROTATE the leaked Vercel BLOB_READ_WRITE_TOKEN and VERCEL_OIDC_TOKEN
2. **LOW** - Decide whether the Facebook leg of the Optimizer advert should carry the VIDEO, not just the image
3. **LOW** - Confirm /app/public/schedule/published.json is unread, then remove it
4. **MEDIUM** - Run ONE real end-to-end purchase: buy -> PayPal -> key -> activate on a clean machine
5. **LOW** - Decide how the R&D app-engineer is driven now that it can see products: /api/rd-scout POST is behind the session-cookie proxy, so either add a CRON_SECRET-authenticated service lane (already done for /api/cron/workforce) or drive it from an authenticated session. Verified meanwhile that plain `node` cannot import the app's modules (extensionless imports need the Next bundler).
6. **MEDIUM** - After 00:00 re-read the workforce deferred list with the unattended window open, to confirm the corrected summary names the real cause rather than the budget.
7. **LOW** - Scraping data quality: a Scan brand-listing page quoted IronWolf 12TB at 237.98 while the product page says 437.99. Any pipeline trusting listing pages over product pages publishes wrong numbers.
8. **MEDIUM** - Decide whether the Optimizer shop and AI Builder should be self-hosted off Vercel

## Environment
- neon: QUOTA EXHAUSTED SINCE 2026-10-17 ~18:45 UTC (re-confirmed 2026-10-18: pctechguy.app/builder/bands still returns HTTP 500, homepage 200). Every Neon connection fails with 'Your account or project has exceeded the quota. Upgrade your plan to increase limits.' Cause is mine - the premium-catalogue sweep ran 27 budgets x 12 cells against production and exhausted the free-tier quota. Needs a Neon plan upgrade or a quota reset; NO code change fixes it. Prior good state (2026-10-09, for reference once it clears): php scripts/genie-prod-verify-readonly.php ran against real production Postgres and returned 2708 active components with workableBands measured=YES for all three bands - 1080p 1040-1190, 1440p 1190-1630, 4K 1630-3500 (contiguous ladder) - matching the new pricing model, and bandEntryPrice() equalled the measured floor.
- shell: This shell is Windows PowerShell 5.1, not pwsh 7 - && is not a valid separator and git chains need ;. Hit three times this session.
- tts: VOICEOVER IS LIVE THROUGH A HOST BRIDGE (2026-10-18). The container has NO Python, so Kokoro cannot run in-container; it runs on the HOST at 8187 via scripts/host-tts-service.cjs and the container calls across at host.docker.internal:8187 (src/lib/tts.js synthViaBridge). Verified end to end through the real app function: host 186,412-byte RIFF/WAVE and container 186,412-byte RIFF/WAVE. The image was rebuilt so the container runs the new code (a stale image was the first finding). Token canonical in .env.local (TTS_BRIDGE_TOKEN); host fallback ~/.aigen/tts-bridge-token.txt. Autostart added to scripts/start-tunnel-services.ps1. Gate: npm run verify:tts-bridge (also in check:live). CAUTION measured same day: Get-NetTCPConnection does NOT report 0.0.0.0 listeners in this shell - use a TCP connect probe for port liveness.
- pcBuilder: DEPLOYED AND VERIFIED LIVE at https://pctechguy.app (2026-10-09). cf0e63e (pricing + bands), 589ee15 (PSU backfill tool) and 4c84e76 (PSU summary wiring) are all in production: local npm run build (Vite 7.3.6 -> app-RVRBq4s-.js), git push origin master (5500099..4c84e76), then vercel --prod (dpl_3ur8ZDdtCkAmo3Lzk9fPGFAErs2s, aliased pctechguy.app). Verified live: served HTML references app-RVRBq4s-.js (match), /builder/bands returns floors 1080p 1040-1190, 1440p 1190-1630, 4K 1630-3500 all measured:true + whatsapp, GET /builder/price = 405 (POST-scoped route live). 127 passed / 6 skipped / 0 failed. PSU efficiency backfilled live: 271/287 active PSUs carry specs.efficiency_rating (94.43%) and the compatibility summary reads the sourced field. Vercel legacy builds ignores buildCommand - run npm run build locally before every deploy.
- studio: Container healthy, 0 restarts, BUILD_ID stable over 90s, guards present in the deployed code, 0 broken assets, GPU live via host bridge (RTX 5060 Ti), busy false, tickCount 2627 and climbing. Tunnel hardened 2026-10-10 after the 16:23Z heartbeat 530: protocol: http2 + dns-resolver-addrs 1.1.1.1/1.0.0.1 in ~/.cloudflared/config.yml, cloudflared restarted 17:17Z PID 13656, edge protocol=http2, 0 errors, 5/5 health 200. Heartbeat workflow (Sfitz79/Aigen 906ed52f, dispatch PASSED) now retries 3x on 5xx/530. comfyui/ollama public hosts LIVE via fail-closed token proxies (8189/11435, tokens regenerated 2026-10-10, arms 5e405f1bb488 / e6e6f1601387 stored in %TEMP% + stable ~/.aigen/tokens); 401 without token, 200 through, real upstream bodies verified. Autostart shipped 2026-10-10: scheduled task aigen-tunnel-services (logon, 20s delay) runs scripts/start-tunnel-services.ps1 - starts cloudflared + both proxies at logon, idempotent, verified no double-launch. R&D findings store updated 2026-10-10: 4 S-effort optimizer findings marked implemented with engineer evidence (assignee 'Genie (direct, host-side)'), pre-write backup rd-scout-20261010T195750Z.json. RETRACTED 2026-10-11: the product-code visibility blocker was resolved by the mount below. RECREATED 2026-10-11 to pick up the product-tree mounts: `docker compose build aigen` then `docker compose up -d aigen` (aigen_app only, other services untouched). Healthy, /api/health 200 {ollama:true,comfy:true}, public host 200, .local preserved 41/41, 5 implemented findings of 59. The four host product trees are now mounted at /products and PCTG_PRODUCTS_ROOT=/products is set. The long-standing 'docker compose build blocked by a Docker Desktop build-context permission' blocker did NOT recur.

## Recent Completed (latest first)
- THE STUDIO CAN SPEAK AGAIN: VOICEOVER MOVED TO A HOST BRIDGE, BECAUSE THE CONTAINER HAS NO PYTHON AT ALL (2026-10-18). Every in-container Kokoro synthesis died on `spawn python3 EN...
- PREMIUM CATALOGUE, E-GAMER USAGE TYPE, CSV/Shopify EXPORT AND THE /premium PAGE - ALL BUILT AND TESTED, NONE DEPLOYED, AND I TOOK pctechguy.app DOWN DOING IT (2026-10-17). Boss ask...
- GAMING MODE IS PUBLISHED: v1.4.0 IS LIVE AND BOTH STOREFRONT ROUTES ARE VERIFIED END TO END (2026-10-17). The four earlier optimizer findings were source-level only; this one shipp...
- SAFE GAMING TWEAKS IS BUILT BY HAND, NOT BY THE BLIND PATCHER, AND IT IS ONE APPROVAL CLICK FROM SHIPPING (2026-10-17). The finding (1d9e37ba97, "Add 'Safe Gaming Tweaks' Section w...

---
*Auto-generated from `docs/genie-state.json`. Rebuild with `scripts/update-genie-state-brief.ps1` whenever state changes.*