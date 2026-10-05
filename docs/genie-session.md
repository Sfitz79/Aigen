# Genie session - 2026-09-29

## FB MASTER TOKEN VALIDATED + STORED + FB LANE LIVE (2026-09-29, aigen)

Boss supplied a fresh token. Validated: user Simon Fitzner (10231682228029581,
info@pctechguyonline.com), app_id 1551686872951203 (the LIVE PCTG Marketing
app - after the two earlier dead tokens that were minted by a deleted app).
FEATURES: expires_at=0 (never expires), 12 granted scopes incl. ads_management,
ads_read, business_management, catalog_management, leads_retrieval,
pages_manage_ads, pages_show_list, pages_read_engagement + email + public_profile.
DECLINED (important): pages_manage_posts, read_insights, instagram_*,
pages_messaging - so this token drives ADS/LEADS/COMMERCE, NOT organic
publishing. Ad accounts visible: act_1593978460751666 (ACTIVE GBP),
act_8110771648935732 (closed). Pages: 26724532677 Pctechguyonline (retrieved
page token len 200), 1259017663956511 Pcpitstop-CIC. Commerce reachable:
business 778813150325079 (verified), commerce account 1525163568914816,
shop 2425167317963621 confirmed via /commerce_accounts + /shops edge.

STORED (Vercel prod + .env.local): FB_ADS_ACCESS_TOKEN, FB_USER_TOKEN,
FB_USER_TOKEN_EXPIRES_AT=0, FB_USER_ID=10231682228029581, FB_PAGE_TOKEN,
FB_PAGE_NAME=Pctechguyonline (env.local backup: .env.local.bak-20260929-202621).
DEPLOY: aigen-emk0i869y (env) then aigen-pyje0ga7o (config fix).

BUG FIXED: config.js fbPageName was referenced by socialAuth.js (CONFIG.fbPageName)
but never mapped in config.js, so FB_PAGE_NAME env was ignored and pageName came
back blank in status/SEO/analytics. Added fbPageName: ['FB_PAGE_NAME', ''].
LIVE VERIFIED: /api/social/status -> {configured:true, pageId:26724532677,
pageName:"Pctechguyonline", pageTokenMasked, userToken:true, oauth:true}.

NEXT: token gives ads+leads+commerce perms. Build the leads capture (webhook +
GET lead fields via leads_retrieval) and the ads account wiring (FB_AD_ACCOUNT_ID
act_1593978460751666 already stored). For organic FB/IG publishing a separate
token with pages_manage_posts/instagram_content_publish/read_insights is still
required (the current SDK connect lane on the live app can re-consent for those).

## FACEBOOK SHOP / COMMERCE IDENTIFIERS CAPTURED (2026-09-29, aigen)

Boss supplied the Facebook Shop URL: business.facebook.com/commerce/1525163568914816/
shops/2425167317963621?business_id=778813150325079.
- business_id=778813150325079 = Meta Business Portfolio (Graph 200: needs business_management)
- commerce/1525163568914816 = Commerce account (Graph 102: needs user access token)
- shops/2425167317963621 = Shop (Graph 10: app has no Commerce/Shop permission)
Recorded in brand-knowledge.json liveFactsOverride (updatedAt 2026-09-29T21:20Z).
No product/catalogue/checkout claims allowed about it until the live app
(PCTG Marketing, 1551686872951203) is granted Shop/Commerce access AND we hold a
valid user token (the lead-ads token from earlier today is dead - app deleted).
Same class of object as Shopify: owned by the Boss, unverified through our app.

## FB LEAD-ADS TOKEN REJECTED - APP DELETED (2026-09-29, aigen)

