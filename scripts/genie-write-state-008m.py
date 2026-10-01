#!/usr/bin/env python3
"""Write Genie session-008m state.

Session 008m closed out the Vercel investigation and found two things that
outrank the floor work:

  1. The vercel.json static-glob fix is PROVEN on a real preview deployment.
  2. The image cache cannot be served as a static asset at all - vercel-php
     bundles it into the lambda and busts Vercel's 250 MB function limit.
     That is an architecture decision, not a config tweak.

It also stopped the PCPP image import, because PCPP is serving a 1,208 byte
"Unavailable" page to us and the importer was recording that as a product with
no photo.
"""

import json
import pathlib
import datetime

ROOT = pathlib.Path(__file__).resolve().parent.parent
STATE = ROOT / "docs" / "genie-state.json"

state = json.loads(STATE.read_text(encoding="utf-8"))

state["sessionId"] = "session-008m"
state["lastWritten"] = datetime.datetime.now(datetime.timezone.utc).strftime(
    "%Y-%m-%dT%H:%M:%SZ"
)

state["currentFocus"] = {
    "task": (
        "VERCEL ASSET FIX IS PROVEN ON A PREVIEW AND AWAITING PROMOTION. Preview "
        "pc-builder-5smb4gmcx-pctg.vercel.app returns 200 for every asset that was 404 "
        "in production: /img/placeholders/gpu.svg, /css/filament/filament/app.css (620 KB), "
        "/js/filament/filament/app.js, the Inter woff2 files and /build/manifest.json, while "
        "/ still renders through PHP. Production is confirmed UNTOUCHED: the live alias still "
        "points at dpl_DnKgse2ofF7SeVJQ2EWKtE24rfT2 and still 404s those same assets. "
        "The rewritten scripts/deploy.ps1 ran a real deploy and demonstrably did not touch "
        "production - that safety property is now proven, not merely intended."
    ),
    "project": "pc-builder",
    "priority": "critical",
    "notes": (
        "SEPARATE, LARGER PROBLEM FOUND WHILE VERIFYING: the component image cache CANNOT be "
        "served as a static asset in this architecture. A preview deploy uploaded 232.8 MB "
        "successfully, then failed the build with 'The Vercel Function api/index.php is "
        "443.54mb uncompressed which exceeds the maximum uncompressed size limit of 250mb'. "
        "vercel-php bundles the project into the lambda, so all 3290 cached images ship "
        "inside the function on every cold start. .vercelignore applies globally, so the "
        "static build and the function cannot be sized independently. The .vercelignore "
        "comment claiming 'Vercel already serves everything in public/ from its edge' was "
        "true in principle and false in practice; it is now corrected in place and the cache "
        "is excluded PROVISIONALLY, which is why the 8.2 MB verification deploy excludes the "
        "images and the Filament/placeholder fix could ship."
    ),
    "nextStep": (
        "Boss decision on image serving architecture, because the promotion itself is now "
        "trivial and safe. Measured options: (a) VERCEL_SUPPORT_LARGE_FUNCTIONS=1 works but "
        "means a ~443 MB cold start per region and is not acceptable in production; (b) keep "
        "the cache out of the deploy and serve images through a thin manifest + streaming "
        "proxy, which keeps deploys small and is real engineering; (c) ship only the images "
        "that live components actually reference, which needs the image_url population to "
        "run first. Options (b) and (c) both let the Filament/placeholder fix promote now. "
        "Once chosen, promote with: scripts\\deploy.ps1 -Promote <the production url>."
    ),
}

