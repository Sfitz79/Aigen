#!/usr/bin/env python3
"""Write Genie session-009r state.

Session 009r answered "the R&D scout button does nothing", then the Boss asked
for a full live server-side production audit for the same class of hidden issue,
then asked why /development showed no workers or agents. All three turned out to
be the same root cause: runtime state addressed through a path that does not
exist, or is wiped, in production.
"""

import json
import pathlib
import datetime

ROOT = pathlib.Path(__file__).resolve().parent.parent
STATE = ROOT / "docs" / "genie-state.json"

state = json.loads(STATE.read_text(encoding="utf-8"))

state["sessionId"] = "session-009r"
state["lastWritten"] = datetime.datetime.now(datetime.timezone.utc).strftime(
    "%Y-%m-%dT%H:%M:%SZ"
)

prev = state["currentFocus"]
state["currentFocus"] = {
    "task": (
        "AIGEN: ONE ROOT CAUSE, THREE SYMPTOMS, PLUS A FULL LIVE PRODUCTION AUDIT (2026-10-01). "
        "Started from 'R&D scout does nothing when I run it from the owner portal', escalated to a "
        "full live server-side audit, and ended at 'why does /development show no workers or agents'. "
        "All three were the same defect wearing different clothes: runtime state addressed through a "
        "path that either does not exist or gets wiped in production.\n\n"
        "1) R&D SCOUT. rdScout.js wrote its state to process.cwd() + '.local', which on Vercel is "
        "inside the read-only bundle and, because .local is in .vercelignore, DOES NOT EXIST AT ALL. "
        "writeState() swallowed the EROFS in a bare `catch {}`, and ownerPortal.js read the state "
        "back through a THIRD hardcoded path while ownerPortal itself wrote through dataDir(). "
        "Locally all three resolve to one directory, which is exactly why dev looked perfect and "
        "production was empty. Measured: a real rd-scan returned ok:true in 2s with generated:0, "
        "runCount:0, updatedAt:null - reporting success while storing nothing. Fixed, and "
        "runRdScout now returns persisted/searched/modelFindings/parseFailed and reports status "
        "'error' when a research or a save failed. Verified live: persisted=true, runCount=1.\n\n"
        "2) THE SAME CLASS, 50 SITES IN 22 MODULES, all routed through dataDir()/dataFile(). "
        "Production evidence that this was not theoretical: rdScout, workforce, autopilot, "
        "selfImprove and outreach all read as EMPTY on the deployed app while genie and insights "
        "(which read from docs/ and public/, i.e. bundled and legitimately read-only) were fine.\n\n"
        "3) /development WAS EMPTY. 0 departments, 0 members, 0 tasks, while the standup on the same "
        "page showed the workforce jobs running. orgHierarchy.js stores the org in dataDir() = /tmp "
        "on Vercel, and /tmp is wiped on a cold start, so a cold instance read nothing, fell back to "
        "defaultOrg() - which is EMPTY by design - and wrote the empty org back. The real org "
        "(16 members, 10 departments) lived only in .local/org.json, which .vercelignore excludes. "
        "'Seed default' worked until the next cold start erased it. The org is now bundled as a "
        "read-only seed (src/lib/org-seed.json) and readOrg() prefers runtime state, then the seed, "
        "then the empty default. Verified live: 10 departments, 16 members, 10 senior / 4 manager / "
        "2 worker.\n\n"
        "THE FULL LIVE AUDIT found four more real defects, all fixed and verified on production: "
        "/api/knowledge/models 500 EROFS on public/content/model-intel.json after 28s (now 200 in "
        "6s); /api/mail/scan and /api/mail/send returning bare 500/404 with a ZERO-BYTE body; "
        "/api/suppliers/products at 4.19 MB = 93% of Vercel's 4.5 MB function response cap; and "
        "/api/knowledge/raw at 2.31 MB. Final sweep: 137 routes, 118 safe GET probes, 0 wiring "
        "breaks, 0 server errors, 0 oversize, 1 legitimately-empty endpoint."
    ),
    "previousFocus": prev["task"],
    "project": "aigen",
    "priority": "high",
    "notes": (
        "I CAUSED ONE OF THE DEFECTS I THEN AUDITED FOR, and the only reason it was caught is that "
        "the symptom was unexplained. My path codemod inserted "
        "`import { CONFIG, dataFile } from './config'` after the first line matching an import "
        "pattern - and in mail.js the only such line was INSIDE the /** banner comment. So CONFIG "
        "and dataFile were never imported, every use was a ReferenceError, and the file still "
        "parsed and the module still loaded. That is invisible except as a bare 500, and I very "
        "nearly wrote it off as an argument-order problem I had already 'fixed'.\n\n"
        "I MISATTRIBUTED THE EMPTY BODY TWICE before getting it right. First to the swapped "
        "apiError() arguments - which WERE a genuine defect at 6 call sites and are fixed, but did "
        "not cause the empty body. Then I reported /api/mail/send as still returning an empty body "
        "when PowerShell's ErrorDetails simply was not surfacing a 404 body; re-measured with Node "
        "it returns a correct 45-byte JSON body. Two of my own measurements were the problem.\n\n"
        "RETRACTED, NOT REPORTED: two phantom 'wiring breaks' from my own audit (a 404 saying 'job "
        "not found' is the route working; probing a dynamic segment with a literal ':p' guarantees "
        "a 404), and a mojibake defect that was my PowerShell console again - byte-level checking "
        "showed 0 U+FFFD and 22 correct U+00A3 pound signs in the marketing drafts.\n\n"
        "SIDE EFFECTS I CAUSED AND DISCLOSED: the first POST audit run probed routes that ignore "
        "their payload and act anyway. /api/mail/scan ran a real inbox scan (80 messages read, 7 "
        "email leads filed into the CRM, 7 outreach items staged), /api/alerts created real alert "
        "records, and /api/citations, /api/gpt/persona and /api/knowledge/models spent calls. "
        "Nothing was sent to a customer (mail/scan replied:0 and stages for review rather than "
        "sending), but they were real state changes. The deny-list now covers payload-ignoring "
        "handlers specifically, with the measured reason recorded in the file.\n\n"
        "A GUARD THAT CANNOT FAIL IS WORTH NOTHING, so every new guard was proven against a "
        "temporary violating file and re-checked after removal. The public/-write guard needed two "
        "attempts: my first regex would have MISSED the real bug, because the actual defect wrote "
        "through an assigned constant rather than inline, and the broad version fires on 20 innocent "
        "modules that merely READ from public/. The 13 genuine ones are now an enumerated baseline "
        "that is printed every run - new violations fail, known debt stays visible, and the gate is "
        "not permanently red."
    ),
    "nextStep": (
        "1) BOSS, ONE SECRET, HIGHEST RISK: set AUTH_PASSWORD in the Vercel production env for "
        "aigen and redeploy. /leads/leads.csv and /api/leads are publicly readable with real UK "
        "lead_name + phone + message_snippet. 2) BOSS, SECOND SECRET: AI_GATEWAY_API_KEY - the live "
        "audit caught /api/gpt/persona degrading to deterministic-template and /api/review reporting "
        "'All LLM providers failed -> gemini skipped (quota cooldown)', so the no-fallback problem "
        "is now visible in normal traffic, not just in theory. 3) BOSS: fresh X access/refresh "
        "tokens. 4) THE STRUCTURAL ONE, now proven three times over: this app has no durable "
        "writable store on Vercel. It needs Neon (already provisioned for pc-builder) or KV. It is "
        "why the R&D scout, the org chart and the marketing draft queue all silently lose state, and "
        "why 13 modules still write into public/ and fail with EROFS. Bundled read-only seeds "
        "mitigate the read side; nothing fixes the write side. 5) pc-builder: Neon-backed picker/band "
        "fixture, and the 2,699-row merchant price write awaiting a go/no-go on ScraperAPI credits."
    ),
}

