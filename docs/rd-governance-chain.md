# R&D findings governance chain

**Standing mandate from the Boss, 2026-10-05.** Durable because it was decided in
conversation and must not depend on session memory.

## The chain

Every finding produced by an R&D scan follows this path, in order, and no stage may
be skipped:

```
R&D scan
   -> Senior Manager, Research & Development   (owns the finding)
   -> job assigned to a worker                 (worker creates it)
   -> worker reports to the Head
   -> Head runs QUALITY CHECK
   -> only then does it pass to the Manager
   -> Manager AUTO-IMPLEMENTS if it passes quality AND integrity checks
   -> Manager NOTIFIES THE CEO of both the finding and the implementation
```

## Roles, and the gap this exposed

`org.json` has 10 `senior` department heads and 4 `manager` members, but **neither
Research & Intelligence (`dept-3434b0e7`) nor Development & Products (`dept-26d9b98f`)
has a manager at all.** Every manager sits in Marketing or Finance.

So the chain the Boss described could not actually run: there was no Senior Manager
of R&D to own a finding, and no Manager to auto-implement it after the Head's quality
check. Two roles were added on 2026-10-05:

| Level | Name | Department | Purpose |
|---|---|---|---|
| senior | Head of Research | `dept-3434b0e7` | Runs the quality check on worker output |
| senior | Head of Development | `dept-26d9b98f` | Runs the quality check on worker output |
| manager | **Senior Manager, Research & Development** | `dept-3434b0e7` | **Owns every R&D finding; auto-implements after quality + integrity pass** |
| manager | **Development & Products Manager** | `dept-26d9b98f` | Same gate for development-track findings |

The Head of Research / Head of Development posts already existed and are the quality
gate; the two manager posts are the missing link.

## Rules that follow from it

1. **No auto-implement before the Head's quality check.** A finding reaching
   `implemented` without a recorded quality pass is a defect in the pipeline, not a
   shortcut. This is also what the existing R&D gate already enforces for effort `L`:
   a finding too large for a single verified patch is split or held as a roadmap item,
   never auto-applied.
2. **Integrity is a separate check from quality.** Quality asks "is it correct and
   does it work"; integrity asks "does it touch auth, secrets, payments, DNS or
   production without review". Passing one is not passing the other. See `AGENTS.md`
   rules 1-3 and 6 - destructive writes and gate changes are dry-run gated, and a
   failing quality gate fails closed.
3. **The CEO is notified of findings AND implementations.** Not one or the other. A
   finding that never got implemented is a reported failure; an implementation the CEO
   never heard about is a governance failure.
4. **Effort `L` is a roadmap item, not a patch.** Already enforced in `src/lib/rdScout.js`.

## Where this is enforced in code

- Finding lifecycle and the `implemented / approved / revise / suggested / rejected`
  statuses: `src/lib/rdScout.js`
- Job assignment and org levels: `src/lib/workforce.js`
- R&D -> workforce handoff: `src/lib/autoPilot.js`
- Org definitions (including the two new manager posts): `.local/org.json`