state["blockers"] = [
    (
        "IMAGE SERVING ARCHITECTURE IS A BOSS DECISION, NOT A CONFIG TWEAK. Measured: the "
        "232.8 MB upload succeeds, then the build dies because the vercel-php lambda is "
        "443.54 MB against a 250 MB limit. VERCEL_SUPPORT_LARGE_FUNCTIONS=1 would make it "
        "work at the cost of a ~443 MB cold start per region. Manifest + streaming proxy, or "
        "shipping only referenced images, are the sane routes. Until this is decided the "
        "component image cache stays excluded from the deploy and component images stay 404 "
        "in production."
    ),
    (
        "PCPP IS SERVING US A 1,208 BYTE 'Unavailable' PAGE, so the image import is stalled. "
        "Verified 3 of 3 distinct products return byte-identical 1,208 byte pages with no "
        "og:image, and the block survives a 75 second cool-down - yet the newest successful "
        "download was only 13.7 minutes before the last check, so this is a mid-run ban, most "
        "likely cumulative rather than burst. Byparr itself is healthy (/health responds), so "
        "this is PCPP-side. The importer was stopped deliberately rather than left to "
        "manufacture false failures."
    ),
    (
        "THE 135 'no image url in page' FAILURES CANNOT BE TRUSTED AS A DATA GAP. The old "
        "report recorded only a reason string, so a block page and a genuinely photo-less "
        "product are indistinguishable in it. Re-probing those ids once PCPP stops blocking "
        "is the only way to split them. The importer now records reason, name, url, "
        "html_bytes, page_title and img-tag presence for every failure, so a re-run settles "
        "it."
    ),
    (
        "Ranks 101-150 of the Steam most-played chart remain uncovered: the endpoint returns "
        "only 100 despite count=200. Top-sellers yields 149 unique ids but is a revenue "
        "ranking and must not be merged into a concurrent-players chart."
    ),
    (
        "CanIRunIt / SystemRequirementsLabs per-game requirements remain unavailable. Same "
        "site, not two sources (byte-identical 94,564 byte pages, same Kestrel server); HTTPS "
        "closes the transport mid-handshake, HTTP search works, no per-game endpoint found."
    ),
    (
        "No trustworthy merchant feed is selected, so production price evidence is 0 / 2708 "
        "and a defensible GBP floor cannot be produced. Awin Product Data Feed is the "
        "starting point. PCPP matching our prices is NOT merchant evidence."
    ),
    (
        "Neon database-password rotation needs a coordinated Vercel environment update and "
        "redeploy. Git remains damaged (missing object "
        "443598092f7ecd530d73a269f047cf6c1951116) and gh is not installed, so a Byparr PR "
        "still needs API authentication."
    ),
]

