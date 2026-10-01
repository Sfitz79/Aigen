#!/usr/bin/env python3
"""Write Genie session-009q state.

Session 009q closed the last two open E2E sweep items - dynamic route params
with real values and the HTTP method check - and found that the method check had
been silently blind to six real frontend calls because of its own regex.
"""

import json
import pathlib
import datetime

ROOT = pathlib.Path(__file__).resolve().parent.parent
STATE = ROOT / "docs" / "genie-state.json"

state = json.loads(STATE.read_text(encoding="utf-8"))

state["sessionId"] = "session-009q"
state["lastWritten"] = datetime.datetime.now(datetime.timezone.utc).strftime(
    "%Y-%m-%dT%H:%M:%SZ"
)

prev = state["currentFocus"]
state["currentFocus"] = {
    "task": (
        "AIGEN E2E SWEEP: THE LAST TWO OPEN ITEMS ARE CLOSED, AND THE METHOD CHECK WAS BLIND TO "
        "SIX REAL CALLS (2026-09-30). Item (1) from the previous session - dynamic API route "
        "params probed with REAL values instead of the literal ':provider' - was already "
        "implemented in audit-e2e.mjs and re-verified live: reddit/facebook/x each 307 to the "
        "right provider host with the redirect on social.pctechguy.app, an unknown provider 400s "
        "and must not redirect, a callback with no code redirects to ?social=error rather than "
        "looping, /api/agents/marketing_master 200s, an unknown agent 404s, and /api/crm/999999 "
        "405s because crm [id] is PUT/DELETE only. /api/social/auth/[provider]/disconnect is "
        "deliberately NOT probed, because a POST there disconnects a live account - it is "
        "verified statically instead.\n\n"
        "Item (2) - the method check - exposed a defect in my own tooling. scripts/audit-methods.mjs "
        "captured a backtick URL with [^`'\"], which stops at the FIRST QUOTE INSIDE AN "
        "INTERPOLATION. So fetch(`/api/competitor/stats${live ? '?refresh=1' : ''}`) was captured "
        "as '/api/competitor/stats${live', matched no route, and was filed under 'no matching "
        "route (may be built URLs or intentional)'. Six real frontend calls - competitor/stats, "
        "content/fetch, creator-feed, seo/competitors, competitor/fetch, workforce - were therefore "
        "NEVER METHOD-CHECKED. Those panels were, on the evidence available, verified.\n\n"
        "Fixed the capture to read a template to its closing backtick, then resolved the "
        "interpolation by MEANING rather than by position: an expression containing '?' is a query "
        "string and is dropped, anything else is a path segment and becomes :p. The distinction "
        "matters - truncating at the first ${ instead collapses /api/agents/${name} to "
        "'/api/agents/', which produced three phantom DELETE/PUT method mismatches against a route "
        "declaring only GET,POST. I hit that false positive on the first attempt and it was the "
        "clearer signal of the two.\n\n"
        "Also removed a shrug that was hiding a real defect class. Unmatched calls were labelled "
        "'may be built URLs or intentional' and never failed the run - but a frontend calling one "
        "of OUR OWN /api routes that does not exist is a wiring break, full stop. Unmatched calls "
        "are now split: our own routes fail the run, third-party hosts (Ollama, ComfyUI, Graph, "
        "Google, upload-post) stay informational. Measured after: 137 routes, 249 frontend calls, "
        "180 matched, 0 unmatched internal, 69 third-party, 0 method mismatches, exit 0."
    ),
    "previousFocus": prev["task"],
    "project": "aigen",
    "priority": "high",
    "notes": (
        "I PROVED THE GATE CAN FAIL INSTEAD OF ASSUMING IT. A green audit that has never gone red "
        "is worth very little, and this session's whole theme has been checks that could only "
        "confirm what I already believed. I dropped a temporary src/lib/__auditnegative.js "
        "containing one call to a route that does not exist and one DELETE to a GET/POST route: "
        "both were caught, both printed under the right heading, and the run exited 1. Then I "
        "deleted the file and re-ran to confirm it returns to exit 0. A safety net that has never "
        "been exercised is not a safety net.\n\n"
        "MY OWN FALSE POSITIVE, RECORDED: the first fix truncated a URL at the first ${ and "
        "immediately reported 3 method mismatches (DELETE /api/agents, PUT and DELETE /api/crm). "
        "Those are not defects - /api/agents/[name] genuinely handles DELETE. I nearly kept that "
        "version, and it would have shipped a red gate teaching me to ignore the gate.\n\n"
        "check.mjs unchanged: 287/287 scripts parse, tab consistency 42/42, and the ONE failure "
        "('3 email items still ready (unverified)') is the same pre-existing one. I did not "
        "re-litigate that; it was already proven identical at HEAD in 009p.\n\n"
        "ENVIRONMENT NOTE, NOT MY CHANGE: `npm run <script>` fails on this machine for EVERY "
        "script, not just the new one - the npm shim spawns a shell where bare 'node' is not on "
        "PATH, so it reports \"'node' is not recognized\". Confirmed identical on the untouched "
        "audit:tabs. Run these directly with & 'C:\\Program Files\\nodejs\\node.exe'. This matches "
        "the existing note that cmd /c cannot resolve node. Not fixed here because it is a "
        "machine PATH problem, not a code defect, and it has been failing for every script "
        "already."
    ),
    "nextStep": (
        "1) BOSS, ONE SECRET, HIGHEST RISK: set AUTH_PASSWORD in the Vercel production env for "
        "aigen and redeploy. /leads/leads.csv (40 rows of real UK lead_name + phone + "
        "message_snippet) and /api/leads stay publicly readable until then. 2) BOSS, SECOND "
        "SECRET: AI_GATEWAY_API_KEY - without it one Gemini 429 takes out all ~45 AI call sites. "
        "3) BOSS: fresh X access/refresh tokens in .env.local AND the Vercel production env. "
        "4) Remaining sweep work is now genuinely small: safe sub-function tests, and a "
        "/api/version endpoint so 'which code is live' stops relying on manual alias inspection. "
        "5) pc-builder: Neon-backed picker/band fixture, and the 2,699-row merchant price write "
        "which still awaits a go/no-go on ScraperAPI credits."
    ),
}

