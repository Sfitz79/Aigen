# Workforce delegation and staffing

## CEO review

The scheduled CEO sales and operations review checks the live organisation, the task ledger and saved agent briefs. It reports outstanding and blocked work, invalid owners and worker coverage for every department. The review can open a staffing request in the ledger for the department head to present to the CEO. Repeated reviews update an existing open request instead of creating another.

A department should first check for blocked work, an ineligible owner, missing runnable instructions or a missing execution path. Five actionable queued items per worker is the initial review threshold. This is a signal to review capacity, rather than a measure of available work hours or an automatic hiring target. Requests should state whether work can be reassigned, whether execution needs wiring, or whether a specialist is needed. The CEO can create and hire a worker using the existing agent and org tools.

The CEO review runs before other due jobs. It gives missing or inactive assignments to the department head, or to the CEO when the head or department is absent. It imports unresolved saved checkpoints as CEO-owned verification tasks, mirrors staffing requests into the CEO's decision list, and records a recurring review for every department and scheduled function. Operational items carry a review time and a 24-hour follow-up window. Duplicate detection uses stable source references, so another review updates the existing work.

When a function is blocked, late, or approval-gated, its review names the current reason, an owner, a resolution action and the evidence required to clear it. The scheduled review observes manual gates and normal execution windows. It does not mark a draft, a refused patch, or an unread provider report as delivery.

The CEO has operating targets for ownership and review coverage. Department goals can be assigned to active heads with the existing goal tool, and overdue or unscoped goals receive follow-ups. Source-backed sales targets and their reported progress remain separate. A missing measurement stays unknown.

## R&D pilot

- Link each open finding to one Workforce task using its finding ID. Keep existing ownership and report duplicate open tasks as conflicts. Unowned findings are sent to the matching product engineer or to triage for review. PCPitstop donation proposals go to triage with the existing GoFundMe channel as the rule.
- Department heads are represented by their organisation records. The scheduled rules act on those records. Having a title or agent brief by itself does not enable an independent agent run.
- The scheduled App Engineer selects an assigned, CEO-approved finding, rotates across product owners, and uses the existing checked patch runner. Scope-only, feasibility, review, duplicate-assignment and release-pending work cannot reach the patch runner. A failed patch stays open and its refusal cooldown applies. A verified patch leaves the task in progress until release evidence is recorded.
- The CEO review advances one finding per triage role when new scope or failure evidence is available. It records the proposed scope, latest failure and next decision without promoting the finding's approval or implementation status.
- Revision, evidence and business tasks require their appropriate review or execution path. Do not send them through the social draft runner or close them based on a generated answer.

## Extending execution

Every department participates in the workload and staffing review. To enable execution in another lane, connect its worker role to a job that accepts a task ID, enforces existing approvals, and returns a result the task ledger can verify. Continue to use existing specialised jobs where they already own the work.

The generic workforce executor only accepts explicitly typed social draft tasks and uses draft QA. For a manual closure, record both the result and the evidence kind and reference. A scope decision or release receipt is a separate evidence kind. Keep the actual verification record accessible to the reviewer.
