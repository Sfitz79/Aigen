#!/usr/bin/env python3
"""Write Genie session-008l state.

Session 008k established the top-150 floor. Session 008l went looking for a
Vercel preview test and found two things that outrank it:

  1. A PRODUCTION deployment landed 2 hours before this session began, taken
     by `vercel deploy --prod=false`, and it holds the pctechguy.app aliases.
  2. Every NESTED asset under public/ is 404 on production - the whole
     Filament admin asset set, all component images, all placeholders.

(2) is the real defect and it is caused by vercel.json, not by the deploy.
"""

import json
import pathlib
import datetime

ROOT = pathlib.Path(__file__).resolve().parent.parent
STATE = ROOT / "docs" / "genie-state.json"

state = json.loads(STATE.read_text(encoding="utf-8"))

state["sessionId"] = "session-008l"
state["lastWritten"] = datetime.datetime.now(datetime.timezone.utc).strftime(
    "%Y-%m-%dT%H:%M:%SZ"
)

state["currentFocus"] = {
    "task": (
        "PRODUCTION ASSET DEFECT - MEASURED, FIX WRITTEN, NOT DEPLOYED. Every nested "
        "asset under public/ returns 404 on pctechguy.app: the entire Filament admin set "
        "(/css/filament/filament/app.css, /js/filament/filament/app.js, all Inter woff2), "
        "all component images, and all img/placeholders/*.svg. Cause is vercel.json: the "
        "static build src was '/public/.*', and in Vercel globs '*' does not cross '/', so "
        "it only ever matched depth-1 files. Depth-1 survives only because the PHP lambda "
        "serves the document root, which is why robots.txt/llms.txt/manifest.json returned "
        "200 while everything nested 404'd. The one deep glob that existed, "
        "'/public/build/**', is exactly why CSS/JS bundles worked and images did not."
    ),
    "project": "pc-builder",
    "priority": "critical",
    "notes": (
        "Also found: a PRODUCTION deployment (dpl_DnKgse2ofF7SeVJQ2EWKtE24rfT2, "
        "pc-builder-i57k68v6i, created 2026-09-28 16:40:58 BST) holds the pctechguy.app "
        "and pc-builder-pctg.vercel.app aliases. It came from `vercel deploy --prod=false`, "
        "which targeted production anyway. The old scripts/deploy.ps1 then re-pointed the "
        "live domain at 'the latest Ready production deployment' with no confirmation, so "
        "two independent steps combined into one accidental release. Measured live impact: "
        "NONE observable. /, /builder, /builder/bands all 200; /api/build/recommend returns "
        "a complete 1080p build; /builder/bands still reports floor_gpu_tier 2 as expected "
        "because the taxonomy fix postdates the deploy. The nested-asset 404 is NOT caused "
        "by that deploy - the same 404s are present on the 3-day-old production deployment "
        "9cpvjlqxr and on preview 4q77zm9ln, so the defect is long-standing."
    ),
    "nextStep": (
        "Get the Boss's approval to deploy, then run scripts\\deploy.ps1 with no arguments "
        "to create a PREVIEW only, and on the preview URL assert that "
        "/img/placeholders/gpu.svg, /css/filament/filament/app.css and "
        "/js/filament/filament/app.js are all 200. Only after that passes, promote with "
        "-Promote <that exact production URL>. Do not deploy the 217 MB image cache until "
        "the preview proves the static build handles it."
    ),
}