Boss pasted a token labelled "Fb capture & manage ad leads". Validated against
Graph v21.0 - REJECTED: {"error":{"message":"Error validating application.
Application has been deleted.","code":190}}. Cross-checks:
- Token NOT stored (refused to write a dead token into Vercel/.env.local).
- The stored FB_ADS_ACCESS_TOKEN (validated fine this morning as Simon Fitzner)
  now returns the SAME "Application has been deleted" error - so that token too
  was minted by an app that has since been deleted.
- THE APP ITSELF IS ALIVE: minted an app-access token from FB_APP_ID
  1551686872951203 + FB_APP_SECRET -> {"id":"1551686872951203","name":"PCTG
  Marketing","category":"Business"}.
- debug_token for BOTH user tokens via the live app token -> error
  "Application has been deleted", is_valid false.

CONCLUSION: both user tokens come from a Meta app that no longer exists (likely
deleted during Boss's lead-ads setup or the earlier ads-token flow). Only the
live app PCTG Marketing (1551686872951203) can mint tokens that will work.
FIX (BOSS): Graph API Explorer with app = PCTG Marketing, Get Token perms
leads_retrieval + ads_management + pages_manage_ads + pages_read_engagement +
pages_show_list; paste new token. ALSO: re-mint the ads token (the one stored
this morning is now dead too). Check Developer Console for deleted apps.

## Focus: case form-factor BLOCKER CLOSED + first real prebuilt + Neon-gated regression tests

The 2026-09-28 hard blocker (case form factor absent from the catalogue) is
**closed**. Applied the Boss-approved backfill to production, derived the field
the live gate actually reads, pinned everything with tests, and got the first
defensible prebuilt out of the assembler.

### What shipped to production (all verified on read-back)
1. **`specs.form_factor` on 399/399 active cases** (one transaction).
   - 391 from the PCPP product-slug token (measured, not guessed).
   - 8 from MANUFACTURER spec pages, quoted: Fractal Node 304 (Mini-ITX),
     Define R5 (ATX), Node 804 (mATX), Core 1000 (mATX), SilverStone SG13
     (Mini-ITX), FLP01 (E-ATX ceiling - actually SSI-CEB, capped DOWN),
     GD09 Type-C (ATX - despite "htpc" slug!), Cooler Master N200 (mATX).
   - Distribution: ATX 283, Micro-ATX 84, Mini-ITX 31, E-ATX 1.
   - Plan + per-row provenance: `database/scraped/case-formfactor-plan.json`.
   - Rollback snapshot exists: `case-formfactor-PREWRITE-SNAPSHOT.json`.
   - Judgement calls: capped FLP01 at E-ATX (SSI-CEB is bigger; over-classifying
     sells a build that does not fit); ignored a retailer's E-ATX claim for
     Define R5 in favour of the manufacturer sheet.
2. **`specs.supported_form_factors` on 399/399** - derived from the verified
   `form_factor` using the SAME matrix `CompatibilityCheckerService
   ::getCaseCompatibility()` already encodes.
   - WHY: the live gate `CompatibilityRule::evaluateFormFactor()` reads
     `specs.supported_form_factors` - NOT `form_factor` - and returned TRUE
     (fail-open) when missing. Rule 6: once data exists, the promise must not
     pass on a hole. This closes a live fail-open.
   - Rollback snapshot: `case-supportedff-PREWRITE-SNAPSHOT.json`.

### Rule 1 in action (measure the code path that USES it)
- Rewrote `genie-assemble-prebuilts.php`: cases now read the verified
  `specs.form_factor`; boards default to ATX-width because boards have NO
  form-factor data anywhere (0/397 specs, 3/397 names, and those 3 are ITX) -
  so the selected case MUST accept ATX, which it always does. Fail closed.
- O11 Air Mini `atx`-slug risk checked against Lian Li: correct - ATX in
  7-slot mode, E-ATX to 280 mm. Name-guessing ("mini"!) would have been wrong.

### First real prebuilt
- 1 of 3 bands produced: High End 1440p £2,163 (7950X3D + Sapphire PULSE
  899 + A620 + 32GB + Kingston NV3 + 600W + KOLINK + Hyper 212).
- NOT publishable yet: prices are catalogue-only, 0/2708 merchant-verified
  (Awin task still open). The assembler proving it CAN build is the milestone;
  publishing the page is still gated on real prices.
- Fix baked in: removed the stale name-based counter that reported "7" while
  the probe said 0 - the assembler now returns 100.0% verified coverage.

### Tests added - CaseFormFactorGateTest (4 tests)
- matrix matches physical reality (per-key invoke, transitivity, unknown =>
  fail closed)
- live rule engages on supported_form_factors (ATX in Mini-ITX case REJECTED;
  smaller board in bigger case passes; board form_factor fallback works)
- prebuilt assembler uses the verified field (guards the name-heuristic
  regression class)
- **Neon-gated production check**: `FORM_FACTOR_REGRESSION=neon` +
  `genie-prod-guard` => asserts every active case decodes to exactly the
  matrix entry. PASSED against Neon (3 assertions). Default: skipped.

Full suite: 52 passed, 1 skipped (the gated one - run explicitly against
Neon), 186 assertions, 0 failed.

### Data-quality finding for the next pricing task
- `Sapphire PULSE` row: name truncated, chipset field says RX 6700 XT, price
  £899 (which PCPP street price matches for the 12 GB Pulse - previously
  verified). The assembler's GPU picker is price-first; a quality-tier
  constraint may be needed before these become buyable listings.

### State notes
- Remaining: merchant price/stock evidence (Awin), prebuilt page build,
  PayPal messaging (PAYPAL_CLIENT_ID still unset), image deployment
  (image_url population), re-band decision, /api/version, full
  picker/band Neon fixture (form-factor one done, band one still open).
## CREDENTIAL/DNS RESTORE WORKSTREAM - 2026-09-29 (aigen)

Boss reported ALL social login details / API tokens / keys gone. Root-caused to TWO
independent failures:

1. Vercel production env had only 11 vars (TikTok pair, 6 redirect URIs,
   PUBLIC_BASE_URL, GEMINI pair). Restored 45 more from .env.local (FB app+page+user,
   IG, YT, X client+token, Threads app+token, Reddit client+user+pass, WhatsApp
   token+verify+phone, GSC/GA4 + Google OAuth, Photoroom, full mail stack,
   Amazon PA tag, ComfyUI checkpoint names) = 57 production envs. Fixed two stored
   values missing their scheme: THREADS_REDIRECT_URI and PUBLIC_BASE_URL
   (https://aigen.pctechguy.app).

2. DNS: the pctechguy.app zone wildcard (* -> cname.vercel-dns-017.com) stopped
   synthesising A records for explicit subdomains (SOA-only answers from the local
   resolver AND 8.8.8.8; 1.1.1.1 eventually resolved). aigen.pctechguy.app and
   social.pctechguy.app had NO explicit records (only the TikTok TXT on aigen).
   Added ALIAS records aigen+social -> cname.vercel-dns-017.com. (rec_b06389841adf91d7b5af3fd4,
   rec_e74e968796d4f08b40b6b8c3).

3. Code fix: socialAuthStatus() displayed every provider's env redirect URI except
   Threads, and the facebook/threads/reddit consent routes rebuilt redirect URIs
   from the request host (aigen lane) instead of the configured social lane
   (https://social.pctechguy.app/api/social/auth/{provider}/callback). Aligned all
   providers to CONFIG.*RedirectUri (route.js + socialAuth.js), lint clean.

Deploy chain (all READY + aliased to aigen.pctechguy.app):
  aigen-7bl1ea52d (pre) -> aigen-by87h7lc4 (envs restored) -> aigen-g5r94tf0j
  (threads uri) -> aigen-6s9z9zpj6 (public base fix) -> aigen-3yho304uu (oauth
  redirect code fix). Live verified on aigen-3yho304uu:
  - /api/social/status: appConfigured facebook/x/whatsapp/tiktok/threads/reddit =
    true (linkedin false = NEVER set up, not lost); all 6 redirectUris on the
    social lane; reddit connected, threads connected, xReadOnly, wa token present.
  - root -> /home HTTP 200, 39,906 bytes; /api/health 200 actual.

REMAINING BLOCKER (boss action): Norton VPN on the Boss's machine (Norton VPN
Wintun adapter, DNS 100.123.0.1) returns NO A record for aigen.pctechguy.app while
public resolvers resolve fine. Workaround proven: curl --resolve
aigen.pctechguy.app:443:64.29.17.65. To reconnect socials in the browser the Boss
must pause/disconnect Norton VPN (or whitelist the domain) - or we add a hosts
entry (needs UAC elevation; shell is not admin).

## FB ADS TOKEN + AD ACCOUNT (2026-09-29, aigen)

Boss supplied an FB "create and manage ads" user token. Validated live against
Graph API v21.0: user = Simon Fitzner (id 10232176121296604). Ad accounts:
- act_1593978460751666 "Simon Fitzner" - ACTIVE, GBP  <-- stored as FB_AD_ACCOUNT_ID
- act_8110771648935732 "Simon Fitzner's ad account" - CLOSED (status 101)

Stored FB_ADS_ACCESS_TOKEN (Vercel production + .env.local) + FB_AD_ACCOUNT_ID
(Vercel production). Deploy aigen-i3hyortjn READY + aliased. CAVEAT: user tokens
expire (~60 days) - re-supply periodically or exchange to a long-lived token.
No code consumes FB_ADS_ACCESS_TOKEN yet - ads pipeline is greenfield.

## FACEBOOK LOGIN FOR THE WEB (JS SDK) WIRED IN LIVE (2026-09-29, aigen)

Boss pasted the FB SDK quickstart snippet (fbAsyncInit/FB.init block with
{your-app-id} placeholders). Rather than hand back boilerplate, implemented the
real thing in the studio and deployed it to aigen.pctechguy.app:

- NEW client component src/components/studio/FacebookSdkConnect.js - loads
  https://connect.facebook.net/en_US/sdk.js once (script id facebook-jssdk),
  FB.init({ appId, cookie:true, xfbml:true, version:'v21.0' }) + AppEvents
  .logPageView(), then FB.login() with the same FB_SCOPES the OAuth flow uses
  (pages_show_list, pages_read_engagement, pages_manage_posts, read_insights,
  pages_messaging, instagram_basic, instagram_content_publish, public_profile,
  email). POSTs the SDK authResponse.accessToken to /api/social/fb-sdk.
- NEW lib function facebookSdkImport(accessToken) in src/lib/socialAuth.js -
  exchanges the short-lived SDK token for a long-lived one server-side
  (client secret never reaches the browser), then reuses the SAME storage tail
  as facebookExchange (storeFacebookUserToken: me/accounts resolution with the
  FB_PAGE_ID preference, IG business account link, applyRuntimeSettings,
  token store). Both flows now share one code path so connect state can never
  diverge between redirect and popup.
- NEW route src/app/api/social/fb-sdk/route.js POST { accessToken } -> validates,
  imports, returns {ok,userId,email,name}.
- /api/config now exposes facebookAppId (1551686872951203) so the SDK can init
  with the real App ID.
- SocialPanel: new "Facebook Login for the Web (JS SDK)" card above the connect
  grid - fetches appId from /api/config, renders the popup button, refreshes
  status cards on connect.

DEPLOY aigen-l93z2xi75-pctg.vercel.app (dpl_5G3y5SjbzL8U7KfYd5m9AH9s8rL1)
READY + aliased to aigen.pctechguy.app. LIVE-VERIFIED:
- /api/config returns facebookAppId=1551686872951203, socialAuth.facebook
  appConfigured=true, redirectUris.facebook=https://social.pctechguy.app/api/
  social/auth/facebook/callback
- /api/social/fb-sdk rejects {} with {"ok":false,"error":"Missing accessToken."}
- /api/social/status OK (fb currently configured=false - expected, the user
  token still needs a re-consent since we restored envs earlier).
- Full next build green (route in the table, client components compiled).

BOSS ACTION ONLY IF THE POPUP ERRORS: the FB app (1551686872951203) must list
https://aigen.pctechguy.app in "Allowed Domains for the JavaScript SDK"
(Facebook Login > Settings). The popup flow does NOT need a Valid OAuth
Redirect URI (that's the server redirect lane); it needs the allowed domain.
Also app must be Live (or the session-owner/test-user only) for the login to
work - Simon is the app admin so it will work for him in Development mode.

## TIKTOK REVIEW DEMO VIDEO BUILT (2026-09-29, aigen)

Boss asked twice "now do the video so i can finalize the tiktok app for review".
Built the end-to-end demo MP4. Result:
- FINAL: C:\Users\simon\Videos\pc-tech-guy-tiktok-demo.mp4
  (5.55 MB, 38.07 s, h264, 1080x1920, yuv420p, 30 fps - ffprobe verified)
- Well under TikTok's >=1 mp4 mov <=50 MB requirement; 9:16.

Segments (all 1080x1920@30, libx264 crf23 yuv420p, concat -c copy):
1. intro (4s) dark card - "PCTechGuy AI Studio / TikTok Developer App Review - Demo /
   Website URL: https://aigen.pctechguy.app"
2. home (8s) live home.png capture, zoompan, caption "The studio home - aigen.pctechguy.app"
3. social (8s) live social settings page, caption "Settings > Social - TikTok connect + scopes"
4. auth (12s) LIVE TikTok authorize URL - captions: "TikTok Login Kit consent - LIVE
   from the app" / "Scopes: user.info.basic, video.upload, video.publish" /
   "Redirect: https://social.pctechguy.app/api/social/auth/tiktok/callback"
5. publish (6s) advert-fed4b155a02c.mp4 clip, caption "Sample content - ready for
   the Content Posting API"
6. outro (5s) "Login Kit | Display API | Content Posting API / Website URL:
   https://aigen.pctechguy.app"

Source screenshots (captured fresh this session at 540x960 exact 9:16 via headless
Edge + real Chrome UA + fresh profile + host-resolver-rules MAP to 64.29.17.65 +
virtual-time-budget=30000):
  %TEMP%\opencode\tiktok-review-shots\{home,social,tiktok-auth}.png
The tiktok-auth shot is the REAL authorize URL served by the live app:
  https://www.tiktok.com/v2/auth/authorize/?client_key=awcqscb184ebcj9i
  &scope=user.info.basic,video.upload,video.publish
  &redirect_uri=https://social.pctechguy.app/api/social/auth/tiktok/callback  (S256 PKCE)

FFMPEG LESSONS HARD-LEARNED (for the next video job):
- PS 5.1 mangles -filter_complex_script args to native ffmpeg ("Unrecognized
  option"); pass -filter_complex with the filter graph content read via
  Get-Content -Raw as a single string instead.
- Windows drive colons inside drawtext fontfile= / textfile= must be escaped
  as C\:/ (backslash-colon) or the graph parser eats the path.
- textfile= (caption file) beats inline text= for avoiding comma/colon escaping.
- filter scripts written via Set-Content -Keep and passed as a single arg work.

Handoff: Boss uploads this mp4 to TikTok developer portal. Remember Norton VPN
must be paused to browse aigen.pctechguy.app in Chrome.

---

## Session 037 - 2026-10-04 - R&D scout + workforce deep-dive

Seven defects fixed across 6 files. Production build passes. The unifying lesson: **not one of these failures was the defect its own message named.**

### 1. The scout JSON parse failure was not a parse failure

Measured a clean Gemini call for the `app:aigen` agenda: HTTP 200, `finishReason: STOP`, 685 candidates tokens (43% of the 1600 ceiling), and `extractJson` parsed it cleanly. So the ceiling was **not** being hit on demand, and the message was misleading in a different way — `callGemini` throws `finishReason` away, so a reply truncated by the token ceiling is indistinguishable from a reply of nonsense, and nothing kept the raw text to tell them apart. Raised the ceiling to 4000, kept a trace to `.local/rd-scout-raw.txt` on every parse failure, and the note now reports the character count and names the likely cause.

### 2. "Run now": three layers each swallowed the failure

My first theory was a stuck `running` job permanently disabling the button. I measured `workforce.json` and **no job was stuck** — all 22 were `done` with `runStartedAtMs=0`. Retracted. The actual chain: `runSingleJob` returned `ok: true` even when the job errored; the route passed that through as HTTP 200; the panel only renders an error when `ok` is false — so a crashed run showed *nothing at all*; and the error banner, when it did render, sat at the **bottom** of the panel, below the fold. Fixed all three layers.

### 3. The import guard was self-contradictory

`new import '@aigen/react' not already used in the file` — a **new** import is by definition not already in the file, so the rule refused *every* import the engineer added. `@aigen/react` genuinely does not exist (the model invented it, verified against `package.json`), but the same rule would equally have refused `usehooks-ts`, `recharts` and `lucide-react` — all real and installed. Replaced with an actual dependency check: node builtins, `package.json` deps, and relative or `@/`-aliased paths that resolve to a file on disk. Verified across 10 cases — `@aigen/react` is still refused, now with an accurate reason.

### 4. The area fix only worked for one product

The 2026-10-03 change offered short area names instead of full paths, but the regex matched only Next.js `src/app/api/<area>`. AI Builder (Laravel) and every other stack got their full paths back, so the fix **silently did nothing** for them and the model was back to guessing paths — the exact failure it was written to prevent. Now derives the containing directory for any stack (`app/Http/Controllers`, `resources/views`, `routes`, …). The resolver no longer substring-matches an arbitrary file; it fails closed.

### 5. One I could NOT reproduce — stated plainly

The refusal `area "Finding: Enhance compatibility checking - ..."` is the model pasting its brief into the area field. I ran it **6 times and got a valid area every time**, so the prompt change I made is **not a proven fix** for that one. Rather than claim otherwise, I added a code-side repair: a tiny constrained "reply with one of these strings" call at `maxTokens: 64`, measured **6/6 recovery**, still failing closed if it cannot produce an exact offered area. Worth noting: the *old* prompt made the model choose `config` for AI Builder — a directory the rules explicitly forbid touching.

### 6. A crash in the branch meant to report a failure

`runRdScout` built its human-readable note by pushing to `parts` inside the `!persisted` check, but declared `const parts` *below* it. The one path meant to say "this run was not saved" threw `ReferenceError: Cannot access 'parts' before initialization` instead — and it fires precisely when the save fails, which is the Boss's current situation. Verified by isolating the pattern (persisted=true returned, persisted=false threw), then exercised all 7 note-assembly paths after the fix.

### 7. The requested agenda was being thrown away

`runRdScout` took **no parameters at all**, so `rdScoutTool({ agenda })` had its choice silently discarded and the rotation ran regardless.

### Infrastructure facts found along the way (not code defects)

- **No aigen server is running.** `server.js` throws ENOENT on `.next/prerender-manifest.json` from `app.prepare()`, and the launcher logged `'npm' is not recognized` twice — node/npm are not on the PATH the service inherits. The Boss is therefore on Vercel at `aigen.pctechguy.app` (whose `/api/health` correctly returns 401).
- **No `DATABASE_URL`**, so durable stores fall back to a plain file: `/tmp` on Vercel, wiped by any cold start. `rd-scout.json` and `workforce.json` both stop at 2026-09-29. `@neondatabase/serverless` is already a dependency.
- **The Gemini free-tier quota is EXHAUSTED right now** (429 on 5/5 calls). `gateway` and `cloud` are both unconfigured, so every LLM call is silently running on local `qwen2.5:7b-instruct` — the smallest model installed — and **nothing announces the downgrade** (rule 5).
- `rd-scout.json` is saturated at `MAX_FINDINGS=150` with week-old findings still awaiting CEO review.