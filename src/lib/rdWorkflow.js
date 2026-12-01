// Shared by Owner Portal, CEO queue and engineering dispatch.
export function findingWorkflow(f = {}, now = Date.now()) {
  const status = String(f.status || 'suggested');
  if (status === 'implemented') return { lane: 'done', label: 'Implemented', readyToImplement: false, needsCeoReview: false, blocker: '' };
  if (status === 'rejected') return { lane: 'rejected', label: 'Rejected by CEO', readyToImplement: false, needsCeoReview: false, blocker: f.ceoGuidance || 'Rejected findings are not eligible for implementation.' };
  if (status === 'revise') return { lane: 'needs-revision', label: 'CEO revision requested', readyToImplement: false, needsCeoReview: true, blocker: f.ceoGuidance || 'Revise and resubmit through the CEO workflow.' };
  if (status !== 'approved' || !(f.ceoSignedOffAt || String(f.ceoGuidance || '').trim())) return { lane: 'needs-decision', label: 'Awaiting CEO approval', readyToImplement: false, needsCeoReview: true, blocker: 'CEO approval is required before engineering.' };
  if (!/^(S|M)$/i.test(String(f.effort || 'M'))) return { lane: 'needs-planning', label: 'Needs an implementation plan', readyToImplement: false, needsCeoReview: true, blocker: `Effort ${f.effort}: split into small or medium verified changes before implementation.` };
  const refused = Number(f.engineerRefusedAtMs || 0);
  if (refused && now - refused < 86400000) return { lane: 'engineering-blocked', label: 'Engineering retry blocked', readyToImplement: false, needsCeoReview: false, blocker: f.engineer?.reason || f.engineer?.note || 'A previous attempt failed; the 24-hour engineering cooldown is active.' };
  return { lane: 'ready-to-build', label: 'CEO-approved: ready to implement', readyToImplement: true, needsCeoReview: false, blocker: '' };
}
