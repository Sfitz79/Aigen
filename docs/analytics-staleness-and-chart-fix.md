# Dashboard / SEO / AEO analytics were frozen — root cause and fix (2026-10-05)

## The Boss's report
"Is the aigen dashboard and SEO/AEO data real and refreshing? The numbers have not
changed." Plus: on the Search performance chart the date text is "wayyyy oversized and
overlapping".

Both were real defects. Both are fixed. Neither was a rendering illusion.

---

## Defect 1 — the dashboard was reading a COMMITTED FILE, not Google

**Measured, not inferred.** `/api/dashboard` did:

```js
JSON.parse(fs.readFileSync(path.join(process.cwd(), 'public', 'analytics', 'overview.json')))
```

That is a file in git. Nothing in that request path ever called Google. So the numbers
*could not change* — no number of Refresh clicks or 30-second polls would move them.

Evidence:

| | value |
|---|---|
| File last modified | 2026-09-29 14:06 |
| Period inside the file | 2026-08-30 → 2026-09-29 |
| `git status` of that file | clean — it was the committed snapshot |

The 30s auto-refresh in `StudioContext.js:155` was re-reading the same committed bytes
every 30 seconds and presenting them as live. That is the exact silent-failure shape
this repo's own rules exist to prevent: a green, healthy-looking screen serving
committed data.

**Second, compounding defect:** the SEO panel *did* fetch live (`/api/seo/overview`),
but only when that tab was open. So the dashboard and the SEO tab could show two
different truths, and which one you believed depended on which tab you were looking at.

**Third defect:** even the live route could not keep a cache. It wrote to
`public/analytics/`, which is **read-only on Vercel** (EROFS), so every refresh failed
while the route still returned the committed numbers. The code comment in that file
already described this. Moving it to `runtimeStore` helped, but `runtimeStore`'s Vercel
mirror is per-instance and wiped on redeploy, so a cold start reverted to the seed.

## The fix

New shared source of truth: `src/lib/seoOverview.js`.

- `fetchLiveOverview(days)` — one real GSC + GA4 + PageSpeed fetch. Window anchored to
  **yesterday** because GSC data lags 2-3 days and asking for today added a confusing
  partial row.
- `getOverview({ days, force, cacheOnly })` — TTL cache (30 min). Within TTL answers from
  cache; past it, fetches live.
- Cache is written to **both** `runtimeStore` and the **durable private Blob store**, and
  read back Blob-first, so it survives a cold start and a redeploy.
- `/api/dashboard` and `/api/seo/overview` both call it. They cannot disagree.

**Fail-loud, per rule 6.** If the live fetch throws, the cached answer is returned but
flagged `stale: true` with a `staleReason`. A failed refresh can never again look like a
successful one.

### Verified live, against real Google

```
asOf       : 2026-10-05T20:41:23.373Z
stale      : false          period: 2026-09-05 -> 2026-10-04
gsc clicks : 9              impressions: 84      (29 daily points, last 2026-10-03)
ga4 views  : 85             sessions:   23       (5 sources / 4 channels)
queries    : 25             top: "pctechguyonline" pos 1
```

Numbers genuinely moved off the frozen snapshot:

| | old (frozen) | now (live) |
|---|---|---|
| window | 30 Aug → 29 Sep | **05 Sep → 04 Oct** |
| GSC clicks | 8 | **9** |
| GSC impressions | 77 | **84** |
| GA4 sessions | 25 | **23** |

Both endpoints return HTTP 200 with `asOf`, and `/api/dashboard` now carries a
`freshness` block (asOf, stale, staleReason, period, errors, googleConfigured).

---

## Defect 2 — oversized + overlapping chart labels

### Why they overlapped
30 daily labels were rendered with **no thinning at all**, inside a 620px plot area.
The Boss's own DOM sample proves it:

```html
<text x="62.96" y="195" class="text-[10px]" fill="#7d8796">Aug 31</text>
```

`x=62.96` means ~21px between adjacent labels, while `Aug 31` is ~33 units wide. Every
label overran its neighbour.

### Why they were "wayyyy oversized" — the subtler half
The SVG is `width="100%"` with a fixed `viewBox="0 0 680 200"`, so the browser scales the
whole coordinate system to the container. **`font-size` inside a scaled viewBox is in
user units, not CSS pixels**, so it gets multiplied by the scale factor. On a wide card a
`text-[10px]` label painted at ~19-20 CSS px.

Worse, `globals.css:84` redefines it:

```css
.text-\[10px\] { font-size: 13px; }   /* 10px class actually means 13px */
```

So shrinking the class was fighting two multipliers at once. There is a later
`svg text.text-[10px] { font-size: 10px }` override, which is why it looked
inconsistent rather than uniformly wrong.

### The fix (`VividDashboard.js` → `RevenueChart`)
1. **Thin the labels** to a max of 8, always including the first and last date.
2. **Counter-scale the font** against the measured container width via `ResizeObserver`,
   so a label paints at ~10 real CSS px at any viewport.