for t in state["activeTasks"]:
    if t.get("project") == "aigen" and t.get("task", "").startswith("E2E SWEEP: DONE"):
        t["task"] = (
            "E2E SWEEP + FULL LIVE PRODUCTION AUDIT: DONE 2026-10-01. R&D scout fixed and verified "
            "live (persisted=true, runCount=1). The read-only-path class was 50 sites across 22 "
            "modules, all now on dataDir()/dataFile(), with 4 regression guards. Live audit: 137 "
            "routes, 118 safe GET probes, 0 wiring breaks, 0 server errors, 0 oversize responses. "
            "Fixed live: knowledge/models EROFS 500, mail/scan+mail/send bare 500 with no body, "
            "suppliers/products at 93% of the Vercel response cap, knowledge/raw at 2.31 MB, and "
            "/development rendering an empty org. STILL OPEN: the marketing draft queue is empty in "
            "production (6 drafts exist locally, 2 still awaiting the Boss's image, newest "
            "2026-09-27) because drafts have no durable store - mandate 15 cannot function on the "
            "deployed app. Safe sub-function tests remain open."
        )
        break

state["blockers"] = [
    b for b in state.get("blockers", [])
    if "AUTH_PASSWORD" not in b and "AI_GATEWAY_API_KEY" not in b
] + [
    (
        "NO DURABLE WRITABLE STORE ON VERCEL - now proven THREE times over, and it is the single "
        "biggest cause of dead features. dataDir() resolves to /tmp/aigen-local, which is "
        "per-instance and wiped on a cold start, and .local is in .vercelignore so it never ships. "
        "Measured consequences, all in production today: the R&D scout stored nothing while "
        "reporting success; /development rendered 0 departments and 0 members while the workforce "
        "jobs ran; the marketing draft queue is empty although 6 drafts exist locally with 2 still "
        "awaiting the Boss's image, so mandate 15 (draft-first, Boss-approves) cannot function on "
        "the deployed app. 13 further modules still WRITE into public/ or docs/ and fail with EROFS, "
        "usually swallowed by a bare catch - enumerated and printed by check.mjs on every run. "
        "Bundled read-only seeds fix the READ side (that is how the org chart was recovered). "
        "Nothing fixes the WRITE side. Neon is already provisioned for pc-builder and is the "
        "obvious answer; KV/blob would also serve the media problem."
    ),
    (
        "AUTH_PASSWORD - a credential, so the Boss only. Without it /leads/leads.csv and /api/leads "
        "stay publicly readable with real UK lead_name + phone + message_snippet."
    ),
    (
        "AI_GATEWAY_API_KEY - a credential, so the Boss only. Without it there is no LLM fallback, and "
        "the live audit now shows this in ordinary traffic: /api/gpt/persona degraded to "
        "deterministic-template and /api/review reported 'All LLM providers failed -> gemini skipped "
        "(quota cooldown)'. /api/health/llm reports healthy:false."
    ),
    (
        "PCPP IS STILL SERVING A 1,208 BYTE 'Unavailable' PAGE so the pc-builder image import is "
        "stalled. The 135 'no image url in page' failures in the report must NOT be read as a data gap."
    ),
    (
        "No trustworthy merchant feed is selected, so production price evidence is 0 / 2708 and a "
        "defensible GBP floor cannot be produced. Awin Product Data Feed is the starting point. PCPP "
        "matching our prices is NOT merchant evidence."
    ),
]

