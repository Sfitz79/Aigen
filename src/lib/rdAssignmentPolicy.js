export function rdFindingId(task) {
  return /^\[R&D ([^\]]+)\]/.exec(String(task?.title || ''))?.[1];
}

export function rdAssignmentIntent(task) {
  if (task?.rdIntent) return task.rdIntent;
  if (task?.taskType === 'rd_feasibility') return 'feasibility';
  if (task?.taskType === 'rd_review') return 'review';
  if (/\bbefore (?:changing|writing|patching) code\b|\bfeasibility[- ]only\b|\bvalidate (?:the )?(?:correct )?repository\b/i.test(String(task?.notes || ''))) {
    return 'feasibility';
  }
  return 'implementation';
}

export function rdPatchAssignmentBlock(tasks, findingId) {
  const matching = tasks.filter(task => rdFindingId(task) === String(findingId));
  const open = matching.filter(task =>
    !['done', 'completed', 'cancelled', 'canceled', 'rejected', 'superseded', 'dropped'].includes(task.status));
  if (!open.length && matching.some(task => rdAssignmentIntent(task) === 'feasibility')) {
    return 'Create a separate implementation assignment after the feasibility decision before engineering can patch this finding.';
  }
  if (open.length > 1) return 'Resolve the conflicting open Workforce assignments before engineering.';
  if (open.some(task => rdAssignmentIntent(task) !== 'implementation' || task.rdStage === 'release_pending')) {
    return 'The Workforce assignment requires review, feasibility, or release evidence before engineering can patch this finding.';
  }
  return '';
}
