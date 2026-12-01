# Supplier price-feed automation — how it actually runs

Last verified: 2026-12-01.

## The one fact everything else depends on

The automation executes **in the local Docker container** (`aigen_app`, port 3000).
It does **not** run on Vercel.

Vercel has no filesystem for the feed folder, no PHP, no Byparr, no Ollama and no
ComfyUI. A tick sent to `https://aigen.pctechguy.app` therefore reports
`ok: true` while being structurally unable to import a feed or refresh a price.
`scripts/install-workforce-heartbeat.ps1` now ticks `http://127.0.0.1:3000`
instead (override with `AIGEN_WORKFORCE_URL`). Verified: the local
`/api/workforce` `lastTickAt` matches the heartbeat log line to the millisecond.

The Windows scheduled task `PCTG aigen workforce heartbeat` still runs every
5 minutes. That is the spine; `AIGEN_SELF_CHAIN` is intentionally off.

## Where the files are (host ↔ container)

| Thing | Host | In container |
| --- | --- | --- |
| Laravel project | `C:\Users\simon\OneDrive\PCTECHGUY\pc-builder` | `/products/pc-builder` |
| Feed folder | `…\pc-builder\Price Feeds` | `/products/pc-builder/Price Feeds` |
| PcBuilder DB | Neon (`pc-builder/.env.production.neon`) | same |
| Byparr | `http://localhost:8191/v1` | `http://host.docker.internal:8191/v1` |

`WebstormProjects\pc-builder` is an **empty stub**. Mounting it (as the compose
file used to) points the importer at a directory with no `artisan` and no feeds.
The compose file now mounts the OneDrive tree and sets
`PC_BUILDER_PROJECT_DIR`, `PRICE_FEED_FOLDER`, `PC_BUILDER_ARTISAN_ENV` and
`BYPARR_URL`.

## What one pass does

Email scan (unread only, sender **and** filename must match) → atomic replace
(`.bak`, validate, rename over) → `php artisan prices:ingest-suppliers --write
--database` → `refreshCatalogueKnowledge()`.

The import is **queued, not fire-and-forget**. The message ID is marked seen when
the file is replaced, so a failed import would otherwise be lost for good. On
failure the pass writes `pendingImport` into the feed state; the next morning
pass retries it without needing the email, and the 21:00 evening job retries it
too (same-day second chance) before it re-syncs the catalogue. Five attempts,
then it stops and reports. `GET /api/price-feeds` shows `pendingImport`.

- Morning window: 07:00–12:00 Europe/London (`price-feed-import`).
- Evening window: 21:00–23:00 Europe/London (`retailer-price-refresh`), which
  scrapes PCPartPicker through Byparr and then re-syncs the catalogue.

Both are interval-gated at 1440 minutes so they run once per day, and a late
machine just catches the next tick inside the window.

## Rules that have already bitten us

1. **One FiveTech workbook only.** The importer exits with
   `Expected exactly one fivetech feed; found 2`. Older dated copies must be
   renamed `….xlsx.superseded-<epoch>`; the automation does this itself when it
   replaces a file, but pre-existing duplicates need clearing once.
2. **The FiveTech date is a freshness guard, not a filename nicety.** The
   importer reads `as_of` from the `dd-Mon-yyyy` in the filename and refuses a
   workbook that is future-dated or more than 7 days old:
   `fivetech feed is future-dated or more than seven days old.` Measured
   2026-12-01: the newest file was `… 24-Nov-2026.xlsx`, exactly 7 days old, so
   the importer refused it and the trade snapshot stayed at its 28-Nov import.
   That is the guard working. **Never rename or backdate a workbook to get past
   it** — the feed has to actually arrive before prices move. The replacement
   plan (`planFeedTarget`) writes an incoming workbook under ITS OWN dd-Mon-yyyy
   name and supersedes every other dated copy, so a fresh feed can never land on
   an old filename and be rejected as stale by its own name.
3. **`php84-simplexml` is required.** It is a separate Alpine package from
   `php84-dom`/`php84-xmlreader`. Without it the XLSX parse dies with
   `Call to undefined function App\Services\simplexml_load_string()`.
4. **128 MB PHP memory is enough, but only with the matcher filter.**
   `PCT700STOCK.csv` is 47 MB / ~308k priced rows. Read through
   `SupplierFeedService::read($supplier, $file, $accept)` and it streams down to
   ~197 candidate rows at a 41 MB peak. Reading it without the filter exhausts
   the default 128 MB limit.
5. **Byparr must be running.** It starts at logon via `PCTG Byparr Price Proxy`,
   and the 05:00 retailer task starts it if needed. Its launcher must exist at
   the path in the task action (`WebstormProjects\pc-builder\scripts\launch-byparr.ps1`);
   it was missing after the OneDrive move and is now restored.
6. **Shopify is read-only.** The catalogue sync never writes Shopify prices and
   never overwrites `pc-builder-price-linked` / `aigen-manual-price` items.
7. **Raw feeds stay private.** Workbooks and trade costs are not in Git and are
   excluded from the Docker build context by `.dockerignore`. Verified: no
   `*.xlsx` under the repo, and `creds.txt`, `cfzoneapi.txt`, `.env*` are ignored.

## Verification

```powershell
# replacement plan (filename/date/duplicate rules), no email needed
npm run verify:feed-plan
# config + last run
GET  /api/price-feeds            (session cookie)
# scan without writing
POST /api/price-feeds {"dryRun": true}
# evening path, end to end
POST /api/workforce?job=retailer-price-refresh
# live catalogue snapshot
GET  /api/knowledge/catalogue
```

Measured 2026-12-01: dry run scanned 60 unread messages, 0 candidates, 0 errors;
forced evening refresh wrote 524 prices from a 746-product PCPartPicker scrape
in 162 s with zero errors.