state["completed"] = list(state.get("completed", [])) + [
    (
        "FIXED THE R&D SCOUT, THE DEFECT THE Boss REPORTED AS 'nothing happens'. State was written to "
        "process.cwd()/.local, which does not exist on Vercel at all (.local is in .vercelignore); "
        "the EROFS was swallowed by a bare `catch {}`; and the panel read the state back through a "
        "third path. All three resolve to one directory locally, which is why dev was perfect and "
        "production was empty. Verified live: persisted=true, runCount=1, and the run now reports "
        "status:'error' instead of success when a research or save fails."
    ),
    (
        "FIXED /development RENDERING AN EMPTY ORG IN PRODUCTION - the second symptom of the same "
        "root cause, and the answer to 'where are all the workers/agents'. They were never missing: "
        "16 members and 10 departments existed only in .local/org.json, which is vercelignored, "
        "while dataDir() on Vercel is an ephemeral /tmp that a cold start wipes, after which "
        "defaultOrg() (empty by design) was written back. The org is now a bundled read-only seed "
        "with runtime state preferred over it. Verified live: 10 departments, 16 members, 10 senior "
        "/ 4 manager / 2 worker."
    ),
    (
        "FOUND AND FIXED A LIVE 500 THAT WAS THE READ-ONLY CLASS AGAIN: POST /api/knowledge/models "
        "returned `EROFS: read-only file system, open "
        "'/var/task/public/content/model-intel.json'` after 28 seconds, because modelIntel.js wrote "
        "a runtime-updated file straight into the served bundle. Routed through runtimeStore, which "
        "keeps local behaviour byte-identical. Verified 500 in 28s -> 200 in 6s."
    ),
    (
        "FOUND THAT I HAD BROKEN mail.js MYSELF, AND ONLY CAUGHT IT BECAUSE THE SYMPTOM WAS "
        "UNEXPLAINED. My path codemod inserted an import line INSIDE mail.js's banner block comment, "
        "so CONFIG and dataFile were never imported and every use was a ReferenceError. The file "
        "still parsed and the module still loaded - visible only as a bare HTTP 500 with a zero-byte "
        "body. Fixed, and check.mjs now fails on any import trapped in a block comment."
    ),
    (
        "FIXED 6 apiError() CALL SITES WITH SWAPPED ARGUMENTS in api/mail/scan and api/mail/send. "
        "The signature is apiError(error, status), so the status became the message and the real "
        "message became an invalid HTTP status. I initially attributed the zero-byte body to this, "
        "which was wrong, and said so rather than letting the claim stand."
    ),
    (
        "BOUND TWO ROUTES THAT WERE CLOSE TO A HARD VERCEL LIMIT. /api/suppliers/products returned "
        "4,194,015 bytes - 93% of the 4.5 MB function response cap, growing every refresh - and "
        "/api/knowledge/raw returned 2,308,586 bytes to a browser panel. Both now bounded with "
        "filter/offset/limit AND an explicit truncated/total in the payload, because a silently "
        "truncated price list would produce quietly wrong supplier comparisons. Verified 4.19 MB -> "
        "899 KB and 2.31 MB -> 298 KB."
    ),
    (
        "RETRACTED THREE THINGS MY OWN TOOLING REPORTED AS DEFECTS. A 404 whose body says 'job not "
        "found' is the route working correctly; probing a dynamic route with a literal ':p' "
        "guarantees a 404 and invents the defect; and the garbled pound sign in the marketing drafts "
        "was my PowerShell console - byte-level checking showed 0 U+FFFD and 22 correct U+00A3. "
        "Also retracted a live claim that /api/mail/send still returned an empty body: PowerShell was "
        "not surfacing the 404 body, and Node showed a correct 45-byte JSON response."
    ),
    (
        "DISCLOSED THE SIDE EFFECTS MY OWN POST AUDIT CAUSED before they became a surprise: "
        "/api/mail/scan ran a real inbox scan (80 messages, 7 leads filed, 7 staged), /api/alerts "
        "created real records, and three routes spent external calls. Nothing reached a customer, "
        "but the deny-list now excludes payload-ignoring handlers by name with the measured reason "
        "recorded, and the tool prints what it skipped."
    ),
    (
        "BUILT TWO LIVE AUDIT TOOLS. audit-live-panels.mjs hunts 200-with-zeros rather than 5xx, "
        "because a crash is loud and gets fixed while an empty 200 looks like a working feature - "
        "which is exactly how the R&D scout, the org chart and the mail routes stayed broken. "
        "audit-live-post.mjs exercises POST handlers with a payload that must be rejected, so a 5xx "
        "means the handler threw. Both are concurrency-capped after the first sequential version "
        "never finished, and both skip side-effecting routes explicitly."
    ),
    (
        "ADDED FOUR REGRESSION GUARDS, each proven to fail against a temporary violating file and "
        "pass once removed: no process.cwd()/.local state access, no WRITES into public/ or docs/ "
        "(with the 13-module known debt enumerated and printed every run rather than left as a "
        "permanently red gate), correct apiError() argument order, and no import trapped in a block "
        "comment. The public/-write guard took two attempts: my first regex would have MISSED the "
        "real bug because it wrote through an assigned constant, and the broad version fired on 20 "
        "innocent modules that only read from public/."
    ),
    (
        "Deployed aigen-p3i61ry29, aigen-14w1ei517, aigen-d4hhjdunf and aigen-ibup3xf4j, all READY "
        "in production, verifying each fix against the live site rather than locally. Final sweep on "
        "aigen-ibup3xf4j: 137 routes, 118 safe GET probes, 0 wiring breaks, 0 server errors, 0 "
        "oversize, 1 legitimately-empty endpoint. check.mjs 287/287 scripts parse, 0 method "
        "mismatches, 1 pre-existing unrelated failure (3 email items still ready)."
    ),
]

STATE.write_text(json.dumps(state, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
print(f"wrote {STATE}")
print(f"  sessionId  : {state['sessionId']}")
print(f"  blockers   : {len(state['blockers'])}")
print(f"  completed  : {len(state['completed'])}")