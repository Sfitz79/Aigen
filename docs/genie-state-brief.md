# Marketing Genie - State Brief (auto-loaded every session)

> This file is **injected into the system prompt at the start of every opencode session**
> via `instructions` in `opencode.json`. It is your guaranteed memory. Keep it accurate.
> The full detail lives in `docs/genie-state.json` (structured) and `docs/genie-session.md`
> (narrative). Read those for anything beyond this brief.

## Session Status
- **Status:** active
- **Session id:** session-007
- **Last activity (state file):** 2026-09-22T14:05:00.000Z
- **State last written:** 2026-09-22T09:20:00.000Z

## Current Focus
- (none set)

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

## Active Tasks
- (none open)

## Queued Tasks (open)
1. **HIGH** - Verify first real SCHEDULED + PUBLISHED campaign on Gemini (Cadence live proof)
   - Project: aigen
   - Campaign 26 (2026-09-22 09:05Z) = FIRST full slot-aligned schedule: 3 posts (img sched-1790067359949-0 @09-22 14:00Z, img sched-1790067522754-1 @09-23 06:00Z, video sched-1790067700434-0 @09-23 14:00Z; all fb+ig+x; media /generated/genie-*.png + .webm verified on disk). These are due at the next autoPilot ticks and MUST publish through gateProduction (GENIE_PASS 85). Watch /api/workforce + public/schedule/schedule.json after 14:00Z / 06:00Z to confirm published status, then file proof. Also Campaign 22 sched-1790063911846-0 (09-25 19:56Z) is the long-standing scheduled probe.
2. **MEDIUM** - Watch creator-repost dedupe + cadence cadence safety (max 2/day) over 48h
   - Project: aigen
   - creator-repost scheduled 2 items 09-22/09-23 and dedupes via .local/creator-reposted.json. Confirm nextCreatorReposts/bookkeeping does not double-schedule when both the autoPilot tick AND the workforce job run; also confirm runsAutoRepost gates on creatorRepostEnabled=1. If slot-collision with auto-campaign posts at same 14:00Z/06:00Z is wasteful, allow campaign + repost to share a slot intentionally (fulfils '2 auto posts about PCs/apps' + repost lane) - current design is acceptable.
3. **MEDIUM** - Evaluate heuristic-50 OR gate vs publish-time gate over live runs
   - Project: aigen
   - campaignProof now passes heuristic>=50 AND llm>=75 (OR heuristic>=80). Watch the gate's precision across real schedules: too-loose -> publish gate catches; too-tight -> campaigns die again. Re-tune threshold on evidence. Also consider filtering heuristic-weight gain (DON'T=3 dominates) by weighting token-match by confidence instead of exact lists.
4. **MEDIUM** - Populate the Brand Kit with real assets Ã¢â‚¬â€ upload actual PCTG logos/overlays, add Services + B2B taglines/hashtags/styles per side of the business
   - Project: aigen
   - DONE 2026-09-13 (session-007): OFFICIAL ASSETS NOW UPLOADED - Simon supplied the real files from 'Marketing/PCTG Branding'. 5 uploads via /api/knowledge/brand-kit (all live-verified 200): (1) PCTG Glow Logo -> retail/overlays + services/overlays + b2b/overlays (same official 'pctg glow 2.png' 1429x1097 in ALL THREE verticals - it is the designated overlay for ALL produced media), (2) Trustpilot 5-Star Badge -> retail/logos (download (1).png 232x171; use in adverts/social-proof/landing pages/email sigs), (3) PCTG Info Banner CTA -> retail/overlays (page01.jpg 3125x625; info banner w/ contact details + URLs, use as CTA strip at the bottom of adverts). Earlier: retail/services/b2b taglines + hashtags + styles populated 2026-09-08; scenario templates DONE (5 seeded).
5. **MEDIUM** - Configure Activepieces workflows after deployment
   - Project: aigen-studio
   - DONE-ENOUGH 2026-09-09/session-007: DIRECT DISTRIBUTION IS LIVE so Activepieces is now OPTIONAL. socialPipeline.distributePost() runs on every successful publish (Matomo track + Listmonk draft campaign + Mixpost-when-token), verified live via /api/social-pipeline POST (matomo 200 + listmonk campaign 200). Listmonk API user genie_dist (Super Admin) + Matomo app token both created + wired into .env.local. SIMON ONLY: optional richer AP flow - build 'Studio Content Distribution' in :8081 editor (webhook trigger -> Matomo/Listmonk/Mixpost branches), paste webhook URL into ACTIVEPIECES_WEBHOOK_URL. Exact steps in deployment/self-hosted/flows/README.md.
6. **MEDIUM** - Connect social accounts to Mixpost
   - Project: aigen-studio
   - Admin created (info@pctechguyonline.com). SIMON CHECKLIST NOW WRITTEN in deployment/self-hosted/flows/README.md 'Mixpost - Simon-side setup checklist': (1) log in at http://localhost:8082, (2) connect X/Facebook/LinkedIn (or other) accounts via Accounts tab, (3) user menu > Access Tokens > Create, copy token into MIXPOST_API_TOKEN in .env.local (API is live once a token exists - no enable toggle; workspace UUID auto-discovered by socialPipeline), (4) restart Studio + verify /api/social-pipeline shows mixpost connected. Supports X/FB/IG/LinkedIn/TikTok/YouTube/Bluesky/Pinterest/Mastodon/Threads.
