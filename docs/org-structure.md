# Org structure — the Boss's 2026-10-05 chart

**This supersedes the earlier `rd-governance-chain.md`, which had the chain
backwards. Recorded durably because it was decided in conversation.**

## The chart

```
CEO  — the Genie.
  Runs EVERY aspect of the business acting on the Owner's behalf. Owns all
  operational execution and decisions. Sets and achieves its OWN targets and the
  workforce's. Ensures every department exists, is working and is achieving its
  goals and mandates. Responsible for compliance with company policy and its own
  mandates. May CREATE NEW DEPARTMENTS and run research to establish whether any
  required function is missing.
  |
  +-- DESIGNATED: MARKETING MASTER  — guardian of the public face of the business.
  |     Reports to the CEO. Non-delegable sign-off on brand integrity for anything
  |     carrying the PCTechGuy name. Zero hallucinated claims; every factual claim
  |     traces to the Brand Brain or it does not ship. Protects the 100% 5-star
  |     reputation and stops unreleased product material leaking. Definition:
  |     .agents/marketing_master.md
  |
  +-- SENIOR MANAGER  (one per department)
  |     An OPERATIONS MANAGER EXPERT and an expert in their particular field.
  |     - sets goals and targets according to CEO direction
  |     - may access the WEB to gather/increase skill and knowledge
  |     - may create more workers WITHOUT seeking permission
  |     - may AUTO-IMPLEMENT finished worker work, provided it passed quality
  |       and is inline with company policy
  |     - reports to the CEO, and answers knowledge requests from their Head
  |
  +-- HEAD  (one per department)
  |     An expert in CODING / PLANNING / EXECUTING / DESIGNING in their designated
  |     field.
  |     - assigns worker workload
  |     - owns QUALITY and INTEGRITY checks
  |     - may REQUEST KNOWLEDGE from their Senior Manager
  |     - reports to the Senior Manager when tasks pass quality
  |
  +-- WORKER
        - does the tasks
        - PRELOADED with the skills needed to carry out the job asked, as agent
          files from .agents/ (see scripts/preload-org-skills.mjs)
```

Quality and integrity are **separate** gates: quality asks "is it correct and does it
work", integrity asks "does it touch auth, secrets, payments, DNS or production
without review". Passing one is not passing the other.

## Why this needed a data migration

`src/lib/orgHierarchy.js` already defined exactly this model:

```js
senior: 'senior',  // SENIOR MANAGER - one per department. Reports to the Genie.
head:   'head',    // HEAD - reports to the Senior Manager.
worker: 'worker',  // WORKER - reports to their Head.
```

**The data did not match it.** Measured before the change:

| Problem | Detail |
|---|---|
| No Senior Managers | all 10 departments lacked one |
| Heads parked in the Senior slot | "Head of Research", "Brand & Campaigns Director" etc. were stored `level: 'senior'` |
| Workers mislabelled as managers | Social Content Manager, Advert Production Manager, Capital Sourcing Analyst, Client Finance Analyst were `level: 'manager'` |
| Six departments had no workers | SEO, Research, Development, Training, Knowledge, SSO, Rapid QA |
| The verifier had papered over it | `verify-workforce-seed.mjs` asserted a department's recorded head *is* its Senior Manager, collapsing the two roles so the missing tier went unnoticed |

An earlier change in this session made this worse by adding a Senior Manager *below*
the head. Corrected.

## After migration

`senior=10 head=10 worker=13`, verified by `scripts/verify-org-chain.mjs` — **88
passed, 0 failed**, including the reporting *lines*, not just the counts.

Existing people were promoted rather than duplicated, so institutional knowledge
survived: "Brand & Campaigns Director" became Marketing's Senior Manager, "Head of
Research" became Research's, and so on for all ten.

`dept.headId` deliberately still points at the **Senior Manager**, because
`verify-workforce-seed.mjs` and `opsLoop.js` both read it that way. Changing it would
have broken existing behaviour for no gain.

## A bug the proof caught in my own work

The first run left five departments' newly-created workers with `reportsTo: null` —
orphans reporting to nobody. The restructure loop assigned reporting lines *before*
creating the first worker, so the last-created member in each department was skipped.
`verify-org-chain.mjs` failed with 83 passed / 5 failed, which is precisely why the
proof asserts reporting lines instead of only counting tiers. Fixed by setting
`reportsTo` at construction.

## Rules

1. **No auto-implement before the Head's quality check.** A worker task reaching
   `implemented` without a recorded quality pass is a pipeline defect.
2. **Integrity is separate from quality**, and both must pass before a Senior Manager
   auto-implements.
3. **Senior Managers report to the CEO on findings AND implementations.** A finding
   never implemented is a reported failure; an implementation the CEO never heard
   about is a governance failure.
4. **Senior Managers may create workers without permission** — this is granted, not
   requested, per the Boss.
5. **Effort `L` is a roadmap item, never an auto-applied patch** (already enforced in
   `src/lib/rdScout.js`).

## Files

- `.local/org.json` — org data, now with all three tiers per department
- `scripts/org-restructure-senior-manager.mjs` — idempotent migration, backs up first
- `scripts/verify-org-chain.mjs` — the 88-assertion proof
- `src/lib/orgHierarchy.js` — `LEVELS`, the authority for these names
- `src/lib/workforce.js`, `src/lib/opsLoop.js` — consumers of `level` and `reportsTo`