3. Anchor edge labels `start`/`end` so they cannot be clipped.
4. Thin the data-point circles to match the label cadence (30 dots was visual noise).
5. Added `role="img"` + `aria-label` so the chart is described, not just drawn.

### Verified by measurement, not by eyeball

`scripts/verify-search-chart.mjs` renders the real chart in Chromium at 1440 / 1024 /
768px and asserts on geometry. All pass:

```
8 labels (was 30) · 0 overlaps · rendered height 14.0px at every width
asked 9.76 units x scale 1.025 = 10.00 CSS px painted   (1440px)
asked 10.21 units x scale 0.979 = 10.00 CSS px painted  (1024px)
asked 16.59 units x scale 0.603 = 10.00 CSS px painted  (768px)
```

Exactly 10.00 CSS px at every width, from three different user-unit values. Evidence
screenshot: `docs/evidence/search-performance-chart.png`.

**A trap worth recording:** my first version of this test asserted on
`getComputedStyle(text).fontSize` and failed at 768px with "16.58px". That was the *test*
being wrong, not the chart — `getComputedStyle` on SVG `<text>` returns the **user-unit**
value, pre-transform. Measuring the rendered bounding box is the only honest measure. I
corrected the assertion rather than "fixing" correct code to satisfy a bad test.

---

## Defect 3 — Threads had no metrics at all

`collectAllSocialAnalytics` covered facebook, instagram, x, youtube, linkedin, tiktok.
**Threads was missing entirely** despite being connected, and its token/refresh path
already existed in `socialAuth.js`. Added `collectThreads()` using
`graph.threads.net/v1.0/me`, plus brand colours and an asset card.

**On honesty here:** the Threads API does not publish follower counts or impressions to a
normal token. So the card reports username and thread count, and says so explicitly:

> "Threads does not publish follower or impression counts through its API."

It shows nothing rather than inventing a number. Given the 100% 5-star reputation and the
zero-tolerance rule on unsupported claims, a visible "not published" is correct and a
plausible-looking made-up follower count would not be.

YouTube remains dependent on `YOUTUBE_API_KEY` + `YOUTUBE_CHANNEL_ID`; X on a stored user
token (still the outstanding `connected=false` item). Both are surfaced honestly as
unconfigured rather than hidden.

---

## Files changed

| File | Change |
|---|---|
| `src/lib/seoOverview.js` | **new** — one live source, TTL + durable cache, freshness stamps |
| `src/app/api/dashboard/route.js` | live fetch + `freshness` block (was: read committed file) |
| `src/app/api/seo/overview/route.js` | delegates to the shared lib; supports `?force=1` |
| `src/lib/socialAnalytics.js` | added `collectThreads`; runtimeStore read instead of raw fs |
| `src/components/studio/panels/VividDashboard.js` | chart fix, freshness banner, Threads card |
| `scripts/verify-search-chart.mjs` | **new** — measures rendered chart geometry |

## Verification status

- `npm run build` — compiled successfully, both routes dynamic.
- `node scripts/check.mjs` — 1 failure, **pre-existing and not mine**:
  `src/lib/publishedMedia.js` uses `process.cwd()/.local`. Untouched by this work
  (`git diff` on it is empty). Still worth fixing.
- Live endpoint checks against real Google — passed, output above.

## Not yet done — needs a deploy

### The deploy reality, measured 2026-10-05 (this cost me two wrong turns)

The Boss's running app is **not** a Vercel deployment and **not** a Windows process.
It is the Docker container **`aigen_app`**, published on `:3000` / `:3443` from
`deployment/self-hosted/docker-compose.yml`.

```
docker ps -> aigen_app  self-hosted-aigen  0.0.0.0:3000->3000/tcp
```

Two things this corrects, both of which I got wrong first:

1. **Vercel is not a proxy to localhost.** `vercel.json` has no rewrites, and
   `next.config.mjs` has one rewrite (`/tik_tok_verify.html/`) that serves a local
   static file. The Vercel project `aigen` is an independent full Next.js deployment
   aliased to `aigen.pctechguy.app`, `social.pctechguy.app` and
   `studio.pctechguyonline.com`. Shipping this fix there is correct, but it does
   **not** change what the Boss sees locally.

2. **The source is baked into the image, not mounted.** The container mounts only two
   volumes — `/app/.local` and `/app/public/generated`. `src/` is copied in at build
   time. So the fix is invisible locally until the image is rebuilt.

The image was built `19:50`, this fix was committed `21:30`, and the running image
contained **zero** `freshness` references and no `seoOverview.js` at all:

```
$ docker run --rm --entrypoint sh self-hosted-aigen -lc \
    "ls /app/src/lib/seoOverview.js; grep -c freshness /app/src/app/api/dashboard/route.js"
ls: /app/src/lib/seoOverview.js: No such file or directory
0
```

That is why the dashboard still showed a frozen-looking `overview.json`: the container's
own old dashboard code was reading a file that something else had rewritten.

### The local deploy

```bash
docker compose -f deployment/self-hosted/docker-compose.yml build aigen
docker compose -f deployment/self-hosted/docker-compose.yml up -d --no-deps aigen
```

