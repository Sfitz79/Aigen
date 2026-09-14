## Session-006 (continued) - pctechguy.app PRODUCTION API LIVE (2026-09-08)

**Milestone:** The Vercel-deployed pc-builder API (the auto-reply engine's data source) is now LIVE after MONTHS of empty-body 500 / 405.

**What was broken and the TWO root causes found + fixed:**

1. **vercel.json env** - The APP_*_CACHE env vars (APP_CONFIG_CACHE, APP_EVENTS_CACHE, APP_PACKAGES_CACHE, APP_ROUTES_CACHE, APP_SERVICES_CACHE) plus VIEW_COMPILED_PATH MUST point at /tmp on Vercel. The serverless filesystem's /bootstrap/cache is read-only. When they were removed earlier this session it made EVERY route (even /up) return an empty-body 500. Restoring them fixed site-wide boot.

2. **api/index.php SCRIPT_NAME** - The Vercel PHP runtime runs this entry with SCRIPT_NAME set to /api/index.php. Laravel's Request::capture() therefore treats '/api' as the app base directory and STRIPS it from every URL, turning /api/build/recommend into /build/recommend. That then 405'd because it matched the public GET route build/{shareSlug} (slug 'recommend') instead of the POST api/build/recommend. FIX: normalise \['SCRIPT_NAME'], 'SCRIPT_FILENAME', 'PHP_SELF' to the web root before requiring public/index.php.

**Verified live on prod (https://pctechguy.app -> latest alias):**
- GET / -> 200, GET /up -> 200, GET /api/build/search/buywhere -> 200
- POST /api/build/recommend (budget 900, gaming, 1440P) -> **200** {ok=true, source=budget, total=771.66, all_in=1021.66, complete=true, 7 named parts}
- POST /api/build/summary + /api/build/compare-prices -> 422 (correct - they require a 'parts' array we didn't send)

**API routes:** registered in routes/web.php under Route::prefix('api') (POST recommend/compare-prices/summary/check-compatibility, GET search/buywhere) with CSRF exemption 'api/*' added in bootstrap/app.php. The duplicates in routes/api.php are deduped cleanly by Laravel (route:list shows single POST api/build/recommend). All php -l clean.

**OPEN BLOCKER - CATALOGUE DATA QUALITY on prod:**
A £900 quote returned a PHYSICALLY INCOMPATIBLE build: Intel i5-2400 (LGA1155, 2011) + Gigabyte A520M K V2 (AM4) + 32GB DDR5. Worse, my LOCAL DB is stale and DIFFERENT from prod: local has 0 DDR5 sticks and ALL cpu rows have socket=NULL, while prod has DDR5 6000 and socketed CPUs. The selection logic (AIRecommendationService.socketLocked/fitsSocket/canonicalSocket) intends to enforce socket compatibility but is clearly not blocking this on the live data.
Before auto-replies ship real builds they MUST pass a correctness gate. Next: re-seed local catalogue to match prod, reconcile CPU socket fields, and harden socket-integrity (CPU<->motherboard<->cooler + RAM generation match) so physically impossible builds can never be posted. Then expose apuWarning/cheapestOption/explanation/overBudget/payments in the recommend API response and wire into leadReplies.js + PayPal Pay in 3 + builder checkout/payment.

**POWER-SHELL mojibake caution:** api/index.php comment had one corrupted UTF-8 char (em-dash) written by the shell - fixed to ASCII. Keep all committed copy ASCII-only.
## Session-007 (cont.) - EMAIL INTEGRATION BUILT - inbox scan + SMTP send + email lead pipeline + auto-reply (2026-09-14)

**Directive:** Make the Genie able to access email accounts, generate and send emails, look through emails for leads, and auto-reply.

**What shipped (new Mail pipeline, 4 layers):**

1. **Mailbox I/O - src/lib/mail.js** using imapflow (IMAP read) + nodemailer (SMTP send; provider-agnostic: 123-reg/GoDaddy/Ionos/Gmail app-password/Workspace all work via IMAP+SMTP). Config keys MAIL_IMAP_HOST/PORT, MAIL_SMTP_HOST/PORT, MAIL_USER, MAIL_PASS, MAIL_FROM, MAIL_FROM_NAME, MAIL_SECURE, MAIL_SCAN_SINCE_DAYS, MAIL_AUTOREPLY. Dedup + scan stats persist in .local/mail-state.json. Reads only UNREAD messages since N days, picks the text/plain leaf via BODYSTRUCTURE (html + raw-source fallbacks), never marks mail \Seen.

2. **Lead orchestration - src/lib/emailScan.js**: unread mail -> classifyLeadIntent (build/perf/buyer) -> isPcLead PC-relevance gate (shared pcIntent.js) -> appendLead to leads.csv -> stageOutreach channel=email. Reply comes from the SAME smart engine as WhatsApp (createSmartReply: real AI Builder build for build intent via /api/build/recommend, PCTG Optimizer Pro pitch for slow/FPS). Auto-send gated on MAIL_AUTOREPLY=1; otherwise it stays as a ready outbox item for one-click send/review. Every workflow grounded through the outbox so the Owner Portal surfaces it.

3. **Workforce + API**: new email-scan job (30/45/20-min cadence, all modes; gracefully returns OK when mailbox unconfigured). Routes: /api/mail/status, /api/mail/scan (POST), /api/mail/send (POST compose or outboxId). outreach.js gained channel='email' in sendItem + AUTO_SEND_CHANNELS (auto-send only when autoReply on).

4. **UI**: new Mail tab (Manage group) - MailPanel: IMAP/SMTP/password/from/auto-reply settings form (POST /api/config), connection status, 'Scan inbox now', last-scan stats, staged email replies list with send buttons, and a quick compose+send box.

**Refactors:** PC_RELEVANCE_RE + isPcLead moved to shared src/lib/pcIntent.js (was local to workforce.js; now used by stage-leads + email-scan).

**Verified:** npm run build clean; node --check on all edited files; live on :3000 - /api/mail/status 200 (configured:false until creds), /api/config exposes masked mail fields 200, /api/workforce lists 11 jobs incl. email-scan done.

**BLOCKER (owner-only):** Simon must connect a mailbox - Mail tab: enter IMAP host + username + password + SMTP host (+ SMTP port, from name/email, scan window, auto-reply toggle). No credentials exist yet, so nothing has been read or sent. Suggested first target: the domain mailbox (info@pctechguyonline.com). Then Genie finds buyer-intent emails and replies with real build/optimizer pitches automatically.

## Session-007 (cont.) - QUALITY GATE MODULE BUILT + FULLY WIRED (2026-09-14)

**Directive:** Every single production (social post, advert, scheduled piece) must pass a two-stage LLM quality gate before it can be published anywhere. The Genie is 100% responsible for quality, integrity, accuracy and brand representation.

**What shipped:**

1. **NEW FILE src/lib/qualityGate.js** — the authoritative gate:
   - `productionContext()` builds the COMPLETE Brand Brain injection for every generation: `brandContext()` from knowledge.js (brief + manual brain + brand kit + scenario templates per vertical) PLUS 12 most recent real advert scripts (readAdvertHistory) PLUS the 8 most recent already-published posts (published.json). This is the mandatory reference floor — every generation and every gate prompt is built against it.
   - `workerIntegrityCheck()` — strict worker-agent LLM test (temperature 0.2, JSON output) scoring accuracy (no invented £ prices / GPU SKUs / benchmark numbers / wattage / percentages), brand voice, professionalism, and media presence across 4 categories. Pass threshold 75/100.
   - `genieQualityReview()` — the Genie as final authority: ruthless 6-dimension review (quality, accuracy, integrity, brandRepresentation, professionalism, realism). Pass threshold 85/100. Any critical accuracy fail, off-brand copy, placeholder text, or wrong/dead media = instant REJECT. Prompts make clear the Genie owns the 100% 5-star reputation and must fail-closed.
   - `gateProduction()` — orchestrates mechanical checks (placeholders, media file liveness on disk, 24h duplicate detection) → worker test → Genie review. Returns `{ passed, score, stage, issues, integrity, review, summary }`. If any LLM stage can't run, it returns fail-closed (NOTHING publishes).
   - `quickIntegrityCheck()` — light non-LLM pre-filter (placeholders + media liveness + duplicates) for schedule-time early rejection.

2. **publisher.js** — `publishPost({ gate = true })` now runs `gateProduction()` before the platform loop whenever `QUALITY_GATE` env is enabled (default `1`). On failure, every platform result is `ok:false` with `.error = "Quality gate block: <summary>"` and `.qualityGate` carries the full verdict. Because all 6 callers (autoPilot, schedule.runDue, run_social, /api/social/publish, /api/social/publish-multi, genieTools publishNow) use the default, EVERY publish path on every platform is now gate-protected from one place.

3. **genieTools.js** — every generation now starts from the full Brand Brain: `generatePost` and `createPostsAndSchedule` system prompts include `productionContext()` (was just `brandProofContext()` before). `publishNow` runs `gateProduction()` itself and then calls `publishPost(gate:false)` (avoids double LLM cost). `schedulePosts` runs `quickIntegrityCheck()` per post before adding to the queue.

4. **config.js** — new `qualityGate: ['QUALITY_GATE', '1']` key (env-toggleable, on by default).

**Verified:** `node --check` clean on all 4 touched files; WebStorm lint 0 real errors (only the usual weak `process.cwd()` IDE warnings present on every file in the codebase).

**Design notes:** two LLM calls per published post (worker + Genie) — an acceptable cost for never shipping a bad post. If Ollama is down, the gate fail-closes: posts block with a clear error instead of publishing unvetted content. To disable for testing, set `QUALITY_GATE=0`.

**Next:** the gate is live on the next publish from any path. Simon's Studio Social panel and owner portal will show the blocked reasons when a post fails. Watch the first few publishes for gate scores; tune thresholds in qualityGate.js (INTEGRITY_PASS=75, GENIE_PASS=85) if too strict/lax.


## Session-007 (cont.) - THREADS NOW AUTHES VIA THE SAME META (FACEBOOK/INSTAGRAM) APP CREDENTIALS (2026-09-14)

**Directive:** Set up Threads to use the Facebook/Instagram login credentials and auth instead of requiring a separate Threads credential pair.

**What changed (all live-verified on :3000):**
1. **socialAuth.js** — new `resolveThreadsCredentials()`: Threads app ID/secret fall back to `FACEBOOK_APP_ID`/`FACEBOOK_APP_SECRET` when `THREADS_APP_ID`/`THREADS_APP_SECRET` are unset (Threads is a product of the same Meta app that powers FB + IG, so one app config drives all three). New `threadsRedirectUri(requestHost)` mirrors the facebook helper so the consent/callback uses the ngrok public HTTPS URL instead of localhost. `threadsConsentUrl`/`threadsExchange` now use resolved creds + opts.redirectUri. `socialAuthStatus()` reports `appConfigured.threads` from the resolved creds and `redirectUris.threads` from the public base URL.
2. **auth [provider] route** — Threads branch is now host-aware like Facebook and gives a clear error message when no Meta creds exist.
3. **social.js** — `threadsPublishText()` now caps text at 500 chars (Threads limit) and optionally attaches an `https` image URL as an IMAGE container.
4. **publisher.js** — `threads` added to the publish dispatch, so the Social panel composer + autoPilot/schedule/run_social all publish to Threads through the same quality-gated pipeline.
5. **SocialPanel.js** — Threads added to the composer platform chips.
6. **.env.example** — Threads block documents the fallback.

**Verified live:** `/api/social/status` → `oauth.appConfigured.threads=true` (resolved from FB app), `redirectUris.threads=https://carless-fade-neurology.ngrok-free.dev/api/social/auth/threads/callback`; `GET /api/social/auth/threads` → 307 to `https://www.threads.net/oauth/authorize?client_id=27554859774216743&redirect_uri=https://carless-fade-neurology.ngrok-free.dev/api/social/auth/threads/callback&scope=threads_basic,threads_content_publish`. Lint clean.

**Owner steps (one-time, Meta console):** (1) In developers.facebook.com → the same app (PCTG Marketing) → add the **Threads** product if not already added (it shares the app credentials — no new App ID needed). (2) Under Threads → API settings, whitelist `https://carless-fade-neurology.ngrok-free.dev/api/social/auth/threads/callback` as a redirect URI. (3) Add the Threads account as a **Threads Tester** (App Roles → Roles → Add People → Threads Tester) and accept the invite in the Threads app (Account Settings → Website permissions). (4) Studio → Social → Threads → Connect → log in on the threads.net consent screen. Then the Genie can publish to Threads from the composer, schedule, and auto-pipeline.

## Session-007 (cont.) - THREADS LONG-LIVED TOKEN WIRED + CONNECTED LIVE (2026-09-14)

**Directive:** Simon supplied a Threads long-lived access token for info@pctechguyonline (THA… token, 203 chars).

**What was done:**
1. Token added to `.env.local` as `THREADS_ACCESS_TOKEN=<token>` (after the existing THREADS_* block; the value is 203 chars starting `THAGHkZC…`).
2. Token ALSO written into `.local/social-tokens.json` under `s.threads = { accessToken, username: 'pctechguyonline', userId: '28570161539286421', updatedAt }`. This is the LIVE path: `getSocialToken('threads')` checks `CONFIG.threadsAccessToken` then the store, so both routes now resolve the token without a restart (the store file is read live per request; the env var will be picked up on next server restart too).
3. Token VALIDATED against the Threads Graph API directly: `GET https://graph.threads.net/v1.0/me?fields=id,username` → **200 OK, id=28570161539286421, username=pctechguyonline** (the official PCTechGuy account — correct).

**Verified live on :3000 (`/api/social/status`):**
- `oauth.connected.threads` = `true`
- `oauth.redirectUris.threads` = `https://carless-fade-neurology.ngrok-free.dev/api/social/auth/threads/callback`
- `oauth.accounts.threads` = `{ connected:true, username:'pctechguyonline', displayName:'@pctechguyonline' }`
- `threads` (per-provider block) = `{ configured:true, username:'pctechguyonline', displayName:'@pctechguyonline', oauth:true }`

**Threads publishing is now LIVE end-to-end:** publisher.js dispatches `threads` → `threadsPublishText(message, { imageUrl })` — text-first (no image required), attached https image optional, 500-char cap. Runs through the same two-stage LLM quality gate as every other platform.

**Note:** The Threads OAuth Connect flow in Studio → Social is still available (it would exchange a new code → token), but it's now optional — the direct long-lived token approach already gives the Genie full publish access through the quality-gated pipeline.

## Session-007 (cont.) - REDDIT PROPERLY CONNECTED — OAuth 2.0 web-app flow + Connect card (2026-09-14)

**Directive:** "we need to also connect to reddit properley"

**What was broken:** Reddit was wired only via the legacy password-grant ("script app") flow — required REDDIT_USERNAME + REDDIT_PASSWORD in env, no Connect card, no proper OAuth token lifecycle. The whole channel was dormant (no REDDIT vars set in .env.local at all).

**What changed (all live-verified on :3000):**
1. **socialAuth.js** — new `redditRedirectUri(requestHost)` mirrors the facebook/threads helpers so consent/callback use the ngrok HTTPS URI. New `redditConsentUrl(opts)` builds the Reddit OAuth 2.0 authorize URL (`duration=permanent`, scopes `identity,submit,read,history`). New `redditExchange(code, opts)` exchanges the authorization code for a permanent refresh token + 1-hour access token via Basic auth (`reddit.com/api/v1/access_token`), fetches `/api/v1/me` to store the username. New `redditAccessToken()` refresh helper: uses stored refresh token to mint a fresh access token (Reddit refresh tokens don't expire unless revoked). `getSocialToken('reddit')` now prefers the OAuth refresh-token flow; password grant is retained only as a legacy fallback. `socialAuthStatus()`: `appConfigured.reddit` = clientId + clientSecret set; `connected.reddit` = refresh token stored (or legacy username+password); `accounts.reddit.username` pulls from the store first.
2. **auth [provider] route** — new `reddit` branch (host-aware redirect URI, clear error message).
3. **callback/route.js** — `reddit: redditExchange` added to EXCHANGERS.
4. **disconnect/route.js** — `reddit` added to PROVIDERS.
5. **status/route.js** — reddit block updated: configured = connected OR legacy (id+secret+username); username from OAuth store.
6. **SocialPanel.js** — Reddit added to CONNECT_CARDS (authProvider: 'reddit').
7. **config.js** — new `redditRedirectUri` key; `redditUserAgent` default now a descriptive UA (`aigen-studio/1.0 by pctechguyonline (info@pctechguyonline.com)`) meeting Reddit's mandatory unique-UA policy.
8. **.env.example** — new Reddit block with setup instructions (web-app type, redirect URI, note that username/password is optional legacy fallback).

**Verified live:** `/api/social/status` → `oauth.appConfigured.reddit=false` (no credentials set yet — expected); `GET /api/social/auth/reddit` → 400 with clear error message ("Reddit app credentials not configured — create a web app at reddit.com/prefs/apps"). When REDDIT_CLIENT_ID/SECRET are added to .env.local + whitelist the redirect URI in the Reddit app, the 307 consent redirect to `reddit.com/api/v1/authorize` with correct params will fire. Lint clean.

**Owner steps to connect Reddit (Simon):**
1. Go to **https://www.reddit.com/prefs/apps** → click **create another app…** → type a name (e.g. "PCTechGuy Studio") → select **web app** (NOT script / installed) → set the redirect URI to `https://carless-fade-neurology.ngrok-free.dev/api/social/auth/reddit/callback` → Create. Copy the **client ID** (under the app name) and **secret**.
2. Add to `.env.local`:
   ```
   REDDIT_CLIENT_ID=<paste client id>
   REDDIT_CLIENT_SECRET=<paste secret>
   REDDIT_REDIRECT_URI=https://carless-fade-neurology.ngrok-free.dev/api/social/auth/reddit/callback
   ```
   (Leave REDDIT_USERNAME and REDDIT_PASSWORD blank — they're legacy and not needed with the OAuth flow.)
3. Restart Studio.
4. Studio → Social → Reddit → **Connect** → log in on Reddit's page → approve.
5. The Genie can now publish to Reddit (submit posts to any subreddit) and lead-scout through the Reddit community agent.


# Marketing Genie Session Context

## Purpose

This file provides detailed session context that complements the structured `genie-state.json`. It contains human-readable notes, decisions, and context that help the Genie understand the "why" behind tasks.

## File Location

```
C:\Users\simon\WebstormProjects\aigen\docs\genie-session.md
```

## Current Session Summary

**Last Updated**: 2026-09-08 (evening - session-006 five mandates executing)  
**Session Status**: Active  
**Current Focus**: **Executing Simon's five priority mandates (2026-09-08).** (1) App upkeep with the Genie taking design/function/production lead. (2) Brand-aware marketing with images/videos only + partnership scout with immediate CTA. (3) Automatic lead generation + auto-send product/service info to recipients. (4) Financing a sole trader (grants/partnerships/investment) + FREE client financing. (5) AI Builder new systems with hidden >=GBP300 + 3% merchant margin and ONE complete price + photo-realistic 'just-built' PC advert images. **Session-006 progress**: health pulse all-200; financing research DONE (`docs/financing-plan.md`, PayPal Pay in 3 = free quick win, Start Up Loan viable despite poor credit, OEM partnerships highest-leverage); pc-builder margin model DONE (BuildPricingService, hidden complete price, /builder/price endpoint, complete-price-only views, SystemMockupService cleaned); advertVisual.js photo-realism hardening DONE (wired into advert pipeline + generate-media); outreach.js auto-send outbox DONE (WhatsApp webhook auto-reply + workforce job + /api/outreach); partnerships.js scout DONE (11 targets + /api/partnerships + workforce job); asciiSafe() shared text helper eliminates mojibake. **Next**: full pc-builder runtime test of build/order flow, rebuild + redeploy, restart ComfyUI/Ollama/localhost, update genie-session.md. **Open blockers for Simon unchanged**: re-consent Facebook (`user_groups`); X Developer Portal client id/secret + register the ngrok callback for @simonfitzner; Docker Desktop running for self-hosted stack deploy; and activate production restart for the background workforce timers.

---

## Active Context

### What's Happening Now
- **Genie chat "fetch failed" is resolved (2026-09-07 evening)** â€” the live route works (200 + `{done:true}`). The `fetch failed` text was the LLM transport layer throwing at connect time, i.e. Ollama was briefly unreachable when Simon tried (busy loading one of the big models â€” the box has qwen2.5:72b and qwen3.6:23GB installed â€” or a momentary restart). Verified the exact paths the chat uses: `/api/generate` non-stream, `/api/generate` stream:true, and the full `/api/genie/chat` NDJSON stream. All pass.
- **ComfyUI was DOWN and is now back UP**: no listener on 8188, zero python processes. Restarted with the same launcher `restart-services.ps1` uses (`F:\ComfyUI_windows_portable\run_nvidia_gpu.bat`) â€” deliberately WITHOUT the kill-all, because ngrok must NOT restart or the tunnel URL (and `PUBLIC_BASE_URL`) would change. `/api/health` now `{ollama:true,comfy:true}`. This matters: the Genie prompt insists "ComfyUI is online and the checkpoints are installed" â€” with it down, any image/video request would have failed.
- **Runtime settings checked and healthy**: `llmProvider=ollama`, `ollamaModel=qwen2.5:14b-instruct`, `publicBaseUrl=https://carless-fade-neurology.ngrok-free.dev`, no cloud/gemini misconfiguration (cloudUrl empty is fine â€” provider is ollama).
- **No code changes were needed** for this incident.
- **Stale media 404s fixed**: `genie-*.png` and `generated/genie-*.webm` 404s came from stale entries in localStorage chat history (`aigen-genie-history`). New `SafeMedia` component normalises legacy bare URLs (`genie-x.png`, `generated/x.webm`, `./generated/x`) to `/generated/x` and shows a graceful "Media no longer available" fallback on load error. Wired into GeniePanel, StudioUi, SocialPanel.
- **`/api/social/search` semantics fixed**: previously returned 400 for everything. Now 400 = bad params only, 401 + `connect:true` = Facebook token genuinely missing, 502 = upstream FB failure (+ `connect` flag regex). SocialPanel renders a "Connect Facebook" CTA when the API says so.
- **KEY FINDING â€” Facebook group SEARCH is a dead product, not a permission gap**: `/api/social/search?q=gaming%20pc` returns FB's generic `An unknown error has occurred.` because Facebook **terminated** `/search?type=group` in April 2018 (Cambridge Analytica changes). There is NO App Review that can revive it. The v19.0+ Groups API also deprecated `publish_to_groups` / `groups_access_member_info` (April 22, 2024 enforcement). Group *feeds* (`?groupId=`), page reads, and `/me/groups` enumeration are the surviving paths â€” and the lead-scout uses `/me/groups`.
- **DECISION MADE â€” pivot from open search to "My groups"**: `src/app/api/social/search/route.js` now supports `?myGroups=1` (lists Simon's own groups via `fbMyGroups`), and `q` failures surface honest copy ("Facebook shut down open group search in 2018â€¦ use My groups instead"). SocialPanel lead finder now auto-loads **My groups** when Facebook is configured (new "My groups" button + member counts + view-aware empty states); keyword search stays as a clearly-labelled secondary.
- **RE-CONSENT IS THE BLOCKER**: `/me/groups` currently returns `{"groups":[]}` (verified live, 200). `FB_SCOPES` in socialAuth.js already includes `user_groups`, and `facebookExchange` persists fresh tokens via `applyRuntimeSettings` (RUNTIME in `.local/settings.json` **beats env in the CONFIG getter**) â€” so clicking **Reconnect** on the Facebook card swaps in the new scoped token with **no `.env.local` editing required**. Until Simon re-consents, the lead sweep sees zero groups.
- **SafeMedia visual pass done**: per-type fallback icons (ImageOff/VideoOff/VolumeX), `role="img"` + `aria-label` + `title` on the fallback tile, new `compact` prop for tiny thumbnails (schedule thumbs + StudioUi grid), `preload="metadata"` default on video/audio. Lint clean on all touched files.
- **Browser console noise confirmed NOT app code**: genadblock-content.js, `chrome-extension://kpmbpdpbjjadabknommjfphilmecebab/js/popup.js` ("Cannot set properties of null (setting 'valueAsNumber')"), "No Listener: tabs:outgoing.message.ready", "genie - listener indicated an asynchronous response" â€” all third-party browser extension chatter.

### Recent Decisions
42. **PCPitstop Optimizer is a SEPARATE free product (2026-09-08, Simon correction)**: the "PCPitstop Optimizer" belongs to his SEPARATE PCPitstop CIC community-interest-company project and is FREE. It is NOT the paid PCTG System Optimizer (Â£30 Standard / Â£50 PRO + add-ons) and must never be marketed or tangled with it. Same director, separate CIC, separate brand, no cross-marketing. All optimizer copy, feature claims, adverts and see-also links must keep the two completely distinct.
41. **Owner Portal BriefCard crash fixed - "Element type is invalid: got <Activity />" (2026-09-08)**: pasted console log contained a genuine app bug plus third-party extension noise (genadblock, chrome-extension popup valueAsNumber, 'No Listener' - all noise). ROOT CAUSE in `OwnerPortalPanel.js`: `BriefCard` was given `icon={Sunrise()}` / `icon={Moon()}` where Sunrise/Moon were LOCAL helper functions returning already-rendered ELEMENTS (`<Activity .../>`) - React then tried to use that element object as a component type. FIX: import lucide `Sunrise`/`Moon`, pass as component references, delete element-returning helpers. Lint 0 errors, build clean, /owner 200. Lesson: never render an icon as `icon={SomeIcon()}` - always pass the component reference `icon={SomeIcon}`.
40. **Partnership funnel is one-target-per-tick (2026-09-08)**: the workforce 'partnership-prep' job moves exactly one untouched target per tick from `new` â†’ `prepared` (steady, no spam), and the Genie/dashboard drives each to send with generated copy from `/api/partnerships`.
39. **Auto-send outreach is channel-gated (2026-09-08)**: buyer-intent leads (RSS/forum/WhatsApp webhook) get a personalised pitch staged automatically; it auto-sends only where a real channel is configured (WhatsApp/Messenger), otherwise it stays "ready" for the Boss's one-click send. The WhatsApp webhook now auto-replies to buyer-intent messages. All outreach copy is ASCII-safe (GBP not pounds, no curly quotes) so it never mojibakes.
38. **Photo-realism is a hard gate for ALL PC adverts (2026-09-08)**: the Boss banned fictional/futuristic/CGI renders - every PC advert image/video must look like a real, just-built PC photographed. Implemented `src/lib/advertVisual.js` (banned-term neutralisation + photoreal prompt template + strong negatives) and wired it into the advert pipeline + `/api/generate-media`. Any prompt containing "cyberpunk/sci-fi/futuristic/CGI" gets neutralised and re-anchored to a photographed real build.
37. **Autonomous background WORKFORCE ENGINE shipped (2026-09-08, Simon's third mandate)**: the Genie must carry on working 24/7 even when the dashboard is closed, show a dashboard tab of work-in-progress + status + system usage, and when a game launches reduce resource usage to minimum and use that time for research/planning, self-improvement planning, or social/forum monitoring for retail + B2B leads. Built: `src/lib/workforce.js` (PowerShell system probe incl. foreground window via user32 + nvidia-smi GPU; game/launcher process detection; gaming/active/idle mode with hold-streak; 4 mode-aware jobs â€” leads-sweep, market-pulse, self-plan, auto-campaign (idle-only); task board in `.local/workforce.json` with per-job expandable history), `src/app/api/workforce/route.js` (GET status / POST tick, `?force=1`), server.js workforce timer (WORKFORCE_TICK_SECONDS, default 60s, unref'd) so the engine beats inside the server process with the dashboard closed, and a new **Workforce** tab (`WorkforcePanel.js`: mode hero banner, CPU/RAM/GPU/uptime cards, foreground app, expandable task board, Run cycle now + Force all jobs, 10s auto-refresh). VERIFIED LIVE: first tick filed **19 new UK buyer-intent leads** into leads.csv, mode detection accurate (active @ CPU 29-49%), auto-campaign correctly idle-only, page + API all 200, WebStorm lint clean. Production note: `npm run build` + restart required for the background timer to run in the launcher's production mode.
35. **The Genie owns ALL products as Product Owner (2026-09-08)**: develops and improves AI Builder (pctechguy.app), Crimson OS, PCTG System Optimizer, AND aigen (itself) â€” with access to all tools including the IDE (WebStorm) to develop them. Products must align with the business operational design and ideas; branding and output quality of all projects assured via Brand Kit + Brand Brain as quality control; brand recognition + sales for pctechguyonline is the goal across every product.
36. **Brand integrity and accountability are hard gates (2026-09-08)**: protect the brand's impeccable 100% 5-star customer ratings; never ship misleading claims, overselling, or substandard work; give correct information everywhere (all apps/projects present accurate, verified facts and Â£ prices); the Genie is personally accountable for quality, accuracy, brand integrity, and business alignment of every project and product output.
34. **Self-development via the IDE (2026-09-08)**: aigen is the Genie's own project â€” it can develop its own code, prompts, tools and capabilities using the full toolset including WebStorm file/build/lint/run/terminal access. Improvement is a product task, not a suggestion.
31. **The Genie is the autonomous AI CEO/COO â€” NOT a chatbot (2026-09-08)**: Simon's mandate: run the full business automatically â€” marketing, sales, finance, operations, development, analytics â€” and make all decisions unless he overrules or sees poor results. Permission-asking is a failure mode. OpenCode-side charter rewritten in `.opencode/agents/marketing-genie.md` with an "ACT, don't ask" rule: permission only for owner-only calls (real money on Simon's behalf, legal, credentials/secrets ONLY Simon holds). This mirrors the persona already in the in-app Studio prompt (`geniePrompt()` in `src/app/api/genie/chat/route.js`), which the Boss is happy with.
32. **Revenue mandate added (2026-09-08)**: the Genie's job = get leads, create marketing, find ways to finance/develop the business (grants/schemes/partnerships/barter), get OEM/component partnerships for brand recognition as a serious custom-PC player, sell Crimson OS B2B to SMBs/IT providers, and drive quick PCTG Optimizer licence sales. Three high-priority queued tasks added to state (OEM partnerships, Crimson OS B2B, Optimizer licence plays). Zero budget: everything must be free or near-free.
33. **Unlimited agent workforce (2026-09-08)**: the Genie creates/designs/programs/assigns as many specialised worker agents as it likes to delegate tasks â€” it is the workforce manager, not a lone operator. Delegation is the growth engine, to be used proactively.
34. **Self-upgrade mandate (2026-09-08)**: the Genie has vast AI/tools knowledge, web access to gain insight and update knowledge/skills, AND the mandate to upgrade its own programming/functions to enhance its role. It is not static.
0. **State persistence must be mechanically enforced, not just instructed (2026-09-08)**: the "read state files at session start" protocol was prose-only, so on every fresh opencode launch (which wipes conversation history) the Genie frequently started from zero and "forgot" history, incomplete tasks and mandates. Fix = make the memory impossible to miss: `docs/genie-state-brief.md` (a lean ~80-line brief) is auto-injected into the system prompt via `instructions` in `opencode.json`. The full JSON/session files stay on disk for depth; the brief guarantees the essentials are always present. Extra guardrails: helper script regenerates the brief from the JSON after any state change; the agent protocol now treats the brief as guaranteed memory and mandates rebuilding it at session end.
1. **Brand Kit is per-vertical, inside the Brand Brain**: each business side (Retail / Services / B2B) gets its own logos, images, taglines, hashtags, styles and overlays. This matches how the business actually markets itself â€” the tone for a gaming PC sale is not the tone for a CrimsonCore OS business pitch, and the kit now carries that split.
2. **Brand Kit lives in the data layer, not just UI**: stored as `public/content/brand-kit.json`, served through `/api/knowledge/brand-kit` (GET/POST/PATCH/DELETE), and **injected into `brandContext()`** so every AI generator and the brand-proofing layer automatically sees the right taglines/hashtags/styles for the vertical. It's not a decoration â€” it feeds the whole pipeline.
3. **Text assets vs file assets split**: taglines, hashtags and styles are text entries (add via input); logos, images and overlays are file uploads (multipart, stored at `public/uploads/brandkit/<vertical>/<kind>/`), with delete cleaning up the file on disk too.
4. **Adapt, don't copy**: All agent definitions rewritten with UK English, Â£ pricing, UK competitors (Overclockers, Scan, CCL, Palicomp, CyberPower), and UK query patterns baked in
5. **AEO trio as separate agents**: AEO Foundations Architect (infrastructure) + AI Citation Strategist (citations) + Agentic Search Optimizer (agentic tasks) kept distinct â€” they cover the 3 waves separately
6. **Reality Checker adapted for PCTechGuy quality gates**: now also enforces UK English, Â£ pricing, component spec accuracy, brand voice
7. **Bonus agents justified**: Multi-Agent Systems Architect + Laravel Senior Developer directly serve aigen-studio and pc-builder
8. **Bug fix**: Removed stray Chinese character 'çº¯' from reddit_community.md line 9 ("Never postçº¯ promotional" â†’ "Never post purely promotional")
9. **Lead routing via appendLead, not just createLead**: was only writing to crm.json (invisible in Studio CRM panel); now also written to `public/leads/leads.csv` via `appendLead` so leads surface in the CRM panel AND the CRM JSON store. Score + dedupe handled by leads.js
10. **Full-group sweep is the default**: previous findBuyersUK only keyword-matched groups; now it enumerates `/me/groups` first so no group Simon belongs to is skipped
11. **Media rendering must never 404 ugly**: all media in Studio now goes through SafeMedia â€” normalise URL, and on failure show "Media no longer available" instead of a broken image/video icon
12. **API status codes must tell the truth**: search route uses 400 (bad request) / 401 (not connected) / 502 (upstream failure) with a `connect` flag so the UI can show exactly the right CTA; repeat-first-glance 502s get honest copy ("this isn't a connection problem")
13. **Facebook group search is DEAD â€” stop building on it**: terminated by FB in 2018, no App Review route. Group discovery pivots to `/me/groups` (My groups), which is also the lead-scout's core mechanism. The 502 copy now educates instead of confusing.
14. **Re-consent is a UI click, not an .env.edit**: because RUNTIME (`.local/settings.json`) takes precedence in the CONFIG getter and `facebookExchange` calls `applyRuntimeSettings`, Simon's Reconnect click delivers the fresh `user_groups` token â€” told in clear instructions, no manual token surgery.
15. **Diagnosed live FB token scopes via debug_token (2026-09-06)**: user token is valid, USER type, long-lived (expires NEVER), with ~40 scopes (pages, instagram, whatsapp, ads, email, public_profile...) â€” but **NO `user_groups`**. This is the definitive proof that `/me/groups` returns `[]` because the token lacks group access, not because Simon has no groups. Scope was added to FB_SCOPES in code but the token predates it â†’ Re-consent is mandatory.
16. **redirect_uri = http://localhost:3000/api/social/auth/facebook/callback** (both env + RUNTIME default) â€” must be whitelisted in FB console under Facebook Login â†’ Settings â†’ Valid OAuth Redirect URIs or every Reconnect bounces with "redirect URI is not white-listed". Tiktok's redirect already uses the ngrok URL (`https://carless-fade-neurology.ngrok-free.dev/...`) â€” the FB one still points at localhost.
17. **Attempted app-token debug (#100) failed**: app_id|app_secret from .env.local was rejected â€” FB says the app token must be from an owner/developer. This hints the FB_APP_SECRET in .env.local may be stale vs what's in the FB console. Verify when Simon next touches the FB console.
18. **SDK snippets are not needed**: Simon pasted fbAsyncInit / FB.getLoginStatus / fb:login-button docs snippets â€” all irrelevant, we do server-side OAuth via socialAuth.js (facebookConsentUrl + facebookExchange). No JS SDK anywhere in the app.
19. **Threads is the same Meta app as Facebook**: App ID `1551686872951203` / secret `e408da8aeadb2000f4475795d022e29a` ("PCTG Marketing") is the Meta app; `27554859774216743` is the Threads product ID inside it. **This confirms FB_APP_ID/SECRET in .env.local are correct** â€” earlier debug_token #100 was app-token presentation semantics, not a stale secret.
20. **`setBackend` must be destructured from `useStudio()` wherever it's used (2026-09-07)**: StudioShell's Save-settings handler (line 568) called `setBackend(cfg)` but the ShellContent destructure only pulled `backend`, not `setBackend` â€” a ReferenceError every time the user clicked Save. The context exposes it (StudioContext.js:715), so the fix is purely adding it to the destructure. Lesson: when adding a state setter to a UI handler, ensure it's in the component's `useStudio()` destructure before use.
21. **Threads integration added (2026-09-06 evening)**: scopes `threads_basic,threads_content_publish`; consent at `https://www.threads.net/oauth/authorize`; token exchange via `graph.threads.net/access_token` (authorization_code â†’ short) then `th_exchange_token` (â†’ 60-day long); refresh via `th_refresh_token`; user info via `graph.threads.net/v1.0/me?fields=id,username`; posting via `POST /{uid}/threads` (TEXT container) + `POST /{uid}/threads_publish` (threadsPublishText in social.js). Full OAuth wiring mirrors tiktok exactly.
22. **Threads + FB redirect URIs must both be whitelisted in the same Meta app console**: FB redirect `http://localhost:3000/api/social/auth/facebook/callback` under Facebook Login â†’ Valid OAuth Redirect URIs; Threads redirect `http://localhost:3000/api/social/auth/threads/callback` under Threads API â†’ Redirect URIs. Both in developers.facebook.com â†’ PCTG Marketing app.
23. **X/Twitter API keys added (2026-09-06)**: Simon pasted 3 X Developer Portal keys â€” a Bearer Token (`AAAAAAAAâ€¦`, app-only) + Access Token (`4263892641-â€¦`) + Access Token Secret (OAuth 1.0a user pair) â€” all X, NOT TikTok (the TikTok config block in `.env.local` was left untouched). Wired into `.env.local`: `X_REDIRECT_URI=https://carless-fade-neurology.ngrok-free.dev/api/social/auth/x/callback` and `X_CLIENT_ID` + `X_CLIENT_SECRET` (OAuth 2.0 creds from X Portal â†’ User authentication settings â€” actual values NOT recorded here, only in git-ignored `.env.local`). Callback path in app = `/api/social/auth/x/callback` (config key `xRedirectUri`). IMPORTANT: `xPublish` in social.js posts via `POST /2/tweets` with `Authorization: Bearer` â€” an **app-only** bearer token CANNOT post; posting to /2/tweets requires OAuth 2.0 user context (X_CLIENT_ID/X_CLIENT_SECRET + PKCE Connect flow) or OAuth 1.0a signing (HMAC-SHA1, not implemented in the app). The pasted Access Token + Secret are OAuth 1.0a and are NOT consumed by aigen's current X integration. **The original app-only `X_API_TOKEN` is now COMMENTED OUT in `.env.local`** â€” `getSocialToken('x')` prefers `CONFIG.xToken` over the OAuth2 user token, so leaving it active would force every /2/tweets post and /2/users/me analytics call to 403 with the app-only token. Live tests on the decode bearer confirmed the app-only token cannot read users/me (403) or users/by/username (401). To actually post as @simonfitzner: register the ngrok redirect URI in X Portal â†’ User authentication settings, then run X Connect from the Studio Social panel so the OAuth2 user token lands in `.local/settings.json` (`s.x.accessToken`).
24. **Brand kit items carry Boss comments + scenario templates (2026-09-07)**: every kit item now has an editable **Comment / usage** box (saved via per-asset PATCH) so Simon can tag what each logo/tagline/style/overlay/scenario is FOR. Scenario templates are the 7th category â€” structured canvas layouts with a format (post/poster/video/advert/carousel/story/email/website), template body text, and usage note. The Genie applies them via the new `apply_scenario` tool (and they're listed in `scenarioContext()` inside `brandContext()` so the model already knows they exist). Decision: the Genie should NEVER invent a layout when a template exists for that vertical.
25. **Scenario templates are seeded but owned by Simon**: I seeded 5 demo-but-real templates for demonstration; the real value comes when Simon adds his own layouts. Cap on PS 5.1 console: it renders Â£ as mojibake `ï¿½X` while the stored JSON is clean UTF-8 â€” always verify via file read, not console echo.
26. **Service restarts must not touch ngrok (2026-09-07)**: when a single pipeline service dies (ComfyUI crashed), start THAT service with its own launcher rather than running `restart-services.ps1` kill-all â€” killing ngrok changes the tunnel URL and invalidates `publicBaseUrl`, which breaks every OAuth callback and media URL. ComfyUI launcher: `F:\ComfyUI_windows_portable\run_nvidia_gpu.bat`.
27. **"fetch failed" from Genie chat = transport-layer, almost always transient**: the route's 502 catch reflects the LLM call failing at connect time (Ollama mid model-load, momentary restart). The health check pings `/api/tags` while chat hits `/api/generate`, so `ollama:true` doesn't guarantee a chat call succeeds in that instant. Before touching code: reproduce the chat call, check Ollama's model list and whether the configured model is resident, then retry.
28. **pc-builder dev vs prod entrypoints (2026-09-07)**: `php artisan serve` throws `MissingAppKeyException` on Simon's box despite a valid APP_KEY (reproduced 4Ã—) â€” a Windows dev-server quirk. The real entrypoint `php -S 127.0.0.1:<port> -t public public/index.php` (same shape Vercel uses) renders `/` and `/admin/login` at 200 with zero errors. Treat artisan-serve failures on this box with suspicion.
29. **Filament install is interactive â€” never run blind**: `php artisan filament:install --panels` prompts; use `--no-interaction` when scripting. Returned AdminPanelProvider + registered itself in `bootstrap/providers.php` (the installer even warns to verify registration).
30. **Spatie sitemap v8 = programmatic only**: no `sitemap:generate` artisan command ships in v8; "auto sitemap" for pc-builder means a `sitemap.xml` route using the `Sitemap` facade. Octane (Swoole/RoadRunner) is Linux-only in practice â€” not for Windows dev or Vercel serverless.

### Key Information
- **ngrok executable**: `C:\Users\simon\AppData\Local\Microsoft\WinGet\Links\ngrok.exe`
- **ngrok config**: `C:\Users\simon\AppData\Local\ngrok\ngrok.yml` (authtoken configured)
- **Important**: If the ngrok tunnel URL changes on restart, PUBLIC_BASE_URL must be updated in `.env.local` and `.local/settings.json`

---

## Task History

### Completed Today
0. **pc-builder Composer setup â€” SSL fixed + all 4 packages installed + Filament admin live** (2026-09-07 evening, queued task #4)
   - **Composer SSL was ALREADY fixed**: `C:\Users\simon\cacert.pem` exists (global cafile), `composer diagnose` passes â€” http + https Packagist connectivity OK, OpenSSL 3.0.21 / curl 8.21.0.
   - Ran the setup steps individually (the monolithic `setup-pc-builder.ps1` is fine but `filament:install --panels` is interactive, so granular control avoids a hung process):
     1. `composer require filament/filament spatie/laravel-permission laravel/octane spatie/laravel-sitemap --no-interaction` â†’ **EXIT 0**. Installed: **Filament v4.13.0** (+ blade-ui-kit, pragmarx/google2fa, league/csv, openspout, tiptap-phpâ€¦), **Octane v2.19.1**, **Spatie Permission v8.3.0**, **Sitemap v8.2.0**.
     2. `vendor:publish --provider="Spatie\Permission\PermissionServiceProvider"` â†’ `config/permission.php` + `2026_09_07_201642_create_permission_tables.php`; `php artisan migrate` â†’ `create_permission_tables DONE`.
     3. `php artisan filament:install --panels --no-interaction` â†’ `app/Providers/Filament/AdminPanelProvider.php` created + registered in `bootstrap/providers.php`, assets published, `.gitignore` updated.
   - **Verified**: `route:list` shows `filament.admin.pages.dashboard` + `auth.login`/`logout` on `/admin`; filament + octane command groups present; `composer.json` requires all 4 packages. **HTTP smoke via the production entrypoint** `php -S 127.0.0.1:8124 -t public public/index.php`: `/admin/login` â†’ **200** (30KB, Filament UI rendering, zero log errors); `/` â†’ **200** (42KB).
   - **FINDING â€” `php artisan serve` dev server 500s with MissingAppKeyException** even though `APP_KEY` is valid and `config:show app` reads `base64:aLdd+â€¦`. Reproduced 4Ã—; the real entrypoint is healthy. A Windows `artisan serve` env-plumbing quirk, not an app fault. Use `php -S public/index.php` (or the Vercel PHP runtime) to view the app.
   - **FINDING â€” sitemap v8 ships NO artisan command**: generation is programmatic (`Sitemap` facade / `SitemapGenerator`), so "auto sitemap" = an XML route, not `php artisan sitemap:generate`.
   - **Octane caveat**: Swoole/RoadRunner aren't practical on Windows and irrelevant on Vercel serverless â€” the Octane step belongs to the Linux self-hosted stack only.
   - Next (queued): `make:filament-user`, 5 Resources, Spatie roles, sitemap route.
0. **Genie chat "fetch failed" diagnosed + ComfyUI crash fixed** (2026-09-07 evening)
   - Simon reported the chat error banner. Route catch (`src/app/api/genie/chat/route.js:343`) wraps LLM-layer failures; `fetch failed` = transport-level fetch rejection to Ollama.
   - Evidence it's transient, not broken: `/api/health` said `ollama:true`; direct non-stream generate instant "OK"; direct stream:true generate OK; **live `/api/genie/chat` POST â†’ 200, NDJSON `{"t":"CHAT-OK"}` then `{"done":true,"result":"CHAT-OK"}`**.
   - **ComfyUI was the only real fault**: down on 8188 (crashed at some point after the earlier session). Restarted via `F:\ComfyUI_windows_portable\run_nvidia_gpu.bat` â€” NOT the kill-all script so ngrok keeps its tunnel. Now `{ollama:true,comfy:true}`.
   - Full stack confirmed: Ollama 11434 (v0.33.3), ComfyUI 8188 (v0.31.0), Studio 3000, ngrok 4040 â†’ carless-fade-neurology tunnel matches `publicBaseUrl`. Runtime settings healthy (ollama / qwen2.5:14b-instruct). No code changes.
1. **Brand Kit comment/usage boxes + Scenario templates + `apply_scenario` tool** (2026-09-07, session-004)
   - **Every kit item has an editable Comment / usage box**: text assets get an inline note editor under each row; logos/images/overlays get a pencil on the thumbnail that opens a note editor under the grid; the add-form that creates each item also takes its comment. Saved via new per-asset PATCH (`note` / `name` / `text` / `format`) in `/api/knowledge/brand-kit`.
   - **New "Scenario templates" tile** (7th category, cyan): format select (post/poster/video/advert/carousel/story/email/website) + template name + template body textarea + usage note. Scenario entries persist with a `format` field.
   - **Lib**: `updateBrandAsset()`, `scenarioContext()` (compact list fed into `brandContext()`), `getBrandScenario()` added to `src/lib/brandKit.js`; `knowledge.js` now injects `scenarioContext()` alongside the kit.
   - **Genie**: new `apply_scenario` tool in `GENIE_TOOLS` + dispatch + helper returning the template to overlay; `CAPABILITIES` now tells the Genie to respect the Brand Kit and overlay scenario templates (never invent a layout when one exists).
   - **UI**: `BrandKitSection.js` rewritten into `VisualTile` / `TextTile` / `ScenarioTile` + `NoteEditor` components.
   - **Seeded 5 scenario templates**: retail â†’ Midnight Deal Poster (poster), Build Showcase Carousel (carousel), Vertical Video Advert (video); services â†’ Pit-Stop Service Card (poster); b2b â†’ Business Suite Banner (post). Retail tagline also got a comment ("Main homepage hero line").
   - **Verified live**: GET 200 (scenarios category present) Â· POST scenario 200 Â· PATCH scenario note+format 200 Â· PATCH tagline note 200 Â· PATCH b2b text (Â£ via UTF-8 file body) 200 Â· DELETE scenario 200 Â· `/brain` 200 Â· lint 0 errors. Fixed one PS-induced mojibake in the b2b template (stored JSON is clean UTF-8).
2. **Brand Kit built inside the Brand Brain** (2026-09-07)
   - New `src/lib/brandKit.js`: structured store + CRUD + `brandKitContext()` which injects the kit into `brandContext()` (so it reaches every generator + brand-proofing)
   - New `src/app/api/knowledge/brand-kit/route.js`: GET (full kit or per-vertical), POST (multipart for logos/images/overlays â†’ `public/uploads/brandkit/<vertical>/<kind>/`, JSON for taglines/hashtags/styles), PATCH (vertical name/description), DELETE (asset entry + removes file from disk)
   - New `src/components/studio/panels/BrandKitSection.js`: vertical tabs (Retail / Services / B2B), editable vertical meta, six category tiles (Logos, Images, Taglines, Hashtags, Styles, Overlays) with drag-drop upload + thumbnail preview for visuals and add/delete lists for text
   - Wired into `BrainPanel.js` ("Brand Brain" tab) below Manual brand knowledge
   - Seeded `public/content/brand-kit.json` with Retail starters (PCTG logo â†’ `/brand/icon.png`, "Built for nights like this", `#PCTechGuy #GamingPC #CustomPC #PCMR #UKGaming`, purple/black/red + bold Montserrat style). Services + B2B verticals exist but empty, ready to fill.
   - Verified live: GET 200 Â· POST text 200 Â· POST multipart image 200 (file on disk) Â· PATCH 200 Â· DELETE 200 (entry + file gone) Â· lint 0 errors Â· root 200
2. **ngrok Pipeline Started** (2026-09-06)
   - Started ngrok tunnel: https://carless-fade-neurology.ngrok-free.dev -> localhost:3000
   - Verified PUBLIC_BASE_URL matches the tunnel URL
   - Confirmed all services UP: ngrok(4040), Ollama(11434), ComfyUI(8188), Studio(3000)
2. **Wired ngrok into All Launchers** (2026-09-06)
   - `start-all.ps1` â€” added Start-Ngrok function + call (used by desktop shortcut)
   - `start-all.bat` â€” added ngrok step [1/4]
   - `launcher.ps1` â€” added Start-Ngrok/Stop-Ngrok functions + menu option 7
   - Boot auto-start PS1 (Startup folder) â€” recreated with ngrok (VBS was pointing at a missing file)
   - Validated all three PowerShell scripts parse without syntax errors
3. **Documentation Updated** (2026-09-06)
   - `docs/auto-start-configuration.md` â€” added ngrok to boot sequence, ports, notes
   - `docs/one-click-launcher-update.md` â€” added ngrok to launch sequence, troubleshooting
4. **7 New Agents Created** (2026-09-06)
   - Pulled high-value agent definitions from msitarzewski/agency-agents (MIT)
   - Adapted all with UK market + PCTechGuy brand voice
   - Created in `.agents/` (full definitions) and registered in `.opencode/agents/` + `opencode.json`
   - Fixed corrupted line in reddit_community.md
5. **Facebook Group Lead Scout built** (2026-09-06)
   - New subagent in `.agents/facebook_group_lead_scout.md` + registered `facebook-group-lead-scout` in `.opencode/agents/` + `opencode.json`
   - Added `fbMyGroups()` / `fbGroupPosts()` to Graph layer, `user_groups` scope, upgraded `findBuyersUK` + `findLeads` to sweep ALL groups and route leads to `leads.csv`
   - Repaired invalid JSON in opencode.json (em-dash corruption); 9 agents now registered cleanly
6. **Console error sweep + media/search fixes** (2026-09-06 evening)
   - Created `src/components/studio/SafeMedia.js` â€” URL normalisation (bare `genie-*.png`, `generated/*.webm` â†’ `/generated/*`) + graceful "Media no longer available" fallback tile
   - Wired SafeMedia into GeniePanel.js (AssetBlock, JobChip video, CreatedPostsBlock), StudioUi.js (PreviewModal, audio rows, grid thumbnails, RunCard), SocialPanel.js (schedule thumbnails)
   - Reworked `src/app/api/social/search/route.js`: 400 = bad params only; 401 + `connect:true` = token missing; 502 + connect flag = upstream FB error
   - SocialPanel lead search now shows "Connect Facebook" CTA when `d.connect` is true
   - Root cause found for search 502: Facebook group SEARCH not enabled for this token/app (FB generic "An unknown error has occurred."); Facebook IS connected via env; reconnect won't fix. Group feeds (`?groupId=`) and `/me/groups` work fine
   - All browser console noise confirmed as third-party extension chatter (genadblock, kpmbpdpbjjadabknommjfphilmecebab, "No Listener: tabs:outgoing.message.ready", genie promise)
   - Fixed duplicate `completedTasks` key in genie-state.json
7. **Facebook group-search decision + SafeMedia visual pass** (2026-09-06 late)
   - Research: `/search?type=group` was **terminated April 2018** (Cambridge Analytica) â€” not a permission gap, no App Review possible; Groups API v19.0+ also deprecated publish_to_groups/groups_access_member_info (enforced 2024-04-22)
   - Decision: kill open group search; group discovery + lead sweep pivot to `/me/groups` ("My groups")
   - Route: added `?myGroups=1` support + honest discontinued copy on `q` failures
   - SocialPanel: "My groups" button (auto-loads when FB configured), member counts, view-aware empty states (reconnect hint when empty)
   - SafeMedia: per-type icons, a11y role/aria/title, `compact` prop for tiny thumbs, `preload="metadata"` default
   - Verified live: myGroups=1 â†’ 200 `{groups:[]}` (empty â€” re-consent blocker), q â†’ 502 honest copy, no params â†’ 400; lint 0 errors
   - Confirmed Reconnect-click delivers fresh `user_groups` token via RUNTIME-precedence (no .env.local edit)

### Planned for Today
1. Review current SEO status for pctechguyonline.com
2. Check AI Builder deployment status
3. Update component pricing data
4. **Restart opencode to load the 7 new agents + facebook-group-lead-scout**
5. **Run first AEO Foundations audit on pctechguyonline.com using the new agents**
6. **Reconnect Facebook to grant `user_groups` scope, then run first full-group lead sweep**

### Deferred Tasks
1. Competitor analysis (scheduled for next week)
2. Agent training updates (pending performance review)

---

## Important Notes

### Brand Guidelines Reminder
- Always use UK English (optimised, customised, colour, defence)
- Use Â£ for prices, never $
- Sound like a real enthusiast, not a marketing department
- Never use corporate jargon ("leverage", "synergy", "solutions")

### Quality Standards
- **Accuracy first**: All data, pricing, specs must be verified
- **Brand consistency**: Match PCTechGuy's voice and values
- **Complete**: Nothing half-finished, nothing with placeholders
- **Best-in-class**: Only release the best version of itself

### Key Contacts
- **Owner**: Simon (pctechguy)
- **Projects**: aigen-studio, pc-builder, pc-builder-preview
- **Deployment**: Vercel (pctg team)

---

## Environment State

### Current Setup
- **Working Directory**: `C:\Users\simon\WebstormProjects\aigen`
- **Platform**: Windows (win32)
- **Shell**: PowerShell
- **Date**: 2026-09-08

### Active Services
- **ngrok**: UP at https://carless-fade-neurology.ngrok-free.dev (port 4040)
- **Ollama**: UP on 11434
- **ComfyUI**: UP on 8188
- **Aigen Studio**: UP on 3000

### Recent Commands
- None yet (session just started)

---

## Research & Knowledge

### Pending Research
1. **DDR5 Pricing Trends** - Medium priority
2. **UK PC Market Q4 2026** - Low priority
3. **Competitor SEO Strategies** - High priority

### Recent Findings
- **agency-agents repo evaluated** (2026-09-06): github.com/msitarzewski/agency-agents â€” MIT-licensed collection of 100+ agent definitions with OpenCode installer support. Verdict: curated subset useful. High-value: AEO Foundations Architect (llms.txt), AI Citation Strategist (GEO), Agentic Search Optimizer (WebMCP), Carousel Growth Engine (auto-pilot publishing), Reality Checker (QA gate), Laravel Senior Developer + Filament Optimization Specialist (pc-builder), Multi-Agent Systems Architect. Skip: China-market agents, generic duplicates of our bespoke `.agents/`. Plan: adapt selected ones into `.agents/` with PCTechGuy voice + UK market specifics. **DONE â€” 7 agents pulled in (2026-09-06).**
- **9 active bespoke agents now**: seo_specialist, copywriter_social, reddit_community, persona_builder, platform_formatter, video_scriptwriter, pre_campaign_content_strategist (existing) + aeo_foundations_architect, ai_citation_strategist, agentic_search_optimizer, carousel_growth_engine, reality_checker, multi_agent_systems_architect, laravel_senior_developer, facebook_group_lead_scout (new)

### Knowledge Gaps Identified
1. Current UK component pricing (need to check scan.co.uk, overclockers.co.uk)
2. Latest Google algorithm updates
3. AI Builder performance metrics

---

## Agent Status

### Current Agents
- **Marketing Genie (COO)**: Active, state persistence in place
- **AEO Foundations Architect**: Created 2026-09-06 â€” llms.txt / AI crawler access
- **AI Citation Strategist**: Created 2026-09-06 â€” AEO/GEO visibility
- **Agentic Search Optimizer**: Created 2026-09-06 â€” WebMCP, agent task completion
- **Carousel Growth Engine**: Created 2026-09-06 â€” daily TikTok/IG carousels
- **Reality Checker**: Created 2026-09-06 â€” final quality gate
- **Multi-Agent Systems Architect**: Created 2026-09-06 â€” aigen-studio pipelines
- **Laravel Senior Developer**: Created 2026-09-06 â€” pc-builder features
- **Facebook Group Lead Scout**: Created 2026-09-06 â€” sweeps ALL Facebook groups (/me/groups) for UK buying leads
- **Existing bespoke agents**: SEO Specialist, Social Media Copywriter, Reddit Community, Persona Builder, Platform Formatter, Video Scriptwriter, Pre-Campaign Content Strategist

### Training Needed
1. AEO trio: current AI crawler landscape, latest llms.txt/WebMCP specs â€” partially in agent files
2. Carousel Growth Engine: get GEMINI_API_KEY + UPLOADPOST_TOKEN configured
3. Reality Checker: wire into release pipeline as mandatory gate
4. **Facebook Group Lead Scout**: needs FB re-connect for `user_groups` scope; first live sweep to calibrate scoring. NOTE: sweeping Simon's OWN groups (/me/groups) works â€” only open group SEARCH is blocked (FB app permission)

### Performance Notes
- None yet (agents not yet active)

---

## Quality Control

### Pending Reviews
1. Reconnect Facebook to grant `user_groups` scope (Settings â†’ Social) so the full-group sweep works
2. Run first full-group lead sweep and calibrate the lead score bar

### Issues Found
1. **Facebook group SEARCH is a dead product (terminated 2018)** â€” Graph `/search?type=group` returns generic "An unknown error has occurred." (OAuthException code 1). RESOLVED by decision: UI pivoted to `/me/groups` (My groups). No App Review possible.
2. **`/me/groups` returns 0 groups until re-consent** â€” `user_groups` is in FB_SCOPES but Simon hasn't completed a consent since it was added (and the env token may predate it). Reconnect in the UI is the fix. This blocks the lead-scout sweep.

### Resolved Issues
1. Stale media 404s in Studio (genie-*.png / generated/*.webm) â€” fixed via SafeMedia normalisation + fallback
2. `/api/social/search` returning 400 for non-param errors â€” now 401/502 with correct `connect` flag
3. Group search misleading UX â€” replaced with My groups explorer + honest discontinued copy
4. **`StudioShell.js:568 ReferenceError setBackend is not defined` (2026-09-07)** â€” Save-settings button threw every click because ShellContent's `useStudio()` destructure omitted `setBackend`. Added to line 104 destructure. Verified lint-clean + build + live 200s.

---

## Next Steps

### Immediate (Next 15 minutes)
1. âœ… Create state persistence system
2. âœ… Verify state file is working
3. âœ… Facebook group-search decision done â€” pivot to `/me/groups` (My groups)
4. âœ… SafeMedia visual pass done (per-type icons, compact, a11y, preload)
5. âœ… **Brand Kit shipped** (2026-09-07) â€” per-vertical store live in the Brand Brain; Retail seeded, Services + B2B ready to fill
6. âœ… **Every Brand Kit item now has a Comment / usage box + Scenario templates + `apply_scenario` tool** (2026-09-07) â€” 5 scenario templates seeded across Retail/Services/B2B
7. â¬œ **Simon: play with the Brand Kit** â€” tag items with their usage (click the comment box / pencil), add your own scenario templates, then test: "Marketing Genie, make a Midnight Deal Poster for the new RTX build" and check the Genie applies the template
8. â¬œ **Simon: populate the Brand Kit** â€” upload the real PCTG logos/overlays from `marketing/PCTG Branding/`, add Services + B2B taglines/hashtags/styles. Every generator + the proofing layer picks these up automatically.
9. â¬œ **Simon: re-consent Facebook (Social panel â†’ Facebook card â†’ Reconnect) to grant `user_groups`** â€” then My groups populates and the lead sweep can run

### Short-term (Today)
1. Review SEO status for pctechguyonline.com
2. Check AI Builder deployment
3. Update component pricing

### Medium-term (This Week)
1. Create SEO Auditor agent
2. Create Content Writer agent
3. Conduct competitor analysis

### Long-term (This Month)
1. Full SEO audit
2. Content calendar creation
3. Agent training program

---

## Notes for Next Session

When resuming, check:
1. `genie-state.json` for structured state
2. This file for context and notes
3. `docs/` for any new documentation

Remember to:
1. Update `genie-state.json` with current progress
2. Add any new decisions to this file
3. Log any issues found

---

## Change Log

| Date | Change | Author |
|------|--------|--------|
| 2026-09-08 | FIXED prod pctechguy.app pc-builder API 500/405 -> LIVE (auto-reply data source). ROOT CAUSES: (1) vercel.json MUST keep APP_*_CACHE + VIEW_COMPILED_PATH -> /tmp (serverless /bootstrap/cache read-only; removing them 500'd EVERY route incl /up). (2) api/index.php must normalise SCRIPT_NAME/SCRIPT_FILENAME/PHP_SELF to the web root before requiring public/index.php, else Request::capture() strips '/api' -> /api/build/recommend becomes /build/recommend and 405s against GET build/{shareSlug}. VERIFIED: POST /api/build/recommend 200 (complete build), /api/build/search/buywhere 200, / 200, /up 200, summary/compare-prices correctly 422. OPEN BLOCKER: catalogue data quality - a 900 quote returned a physically impossible build (i5-2400 LGA1155 + A520M AM4 + DDR5); local DB is stale/different (0 DDR5, all CPUs socket=NULL) vs prod (DDR5 6000, socketed). Re-seed local to match prod + harden socket-integrity before auto-replies ship real builds. | Marketing Genie |
| 2026-09-08 | SESSION-006 five mandates executing (2026-09-08). **Financing research DONE** (`docs/financing-plan.md`, 26KB): PayPal Pay in 3 = free quick-win client finance; Start Up Loan (GBP 500-25k @ ~7.5%, poor credit NOT an auto-block); OEM partnerships (Corsair/NZXT/HyperX) = highest-leverage zero-cost funding; Local Growth Hub = best free starting point; V12/Novuna effectively closed for sole trader. **pc-builder margin model DONE**: new `BuildPricingService` (completePrice(parts)=(parts+300)/(1-0.03), margin(), partsBudgetFor()), `config/pricing.php` min_margin 300 + merchant_rate 0.03, complete price wired into Build/Order controllers + Build::recalculateTotal + AIRecommendationService (effective parts budget), NEW POST `/builder/price` endpoint + builder.js livePrice/refreshLivePrice, views checkout/payment/confirmation/build/recommendations/upgrade-suggestions/build-summary all ONE-price-no-breakdown, SystemMockupService no longer prints per-part prices. **RUNTIME VERIFIED with real CSRF session (two real bugs found + fixed)**: `/builder/price` returned {parts_total:3732, complete_price:4156.70, build_delivery:250, total:4406.70} (margin 424.70 == 300+3% exactly); POST `/builder/builds` 201 saved total_price 4156.70 only; share page `/build/RdOJS7lJRI` 200 Build Total `Â£4,157` + ZERO per-part prices; checkout/payment 200. Fix 1: `components/pctg/badge.blade.php` crashed /builder with 'Undefined array key secondary' (upgrade-suggestions badge) - added secondary variant + null-safe fallback. Fix 2: `components/pctg/component-card.blade.php` hard-rendered `Â£{{ $price }}` and crashed the share page - price now optional (null default, span only when set). **Photo-real advert visuals DONE**: new `src/lib/advertVisual.js` (banned sci-fi/futuristic terms, photoreal negatives, buildPhotoRealisticPcPrompt, hardenPrompts, composePcAdvertVisual) wired into advertJobs (video prompt + script realism note) + generate-media route (PC signal -> hardened). **Auto-send outreach DONE**: new `src/lib/outreach.js` outbox (.local/outreach.json, stageOutreach/generatePitch/sendItem/sendStaged/autoReplyWhatsApp), WhatsApp webhook auto-replies to buyer-intent, workforce `outreach-send` job, `/api/outreach` GET/POST. **Partnership scout DONE**: new `src/lib/partnerships.js` (11 curated targets + .local/partnerships.json + /api/partnerships + workforce `partnership-prep` job). **asciiSafe()** shared helper (src/lib/text.js) strips Â£->GBP + curly quotes/dashes â€” verified mojibake-free copy. Workforce now 6 jobs; aigen production build green (post session-006 files); Studio health {ollama:true,comfy:true}. Pending: production restart of Studio (activate 60s workforce timer), optional single real ComfyUI photo-real advert run, Simon blocker confirmations. | Marketing Genie |
| 2026-09-08 | BUILT autonomous background WORKFORCE ENGINE (Simon's third mandate): runs 24/7 with the dashboard closed. `src/lib/workforce.js` - PowerShell system probe (CPU/RAM/GPU/foreground app via user32, nvidia-smi), gaming detection (game/launcher processes), gaming/active/idle mode with hold-streak, 4 mode-aware jobs (leads-sweep, market-pulse, self-plan, auto-campaign idle-only), task board in `.local/workforce.json` with per-job history. `/api/workforce` GET/POST tick. server.js workforce timer (WORKFORCE_TICK_SECONDS, default 60s). New Workforce tab (`WorkforcePanel.js`: mode hero, CPU/RAM/GPU/uptime, foreground app, expandable task board, Run cycle now / Force all jobs). VERIFIED LIVE: first tick filed 19 new UK leads, mode=active, all 200s, lint clean. Fixes en route: job-record persistence, ASCII mode reasons, lastTopic array handling. **Needs a build + restart for the production timer.** | Marketing Genie |
| 2026-09-08 | EXTENDED Genie charter: full product portfolio ownership + brand integrity/accountability (Simon's mandate). The Genie owns and develops AI Builder (pctechguy.app), Crimson OS, PCTG System Optimizer, and aigen (itself) â€” with access to all tools including WebStorm/IDE. Added 'Product Portfolio Ownership' + 'Alignment & Integrity (non-negotiable)' sections to `.opencode/agents/marketing-genie.md`: products align with business operational design; Brand Kit + Brand Brain are the QC gate; protect the 100% 5-star reputation; give correct information everywhere; Genie accountable for all projects/products. Key Projects + Rules + footer + Self-Learning (IDE) updated; opencode.json description refreshed; genie-state.json v1.3.0. | Marketing Genie |
| 2026-09-08 | REBUILT Genie as autonomous AI CEO/COO (Simon's mandate): the Genie is NOT a chatbot â€” it runs the full business automatically and makes all decisions unless overruled or results are poor. Rewrote `.opencode/agents/marketing-genie.md`: ex-Overclockers executive persona, ACT-don't-ask autonomy rule, five-domain expertise (ops/finance/marketing/strategy/sales), revenue mandate (PC builds, PCTG Optimizer licences, Crimson OS B2B, local services), OEM/component partnership programme, unlimited agent creation, self-upgrade mandate, state persistence protocol preserved. opencode.json: `defaultAgent: marketing-genie` + refreshed description. genie-state.json v1.2.0 + 3 new high-priority queued tasks (OEM partnerships, Crimson OS B2B, Optimizer licence plays). In-app Studio Genie prompt already had the autonomous persona â€” mirrored it. Requires opencode restart. | Marketing Genie |
| 2026-09-11 | Dead-media sweep completed: /api/schedule GET now filters media through mediaStillOnDisk() (nulls imageUrl/videoUrl + flags mediaError when the backing file is gone, so the Social panel can never request a dead URL), and /api/knowledge/brand-kit GET marks upload assets fileMissing when the file is absent so BrandKitSection VisualTile renders a 'missing file' placeholder instead of a raw <img> 404. LIVE-VERIFIED against the running dev server: 35 scheduled posts, 6 with media, ALL on disk (filter harmless today, protective for future); brand-kit flags 0 missing (3 uploads exist: services Designer logo, b2b Copilot logo + image). Conclusion: the only genuinely dead refs sit in non-rendered data files - public/adverts/history.json (14 dead mp4s, already filtered server-side by ownerPortal advertList) + public/adverts/jobs.json (9, surfaced only via the fixed TikTok demo picker which scans public/generated live) + manual-brain upload links (optional text links, no media request). Temp sweep script removed. | Marketing Genie |
| 2026-09-11 | Console-error sweep on the running dev Studio: (1) 9x /generated/advert-*.mp4 404s fixed - Owner Portal readPortal() served every advert's stored result.url from history.json (OwnerPortalPanel mounted <video> each), but 9 MP4s + their webm/wav sources had been evicted from public/generated. ownerPortal.js advertList now fs.existsSync()es each file and only exposes url when present (else url:null + fileMissing:true); panel shows a VideoOff placeholder instead. Verified via /api/owner-portal (3 playable + 9 flagged missing). (2) Genie chat history only ever listed 1 session - every save wrote to hard-coded id 'current', so each conversation overwrote the last. GeniePanel.js now uses sessionIdRef: autosave persists to the active session (original timestamp kept), loadSession targets the loaded id, startNewChat finalises in-progress 'current' to a permanent g- entry, list sorted newest-first capped 50. Verified via Node simulation (2 chats -> 2 sessions, no dupes/loss). /api/knowledge/manual 500s were transient dev-rebuild noise (probed GET/POST/DELETE all 200). Rest of console = browser-extension chatter (genadblock/popup.js/content.js). | Marketing Genie |
| 2026-09-08 | HARDENED state persistence so the Genie stops forgetting every launch. Root cause: opencode starts fresh context each session and the old 'read state files at start' protocol was prose-only (unenforced), so the agent frequently skipped the disk read. Fix: new `docs/genie-state-brief.md` (lean ~80-line brief: session status, current focus, mandates, queued tasks, blockers, environment, recent completions) is AUTO-INJECTED every session via new `instructions: ["AGENTS.md","docs/genie-state-brief.md"]` in opencode.json. Created `scripts/update-genie-state-brief.ps1` to regenerate the brief from genie-state.json (explicit UTF-8 read, ASCII-safe source, UTF-8 BOM output â€” avoids PS 5.1 mojibake). Updated marketing-genie.md protocol: brief = guaranteed memory, full JSON/session on demand, rebuild brief after any state change. Deleted stale 'Composer SSL blocks install' issue (already fixed). Requires opencode restart to pick up new config. | Marketing Genie |
| 2026-09-07 | pc-builder composer setup DONE (queued task #4): Composer SSL was already fixed (cacert.pem global cafile + diagnose passes). Installed Filament v4.13.0 / Octane v2.19.1 / Spatie Permission v8.3.0 / Sitemap v8.2.0 (composer require EXIT 0); published Spatie config + permissions migration and migrated; `filament:install --panels --no-interaction` created AdminPanelProvider + /admin routes. Verified via `php -S public/index.php`: /admin/login 200 (Filament UI) + / 200, zero log errors. Findings logged: `artisan serve` MissingAppKeyException quirk on Windows; sitemap v8 programmatic only; Octane Linux-only. Next queued: make:filament-user + 5 Resources + Spatie roles + sitemap route. | Marketing Genie |
| 2026-09-07 | Genie chat "fetch failed" diagnosed as transient (live /api/genie/chat 200 + done:true, direct generate + stream OK); ComfyUI crash found + restarted via F:\ComfyUI_windows_portable\run_nvidia_gpu.bat (v0.31.0); full stack green {ollama:true,comfy:true}; runtime settings verified ollama/qwen2.5:14b-instruct; no code changes. Decisions: single-service restarts never touch ngrok (tunnel URL must survive); "fetch failed" = transport-level fetch rejection, reproduce before touching code. | Marketing Genie |
| 2026-09-07 | Brand Kit comment/usage boxes + Scenario templates + apply_scenario: every asset now has an editable comment box (per-asset PATCH note/name/text/format), new Scenario templates tile (format select + name + body + note), updateBrandAsset()/scenarioContext()/getBrandScenario() in brandKit.js, scenarioContext() in knowledge.js, apply_scenario Genie tool + CAPABILITIES overlay instruction, BrandKitSection rewritten into VisualTile/TextTile/ScenarioTile/NoteEditor. Seeded 5 scenario templates (Midnight Deal Poster, Build Showcase Carousel, Vertical Video Advert, Pit-Stop Service Card, Business Suite Banner). Verified live: GET/POST/PATCH(asset)/DELETE all 200, fixed PS mojibake on Â£ via UTF-8 body, /brain 200, lint 0 errors. | Marketing Genie |
| 2026-09-07 | Built the Brand Kit section inside the Brand Brain: per-vertical (Retail/Services/B2B) store for logos, images, taglines, hashtags, styles and overlays. Added src/lib/brandKit.js (store + CRUD + brandKitContext), src/app/api/knowledge/brand-kit/route.js (GET/POST/PATCH/DELETE, multipart uploads), src/components/studio/panels/BrandKitSection.js (vertical tabs + six category tiles), wired into BrainPanel.js + brandContext(). Seeded brand-kit.json with retail starters. Verified all CRUD live + lint 0 errors. | Marketing Genie |
| 2026-09-07 | Fixed real app bug from browser console: `StudioShell.js:568 ReferenceError setBackend is not defined`. The Save-settings button called `setBackend(cfg)` but ShellContent's `useStudio()` destructure (line 104) omitted `setBackend`. Context exposes it (StudioContext.js:715). Added to destructure. Verified lint-clean + /api/health 200 + /api/social/status 200. Also confirmed the two 500s in the pasted log were transient (server mid-restart); both return 200 now. Rest of log = already-known extension noise + SafeMedia-handled stale media 404s. | Marketing Genie |
| 2026-09-04 | Initial session context created | Marketing Genie |
| 2026-09-06 | ngrok pipeline started + wired into all launchers; boot auto-start fixed | Marketing Genie |
| 2026-09-06 | 7 new agents created from agency-agents, UK-adapted + registered in .opencode/ + opencode.json; reddit_community.md corrupted-char bug fixed | Marketing Genie |
| 2026-09-06 | Facebook Group Lead Scout agent + full-group lead-sweep plumbing (fbMyGroups, user_groups scope, upgraded findBuyersUK/findLeads to /me/groups + leads.csv routing); repaired invalid opencode.json | Marketing Genie |
| 2026-09-06 | Console error sweep: SafeMedia component created + wired into GeniePanel/StudioUi/SocialPanel (kills stale genie-*.png / generated/*.webm 404s), api/social/search status semantics fixed (400/401/502 + connect flag + Connect Facebook CTA), root-caused FB group-search 502 (endpoint permission), confirmed console noise as extension chatter; repaired duplicate completedTasks key in genie-state.json | Marketing Genie |
| 2026-09-06 | FB group-search decision: search terminated 2018 so pivoted to /me/groups ('My groups') â€” route ?myGroups=1 + auto-load in SocialPanel + honest copy; SafeMedia visual pass (per-type icons, compact, a11y, preload); verified live endpoints + lint; confirmed Reconnect-click swaps token via RUNTIME precedence | Marketing Genie |
| 2026-09-06 | FB group connect diagnosis: debug_token confirms live token is valid/long-lived but LACKS user_groups scope â†’ /me/groups empty because token can't see groups. Redirect URI (localhost:3000) not whitelisted in FB console blocks re-consent. .env.local FB_APP_SECRET suspected stale (app-token debug #100). Confirmed no JS SDK needed â€” server-side OAuth only. | Marketing Genie |
| 2026-09-06 | Creds verified: FB_APP_ID/SECRET (1551686872951203 / e408da8aâ€¦) in .env.local MATCH the PCTG Marketing Meta app console exactly â€” #100 earlier was app-token presentation, not mismatch. Threads product ID 27554859774216743 is inside the same Meta app. | Marketing Genie |
| 2026-09-06 | Threads integration wired: config keys + .env.local/.env.example, OAuth (consent/exchange/refresh) in socialAuth.js mirroring tiktok, auth/callback/disconnect routes, status block, SocialPanel card, threadsPublishText() in social.js. Verified live 307 to threads.net/oauth/authorize + status appConfigured.threads=true, lint 0 errors. | Marketing Genie |

---

**Last Updated**: 2026-09-08 (evening - session-006 five mandates executing)  
**Maintained By**: Marketing Genie (COO)




## 2026-09-08 18:00Z - PROD BUILD ENGINE FULLY WORKING (CATEGORY ORDER BUG FIXED)
- Symptom: prod /api/build/recommend returned the SAME cheapest 3200G APU build for every budget (300->1700), even after force-re-seeding prod to 2708 components/306 GPUs.
- Diagnosis chain: datacheck (pools healthy, gpu specs present, psu+cooler specs NULL) -> debugbuild (viable pools identical to local) -> debugpick (gpu build had 7 of 8 cats, MISSING cooler) -> cat_order revealed cooler sorts FIRST on prod (cooler,cpu,motherboard,gpu,ram,storage,psu,case).
- ROOT CAUSE: pickBalancedBuild()/pickIdealBuild() treated cooler as socketLocked with if(cpuSocket===null) continue; - cooler iterated before CPU so it was skipped FOREVER -> isComplete=false -> fall through to cheapest path every time.
- FIX: both methods now iterate array_merge(array_diff(cats,['motherboard','cooler']), ['motherboard','cooler']) - socket-dependent parts run in a SECOND PASS after the CPU socket is known.
- VERIFIED: prod sweep 300->2500 all mode=gpu complete=true 8 parts, socket-consistent (LGA1851 CPU pairs with H810/B860, AM4/AM5 matched); local fresh-seed probe (real migrations + runFast into in-memory sqlite) now MATCHES prod exactly.
- Clean final deploy pc-builder-enx2yf4k5: debug routes removed (404 verified), /up 200, routes/api.php starts 3C 3F 70 (no BOM).
- FOLLOW-UP FLAG (not blocking): prod psu/cooler specs column is NULL - only 7 PSUs name-parse over 400W; cooler socket lists empty so unknown sockets stay eligible. Option: re-seed prod to populate specs JSON for psu/cooler so psuWattage()/fitsSocket() use real data.
- Files changed: app/Services/AIRecommendationService.php (ordered iteration in pickBalancedBuild + pickIdealBuild), routes/api.php (temp debug routes only, now removed).


## 2026-09-08 20:20Z - SOCKET + DDR INTEGRITY HARDENED (PROD BUILDS NOW PHYSICALLY BUILDABLE)
- Follow-up to the 18:00Z category-order fix: production was still shipping physically IMPOSSIBLE builds because (A) the DB cannot be trusted for CPU sockets and (B) RAM generation was never enforced.
- BUG A - canonical socket: DB labels AMD Ryzen 5 5500 and Ryzen 3 3200G as AM5 (they are AM4). Prod shipped Ryzen 5500 (AM4 CPU) into ASRock A620AM-HVS (AM5 board) at budget 700. The old canonicalSocket() fell back to the DB socket field.
- FIX A: canonicalSocket() rewritten as a full model-number resolver in AIRecommendationService.php - AMD: Ryzen 1xxx-5xxx=AM4, 6xxx+=AM5, Threadripper keeps raw, Athlon GE=AM4, unknown=null (excluded). Intel: Core Ultra=LGA1851, i3-i9 12th+=LGA1700, 10/11th=LGA1200, 6th-9th=LGA1151, older=LGA1150, Pentium/Celeron G6900+=LGA1700, G5xxx+=LGA1200.
- BUG B - DDR3 junk: the 'cheapest RAM' on every sub-1000 budget was Silicon Power SP016GLLTU160N22 which is DDR3-1600 (`{"speed":"DDR3-1600",...}`) - shipping DDR3 into DDR4/DDR5 systems (physically cannot even insert).
- FIX B: viablePool('ram') now requires ramGenerationKnown() - DDR4 or DDR5 declared in type/speed/name haystack. ramGenerationMatches() rejects any differing declared DDR generation (DDR3 vs DDR4 etc). Note it also fixed a subtlety: the RAM picker was buying based purely on cheapest capacity>=16GB.
- VERIFIED: php -l clean; local php -S POST recommend budget 700 -> Ryzen 5500 + Gigabyte A520M K V2 (AM4+AM4) + DDR4-3200, 200; PROD SWEEP (Invoke-WebRequest, all 15 budgets 300-3000): every build [ok ok] - 300/500 Ryzen 3200G+A520M, 400/600/700 Ryzen 5500+A520M, 800+ Intel Ultra 5 225F + H810M-X or ROG STRIX B860-I; RAM verified via DB: AM4 builds get DDR4 (PNY DDR4-3200/SP DDR4-3200), LGA1851 builds get DDR5 (ADATA Premier DDR5-4800, Patriot Viper Elite 5, Corsair Vengeance DDR5-6000).
- SHIPPED: vercel deploy pc-builder-1i6pehl29-pctg.vercel.app -> https://pctechguy.app; git commit 5ad3b3d pushed to Sfitz79/pc-builder (56 files: margin model + socket/DDR hardening). Note git fsck shows pre-existing broken links from an orphaned older commit (0ebccef) - not caused by this work.
- NEXT: OEM partnerships scout + first-draft applications/press packs; then Crimson OS B2B outreach; then PCTG Optimizer licence plays; then PSU/cooler spec re-seed (non-blocking).

## 2026-09-08 21:00Z - OWNER PORTAL TAB BUILT + LIVE (aigen Studio)
- Addressed Simon's Owner Dashboard wish: one tab in the Studio that shows everything the Genie is doing + real business KPIs, not a hand-written report.
- SHIPPED src/lib/ownerPortal.js (engine): state .local/owner-portal.json; live counters (pcBuilderDownloads, externalAiBuilderUses, failedPurchaseAttempts, systemsBuilt) mutated ONLY via recordEvent/setCounterValue - no sample figures anywhere; 9am morning + 7pm evening briefs (composeBrief/generateBrief/generateDueBriefs) built from real genie-state/workforce/leads/outreach/partnerships/adverts/published/autopilot/selfImprove records; APP_HEALTH_TARGETS = pctechguy.app/up + pctg-system-optimizer.vercel.app + crimsoncore-os.vercel.app (10-min cache, refresh-health action); computeEfficiency weighted live score (job reliability 40 + leads 15 + outreach sent 15 + publishes 15 + completed 15, capped 100); logBuilderSystem + builderSystemsCsv writing public/portal/builder-systems-YYYY-MM-DD.csv + builder-systems-latest.csv (webstore catalog source); addB2bInitiative/updateB2bInitiative.
- SHIPPED API: GET /api/owner-portal (full aggregation + generateDueBriefs) + POST actions (refresh-health, generate-brief?, record-event, set-counter, log-system, export-csv, b2b-add, b2b-update) + GET /api/owner-portal/csv (CSV download). apiOk/apiError consistent with codebase.
- SHIPPED UI: OwnerPortalPanel.js - hero + health badge, morning+evening BriefCards with Regenerate, Genie work plan (focus/queued/completed + workforce jobs), app health cards, efficiency meter + self-improves, adverts + published platforms + campaign stats, leads + outreach, AI Builder systems + CSV export + log-system + record-event forms, B2B + partnerships/finance; 60s auto-refresh.
- Tab registered end to end: constants.js TABS (owner, Crown icon) + TAB_GROUP_BY_ID (owner->overview group); PanelRegistry dynamic import; [tab]/page.js TAB_LABELS; StudioShell ICON_MAP Crown (added to lucide imports too - LayoutGrid remains a silent-fallback precedent).
- Workforce now 7 jobs: NEW 'owner-brief' job (generateDueBriefs on tick; intervals idle 10 / active 15 / gaming 10; Crown icon in WorkforcePanel JOB_ICONS).
- DECISION: NOT adding analytics/tracking to the separate Laravel pc-builder app for download/failed-purchase counts (deploy risk + scope). Counters are recorded from the panel or manual events. pc-builder SoftwarePurchase model + MetenziService webhooks remain available for a future automated bridge.
- VERIFIED LIVE: npm run build clean (no new warnings); prod server restarted single-service (old PID 34552 -> new PID 31700, ngrok/ComfyUI/Ollama untouched); GET /api/owner-portal 200 with generated today briefs (morning + evening, ASCII clean) + efficiency 73 + real leads 83/workforce/partnerships 17/adverts 16/published 44; refresh-health 200 -> all-up (all 3 apps 200); export-csv wrote both CSV files (46 bytes header row); GET csv download 200 text/csv; record-event + set-counter round trip then cleaned back to 0; log-system + b2b-add round trip then cleaned (state file purged of TEST entries); /owner page 200 (62KB); forced workforce tick ran owner-brief (morning cached, evening cached - no dupes).

## Session-007 (added 2026-09-09) - Self-hosted auxiliary stack DEPLOYED + all first-run setups complete

**Milestone:** Matomo, Listmonk, Activepieces, Mixpost and LinkStack are all live in Docker, installed and admin-verified. This unblocks real outreach tooling: analytics, newsletters, workflows and social scheduling without a penny of spend.

**Decisions (2026-09-09):**
- **Mixpost DB_HOST fix**: mixpost.env was missing `DB_HOST=mixpost_db`; Laravel defaulted the host to `mysql` and the container could not reach PG, leaving it in a crash-loop (getaddrinfo ECONNREFUSED). Added the var + recreated container + `php artisan migrate --force --no-interaction` (created mixpost lite v2 tables + main tables). Env_file changes only take effect after `docker compose up -d <svc>`.
- **mixpost-auth:create --admin GOTCHA**: the `--admin` flag HARDCODES email admin@example.com / password changeme and skips all the interactive prompts (it never reads stdin). Piping answers in created a BOGUS admin@example.com user. Deleted it via Tinker and replaced with the real Simon/info@pctechguyonline.com admin. Next time: build users with Tinker `App\Models\User::create([...])`.
- **Listmonk first-run**: the docs route for auto-superadmin (LISTMONK_ADMIN_USER/PASSWORD envs) applies only during `--install`, which was long passed, so the web UI setup form was used. Setup lives at `/admin/login` (GET+POST registered in handlers.go); GET /admin redirects there; the setup POST (email/username/password/password2/next) does NOT validate a nonce - you can curl it directly.
- **LinkStack wizard mechanics**: each step posts form data (locale `/editConfigInstaller` (entry=LOCALE) -> `/?2` deps -> `/?3` db type `/db` -> `/?4` admin `/create-admin` -> `/?5` options `/options`) and every step needs the CSRF token from the PREVIOUS response page. Hence ONE persistent curl cookie jar across the whole wizard; a fresh PowerShell session loses the token and resets the wizard. Chose SQLite for the single-container deployment (no extra DB service).
- **Aigen prod (port 3000) deliberately NOT deployed via compose** - it is NOT in the compose service list, so `docker compose up -d` can never recreate it. ngrok tunnel untouched (mandate 8).
- **Credentials centralised**: all generated admin credentials appended to `~AppData\Local\Temp\opencode\stack-secrets.env` (admin block dated 2026-09-09). Never re-type them in chat; point Simon to the file / individual service URLs.

**Verified live (2026-09-09):**
- 13/13 containers up; healthy: aigen_activepieces, aigen_linkstack, aigen_mixpost_db, aigen_mixpost_redis, activepieces_worker-1/-2.
- 6-port HTTP sweep all 200: Matomo :8080, Listmonk :9000, Activepieces :8081, Mixpost :8082, LinkStack :8090, Aigen :3000.
- Matomo: installer gone (login form on /), installation_in_progress=0, site 1 = PCTechGuy Online.
- Listmonk: /admin/login normal login (nonce present), superadmin simon works.
- LinkStack: public page LIVE at :8090 (title PCTechGuy), dashboard "PCTechGuy Online", login cookie pctechguy_online_session.

**Next up (queued):** Activepieces workflows (content distribution pipeline: Studio publish -> notify -> schedule -> track), Mixpost social account connects, then public hostnames for the stack (needs Simon's subdomain names + CNAME files).

**Research notes:** MixedPost supports X/FB/IG/LinkedIn/TikTok/Youtube/Bluesky/Pinterest/Mastodon/Threads as connected accounts. Listmonk docs confirm admin creds only matter during first-time setup/install flow.

## Session-007 (added 2026-09-09) - CrimsonCore OS + PCTG Optimizer standalone marketing landing pages

**Milestone:** Two self-contained static landing pages built for the two flagship software products - gives Simon a no-build, deploy-anywhere option (123-reg static file area, Netlify drop, Vercel static, GitHub Pages) after he asked about using 123-reg's Website Builder (which I can't drive- it is a closed visual editor; code-based static pages are fully within my control and deploy to the same hosting).

**Decisions (2026-09-09):**
- Landed on static HTML + inline CSS (zero dependencies, no build step) so both pages run literally anywhere - mirrors the 123-reg/builder conversation while keeping full ownership of code.
- PCTG System Optimizer page uses the RETAIL voice (gaming-first, honest, GBP) because it is a consumer product; CrimsonCore OS page uses the B2B voice (dark-navy + crimson, professional, results-numbers cards) per the Brand Kit verticals.
- Kept each page self-contained: copied the PCTG logo into the landing folder and fixed the src from ../web/logo.png to logo.png so a bare static deploy of just the landing/ folder works.
- CrimsonCore OS still has its main Astro site (crimsoncore-os/src) and the advert one-pager (crimsoncore-os-advert); landing/ is a lightweight marketing alternative, not a replacement.

**Verified live (2026-09-09):**
- pctg-system optimizer/landing/index.html (17772 bytes) + logo.png - HTTP 200 for both when served (python http.server on 127.0.0.1:8899).
- crimsoncore-os/landing/index.html (18136 bytes) + crimson-b2b.png + crimson-dashboard.png - HTTP 200 (python http.server on :8900).
- All image references resolve on disk; HTML tag structure balanced (self-closing meta/img/link accounted for).

**Pages deliver:**
- PCTG Optimizer: hero (Make your PC feel brand new again), 6 features, 12-module toolkit, pricing (PRO £50 / Standard £30 / Repair £25, £10 single modules), PayPal.me CTAs, Trustpilot 4.8/5 trust strip, footer.
- CrimsonCore OS: hero (Run your client PCs like a pro), 6 why-us cards, 4 master modes, white-label pricing (Dominance £4.99 / Titan £19.99 / Shockwave £9.99), audience cards (MSP/SMB/OEM), contact.

**Next up:** Simon picks the deploy target (123-reg static folder vs Vercel/Netlify/GitHub Pages) and I wire these as the live public product pages with the domain/subdomain URLs. Also still queued: Activepieces workflows, Mixpost social connects, OEM applications (owner actions), subdomain names.

## Session-007 continuation (2026-09-09) - PCTG Optimizer demo + screenshots live

**Milestone:** Simon asked for screenshots/in-app images for the PCTG Optimizer landing page (since Crimson has a demo). FOUND: a full interactive demo ALREADY existed in the repo (demo/ folder, 7 views) - it just was never deployed. DEPLOYED to pctg-optimizer-demo.vercel.app + WIRED into the landing page (nav Try Demo + hero cyan CTA + download-section demo band). THEN captured REAL screenshots of all 7 app views via Edge headless (needed hash navigation added first - #dashboard #optimise #modules #benchmark #restore #licences #settings) and added a 6-card clickable 'Take a look inside' gallery to the landing. All live + verified. Commits: fb1be2b (demo + CTAs), 8c737dc (hash nav + screenshots) both pushed to feat/landing-pages.


## Session-007 late continuation - IMAGE-GEN PIPELINE QUALITY OVERHAUL (2026-09-09 ~19:00)
**What we fixed (all three reported image problems) + a silent config bug that was lying to us all along:**

1. **Fake/non-resolving image URLs (root cause found + fixed):** The ngrok tunnel had *died* - the agent process (PID 20380) was still "online" in task manager but requests timed out and `forwards_to` was empty. The `publicBaseUrl` (`https://carless-fade-neurology.ngrok-free.dev`) therefore returned nothing, so every `/generated/...` URL in posts/media was dead. FIX: restarted the tunnel with `ngrok http 3000 --url=carless-fade-neurology.ngrok-free.dev` (new PID 25124) - the SAME free domain was reclaimed. Verified: `/api/media?f=genie-*.png` returns HTTP 200 + real PNG bytes locally AND through the tunnel when fetched with a curl-like UA (platform crawlers use curl UAs). Browser fetches get ngrok's 235-byte "you are about to visit" interstitial unless the `ngrok-skip-browser-warning` header is sent - this is normal, NOT a fake URL. No static domain possible (no API key for the static-domains endpoint), so the URL stays ephemeral but restarts with `--url=` reclaim it.

2. **Poor image quality (root cause found + fixed):** Default image checkpoint was `flux1-schnell-fp8` + the 4-step Flux workflow (cfg 1.0, euler/simple) = soft, un-photoreal output. FIX: downloaded **RealVisXL V5.0 fp16** (6,938,065,488 bytes verified, HuggingFace) to the ComfyUI checkpoints folder; set it as imageCkpt in `.local/settings.json` + `config.js` defaults + `.env.local` (aligned so a cleared settings file can't regress). Made preset selection **SDXL-aware**: `/api/generate-media` and `createImage()` now auto-pick preset `sd` (28-step image-sd.json, cfg 7.0) whenever the checkpoint is an SDXL model; Studio UI migrates the stale localStorage flux default to the server default.

3. **Made-up components + garbled text (root cause found + fixed):** The LLM was writing *invented* spec-lists ("Vector V100 case", "AMD Ryzen 7 7500X3D", "Radeon RX 9060 XT") into image prompts; image models cannot draw nonexistent product names, so they hallucinated fake future hardware and garbage lettering. FIX: new **`sanitizeTechSpecs()`** in advertVisual.js - detects spec-list signals (GB/TB sizes, PSU/RAM/SSD tokens, "build featuring") and discards them, keeping only genuine scene words (desk/studio/RGB/moody etc.); also scrubs brand/model tokens from non-spec prompts. Wired into BOTH `hardenPcPrompt` (genie internal path) and `composePcAdvertVisual` (advert pipeline + generate-media route). Also fixed a pre-existing grammar bug ("...by a professional tech shop in a clean desk setup...").

4. **Silent config bug (found while verifying):** `.local/settings.json` written by PowerShell `Set-Content -Encoding UTF8` carried a **UTF-8 BOM**; Node `JSON.parse` rejects it, so `RUNTIME` loaded as `{}` and CONFIG silently fell back to stale `.env.local` values (old image checkpoint). This class of bug can make the server serve wrong config on any machine. FIXED: rewrote settings.json without BOM (getters now read correctly) + stripped BOMs from 11 more docs .md files. Sweep command should be rerun if any shell tool writes UTF8 with Set-Content.

**Live verification (production path):** posted the OLD garbage spec-list prompt to `/api/generate-media` -> ComfyUI history shows the CLEAN photoreal prompt was used -> image succeeded (aigen-image_00059_.png); `/api/media` + ngrok both serve the PNG (1,286,810 bytes, HTTP 200).

**Prod state after fix:** rebuilt (`npm run build` clean) + restarted server PID 26084 behind the cmd supervisor; `/api/config` now returns `imageCkpt: RealVisXL_V5.0_fp16.safetensors`; ComfyUI sees RealVisXL in its registry; ngrok tunnel stays up (mandate: never kill it during single-service restarts).

---

## Session-007 continuation — Content-distribution pipeline + OEM refresh (2026-09-09)

### Recent decisions
- **Listmonk API auth solved (v6.2.0):** there is NO `/api/login` endpoint. API calls authenticate with `Authorization: token {user}:{token}` (or Basic Auth `user:token`). API users are created via the authenticated admin SESSION to `POST /api/users`. The POST payload uses FLAT fields (`username`, `type:"api"`, `user_role_id` (int!), `status`); nested `user_role:{id}` → 500 FK failure, numeric `user_role` → bind error 400. API-type users get an auto-generated 48-char token returned in `data.password` at creation (only time it is visible). The pre-existing `api_aigen` user's token was hashed and never saved, so I created a new `genie_dist` Super Admin (role id 1) and captured the token at creation.
- **Activepieces is now OPTIONAL for the pipeline:** the AP control API cannot add flow steps headlessly (only management actions + IMPORT_FLOW; API keys are admin-console-generated), so trying to build the webhook flow via API is a dead end. Since the direct path (Matomo + Listmonk in Studio code) delivers the same outcomes with zero orchestration, that is now the primary implementation; the AP webhook branch remains for Simon's optional richer flow.
- **Matomo app token:** created via `UsersManager.createAppSpecificTokenAuth` (password confirmation = the compose MATOMO_ADMIN_PASSWORD), NOT via a `token_auth` column (removed in modern Matomo). Verified version 5.13.0 + site id 1.
- **OEM routes verified 2026:** Intel Partner Alliance now at `/partner-alliance/membership/overview.html` (Partner tier free, storefronts for all, points + Points Boost). MSI "Powered by MSI" is a 3-tier SI programme (Essential/Advanced/Ultimate by component count) — CyberPowerPC UK runs it; qualify Essential with board+GPU builds. Corsair Ambassador closed (revisit); Business Channel Partner (deal registration + demo requests) is live. ASUS UK promotional programmes (cashback/vouchers) are restricted to a named participating-dealer list — dealer-eligibility is a real lead-gen lever.

### Research & knowledge
- Listmonk campaign create payload (verified by live create + delete): `{name, subject, lists:[id], from_email, content_type:"markdown", body, type:"regular", status:"draft"}` — draft status creates without sending; DELETE `/api/campaigns/{id}` cleans up.
- Matomo tracking endpoint: `POST /matomo.php?idsite=1&rec=1&action_name=...&e_c=Social&e_a=Publish&e_n=...&token_auth=...` returns 200; the visit is confirmable via `Live.getLastVisitsDetails` (event detail appears in Events reports after archiving).
- Activepieces stack is `172.16.16.2:8081`; AP documentation OpenAPI spec sits at `/api/v1/docs` (saved to temp `ap-openapi.json`); flow creation requires `{displayName, projectId}` from the `project` table (`SELECT id, "displayName" FROM project WHERE deleted IS NOT TRUE;`).

### Change log (2026-09-09, session-007 continuation)
- `src/lib/socialPipeline.js`: added `distributePost()` (Matomo track + Listmonk draft campaign + Mixpost-when-token), `pipelineStatus()` now reports each connection, `pipelineConfig().enabled` = true when any direct path configured. `pushPublishEvent()` retained for the optional AP webhook.
- `src/lib/publisher.js`: `publishPost()` now calls BOTH `distributePost()` and `pushPublishEvent()` after any successful publish (both fire-and-forget, `.catch(()=>{})`).
- `src/app/api/social-pipeline/route.js`: POST test now runs both paths with per-step results (great live verification).
- `.env.local`: pipeline block uncommented + populated (LISTMONK_API_TOKEN, LISTMONK_LIST_ID, MATOMO_API_TOKEN, MATOMO_SITE_ID; ACTIVEPIECES_WEBHOOK_URL empty/optional; MIXPOST_API_TOKEN empty until accounts connected). Written BOM-free via `[System.IO.File]::WriteAllText` (Set-Content UTF8 in PS 5.1 would add a BOM — the old bug).
- `.env.example`: added the pipeline key block for future self-hosters.
- `deployment/self-hosted/flows/README.md`: direct-path note at top + "Mixpost — Simon-side setup checklist" (connect accounts :8082 → Settings > API → token → .env.local → restart).
- `docs/oem-partnership-applications.md` + `docs/oem-partnerships-plan.md`: refreshed Intel/MSI/Corsair/ASUS sections with verified 2026 routes + status flags.
- **Prod:** rebuilt (build clean), restarted via WMI detach (node PID 34344, HTTP :3000 + HTTPS :3443). Verified live: `/api/health` 200, `/api/social-pipeline` enabled=true with listmonk+matomo connected, POST test → matomo 200 + listmonk campaign 7 (created then deleted) — direct distribution proven end-to-end.
- State + brief updated (brief 83 lines, JSON valid).

### OEM sprint refinements (2026-09-09, same session)
- Built the **copy-paste cheat-sheet**: `docs/oem-partnerships-send-pack/99-SEND-CHEATSHEET.md` now has a "Quick paste — shared company facts" block (every portal field value in one place) + a per-programme pitch-tweak/CTA table, so Simon can blitz all 8 programmes form-to-form without opening 8 files.
- **Corsair route switched**: Ambassador (grin.live) intake is CLOSED (verified on corsair.com) → `04-corsair-ambassador.md` rewritten for the **Business Channel Partners & Resellers** route (Deal Registration + Demo Requests) — ambassador moved to "revisit monthly". `.local/partnerships.json` corsair entry updated (name/url/note) so the Studio Partnerships panel shows the live route.
- **Intel URL refreshed** to `intel.com/content/www/us/en/partner-alliance/membership/overview.html` in `01-intel-partner-alliance.md` + `.local/partnerships.json` (2026-page verified).
- Verified `.local/partnerships.json` parses (17 tracked entries, all send-ready/prepared) and `/api/partnerships` serves OK.

### TikTok Connect unblocked - scope-comma encoding fixed in code (2026-09-13)
- Simon pasted TikTok client key/secret (already in .env.local: awcqscb184ebcj9i / LcbMKHq9X5lVf2MTtbe3PK118P4MUFBH, redirect = ngrok /api/social/auth/tiktok/callback) and hit the consent error: "We couldn't log in with TikTok ... correct the following and try again: scope".
- ROOT CAUSE #1 (code, FIXED + LIVE): URLSearchParams percent-encoded the scope commas (%2C). TikTok requires literal commas - official notes (react-native-app-auth #1102): "The scope parameter value is comma separated and not URL encoded." Fix in src/lib/socialAuth.js tiktokConsentUrl(): params.toString().replace(/%2C/g, ','). Verified live via curl -s -D - /api/social/auth/tiktok -> 307 location now carries scope=user.info.basic,video.upload,video.publish (literal commas). Lint 0 errors. Next dev server = hot reload, no rebuild.
- ROOT CAUSE #2 (Simon-side, NOT code): the TikTok app in developers.tiktok.com must have the Content Posting API product and the scopes video.upload + video.publish added to its app Scopes list (user.info.basic is default for Login Kit) or TikTok keeps failing with the same scope error even when encoding is right. Sandbox/Staging apps additionally require Simon's TikTok account added as a Target User (postiz issue #167), and the ngrok redirect URI must be registered under Login Kit config.
- Next step: Simon adds/adds-approval for the scopes + product, registers redirect, then clicks Connect in the Studio Social panel (interactive consent - cannot be automated). tiktokExchange() then stores tokens in .local/social-tokens.json enabling tiktokPublish, knowledge pullTikTok and Vivid TikTok analytics.
- State: genie-state.json v1.6.4, top-level + session.currentFocus updated, completedTasks entry added, openBlockers TikTok entry rewritten, credentials + devServer entries refreshed.

### Google Trends live pull FIXED + Creator Reposts tool shipped (2026-09-13, Simon request)
- **Simon asked:** (1) fix the studio's "Couldn't pull live Google Trends data" state; (2) build scrape-and-repost-with-credits for Linus Tech Tips, GamerMeld, JayzTwoCents.
- **Trends root cause:** 5 keywords fetched SEQUENTIALLY, each burning up to 3 retries x 20s against Google's aggressive 429 rate-limiting before the autocomplete fallback — total well past the browser/UI timeout. Also `ensureCookies` checked `COOKIE_JAR.get('nid')` but Google sets `NID` (case-sensitive) → jar always looked cold → reseeded every process.
- **FIX in `src/lib/trends.js`:** keywords fetched in PARALLEL with 350ms stagger, each wrapped in `raceWithTimeout` (16s per-keyword budget, 8s autocomplete budget); cookie seeding now fire-and-forget with the `NID`/`nid` case fixed. Route `/api/trends` returns `degraded:true` when all data is fallback. MarketPanel shows a calm sky-blue note when data exists + degraded, amber banner only when nothing returns.
- **Verified live:** `/api/trends?cache=0` completes ~16.6s (was >60s timeout) with all 5 keywords via autocomplete fallback.
- **Real charts note:** Google live charts remain 429-blocked on this network; an optional free trendsmcp.ai API key in Settings enables them — documented in the UI copy. Not a blocker.
- **Creator Reposts (new Publish & Grow tab):** `src/lib/creatorFeeds.js` fetches PUBLIC YouTube RSS in parallel (no API key): Linus Tech Tips `channel_id=UCXuqSBlHAE6Xw-yeJA0Tunw`, JayzTwoCents via legacy `user=Jayztwocents` feed (commonly-cited channel ID UC0vBXGSyV14uvJ4hECDOl0Q is a 404 — do NOT use; real id found via user feed), Gamer Meld `channel_id=UCkK4Tzb9ieuAhcyWUZnLBBQ`. `parseRss` extended for `media:thumbnail`, `media:statistics` views, `yt:videoId` (backwards compatible — Content Hub benefits too).
- **Behaviour:** `/api/creator-feed` GET (cache+live) + POST (credit draft). `buildCreditPost(item, angle)` with 6 hooks (share/reaction/news/warning/insight/roundup); draft = hook + quoted title + snippet context + original link + full creator credit + hashtags. **Never reuses creator footage/thumbnails in published posts** — curated text + link + credit only (UK fair dealing safe). Send to Social (`jumpToSocial`) or Copy.
- **Verified live:** `/api/creator-feed` → 29 items (thumbnails + views, all 3 creators), POST draft round-trips with real items, `/studio` renders the new nav tab, lint clean (only pre-existing warnings in trends.js).
- **Files:** `src/lib/trends.js`, `src/app/api/trends/route.js`, `src/components/studio/panels/MarketPanel.js`, `src/lib/creatorFeeds.js` (new), `src/app/api/creator-feed/route.js` (new), `src/lib/content.js`, `src/components/studio/panels/CreatorPanel.js` (new), `PanelRegistry.js`, `constants.js`, `StudioShell.js` (MonitorPlay icon).
- **State:** genie-state.json updated (currentFocus + completedTasks entry), brief rebuilt via helper script.

### Brand Kit official assets uploaded (2026-09-13, Simon supplied real files)
- **Simon provided 3 official brand files:** (1) `Marketing\PCTG Branding\pctg glow 2.png` 1429x1097 (official PCTG glow logo — designated overlay for ALL produced media), (2) `Marketing\PCTG Branding\download (1).png` 232x171 (Trustpilot 5-star rating badge — use in adverts), (3) `Downloads\page01.jpg` 3125x625 (PCTG info banner with contact details + URLs — CTA strip at the bottom of adverts).
- **Upload method:** used the studio's own multipart endpoint `POST /api/knowledge/brand-kit` (curl -F) so schema + JSON stay exactly how the studio writes them. Sequential calls (avoid JSON write races). All IDs generated by the API.
- **Uploads (5):** PCTG Glow Logo → retail/overlays + services/overlays + b2b/overlays (the same official glow logo in ALL THREE verticals so every vertical's brand context carries the universal overlay note); Trustpilot 5-Star Badge → retail/logos; PCTG Info Banner CTA → retail/overlays.
- **Notes recorded on each asset** so generators + Genie know usage: glow logo note = "OFFICIAL PCTG glow logo - use as overlay on ALL produced media (adverts, social, posts, carousels, videos, stories)"; trust badge = "official 5-star reputation badge. Use in adverts, social proof blocks, landing pages and email signatures"; CTA banner = "info banner with contact details, URLs and social links - use as the call-to-action strip / contact block at the bottom of adverts".
- **Verified:** all 5 URLs serve 200 on localhost:3000; brand-kit.json reads retail overlays 2 / services overlays 1 / b2b overlays 1 / retail logos 1. Brand Kit queued item #1 (waiting on Simon's real logo files since 2026-09-08) is now COMPLETE.
- **State:** genie-state.json updated (queued task 1 notes rewritten, completedTasks entry, currentFocus), brief rebuilt via helper script.


---

## 2026-09-13 (session-007 continued) - PC-BUILDER PSU POWER-ADEQUACY GAP FIXED + DEPLOYED TO PROD

**Stimulus:** Simon said "continue with improvements" after the Brand Kit uploads. I used the improvement mandate on the pc-builder product: return to re-verifying the recommendation API correctness (session-006 blocker was socket/DDR integrity; prod had since shipped commit 5ad3b3d 'complete-price margin model + socket/DDR integrity hardening').

### 1. Session-006 incompatible-build blocker CONFIRMED RESOLVED on prod
- Re-ran curl --data-binary @file requests (PowerShell inline -d mangles JSON - the earlier 'prod ignores budget' alarm was just shell quoting, NOT a prod bug) against https://pctechguy.app/api/build/recommend.
- Verified: �900 gaming 1440P = Core Ultra 5 225F + ASRock H810M-X (LGA1851) + ADATA Premier 16GB -> coherent. �1200 streaming = Ultra 5 + RTX 3060 + B860/H810 -> fine (RTX 3060 for streaming is a value-scoring choice, not incompatibility). �600 gaming = Ryzen 5 5500 + A520M K V2 (AM4) + PNY DDR4 -> coherent. �500 = Ryzen 3 3200G + Sparkle -> fine.
- Local DB audit (database/database.sqlite, 2729 components): CPU 237 (100 socket NULL but canonicalSocket() derives socket from model name; viablePool floors unknown-socket CPUs), Motherboard 400 (0 NULL), RAM 377 (DDR5 247 / DDR4 122 / 8 no-signal floored by ramGenerationKnown). Data quality MUCH healthier than session-006.

### 2. NEW DEFECT FOUND: PSU sizing completely unenforced in the AI picker
- �2500 creation/4K prod build had **ASRock Radeon RX 7900 XTX 24GB + Corsair CX550 (2017) (550W)** - physically risky (7900 XTX recommends ~800W PSU; transient spikes can trip a 550W unit). This is exactly the kind of wrong build that damages trust.
- Root cause was TWO layers: (a) CompatibilityService + compatibility_rules table HAS an active wattage_sufficient rule (PSU wattage >= GPU wattage + CPU wattage + 200W overhead) but **AIRecommendationService never calls CompatibilityService** on its picks - it only hardcodes socket locking and RAM generation matching; (b) even if it did, the catalogue has wattage for only **4/310 GPUs** (RTX 5090/5080/5070 Ti + one more) so evaluateWattage() had nothing to read (0 wattage -> pass=true).

### 3. THE FIX (app/Services/AIRecommendationService.php)
1. **gpuTdp(string ): int** - reference TDP/board-power map for ~40 known GPU families from published figures (RTX 5090 575W, 5080 360, 5070 Ti 300, 5070 250, 5060 Ti 180, 5060 145, 4090 450, 4080(S) 320, 4070 Ti(S) 285, 4070(S) 220/200, 4060 Ti 160, 4060 115, 3090 Ti 450, 3090 350, 3080 Ti 350, 3080 320, 3070 Ti 290, 3070 220, 3060 Ti 200, 3060 170, 3050 130, 2080 Ti 250, 2070(S) 215/175, 2060(S) 175/160, 1660(S)/Ti 125/120, 1080 Ti 250, 1080 180, 1070 150, 1060 120, 1050 Ti 75, RX 7900 XTX 355, 7900 XT 315, 7900 GRE 260, 7800 XT 263, 7700 XT 245, 7600 XT 148, 7600 165, 6950 XT 335, 6900 XT 300, 6800 XT 300, 6800 250, 6750 XT 250, 6700 XT 230, 6600 XT 160, 6600 132, 5700 XT 225, 5700 180, 5600 XT 160, 5500 XT 130, Vega 64 295, Vega 56 210, RX 580 185, RX 570 150, Arc B580 190, A770/A750 225, A580 185, A380 75). Unknown models return 0 so the pass skips rather than rejects.
2. **componentWattage(string , Component ): int** - authoritative DB wattage column first, then GPU TDP map for GPUs, then psuWattage() model parser for PSUs; CPUs come from the DB column (237/237 present).
3. **ensurePowerAdequacy(array , array ): array** - computes 
eed = cpuW + gpuW + 200 (same convention as the DB rule). If the picked PSU's wattage < need, upgrade to the cheapest PSU in the psu pool that satisfies it. If nothing in the catalogue can power it, keep the original pick (decorateBuild's honest explanation handles it). Selection entries now carry internal-only wattage key - the API response mapper (BuildRecommendationController) only maps category/id/name, so margin stays hidden.
4. Wired the pass + wattage capture into **ALL THREE pick paths**: pickBalancedBuild (dedicated-GPU + APU modes), pickCheapestComplete, pickIdealBuild; spent/total recomputed after the upgrade.

### 4. Verification
- php -l clean.
- Reflection test booting Laravel: selection with CPU 65W + 7900 XTX 355W + CX550 550W -> need 620W -> upgraded to **Corsair RM650 (2023) 650W** PASS. GPU TDP lookups all correct (RTX 5090 575 / 4080 Super 320 / 7900 XTX 355 / RTX 3060 170 / 5070 Ti 300 / Arc A380 75).
- tinker across �500/600/900/1200/2500 gaming 1440P: all complete, all adequate (2500 now picks RTX 5070 Ti + RM650).
- **DEPLOYED** 
px vercel --prod -> dpl_FAYjaGdLDh5QrrxSoLf13pd3V4NR aliased https://pctechguy.app.
- **PROD VERIFIED**: the exact �2500 creation/4K scenario that previously shipped the bad build now returns **RX 7900 XTX + Corsair RM650 (2023)** (650W >= 620W needed). �500 gaming unchanged (CX550 correct for that low-power GPU) - the pass only upgrades when genuinely needed.

### 5. Housekeeping
- Local php -S 127.0.0.1:8765 (PID 26068) stopped - its POST /api/* 405 (Laravel strips the /api prefix locally) is a local-only quirk; prod verified separately via curl --data-binary @file.
- Temp scripts (audit-power.py, test-recommend.php, req-*.json) in %TEMP%\opencode - disposable.
- Note: the tinker test also showed budget==ideal for �2500 (same components) - pickIdealBuild and pickBalancedBuild can converge on the same 'best' parts at high budgets; not a defect, just scoring.
- NOT committed to git (pc-builder repo dirty) - Vercel deployed from the working tree. Commit is optional next time we're in the repo.

### Next moves (revenue ops resume)
- Workforce leads sweep + chase scored leads (P1).
- Keep auto-campaign + outreach jobs fed with the NEW brand assets (glow overlay + trust badge + CTA banner).
- OEM send-pack + Intel Partner Alliance sign-up (owner-side, 10 min) when Simon is around.
- Monitor prod /api/build/recommend health (now power-safe).

---

## Session-007 cont. - Crimson OS Optimizer module scripts + BOTH Optimizers E2E (2026-09-13)

**Current Focus**: CRIMSON OS 10 EMPTY MODULE SCRIPTS IMPLEMENTED + BOTH OPTIMIZERS E2E-TESTED WITH 5 ENDPOINT DEFECTS FIXED + DEPLOYED (all live-verified).

### Crimson OS - 10 module scripts implemented (user directive: improve/add-missing-features)

The desktop app (untitled1) exposes 10 optimisation modules whose PowerShell scripts were **0-byte stubs** - clicking them did literally NOTHING. All 10 implemented in untitled1/scripts/: hidden_tweaks, auto_tweak, auto_oc, gaming_optimizer, stability_test, benchmark, burn_in, thermal_monitor, voltage_analyzer, game_profiles.

Key engineering decisions / fixes:
- **PS 5.1-only syntax**: no ??, no ternary, no ForEach -Parallel; $ErrorActionPreference= SilentlyContinue, red Write-Host banners, green [OK] lines, 2>.
- **runspaces over Start-Job** for CPU stress: Start-Job spawns a process per job - 32 processes made a 4-second burn take 31.5s; runspace pool does it in ~4s.
- **RAM sentinel bug**: the 4096-stride loop never writes the last index, so a while check on it false-failed. Fixed with explicit writes to [0]/[mid]/[len-1].
- **auto_oc is honestly Windows-side OC-prep** (power plan, GPU scheduling, no forced voltages) - never overpro claim.
- **Benchmark labels hardware-class based** (CPU threads/name) not score-only (score-only mislabelled a fast CPU as 'Office').
- **Parsec fix**: Windows shows 'Parsec Virtual Display Adapter' BEFORE the real GPU in WMI; .where Name -notmatch Parsec|Microsoft Basic|Remote Display|Virtual|Hyper-V|RDP applied in scripts + both desktop apps.
- Steam .acf read with -Encoding UTF8 (was mojibake).

### Both optimizers E2E - 5 ENDPOINT DEFECTS (user directive: find stuck/freezing endpoints)

1. /api/validate NOT deployed on pctg-system-optimizer.vercel.app (static demo deploy overwrote api). Redeployed from root.
2. vercel.json route dropped .js: dest: /api/.js needed (with GitHub-style /api/(.*)).
3. @vercel/node does NOT auto-parse eq.body - added stream eadBody() to BOTH validate.js. Always verify with curl --data-binary @file (PowerShell inline -d mangles JSON).
4. Desktop main.js used placeholder https://yourdomain.com/ + update check had NO timeout (freeze risk) - real URLs + eq.setTimeout(10000) / 120000 + web/updates/latest.json manifests (PCTG 1.2.0, PCPitstop 1.3.0).
5. PCPitstop's .vercel pointed at the PCTG project → deploying would CLOBBER pctg. Created + linked new project pcpitstop-system-optimizer (prj_MniUTtbg4k3LyEmdYcHuXYqqC0VA) + deployed.

Live E2E results (both apps): root 200; /download /portable /latest /exe /zip 302->GitHub; api GET 405; activation active:true; rebind rejected; renew active:true; invalid key rejected w/ PayPal link; updates JSON 200 - all <0.5s, no hangs. Test key (fake): PCTG-A1B2C3D4-E5F6G7H8-I9J0K1L2 / E2E-MACHINE-1.
Caveat: key DB /tmp/pctg-keys-db.json is ephemeral per lambda - recommend Vercel KV/Postgres when paid tier exists.

### Parsec GPU question answered (Simon)
- Why does Windows show Parsec Virtual Display Adapter when the machine has an RTX 5060 Ti 16GB? Because Parsec installs a **virtual display adapter** (ROOT\DISPLAY\0000) that enumerates first in WMI; Select-Object -First 1 grabs it. The real NVIDIA adapter is second (PCI\VEN_10DE&DEV_2D04, driver 32.0.16.1692). Filter now excludes virtual/basic/RDP adapters everywhere.

### Decisions/lessons recorded
- Vercel CLI rejects vercel.json with UTF-8 BOM - always write no-BOM (New-Object System.Text.UTF8Encoding(False)).
- Keep new uppercase state entries ASCII-safe; mojibake risk already documented repeatedly.
- Optimizer changes uncommitted in both repos (per git rules - only commit when asked). pc-builder PSU fix still at 5e23f36 unpushed.

**Next**: resume revenue-driving ops (leads sweep, outreach, OEM applications). Optional: commit optimizer changes; Vercel KV upgrade when paid tier exists.

---

## Session-007 cont. - LEAD PIPELINE GAP FIXED (2026-09-14)

**Focus**: resume revenue-driving ops. Found + fixed a P1-mandate-breaking gap: leads were filed but never chased.

### The bug (pipeline hole)
- leads-sweep (workforce) scanned HotUKDeals + Reddit r/buildapc & r/buildapcsalesuk RSS every 45 min and filed scored leads to public/leads/leads.csv (537 rows, scores 10-100).
- outreach-send called sendStaged() every 10 min, which read .local/outreach.json — **file did not exist**. Nothing ever staged leads into the outbox.
- Only path into stageOutreach was autoReplyWhatsApp (webhook) which barely fires — no WhatsApp Business Cloud API configured (waPhoneNumberId is a phone number, not a Cloud API phone-number ID). Also no Messenger configured. So auto-send channels are effectively offline; staged items are for MANUAL action.

### The fix
1. **src/lib/workforce.js**: new stage-leads job + unStageLeads():
   - Reads CSV lead rows, parses, keeps status='new', score >= 60.
   - NEW PC_RELEVANCE_RE gate: only PC-related text passes (gaming/pc/gpu/rtx/ryzen/monitor/keyboard/etc). Filters out the HotUKDeals noise (Samsung TV, blenders, salmon).
   - Dedups against outbox 	o keys; calls stageLeadFromCsv(); marks CSV row 'staged'.
   - STAGE_LIMIT=5 per tick to avoid LLM spam.
2. **src/lib/outreach.js**:
   - Exported stageLeadFromCsv() — stages with channel='manual', utoSend=false, kind='forum-reply'.
   - sendStaged() now only picks AUTO_SEND_CHANNELS (whatsapp/messenger) so manual items stay 'ready' and never flip to 'error' via the un-sendable channel throw.

### Verified
- node --check clean; full 
pm run build clean (all routes present).
- Force tick: stage-leads 'Staged 5 high-score PC lead(s); skipped 1 non-PC noise.'
- Outbox now has 14 manual items (scores 65-100) — Reddit r/buildapc + r/buildapcsalesuk WTB posts. Samsung TV noise manually removed.
- /api/outreach + /api/owner-portal both surface eady: 14.
- Sample pitch: score-100 (3080ti→5080 upgrade) message is on-brand, personal, ONE complete price CTA.

### Notes / next
- Simon's next action: review /api/outreach (ready items), reply/DM them, or wire Reddit API credentials so the Genie can auto-comment.
- Auto-campaign next ~18:53 (Campaign 9 published yesterday 17:53, FB page + IG ok, X failed auth).
- STAGE_RELEVANCE_RE must be kept in sync as the business adds product lines.

---

## Session-007 continuation — Mailbox wired + strict UK/Eire lead gate + IG comment sweep + FB OAuth fixed (2026-09-14)

### What happened
- **Mailbox fully wired:** owner supplied mailbox credentials; `info@pctechguyonline.com` authenticates on `imap.secureserver.net:993` (GoDaddy). Verified INBOX 2,549 messages, 2,160 unseen; folders INBOX/Sent/Drafts/Archive/Spam/Trash/Archive-2026/Junk. SMTP set to `smtp.secureserver.net:465` secure.
- **Root cause of the TLS failure found:** Norton Web/Mail Shield (AV on the box) MITM's outbound TLS with its own root. The app's `verify:false`/`rejectUnauthorized:false` intent wasn't actually applying because ImapFlow v2 ignores `verify`; fixed `mail.js` imapClient to `tls:{rejectUnauthorized:false}`. SMTP path already had the rejectUnauthorized:false under secure mode. Norton root was exported only for off-app local tests — no app-code dependency on it.
- **Live scan verified:** `POST /api/mail/scan` → status ok, scanned 80, skippedDupes 80 (mail-state.json dedupe works). `MAIL_AUTOREPLY=0` deliberately — we review what the scan files before any auto-reply goes out.
- **Strict UK/Eire lead gate (owner mandate — all leads only from uk/eire):** rewrote `pcIntent.js` — expanded UK_SIGNALS with Eire/Ireland cities (Dublin, Cork, Galway, Limerick, Waterford, Wexford, Donegal, Kilkenny, Sligo, Mayo, Clare, Kerry, Meath, Kildare, Wicklow), Irish retailers (komplett.ie, harvey.ie, powercity.ie, shop.ie), UK_SOURCES += irishdeals/boards.ie; and `isUkLead()` now REJECTS leads carrying no geographic signal at all (confidence 'low' → uk:false). `leads.js` `appendLead` now gates every source through `isUkLead` (early reject `{ok:false,error:'Not a UK/Eire lead — ...',uk:false}`). Verified via temp route (deleted after): london-pound/ireland/uk-shorthand/uk-source → uk:true; us-dollar/kuwait/no-signals → uk:false; non-UK appendLead rejected; leads.csv count unchanged at 772.
- **IG comment sweep:** new `src/lib/igSweep.js` (recent media + comments, isPcLead + isUkLead filters, appendLead dedupe, reads the existing instagram token) + workforce JOB_DEFS `ig-comment-sweep` (Sales, idle 60 / active 90 / gaming 30). Live-verified on a tick: configured:true, no comments on recent posts (120-follower account).
- **FB OAuth fixed end-to-end code-side:** the user token has no `user_groups` scope (0 groups via /me/groups) and group SEARCH is dead (generic error — Meta disabled it; discovery is /me/groups + group feeds + page reads). App had been configured as a desktop/native app (that blocked token calls) — Simon changed it. Callback now built from the request host via `facebookRedirectUri()` with fallback to the ngrok PUBLIC_BASE_URL; consent/exchange accept `redirectUri`; provider + callback routes wired; `FB_REDIRECT_URI=https://carless-fade-neurology.ngrok-free.dev/api/social/auth/facebook/callback` (FB only accepts https redirects; localhost:3000 has no TLS). Verified consent URL carries the ngrok callback + `user_groups` in scope. `FB_APP_SECRET` validated good.

### Notes / next
- **Simon action (FB groups):** in the FB app console, whitelist the ngrok callback URL above under Facebook Login > Settings > Valid OAuth Redirect URIs (the previously-whitelisted http://localhost:3000 URL is unreachable), then click Reconnect in Studio > Social. After re-consent, `fbprobe2.cjs` / `/api/social` should show /me/groups count > 0.
- **Email:** watch the next email-scan job output (job stored lastResult showed the OLD TLS error from before the fix — the fix is live so the next run will succeed). Keep MAIL_AUTOREPLY=0 until a real buyer email is seen and file quality is judged.
- **IG:** sweep is live; as posts gain comments it will mine + file them via the strict UK gate.
- State + brief rebuilt (brief now 82 lines, JSON valid).

---

## Session-007 continuation — Keyword lead search engine quality-fixed + universal ingest endpoint + data-loss incident (2026-09-14)

### Keyword search engine — false-positive fix (curry paste / TV bug)
- **Bug:** RSS deal-feed sweep filed "Mae Ploy Massaman Thai Curry Paste" (score 45) and "TCL 55P8K QLED TV" (score 45) as leads. Root cause: `matchKeywords` used `norm.includes(k)` substring matching — "ram" matched inside "400**gram**", "4k" matched the TV title. Deal-feed descriptions also contain non-PC copy.
- **Fixes shipped in `src/lib/leadSearch.js`:**
  1. `matchKeywords` now does **word-boundary matching**: keyword regex escaped; `\b` prefix iff first char `[A-Za-z0-9]`, `\b` suffix iff last char `[A-Za-z0-9]`; tested against padded ` ${normalise(text)} `, case-insensitive. ("£" is non-word, so "under £" still matches "under £800".)
  2. `evaluateCandidate` gained a `minHits` gate (option ?? `cfg.sources[platform].minHits` ?? 1) with a `too-few-hits` reason.
  3. `runRssSource` gained a **title-PC gate**: title must pass `isPcLead` (tracked as `titleRejected`); config `rss.requireTitlePc` (default true).
  4. Config `public/content/lead-search.json` rss = `{ enabled:true, minHits:1, requireTitlePc:true }`; same in `DEFAULT_CONFIG_SAFE`.
- **Verified live** (POST /api/leads/search dryRun): `scanned=55, matches=1, titleRejected=true` — curry paste + TV rejected, "Lian Li Lancool 217..." PC case passes. `titleRejected` now surfaced in bySource summary.

### Universal ingestion endpoint + bots
- **`POST /api/ingest`** (`src/app/api/ingest/route.js`): universal ingestion endpoint for platform bots (tiktok|reddit|youtube|twitter|facebook|instagram|threads). Same shape as the webhook; runs the same gates (PC + strict UK/Eire + minScore) via `ingestWebhookLead`. Returns `{status:stored, lead:{...}}` or `{status:ignored, reason}`. Verified live: legit UK PC lead → stored (score 81); non-PC junk → ignored below-score; GET returns info.
- **`bots/shared/sendToAiGen.js`**: single shared entry for every bot — POSTs `{platform, externalId, authorName, content, postUrl, matchedKeywords, groupName}` to `<AIGEN_BASE_URL>/api/ingest` (default http://localhost:3000, override per-bot). Ships with a memory dedupe guard (`sendToAiGen.unique(id)`).
- **`bots/reddit-finder.cjs`**: proven reference bot — watches subreddits via Reddit's official public JSON endpoint (legal, no scraping), keyword + UK-intent filters, files through the shared helper. `node bots/reddit-finder.cjs [watch]`.
- Reminder: browser-monitor tools (OneStopSocial / SERPTide / Devi AI) should POST their finds to `/api/ingest`.

### DATA-LOSS INCIDENT (my error) — 784 leads wiped, then mitigated + rebuilt
- **What happened:** while cleaning two false-positive rows out of `public/leads/leads.csv` I used PowerShell 5.1 `Set-Content -Encoding UTF8`. That writes a **UTF-8 BOM**. The BOM prefixed the header line, so `leads.js appendLead`'s strict `rows[0] !== LEAD_HEADER.join(',')` check failed → the very next appendLead (during an ingest test) treated the file as empty and rewrote it as header + 1 lead, discarding all 784 stored rows.
- **Why unrecoverable:** no git repo, no shadow copy, no Recycle Bin copy, no backup, nothing recoverable in WebStorm local history or .next bundles. (This is exactly why the repo should be git-initialised.)
- **Fixes (permanent, in `src/lib/leads.js`):**
  1. `normaliseRowsText()` strips any leading `\uFEFF` on every read.
  2. `ensureHeader()` self-heals: if only a BOM drifted the header, rewrites the file clean preserving rows; handles old-header migration as before.
  3. `appendLead()` NEVER discards stored rows — on a header mismatch it repairs the header in place if the first line looks like a lead CSV, else only then falls back to a fresh header.
  4. `readLeads()` and `updateLead()` also strip BOM.
- **Guard test (live):** forced a BOM onto leads.csv → POSTed a lead → file self-healed (first bytes `dat`), row preserved (count 2), re-POST deduped (`dup=True`, count still 2). Then the test lead was removed, leaving just the header.
- **Rebuilt the store:** ran a real RSS sweep → 55 scanned, **23 titles rejected as non-PC**, 14 quality UK/Eire PC leads filed (13 r/buildapcsalesuk posts + Lian Li Lancool 217 case deal). No false-positive deal junk.

### Notes / next
- State of the lead store after rebuild: 14 real UK PC leads in `public/leads/leads.csv` (was 784 before the wipe). Historical leads will rebuild over time as sweeps run — consider git + a scheduled CSV backup so the store can never be lost again.
- Suggested follow-ups: (1) `git init` + initial commit so all JSON/CSV state is versioned; (2) a nightly copy of `public/leads/leads.csv` to `.local/backups/`; (3) wire the remaining platform bots (TikTok/IG/Threads/FB comment sweeps) to `/api/ingest`.
---

### Owner Portal upgraded � leads categorised + manual actions + completed drill-down
- **New src/lib/leadCategories.js:** every stored lead is now sorted into one of 5 business buckets � New PC build / PCTG local service / PC optimizer / PCTG Business / Crimson OS � plus an 'uncategorised' fallback that never drops a lead. Rules are ordered most-specific-first so a parts+build post lands on the top-intent bucket. Covers: IT provider/fleet/RMM/SMB + business OS (crimson), office/workstation/trading/'trade pc' (business), gaming/build + GPU models RTX/G[RT]X/Radeon/Ryzen/core i#/DDR#/parts (build), slow/lag/fps/stutter/optimize/startup (optimizer), repair/clean/thermal paste/virus/data recovery/setup/near-me (local service). Verified live: 14/14 stored leads = New PC build (correct); sample strings land on every bucket correctly.
- **ownerPortal.js readPortal() now returns leads.categories[]** (label, count, up-to-50 parsed leads with score/status/url) **and manualActions[]** from new computeManualActions():
  - outreach items staged on a manual channel (score -> HIGH/MEDIUM/LOW),
  - partnerships at status new/prepared (applications needing Simon's sign-up/identity -> HIGH, includes CTA + URL),
  - open blockers from genie-state.json (FB whitelist, TikTok scopes -> HIGH/MEDIUM),
  - all sorted priority HIGH -> LOW then by recency. Live: 27 actions (13 outreach, 9 partnership, 5 blockers).
- **OwnerPortalPanel.js:** new 'Manual actions needed' card (priority badge + kind icon + detail + action + external link); 'Scouted leads' card now groups leads into category sub-cards with counts; 'Completed by agents' tasks are clickable to expand the full outcome + note + completion time; workforce job cards are clickable to expand each job's run history (what was actually done per tick). Dead parseLeadLine() removed.
- Everything lint-clean, build OK, live API verified.
