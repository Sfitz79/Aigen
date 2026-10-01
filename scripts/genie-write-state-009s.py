#!/usr/bin/env python3
"""Write Genie session-009s state.

Session 009s built the actual fix for the durable-storage blocker rather than
another design document, and proved it survives a simulated cold start against
the real database.
"""

import json
import pathlib
import datetime

ROOT = pathlib.Path(__file__).resolve().parent.parent
STATE = ROOT / "docs" / "genie-state.json"
state = json.loads(STATE.read_text(encoding="utf-8"))

state["sessionId"] = "session-009s"
state["lastWritten"] = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

prev = state["currentFocus"]
state["currentFocus"] = {
    "task": (
        "AIGEN DURABLE STORAGE: BUILT AND PROVEN (2026-10-01). The Boss's question was 'how do we "
        "fix this' after the audit proved aigen has no durable store. First established the facts "
        "that decide everything: aigen has 72 production env vars and NOT ONE database credential, "
        "so it was never connected to Neon; the existing Neon is reachable and healthy "
        "(PostgreSQL 18.6, 16 MB, database neondb, user neondb_owner, ep-bold-grass-zamkpj3f) and "
        "belongs to pc-builder.\n\n"
        "BUILT, in order of what was measured rather than what looked impressive:\n"
        "1. @neondatabase/serverless installed (v1.1.0). aigen had no Postgres client at all.\n"
        "2. scripts/migrations/001_durable_storage.sql applied to the real Neon, and verified with "
        "a real INSERT/SELECT/DELETE round trip, not just 'the DDL parsed'. TWO tables, not forty: "
        "app_state (key, value jsonb, updated_at) and app_events (append-only audit trail). This "
        "app's state is a set of JSON documents keyed by name - org, rd-scout, drafts, schedule, "
        "workforce - which is a key/value workload wearing a database costume. A schema for the "
        "quotation/orders/invoice workflow that does not exist yet would be 40 tables with no code "
        "behind them, so it was deliberately NOT written.\n"
        "3. src/lib/store.js - one readState/writeState interface. File locally, Neon on Vercel, "
        "same path and format either way, so local dev and self-hosted need no database and no "
        "configuration. Durable writes FAIL LOUDLY rather than falling back to a file; reads may "
        "fall back, because finding the last known value beats reporting empty.\n"
        "4. src/lib/durable.js - keeps the SYNCHRONOUS readOrg/writeOrg signatures. 34 readOrg and "
        "47 rdScout writeState call sites exist, and converting them all to async is the "
        "highest-risk change available in a working production app. The adapter puts the database "
        "behind a cache: prime() awaited on the way in, flush() awaited on the way out, two lines "
        "per route. flush() is deliberately NOT fire-and-forget, because Vercel can freeze the "
        "lambda the moment the response is returned and kill an in-flight write.\n"
        "5. /api/health/storage - so durability is observable rather than asserted. GET reports "
        "mode and why; POST runs a real round trip and returns 503 rather than claiming a pass when "
        "no database is configured.\n"
        "6. Wired the org and the R&D scout onto it, and committed.\n\n"
        "PROVEN, NOT CLAIMED. scripts/verify-durability.mjs writes to the real Neon, throws the "
        "cache away to simulate a cold start, then reads back through a brand-new adapter whose "
        "local fallback THROWS if used. Output: 'DURABLE - the value survived with no local file "
        "and no cache', exit 0, 0 leftover probe rows. A cache would pass the write and fail that "
        "read, which is the whole distinction. Re-run after the org and rdScout wiring: still "
        "DURABLE."
    ),
    "previousFocus": prev["task"],
    "project": "aigen",
    "priority": "high",
    "notes": (
        "LIVE PROOF THAT THE LOSS IS REAL AND ONGOING, captured today rather than argued: an "
        "rd-scan recorded runCount:1 earlier in the session, and by the next cold start "
        "/api/rd-scout reported runCount:0 again. Nothing had failed - the value was simply gone. "
        "The org chart survives only because of the bundled read-only seed added earlier, which "
        "mitigates the READ side and nothing else.\n\n"
        "I KEPT THE EXISTING SYNCHRONOUS INTERFACES DELIBERATELY, and that is the most important "
        "judgement call in this session. The textbook fix is to make readOrg/writeOrg async. With "
        "34 and 47 call sites in a production app that otherwise works, that is a large, "
        "regression-heavy refactor dressed up as correctness. The cache adapter gets the durability "
        "with two added lines per route.\n\n"
        "MY OWN GUARD WENT RED BECAUSE THE CODE IMPROVED. The rdScout check required the literal "
        "text 'persisted: saved.ok'; the moment the scout correctly started reporting a combined "
        "local+Neon result the check failed. A check that goes red when the code gets better gets "
        "deleted, and then the original bug returns. It now asserts the invariant - awaits a "
        "durable flush AND reports persistence - and I proved it still fails by removing the flush "
        "and restoring. Same lesson as the '1,222.57' mojibake and the swapped apiError() "
        "misattribution: a convincing check is worth less than a measured one.\n\n"
        "TWO OF MY OWN ERRORS, both harmless and both caught: I assigned to PowerShell's $host, a "
        "read-only automatic variable, so the migration first ran against a nonsense hostname - "
        "recorded in this same state file from session 008n, and I still walked into it. And "
        "Neon's serverless driver rejects a multi-statement string, so the migrator splits on "
        "semicolons after stripping line comments; that splitter is adequate for plain DDL and is "
        "documented as needing a real parser if these migrations ever grow function bodies."
    ),
    "nextStep": (
        "1) BOSS, ONE ENV VAR - the only thing blocking activation: set DATABASE_URL on the aigen "
        "Vercel project to the existing Neon connection string, then redeploy. Verified live that "
        "/api/health/storage currently reports durable:false with the reason, and that its POST "
        "round trip returns 503 rather than claiming success, so this can be confirmed in one call "
        "after the redeploy. Note this Neon currently backs pc-builder too - sharing one instance "
        "is acceptable (separate tables) but a dedicated Neon project for aigen is cleaner and the "
        "free tier allows it.\n"
        "2) THEN MIGRATE THE REMAINING STATE HOLDERS onto store.js: bossInbox (16 readInbox call "
        "sites, and this is the mandate-15 draft queue so it is the one that matters most), then "
        "schedule, workforce, outreach, autoPilot, genieSelf, agents, leads. Each is the same "
        "prime/flush shape as the org.\n"
        "3) THEN the 13 modules that still WRITE into public/ or docs/ and fail with EROFS, "
        "enumerated and printed by check.mjs on every run. Durable storage is the precondition for "
        "fixing those properly.\n"
        "4) STILL BOSS CREDENTIALS: AUTH_PASSWORD (leads publicly readable), AI_GATEWAY_API_KEY "
        "(/api/gpt/persona degrading to a template and /api/review reporting all providers failed), "
        "fresh X tokens.\n"
        "5) pc-builder: Neon-backed picker/band fixture, and the 2,699-row merchant price write "
        "awaiting a go/no-go on ScraperAPI credits."
    ),
}