# ----------------------------------------------------------------- blockers --
state["blockers"] = [
    (
        "vercel.json static-glob fix is WRITTEN BUT UNVERIFIED. It cannot be trusted until a "
        "preview deployment actually serves nested assets 200. The PCPP image import is still "
        "running and the cache is now 217.7 MB / 2982 files, so an upload of that size is "
        "untested on this project."
    ),
    (
        "WHICH COMMIT IS LIVE IS UNKNOWN AND UNKNOWABLE from outside right now. There is no "
        "Git link on the Vercel project, no version endpoint, and the deploy was a CLI upload, "
        "so the live source cannot be attributed to 3618cc0 or cf1f587 from evidence. I am "
        "recording this as unverified rather than guessing. A /api/version endpoint is the fix."
    ),
    (
        "Steam ranks 101-150 remain uncovered: the most-played endpoint returns only 100 ranks "
        "despite count=200. Top-sellers yields 149 unique ids but is a revenue ranking and "
        "must not be merged into a concurrent-players chart."
    ),
    (
        "CanIRunIt / SystemRequirementsLabs per-game requirements are still unavailable. They "
        "are the SAME site (byte-identical 94564-byte pages, same Kestrel server) so they are "
        "one source, not two. HTTPS closes the transport mid-handshake; HTTP search works but "
        "no per-game requirements endpoint has been found."
    ),
    (
        "No trustworthy merchant feed is selected, so production price evidence is still "
        "0 / 2708 and a defensible GBP floor cannot be produced. Awin Product Data Feed is "
        "the starting point. PCPP matching our prices is NOT merchant evidence."
    ),
    (
        "Neon database-password rotation needs a coordinated Vercel environment update and "
        "redeploy, and the deploy path was unsafe until this session's fix."
    ),
    (
        "Git remains damaged: missing object 443598092f7ecd530d73a269f047cf6c1951116. "
        "GitHub plugin and GitHub Desktop are installed but gh is not, so a Byparr PR still "
        "needs API authentication."
    ),
]