state["activeTasks"] = [
    {
        "project": "pc-builder",
        "task": (
            "BOSS DECISION: image serving architecture. vercel-php bundles the project into "
            "the lambda, so the 234 MB image cache makes api/index.php 443.54 MB against "
            "Vercel's 250 MB limit and the build fails. The .vercelignore rationale for "
            "shipping the cache is now corrected in place. Recommend (c) ship only images that "
            "live components reference, because it needs no new infrastructure and the "
            "image_url population is required anyway."
        ),
    },
    {
        "project": "pc-builder",
        "task": (
            "Once the image decision is made, promote the proven vercel.json glob fix. "
            "Preview pc-builder-5smb4gmcx-pctg.vercel.app already returns 200 on every nested "
            "asset that was 404. Use scripts\\deploy.ps1 -Promote <production url>, which "
            "refuses anything not target=production and Ready, then re-verify the live "
            "domains."
        ),
    },
    {
        "project": "pc-builder",
        "task": (
            "Resume the PCPP image import once the site stops serving the 'Unavailable' page. "
            "The importer is resumable and file-based, so 3290 already-downloaded images are "
            "not redone. Before resuming, clear the 135 suspect failure rows so the new "
            "structured diagnostics (reason/name/url/html_bytes/page_title/img presence) get "
            "a clean run."
        ),
    },
    {
        "project": "pc-builder",
        "task": (
            "Add a /api/version endpoint returning the deployed commit. There is no Git link "
            "on the Vercel project, so 'which code is live' currently has no answer - that is "
            "how a 2-hour-old accidental production release went unnoticed."
        ),
    },
    {
        "project": "pc-builder",
        "task": (
            "Re-band the resolution floors only AFTER the Boss decides: proposed "
            "esports=tier1, 1080p=tier3, 1440p=tier4, 4K=tier5. A tier-2 1080p floor admits "
            "RTX 3060/4060/RX7600/ArcA750, all of which the top-150 data rejects. Note the "
            "dependency: raising 1080p to tier 3 would also exclude the plain RTX 3070, "
            "currently tier 2, so that card must be settled in the same decision."
        ),
    },
    {
        "project": "pc-builder",
        "task": (
            "Price the 6700XT/6800XT-class GPU plus Ryzen 7 5700X/5800X-class CPU build from "
            "PRODUCTION Neon to turn the measured spec ceiling into a defensible GBP floor. "
            "Local sqlite was used for the reading only."
        ),
    },
    {
        "project": "pc-builder",
        "task": (
            "Add a Neon-backed picker/band regression fixture. SQLite has repeatedly passed "
            "while production-only defects shipped."
        ),
    },
    {
        "project": "pc-builder",
        "task": (
            "Decide the ranks 101-150 source. Any accepted extension needs per-game metric "
            "provenance and must never be presented as part of the most-played chart."
        ),
    },
    {
        "project": "pc-builder",
        "task": (
            "Establish trustworthy merchant price/stock evidence, starting with Awin Product "
            "Data Feed/Webservice. Keep price_integrity.enforce_freshness false until coverage "
            "exists."
        ),
    },
    {
        "project": "pc-builder",
        "task": (
            "Rotate the exposed Neon API key, Neon database password (needs a coordinated "
            "Vercel env update and redeploy) and the earlier Gemini key."
        ),
    },
    {
        "project": "aigen",
        "task": (
            "Build the 12 presets (3 per tier) once floor pricing is trustworthy. No "
            "presets/build_presets/systems/system_presets table exists yet."
        ),
    },
    {
        "project": "aigen",
        "task": (
            "Repair Git object integrity, reconcile origin/master 94064cd vs live vs local "
            "cf1f587, and resolve the four pending migrations deliberately."
        ),
    },
    {
        "project": "Byparr",
        "task": (
            "Compare local endpoint changes against clean upstream c42a353; upstream a pull "
            "request only if a genuine delta remains."
        ),
    },
]

state["environment"]["deployFlow"] = (
    "PROVEN THIS SESSION. There is NO Git link on the Vercel project, so git push does NOT "
    "auto-deploy; deploys are CLI uploads only. scripts\\deploy.ps1 now defaults to a PREVIEW "
    "using an explicit --target=preview, verifies the resulting deployment reports "
    "target=preview, and requires an explicit -Promote <url> for any production alias change, "
    "refusing anything that is not target=production and Ready. Verified live: a real preview "
    "deploy ran, the preview reported target=preview, and the production alias stayed on "
    "dpl_DnKgse2ofF7SeVJQ2EWKtE24rfT2. The script also invokes node.exe directly, because "
    "the npm vercel.cmd shim needs bare 'node' on PATH and fails in a child powershell -File "
    "call, and it temporarily sets ErrorActionPreference=Continue around the native call "
    "because the CLI's stderr banner was otherwise raised as a terminating error and made a "
    "successful deploy look like a crash."
)
state["environment"]["liveSite"] = (
    "https://pctechguy.app 200, /builder 200, /builder/bands 200. Live alias = "
    "dpl_DnKgse2ofF7SeVJQ2EWKtE24rfT2 (pc-builder-i57k68v6i, 2026-09-28 16:40:58 BST), the "
    "accidental --prod=false release. Nested static assets still 404 there: "
    "/img/placeholders/gpu.svg, /css/filament/filament/app.css, /js/filament/filament/app.js, "
    "all Inter woff2. The fix is proven on preview pc-builder-5smb4gmcx-pctg.vercel.app and "
    "awaits promotion. Depth-1 (/robots.txt, /llms.txt, /build/manifest.json) are 200 because "
    "the PHP lambda serves the document root."
)
state["environment"]["imageCache"] = (
    "3290 files / 234.7 MB in pc-builder/public/img/components, gitignored, excluded from the "
    "deploy PROVISIONALLY. Import was stopped at 685 ok / 135 failed. It cannot be deployed "
    "as a static asset in this architecture: vercel-php bundles it into api/index.php, making "
    "the function 443.54 MB against Vercel's 250 MB uncompressed limit."
)