for t in state["activeTasks"]:
    if t.get("project") == "aigen" and t.get("task", "").startswith("E2E SWEEP: MOSTLY DONE"):
        t["task"] = (
            "E2E SWEEP: DONE. CLOSED 2026-09-30: routing soft-404 fixed and live (42/42 real tabs "
            "200, 8/8 unknown rejected); audit-e2e.mjs no longer crashes on route one and no longer "
            "reports three fake 404s of its own making (44 pages, all OK); genie chat probe sends "
            "the payload the route wants; dynamic route params probed with REAL values (reddit/"
            "facebook/x 307 to the right host on the social lane, unknown provider 400 and must "
            "not redirect, no-code callback redirects cleanly, real agent 200, unknown agent 404, "
            "crm 405). API surface 137 routes / 71 ok / 66 expected / 0 missing / 0 broken / 0 "
            "timeout, unchanged from baseline. The METHOD check is now trustworthy: the old regex "
            "truncated every template-literal URL at the first quote inside its interpolation, so "
            "six real frontend calls were never checked; fixed, and unmatched calls to our own "
            "routes now fail the run (third-party hosts stay informational). Verified failing "
            "against a temporary bad caller, exit 1, then removed. STILL OPEN: safe sub-function "
            "tests, and the static-output problem which needs durable storage (Neon/KV/blob), not "
            "/tmp."
        )
        break

state["completed"] = list(state.get("completed", [])) + [
    (
        "CLOSED the last two open E2E sweep items: dynamic route params probed with real values "
        "(not the literal ':provider'), and the HTTP method check now covered six frontend calls "
        "that its own regex had been silently skipping."
    ),
    (
        "FIXED A BLIND SPOT IN MY OWN METHOD AUDIT. audit-methods.mjs captured backtick URLs with "
        "a pattern that stops at the first quote INSIDE an interpolation, so "
        "fetch(`/api/competitor/stats${live ? '?refresh=1' : ''}`) was read as "
        "'/api/competitor/stats${live' and filed as 'no matching route'. Six real frontend calls "
        "- competitor/stats, content/fetch, creator-feed, seo/competitors, competitor/fetch, "
        "workforce - were never method-checked, and the panels that make them looked verified. "
        "The capture now reads a template to its closing backtick, and the interpolation is "
        "resolved by meaning: an expression containing '?' is a query string and is dropped, "
        "anything else is a path segment and becomes :p."
    ),
    (
        "REMOVED A SHRUG THAT WAS HIDING A REAL DEFECT CLASS. Unmatched calls were labelled 'may "
        "be built URLs or intentional' and could never fail the run. A frontend calling one of "
        "our own /api routes that does not exist is a wiring break, so unmatched calls are now "
        "split: our own routes fail the run, third-party hosts stay informational. Measured: 137 "
        "routes, 249 frontend calls, 180 matched, 0 unmatched internal, 69 third-party, 0 method "
        "mismatches."
    ),
    (
        "PROVED THE NEW GATE CAN ACTUALLY FAIL rather than being green by construction. Injected a "
        "temporary caller hitting a non-existent route and sending DELETE to a GET/POST route: "
        "both caught, both reported under the correct heading, exit 1. File removed, re-run "
        "confirms exit 0. Committed f9f05d8; aigen has no git remote, so this is local only."
    ),
    (
        "RETIRED MY OWN FALSE POSITIVE BEFORE IT SHIPPED. The first fix truncated URLs at the "
        "first ${ and reported three method mismatches (DELETE /api/agents, PUT/DELETE /api/crm). "
        "Those routes are correct - /api/agents/[name] does handle DELETE. Shipping that version "
        "would have put a permanently red gate in the repo, which trains people to ignore it."
    ),
]

STATE.write_text(json.dumps(state, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
print(f"wrote {STATE}")
print(f"  sessionId  : {state['sessionId']}")
print(f"  activeTasks: {len(state['activeTasks'])}")
print(f"  completed  : {len(state['completed'])}")