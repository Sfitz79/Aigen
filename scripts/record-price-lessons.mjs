import { ingestFailure, allLessons } from '../src/lib/preflight.js';

const before = allLessons().length;

// A "refresh" that makes prices WORSE is a new failure mode and belongs in the ledger
// alongside every other one.
ingestFailure({
  op: 'catalogue-claim',
  lessonId: 'L9-refresh-can-be-worse-than-stale',
  summary: 'A price refresh is not automatically an improvement. Verify the SOURCE is one we can actually buy from before accepting its number.',
  check: 'Sample the corrections and confirm the source retailer is a UK mainstream seller. Reject marketplace feeds whose price exceeds the current catalogue by a large margin.',
  evidence: 'MEASURED 2026-10-13: pc-builder catalogue was 15 days stale (the two refresh tasks had been disabled since 2026-09-28/10-01 because master-update.js was retired with the move to Laravel). The real updater is components:refresh-prices. Dry run on production Neon: 20 of 25 sampled rows drifted (12 raised, 8 lowered), so staleness is real. BUT the corrections are not safe to apply - Intel Core i7-13700K would go GBP 349.99 -> 485.00 (+39%) and Core i5-13600K GBP 259.99 -> 419.99 (+62%), both sourced from amazonuk, and the same figures appear with and without the merchant stock check, so they are genuine Amazon UK prices rather than unconfirmed listings. newegguk also appears. Importing those would overcharge customers badly. A 15-day-stale catalogue quoting BELOW Amazon is far less harmful than a "fresh" one quoting 39-62% above it. The refresh needs a trusted-UK-retailer source allowlist (Scan, Overclockers UK, etc.) before it is safe to run.',
});

ingestFailure({
  op: 'external-assertion',
  lessonId: 'L10-measure-with-the-path-that-writes',
  summary: 'Never judge a write-path using a read-path or test-mode variant of the same command. The numbers must come from the path a real write takes.',
  check: 'Dry-run with the SAME flags a production write would use, not a faster convenience mode.',
  evidence: 'The first dry run used --skip-merchant-check, which the command itself labels "NOT SAFE FOR PRODUCTION" and which uses a different offer-selection method (cheapestOfferFor rather than cheapestConfirmedOfferFor). Judging the refresh from that run would have been judging a different code path. Re-ran without the flag and both paths produced the same inflated prices, which is why the conclusion held - but it did not hold by assumption.',
});

const after = allLessons();
console.log('lessons:', before, '->', after.length);
for (const l of after.slice(-2)) console.log('  +', l.id, '|', l.rule.slice(0, 80));