#!/usr/bin/env python3
"""Write Genie session-008n state.

Session 008n shipped the Vercel asset fix to production and, in doing so, found
three defects in my own tooling - including one that silently disabled the
auto-rollback safety net at the exact moment it was needed.
"""

import json
import pathlib
import datetime

ROOT = pathlib.Path(__file__).resolve().parent.parent
STATE = ROOT / "docs" / "genie-state.json"

state = json.loads(STATE.read_text(encoding="utf-8"))

state["sessionId"] = "session-008n"
state["lastWritten"] = datetime.datetime.now(datetime.timezone.utc).strftime(
    "%Y-%m-%dT%H:%M:%SZ"
)

state["currentFocus"] = {
    "task": (
        "SHIPPED: VERCEL NESTED-ASSET FIX IS LIVE ON PRODUCTION. Deployment "
        "dpl_4xXnhyLfvHNztVpsqZdSKnuwMM3B (pc-builder-e6g2dzehf-pctg.vercel.app), target=production, "
        "Ready. Both pctechguy.app and www.pctechguy.app are aliased to it and every asset that "
        "was 404 now returns 200 on BOTH domains: /img/placeholders/*.svg, "
        "/css/filament/filament/app.css (620,203 B), /js/filament/filament/app.js, the Inter "
        "woff2 set, /build/manifest.json, /llms.txt, plus /, /builder, /builder/bands and "
        "/builder/ai. The API vocabulary fix is confirmed live: resolution '1080p' now returns "
        "200 JSON where it previously 302'd to the homepage."
    ),
    "project": "pc-builder",
    "priority": "critical",
    "notes": (
        "The gate caught a real problem mid-deploy: www.pctechguy.app was NOT following the "
        "apex and was still serving a much older deployment "
        "(dpl_EC5tH9uoxHoUQ1aKxzpDHZsh2e3Z / pc-builder-h50f5djh8). That was pre-existing, not "
        "caused by this deploy - www was never re-pointed by the earlier --prod=false incident "
        "either. Both domains now run identical code, which also removes a live source of "
        "the 'which code is live?' ambiguity. THREE TOOLING DEFECTS found and fixed in my own "
        "deploy script by actually running it: (1) Write-Error has NO -ForegroundColor "
        "parameter - passing it raised a parameter-binding error that aborted the script "
        "BEFORE the automatic rollback could run, disabling the safety net precisely when it "
        "was needed; (2) $host is a READ-ONLY automatic variable in PowerShell and assigning "
        "to it killed the alias loop mid-run; (3) the npm vercel.cmd shim needs bare 'node' on "
        "PATH, and ErrorActionPreference=Stop turned the Vercel CLI's stderr banner into a "
        "terminating error so a successful deploy looked like a crash. Also retracted my own "
        "phantom failure: I put /ai-builder in the verification gate, that route does not "
        "exist (the real one is /builder/ai, which returns 200), so its 404 was correct "
        "behaviour and not a defect."
    ),
    "nextStep": (
        "The Filament admin panel and all storefront placeholders are now genuinely served, so "
        "the long-standing admin-is-unstyled defect is closed. The remaining decision is "
        "unchanged and still the Boss's: image serving architecture. The 234 MB component cache "
        "stays out of the deploy because vercel-php bundles it into api/index.php at 443.54 MB "
        "against a 250 MB limit, so per-component product photos are still 404 and the UI falls "
        "back to the now-working placeholders. Recommend shipping only the images that live "
        "components actually reference."
    ),
}