state["completed"] = list(state.get("completed", [])) + [
    (
        "PROVED the vercel.json static-glob fix on a real deployment. Preview "
        "pc-builder-5smb4gmcx-pctg.vercel.app returns 200 for /img/placeholders/gpu.svg (809 B), "
        "/css/filament/filament/app.css (620,203 B), /js/filament/filament/app.js (11,812 B), "
        "an Inter woff2 (68,332 B) and /build/manifest.json, with / still served by PHP."
    ),
    (
        "PROVED the new deploy script cannot touch production: it created a preview, verified "
        "target=preview, and the live alias remained on dpl_DnKgse2ofF7SeVJQ2EWKtE24rfT2. "
        "Fixed two real script bugs found by running it: the npm vercel.cmd shim needs bare "
        "'node' on PATH and dies in a child powershell -File invocation, and "
        "ErrorActionPreference=Stop turned the Vercel CLI's stderr banner into a terminating "
        "error so a successful deploy looked like a crash."
    ),
    (
        "MEASURED the real blocker on component images: a 232.8 MB preview upload succeeds, "
        "then the build fails with 'The Vercel Function api/index.php is 443.54mb "
        "uncompressed which exceeds the maximum uncompressed size limit of 250mb'. vercel-php "
        "bundles the project into the lambda, so the cache ships inside the function. "
        ".vercelignore applies globally, so the static build and the function cannot be sized "
        "independently. Corrected the false rationale in .vercelignore and excluded the cache "
        "provisionally so the rest of the asset fix could ship."
    ),
    (
        "Found and stopped a silent data-corruption bug in the image import. PCPP serves a "
        "1,208 byte page titled 'Unavailable' with no og:image, returned identically for 3 of "
        "3 distinct products, and it survives a 75 second cool-down. The importer had been "
        "recording that as 'no image url in page', which reads as a product with no photo. "
        "Stopped the run deliberately at 685 ok / 135 failed rather than let it manufacture "
        "false data gaps; the cache is file-based and resumable so nothing was lost."
    ),
    (
        "Made image-import failures diagnosable: every failure now records reason, name, url, "
        "html_bytes, page_title and img-tag presence, and a download failure records every "
        "candidate URL with its HTTP code, content type, byte count and whether it was used, "
        "so a silently rejected 403 can no longer hide. Added explicit detection of the PCPP "
        "'Unavailable' block that stops the run instead of recording false gaps."
    ),
    (
        "Declined to ship a threshold I could not measure. I had written a 20,000 byte "
        "'looks_rendered' cut-off on the assumption a PCPP page is ~180 KB; measuring showed "
        "the page we get is 1,208 bytes, so the guess was unfounded and the field was removed "
        "in favour of recording raw measured signals."
    ),
    (
        "Fixed an API vocabulary mismatch and proved it with a test that reads the real "
        "/builder/bands endpoint and posts every key it publishes. GET /builder/bands emits "
        "'1080p'/'1440p'/'4k' while the recommendation API accepted only '1080P'/'1440P'/'4K', "
        "so a client passing a band key through got a silent 302 to the homepage. Full suite "
        "49 passed, 165 assertions."
    ),
]

STATE.write_text(json.dumps(state, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
print(f"wrote {STATE}")
print(f"  sessionId  : {state['sessionId']}")
print(f"  focus      : {state['currentFocus']['priority']}")
print(f"  activeTasks: {len(state['activeTasks'])}")
print(f"  blockers   : {len(state['blockers'])}")
print(f"  completed  : {len(state['completed'])}")