7. **MEDIUM** - REDDIT API ACCESS â€” retry script-app creation on a clean IP / after Responsible Builder Policy gate lifts, then wire password grant live
   - Project: aigen
   - 2026-09-15 FULL DIAGNOSIS DONE: web app CANNOT use password grant (Reddit: 'Only script apps may use password auth'). Username PCTG_UK + password VALID (verified live). Reddit now gates app CREATION behind Responsible Builder Policy + this ISP IP (77.97.57.238) is flagged (403s/429s all day; creation blocked with policy page even via VPN attempt â€” VPN not routing this machine). SIMON DECISION 2026-09-15: WAIT 48H (retry ~2026-09-17) to see if block lifts. RETRY PLAN when time comes: -> reddit.com/prefs/apps -> create SCRIPT app (redirect URI: any, e.g. http://localhost:3000/api/social/auth/reddit/callback or the ngrok one); (2) paste script app client id+secret into Studio Settings Reddit block (username PCTG_UK + password already saved; fields + config API ready); (3) password grant probe -> expect 200+token; (4) /api/leads/search reddit source auto-flips on. Settings fields + ENV_KEYS + accept-header fixes + raw-body logging ALL SHIPPED + live. Meanwhile RSS feeds keep scanning (buildapcsalesuk 200 confirmed).
8. **LOW** - REDDIT ROUTE B â€” file PCTechGuy Studio web app under Reddit Responsible Builder Policy approval (parallel, slow)
   - Project: aigen
   - Only if full API access needed and script-app route stays blocked. Read https://support.reddithelp.com/hc/en-us/articles/42728983564564-Responsible-Builder-Policy first. Approval takes days and can fail silently. NOT revenue-critical â€” RSS leads keep flowing meanwhile.

## Open Blockers / Issues (from state)
- FB GROUP LEADS â€” Reconnect pending (owner action): live FB user token has NO user_groups scope (verified /me/groups = 0 groups), so group lead discovery is down until re-consent. Code-side FIXED + LIVE (2026-09-14): callback is host-aware (facebookRedirectUri) and FB_REDIRECT_URI = https://carless-fade-neurology.ngrok-free.dev/api/social/auth/facebook/callback (FB rejects non-https; :3000 has no TLS). Consent URL verified with user_groups in scope. App type fixed (was desktop/native, which blocked token calls); FB_APP_SECRET validated good. SIMON ONLY: whitelist the ngrok callback URL in FB console (Facebook Login > Settings > Valid OAuth Redirect URIs), then click Reconnect in Studio > Social to re-consent. Group SEARCH endpoint stays dead regardless (Meta disabled it); discovery = /me/groups + group feeds + page reads.
- TikTok: portal Scopes still missing for Content Posting (video.upload/video.publish) â€” redirect URI https://carless-fade-neurology.ngrok-free.dev/api/social/auth/tiktok/callback must be registered under Login Kit. Code-side scope-comma fix is LIVE. Blocked on owner/portal-side changes.

## Environment
- dockerInstalled: True
- dockerDesktopRunning: True
- gitInstalled: True
- phpVersion: 8.4.24
- nodeVersion: 24.20.0
- pythonVersion: 3.11.9
- composerSSL: FIXED Ã¢â‚¬â€ C:\Users\simon\cacert.pem global cafile; composer diagnose passes http+https Packagist connectivity (2026-09-07)
- advertoolsInstalled: True
- astroProjectCreated: True
- nextjsVersion: 16.3.4
- pcBuilderAdmin: Filament v4.13.0 + Spatie Permission v8.3 + Octane v2.19 + Sitemap v8.2 installed 2026-09-07; /admin panel live; permissions tables migrated
- devServer: Studio on localhost:3000 UP (next dev Turbopack; imageCkpt RealVisXL_V5.0_fp16.safetensors); 100% E2E AUDIT 2026-09-21: 132 API routes 0 broken / 0 timeout, genie E2E verified through Ollama, resourceGovernor + google-callback + tiktok-creator-info bugs FIXED, content feeds pruned 31->20 (dead publishers). ComfyUI 8188 + Ollama 11434 + ngrok 4040 UP.
- workforceEngine: src/lib/workforce.js + /api/workforce + Workforce tab + server.js timer. Jobs: leads-sweep (all modes), market-pulse (all), self-plan (all), auto-campaign (idle only), outreach-send (all modes, 10-20s), partnership-prep (all modes). State: .local/workforce.json. Gaming detection via foreground window + game process list.
- selfHostedStack: DEPLOYED 2026-09-09, 13/13 containers up. Matomo :8080 (installed, admin verified), Listmonk :9000 (superadmin created), Activepieces :8081 (admin verified), Mixpost :8082 (admin created, migrations run), LinkStack :8090 (setup complete, site live), Aigen prod :3000 (NOT recreated - compose explicit service list). 5 containers healthy. Credentials in stack-secrets.env.

## Recent Completed (latest first)
- **** (2026-09-22T14:05:00.000Z): AI Builder now has a self-sustaining product-intelligence loop: live component prices + game requirement deep-dives + competitor monitoring ...
- **** (2026-09-22T10:35:00.000Z): AI Builder now explains WHY each specific build was chosen ('why this build works' + 'why the ideal goes further') instead of a generic stra...
- **** (2026-09-22T09:45:00.000Z): AI Builder AI is live for the first time: Gemini 3.6 Flash free tier enriches every build recommendation (per-category weights + rationale) ...
- **** (2026-09-22T09:20:00.000Z): Best free model per task is now documented + injected knowledge (Genie/agents can answer 'which model for what'); heavy tasks auto-defer out...

---
*Auto-generated from `docs/genie-state.json`. Rebuild with `scripts/update-genie-state-brief.ps1` whenever state changes.*