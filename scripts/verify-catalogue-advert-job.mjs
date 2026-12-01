import assert from 'node:assert/strict';
import {advertPreparedToday} from '../src/lib/catalogueCampaignJob.js';
const now=Date.parse('2026-11-04T19:00:00Z');
assert(advertPreparedToday([{id:'a',kind:'product-advert',createdAt:'2026-11-04T01:00:00Z'}],now));
assert.equal(advertPreparedToday([{kind:'product-advert',createdAt:'2026-11-03T23:59:00Z'}],now),undefined);
assert.equal(advertPreparedToday([{kind:'marketing',createdAt:'2026-11-04T01:00:00Z'}],now),undefined);
console.log('PASS: daily product adverts are deduplicated by London calendar day');

const {JOB_DEFS_FOR_TESTS}=await import('../src/lib/workforce.js');
const job=JOB_DEFS_FOR_TESTS.find(j=>j.id==='catalogue-product-advert');
assert(job.alwaysWhenOpen&&job.allowedModes.includes('active'));
console.log('PASS: CPU product advert job is eligible during daytime active mode');