state["blockers"] = [
    (
        "IMAGE SERVING ARCHITECTURE IS STILL A BOSS DECISION. Measured: the 232.8 MB upload "
        "succeeds and then the build fails with 'The Vercel Function api/index.php is 443.54mb "
        "uncompressed which exceeds the maximum uncompressed size limit of 250mb'. "
        "vercel-php bundles the project into the lambda, so every cached image ships inside "
        "the function on every cold start, and .vercelignore applies globally so the static "
        "build and the function cannot be sized independently. Component product photos are "
        "404 in production; only the placeholders resolve. Options: "
        "VERCEL_SUPPORT_LARGE_FUNCTIONS=1 (~443 MB cold start per region, not acceptable), a "
        "manifest plus thin streaming proxy, or shipping only the images live components "
        "reference (recommended - no new infrastructure, and the image_url population is "
        "required regardless)."
    ),
    (
        "PCPP IS STILL SERVING A 1,208 BYTE 'Unavailable' PAGE so the image import is stalled. "
        "Verified 3 of 3 distinct products return byte-identical pages with no og:image, and it "
        "survives a 75 second cool-down, while the last successful download was only 13.7 "
        "minutes before the run was stopped. Byparr is healthy, so this is PCPP-side. The 135 "
        "'no image url in page' failures in the report must NOT be read as a data gap."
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
            "BOSS DECISION: image serving architecture. The component cache is excluded from "
            "the deploy because vercel-php bundles it into the 443.54 MB lambda. Recommended: "
            "ship only images that live components reference, which needs no new "
            "infrastructure and requires the image_url population that has to happen anyway. "
            "Then populate image_url and drop the cache exclusion."
        ),
    },
    {
        "project": "pc-builder",
        "task": (
            "Resume the PCPP image import once PCPP stops serving the 'Unavailable' page. It is "
            "resumable and file-based, so the 3,290 already-downloaded images (234.7 MB) are not "
            "redone. Clear the 135 suspect failure rows first so the new structured diagnostics "
            "get a clean run and real data gaps can finally be told apart from block pages."
        ),
    },
    {
        "project": "pc-builder",
        "task": (
            "Add a /api/version endpoint returning the deployed commit. There is still no Git "
            "link and no version stamp, so 'which code is live' relies on manual alias "
            "inspection - and it is how a 2-hour-old accidental production release went "
            "unnoticed, plus how www sat on a stale deployment while the apex was current."
        ),
    },
    {
        "project": "pc-builder",
        "task": (
            "Re-band the resolution floors only AFTER the Boss decides: proposed "
            "esports=tier1, 1080p=tier3, 1440p=tier4, 4K=tier5. A tier-2 1080p floor admits "
            "RTX 3060/4060/RX7600/ArcA750, all of which the top-150 data rejects. Raising 1080p "
            "to tier 3 would also exclude the plain RTX 3070, currently tier 2, so that card "
            "must be settled in the same decision."
        ),
    },
    {
        "project": "pc-builder",
        "task": (
            "Price the 6700XT/6800XT-class GPU plus Ryzen 7 5700X/5800X-class CPU build from "
            "PRODUCTION Neon to turn the measured spec ceiling into a defensible GBP floor."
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

state["environment"]["liveSite"] = (
    "https://pctechguy.app and https://www.pctechguy.app BOTH aliased to "
    "dpl_4xXnhyLfvHNztVpsqZdSKnuwMM3B (pc-builder-e6g2dzehf, target=production, Ready, "
    "shipped 2026-09-28). Verified 200 on both domains: /, /builder, /builder/ai, "
    "/builder/bands, /llms.txt, /robots.txt, /img/placeholders/*.svg, "
    "/css/filament/filament/app.css, /js/filament/filament/app.js, the Inter woff2 set, "
    "/build/manifest.json. /api/build/recommend accepts both '1080p' and '1080P'. Per-component "
    "product photos under /img/components are still 404 because the cache is excluded from the "
    "deploy; the UI falls back to placeholders."
)
state["environment"]["imageCache"] = (
    "3290 files / 234.7 MB in pc-builder/public/img/components, gitignored, EXCLUDED from the "
    "deploy. Import stopped at 685 ok / 135 failed because PCPP began serving a 1,208 byte "
    "'Unavailable' page. Cannot be deployed as a static asset in this architecture: vercel-php "
    "bundles it into api/index.php at 443.54 MB against Vercel's 250 MB uncompressed limit."
)
state["environment"]["deployFlow"] = (
    "PROVEN END TO END, including a real production release. scripts\\deploy.ps1 has three "
    "modes: bare = preview only (explicit --target=preview, then verifies the deployment "
    "reports target=preview); -Promote <url> = alias an EXISTING production deployment after "
    "checking it is target=production and Ready; -Production = deploy, verify a gate across "
    "both domains, and re-alias the captured previous deployment automatically if the gate "
    "fails. It invokes node.exe directly (the npm shim needs bare 'node' on PATH) and drops "
    "ErrorActionPreference to Continue around native calls (the CLI's stderr banner otherwise "
    "raised a terminating error). There is still NO Git link on the project, so git push does "
    "not deploy."
)

state["completed"] = list(state.get("completed", [])) + [
    (
        "SHIPPED the nested-asset fix to production. dpl_4xXnhyLfvHNztVpsqZdSKnuwMM3B "
        "(pc-builder-e6g2dzehf) is live on pctechguy.app and www.pctechguy.app. Every asset "
        "that was 404 now returns 200 on both domains, including the 620,203 byte Filament "
        "stylesheet. The long-standing 'admin portal is unstyled and unstyled JS' defect is "
        "closed."
    ),
    (
        "Found and closed a pre-existing domain split: www.pctechguy.app was serving a much "
        "older deployment (dpl_EC5tH9uoxHoUQ1aKxzpDHZsh2e3Z) while the apex was current, so "
        "the two domains ran different code. Both now run the same deployment."
    ),
    (
        "Found and fixed three defects in my own deploy script by actually running it, all of "
        "the 'verified only by reading' class: Write-Error has no -ForegroundColor parameter "
        "and passing it aborted the script BEFORE the automatic rollback ran, disabling the "
        "safety net at the moment it was needed; $host is a read-only automatic variable and "
        "assigning to it killed the alias loop; and the npm vercel.cmd shim plus "
        "ErrorActionPreference=Stop made a successful deploy look like a crash. A scripted "
        "safety net that has never been executed is not a safety net."
    ),
    (
        "RETRACTED a phantom failure of my own making: I put /ai-builder into the verification "
        "gate, that route does not exist (the real one is /builder/ai), so its 404 was correct "
        "behaviour. Verified /builder/ai returns 200 on both domains. Reported an invented "
        "route as a defect until I checked the route table."
    ),
    (
        "Confirmed the resolution-vocabulary fix in production: POST /api/build/recommend with "
        "resolution '1080p' now returns 200 JSON, where before the fix it failed validation and "
        "silently 302'd to the homepage."
    ),
]

STATE.write_text(json.dumps(state, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
print(f"wrote {STATE}")
print(f"  sessionId  : {state['sessionId']}")
print(f"  focus      : {state['currentFocus']['priority']}")
print(f"  activeTasks: {len(state['activeTasks'])}")
print(f"  blockers   : {len(state['blockers'])}")
print(f"  completed  : {len(state['completed'])}")