# -------------------------------------------------------------- activeTasks --
state["activeTasks"] = [
    {
        "project": "pc-builder",
        "task": (
            "DEPLOY THE VERCEL STATIC-GLOB FIX VIA A PREVIEW, NOT DIRECTLY TO PRODUCTION. "
            "vercel.json now declares explicit deep globs (build/**, css/**, js/**, "
            "fonts/**, img/**, generated/**) and matching routes, and drops the broken "
            "'/public/.*'. No build or route can statically serve PHP (verified: 0 matches). "
            "Gate is a 200 on /img/placeholders/gpu.svg, /css/filament/filament/app.css and "
            "/js/filament/filament/app.js on the PREVIEW url before any promotion."
        ),
    },
    {
        "project": "pc-builder",
        "task": (
            "Add a /api/version endpoint returning the deployed commit. With no Git link the "
            "question 'which code is live?' currently has no answer, which is how a 2-hour-old "
            "accidental production release went unnoticed until now."
        ),
    },
    {
        "project": "pc-builder",
        "task": (
            "Re-band the resolution floors only AFTER the Boss decides: proposed "
            "esports=tier1, 1080p=tier3, 1440p=tier4, 4K=tier5. A tier-2 1080p floor admits "
            "RTX 3060/4060/RX7600/ArcA750, all of which the top-150 data rejects. Note the "
            "dependency this session surfaced: raising 1080p to tier 3 would also exclude the "
            "plain RTX 3070, which is currently tier 2, so that card's tier must be settled "
            "in the same decision."
        ),
    },
    {
        "project": "pc-builder",
        "task": (
            "Price the 6700XT/6800XT-class GPU plus Ryzen 7 5700X/5800X-class CPU build from "
            "PRODUCTION Neon to convert the measured spec ceiling into a defensible GBP floor. "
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
            "Finish the PCPP image import, then run components:populate-image-urls as a "
            "dry-run with app.url=https://pctechguy.app before applying. Also store the "
            "stable public/img/components/<id>.jpg convention in genie-prod-image-audit.php "
            "instead of relying on the fragile name+price join."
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

# --------------------------------------------------------------- environment --
state["environment"]["vercelCli"] = (
    "54.18.6, authenticated as sfitz79. Works from PowerShell via the npm shim; the shim "
    "prints a node.exe usage line on stderr that is noise, not a failure. cmd /c cannot "
    "find it because node is not on that shell's PATH."
)
state["environment"]["deployFlow"] = (
    "CORRECTED: there is NO Git link on the Vercel project, so git push does NOT auto-deploy. "
    "Deploys are CLI uploads only. scripts\\deploy.ps1 was rewritten this session: a bare run "
    "creates a PREVIEW only, and production aliasing requires -Promote with an explicit "
    "deployment URL that is verified to be target=production and Ready. The old script "
    "auto-promoted 'the latest Ready production deployment' to pctechguy.app."
)
state["environment"]["liveSite"] = (
    "https://pctechguy.app 200, /builder 200, /builder/bands 200 (corrects the 008k note that "
    "claimed 404). Live aliases currently point at production deployment dpl_DnKgse2ofF7SeVJQ2EWKtE24rfT2 "
    "(pc-builder-i57k68v6i, 2026-09-28 16:40:58 BST). Nested static assets 404: "
    "/img/placeholders/gpu.svg, /css/filament/filament/app.css, /js/filament/filament/app.js, "
    "all Inter woff2. Depth-1 (/robots.txt, /llms.txt, /build/manifest.json) are 200."
)

# ----------------------------------------------------------------- completed --
state["completed"] = list(state.get("completed", [])) + [
    (
        "Found a live production defect the earlier sessions had missed: EVERY nested asset "
        "under public/ is 404 on pctechguy.app - the whole Filament admin asset set, all "
        "component images, and all placeholders. Measured, not inferred."
    ),
    (
        "Root-caused it to vercel.json: the static build src '/public/.*' cannot match nested "
        "paths because '*' does not cross '/'. Proved it by depth and by control: "
        "/robots.txt (depth 1) 200, /build/manifest.json (depth 2, has its own '**' entry) 200, "
        "/img/placeholders/gpu.svg (depth 2, only covered by the broken glob) 404 - even "
        "though that placeholder is git-tracked since 2026-09-03, so it was definitely in the "
        "upload. That distinction rules out 'files were never uploaded'."
    ),
    (
        "Rewrote vercel.json with explicit deep globs and matching routes for build/**, "
        "css/**, js/**, fonts/**, img/**, generated/**, llms.txt, favicon*, robots.txt. "
        "Verified the file parses and that 0 static builds can match index.php, so PHP can "
        "never be served statically."
    ),
    (
        "Rewrote scripts/deploy.ps1 around the incident: preview by default, production "
        "aliasing only behind an explicit -Promote URL, a refusal to promote anything that is "
        "not target=production and Ready, a post-promotion 200 check, and an -Inspect "
        "read-only mode. Verified it parses."
    ),
    (
        "Established that the accidental 2h production deploy caused NO observable live harm: "
        "/, /builder, /builder/bands all 200, and /api/build/recommend returns a complete 1080p "
        "build at GBP 1500. The nested-asset 404 is pre-existing, reproduced on the 3-day-old "
        "production deployment 9cpvjlqxr and on preview 4q77zm9ln."
    ),
    (
        "RETRACTED my own false alarm: I reported the recommendation API as 'effectively "
        "broken' because POST /api/build/recommend returned the homepage. It was my payload - "
        "I sent '1080p' and the endpoint required '1080P', so validation 302'd to '/'."
    ),
    (
        "Found and fixed a genuine API-consistency defect behind that noise: GET "
        "/builder/bands publishes keys '1080p'/'1440p'/'4k' while the recommendation API "
        "validated against '1080P'/'1440P'/'4K', so a client passing a band key straight "
        "through got a silent 302 to the homepage instead of a build. builder.js itself uses "
        "uppercase throughout, so the real frontend was never broken; the exposure is other "
        "clients such as aigen studio. Normalised input case, kept '720p' rejected."
    ),
    (
        "Added tests/Feature/ResolutionVocabularyTest.php, including a test that reads the real "
        "/builder/bands endpoint and posts every key it publishes. Full suite now 49 passed, "
        "165 assertions, 0 failed."
    ),
    (
        "Corrected my own report-counting error: the PCPP image report's ok/failed are "
        "dictionaries keyed by component id, and $obj.PSObject.Properties.Count enumerates to "
        "a column of 1s. Correct totals via @(...).Count: ok 377, failed 10, all failures the "
        "plain string 'no image url in page'. Importer PID 51660 still running, last "
        "component #39312, 2982 files / 217.7 MB cached."
    ),
]

STATE.write_text(json.dumps(state, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
print(f"wrote {STATE}")
print(f"  sessionId  : {state['sessionId']}")
print(f"  focus      : {state['currentFocus']['priority']}")
print(f"  activeTasks: {len(state['activeTasks'])}")
print(f"  blockers   : {len(state['blockers'])}")
print(f"  completed  : {len(state['completed'])}")