for b in list(state.get("blockers", [])):
    if b.startswith("NO DURABLE WRITABLE STORE ON VERCEL"):
        state["blockers"].remove(b)
        state["blockers"].insert(
            0,
            "AIGEN DURABLE STORAGE IS BUILT, MIGRATED AND PROVEN - ONE ENV VAR ACTIVATES IT. "
            "store.js + durable.js + migrations applied to Neon, org and R&D scout wired, "
            "cold-start round trip verified (exit 0). BLOCKED ONLY ON THE BOSS adding DATABASE_URL "
            "to the aigen Vercel project and redeploying; /api/health/storage currently reports "
            "durable:false with the reason and its POST probe returns 503 rather than faking a "
            "pass. Until that happens state still goes to ephemeral /tmp and is lost on every cold "
            "start - proven live today: an rd-scan recorded runCount:1 and the next cold start put "
            "it back to 0. STILL TO MIGRATE: bossInbox (the mandate-15 draft queue, 16 call sites), "
            "schedule, workforce, outreach, autoPilot, genieSelf, agents, leads, and the 13 modules "
            "that write into public//docs and fail with EROFS.",
        )
        break

state["completed"] = list(state.get("completed", [])) + [
    (
        "ESTABLISHED THE DECIDING FACTS BEFORE BUILDING: aigen has 72 production env vars and no "
        "database credential at all, so it was never connected to Neon - the Boss's Neon is attached "
        "to pc-builder. That instance is healthy and reachable: PostgreSQL 18.6, 16 MB, and I can "
        "read and write it. So the blocker was never 'do we have a database', it was 'aigen was "
        "never pointed at one'."
    ),
    (
        "BUILT DURABLE STORAGE AND APPLIED IT TO REAL NEON - and kept it to TWO tables. app_state "
        "(key, value jsonb, updated_at) and app_events (append-only audit trail). Verified with a "
        "real INSERT/SELECT/DELETE round trip rather than trusting that the DDL parsed. Deliberately "
        "NOT a 40-table schema: this app's state is JSON documents keyed by name, which is a "
        "key/value workload, and a schema for the quotation/orders workflow that does not exist "
        "yet would be 40 empty tables with no code behind them."
    ),
    (
        "PROVED DURABILITY INSTEAD OF ASSERTING IT. scripts/verify-durability.mjs writes to the "
        "real Neon, discards the in-memory cache to simulate a cold start, then reads back through "
        "a brand-new adapter whose local fallback throws if it is used. Result: DURABLE, exit 0, "
        "zero leftover probe rows. Re-run after wiring the org and R&D scout: still durable. A cache "
        "would pass the write and fail that read, which is the entire distinction."
    ),
    (
        "KEPT THE SYNCHRONOUS readOrg/writeOrg SIGNATURES INSTEAD OF THE TEXTBOOK ASYNC REFACTOR. "
        "34 readOrg and 47 rdScout writeState call sites exist, so converting them all to async is "
        "the highest-risk change available in a working production app. makeDurable puts the "
        "database behind a cache instead: prime() awaited on the way in, flush() awaited on the "
        "way out, two lines per route, and no call site changed."
    ),
    (
        "MADE THE DURABLE WRITE HONEST. flush() is deliberately awaited rather than "
        "fire-and-forget, because Vercel can freeze the lambda the moment the response is returned "
        "and silently kill an in-flight database write. And a durable write that fails now THROWS "
        "rather than quietly falling back to a file - a write that goes to a file which is about to "
        "be deleted is precisely the bug class that made three features look broken with no clue "
        "why. Reads may fall back, because the last known value beats reporting empty."
    ),
    (
        "ADDED /api/health/storage SO THE CLAIM IS CHECKABLE. GET reports the storage mode and, when "
        "it is not durable, exactly why. POST performs a real write/read round trip and returns 503 "
        "instead of claiming a pass when no database is configured. Live right now it correctly "
        "reports durable:false with 'serverless but DATABASE_URL is not set - state is going to "
        "ephemeral /tmp and WILL be lost on a cold start'."
    ),
    (
        "FIXED MY OWN GUARD THAT WENT RED BECAUSE THE CODE IMPROVED. The rdScout check required the "
        "literal string 'persisted: saved.ok' and failed the moment the scout correctly began "
        "reporting a combined local+Neon result. A check that fails when the code gets better gets "
        "deleted, and then the original bug comes back. It now asserts the invariant - awaits a "
        "durable flush AND reports persistence - and was proven to still fail by removing the flush "
        "and restoring the file."
    ),
    (
        "Deployed aigen-7yya9ghsx with the storage layer, health endpoint and the org and R&D "
        "scout migrations. Verified live: /api/health/storage reports durable:false with the "
        "reason and its POST probe returns 503 rather than faking success; /development still "
        "renders 10 departments and 16 members; /api/owner-portal still loads. check.mjs is back to "
        "its single pre-existing unrelated failure. Committed a9bad72."
    ),
]

STATE.write_text(json.dumps(state, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
print(f"wrote {STATE}")
print(f"  sessionId : {state['sessionId']}")
print(f"  blockers  : {len(state['blockers'])}")
print(f"  completed : {len(state['completed'])}")