`--no-deps` so nothing else restarts, and **ngrok is never touched** (the tunnel URL is
`publicBaseUrl`; killing it breaks OAuth callbacks and media).

`/app/.local` is the named volume `self-hosted_aigen_local`, which is what makes this
safe. The compose file documents the alternative: when `.local` was not mounted, every
rebuild destroyed `crm.json`, `workforce.json`, `social-tokens.json` and the rest, so a
rebuilt studio reported "Leads: 0, workforce jobs: 0". Post-rebuild verification:

| Endpoint | Result |
|---|---|
| `/api/leads` | **39 leads** — matches the documented production baseline |
| `/api/agents` | 21 agents |
| `/api/dashboard` | `freshness` present, `asOf` 21:12:48Z, `stale:false` |
| `/api/seo/overview` | window `2026-09-05 → 2026-10-04`, 9 clicks / 84 impressions / 23 sessions |

The chart fix was then re-verified **against the live container** — same 8 labels, 0
overlaps, exactly 10.00 CSS px at 1440/1024/768.

### "Connected — metrics pending permissions" on TikTok / Instagram / X (2026-10-06)

The Boss reported three platforms all showing that exact string. It was a **guess**, and
a wrong one — three different root causes behind one vague sentence.

### Measured, by calling each API with the container's own real token

Probing from inside `aigen_app` (so the tokens and scopes are genuinely the live ones):

```
[IG] /me       -> 200 {"id":"26724532677","username":"pctechguyonline"}
[IG] account   -> 200 {"id":"17841401906536772","followers_count":118,"media_count":152}

[TT] POST /v2/user/info/  -> 404 "Unsupported path(Janus)"
[TT] GET  /v2/user/info/  -> 401 {"error":{"code":"scope_not_authorized",
        "message":"The user did not authorize the scope required for completing this request."}}

[X] /2/users/me (app-only token) -> 403 "Authenticating with OAuth 2.0 Application-Only is
     forbidden for this endpoint. Supported authentication types are [OAuth 1.0a User Context,
     OAuth 2.0 User Context]."
```

### 1. Instagram — real data was being thrown away

It asked for everything in ONE request, including a nested
`media.limit(25){...insights.metric(impressions,reach,...)}` expansion the token cannot
read. That expansion 4xx'd, the whole request failed, and the code did
`if (!acct.error) {...}` with no `else` — so it produced `account: null` and the card
showed "pending permissions".

**118 followers and 152 posts were available the entire time** and were discarded.

Fixed by splitting it: the baseline read (`id,username,followers_count,media_count`) is
proven to work and can no longer be taken down by the optional insights expansion.
Reach/impressions are enrichment and are reported as unavailable rather than fabricated.
**118 followers / 152 media / 12 likes / 1 comment across the 25 most recent posts.**

### 2. TikTok — wrong HTTP method, masking a real scope error

It POSTed to `/v2/user/info/`, which is GET-only, so every call 404'd and `catch {}`
discarded it. Corrected to GET, the genuine answer appears: the token is valid (expires
2026-10-06T17:21Z) but was granted **without `user.info`**, because TikTok only asks for
publishing scopes at consent. So this one genuinely is a permissions gap — but it needed
the right method to be visible at all, and the card now says *"Reconnect TikTok in
Settings -> Social and accept the 'User Info' permission"*.

### 3. X — impossible with the current credential

Profile metrics require a **user-context** token; `X_API_TOKEN` is app-only, so this is
403 by design and no retry or config change fixes it. The card now states that and names
both blockers (user token + API credits). This is the existing `x-connect` blocked item,
not a new bug.

### A regression I introduced and caught

Adding Threads surfaced `NaN` on the live card: its media count is the string `"25+"` (a
full page means *at least* 25, so a total is deliberately not claimed) and the card did
`Number(first[1]).toLocaleString()`. Replaced with a `renderValue()` helper that formats
numbers, parses numeric strings, and renders anything else verbatim — never coerces to
NaN. Verified rendering `25+`.

### Result on the live container

| Platform | Before | After |
|---|---|---|
| Facebook | 84 followers, 2 views | unchanged |
| **Instagram** | **dead card** | **118 followers, 152 media, 13 engagements** |
| Threads | new | `@pctechguyonline`, 25+ threads |
| X | "pending permissions" | exact 403 + what unblocks it |
| TikTok | "pending permissions" | exact 401 + reconnect instruction |
| **Total followers** | **84** | **202** |

`/api/leads` still 39, `/api/agents` still 21, dashboard still fresh.
Evidence: `docs/evidence/social-assets-cards.png`.


`c4f7bb7` was deployed to production as `aigen-hs344cclx-pctg` (Ready, `/api/health` 200).
That was reached for before the local-vs-Vercel distinction was established. It was
harmless — Vercel is a real independent deployment, so shipping a correct fix there is
fine — but it was not the deploy that mattered, and it should have been confirmed
before running rather than after.

Production `AUTH_PASSWORD` differs from the local `.env.local` one, so authenticated
production endpoints correctly return 401 to a locally-minted session. Not worked around;
that gate is doing its job.
