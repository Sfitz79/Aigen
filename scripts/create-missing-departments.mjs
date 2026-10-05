#!/usr/bin/env node
/**
 * Create (or repair) the four departments the CEO gap-check found missing, each
 * with a full chain: Senior Manager -> Head -> 2 preloaded-skilled Workers.
 *
 * Run: node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/create-missing-departments.mjs
 *
 * WHY THESE FOUR. CEO mandate 2026-10-05: the CEO may create departments and run
 * research to establish whether a required function is missing. The gap-check
 * found four functions with no owning department:
 *
 *   - Customer Support & Warranty  - the 2-year warranty is a HEADLINE promise, and
 *     Support & Social Operations covers social, not warranty, repairs or returns.
 *   - Procurement & Supply Chain  - component sourcing, stock cover and supplier
 *     risk. Finance covers money, not parts; a sold-out GPU line had nowhere to live.
 *   - Legal & Compliance          - trading entity, consumer rights, GDPR, VAT.
 *   - Data & Analytics            - GA4 and Matomo are running with no owner.
 *
 * Uses the app's OWN orgHierarchy functions rather than editing org.json directly,
 * so ids, createdAt stamps and the ledger stay consistent with everything the app
 * writes.
 *
 * FULLY IDEMPOTENT AND SELF-REPAIRING. The first version of this script created a
 * department and then threw before building its chain, leaving "Customer Support &
 * Warranty" present with ZERO members - and because the naive check was "does the
 * name exist?", a re-run would have skipped it and left it permanently empty. A
 * department is therefore only considered done when it actually has a Senior
 * Manager; anything else is repaired rather than skipped.
 */
import { LEVELS } from '@/lib/orgHierarchy.js';
import * as org from '@/lib/orgHierarchy.js';

const DEPARTMENTS = [
  {
    name: 'Customer Support & Warranty',
    mandate:
      'Pre-sales advice, order support, the 2-YEAR WARRANTY promise, faults, DOA, returns and RMA. Warranty is a headline claim on every build, so this department owns making it true rather than merely advertised. Nothing ships that cannot be supported.',
    senior: 'Senior Manager, Customer Support & Warranty',
    head: 'Head of Customer Support & Warranty',
    workers: ['Warranty and Returns Specialist', 'Customer Support Advisor'],
    skills: ['copywriter_social', 'reality_checker'],
  },
  {
    name: 'Procurement & Supply Chain',
    mandate:
      'Component sourcing, UK supplier relationships, stock cover, lead times, back-order handling and supplier risk. Owns the answer to "can we actually get this part, and at what margin" - including the AiOA partner and OEM programme.',
    senior: 'Senior Manager, Procurement & Supply Chain',
    head: 'Head of Procurement & Supply Chain',
    workers: ['Component Sourcing Analyst', 'Supplier and Stock Analyst'],
    skills: ['reality_checker', 'seo_specialist'],
  },
  {
    name: 'Legal & Compliance',
    mandate:
      'Trading entity, consumer rights and distance selling, UK GDPR, VAT and invoicing, advert claims compliance, and the AI-storefront release gate. Works with the Marketing Master on what may legally be claimed, and with Development on what may legally be shipped.',
    senior: 'Senior Manager, Legal & Compliance',
    head: 'Head of Legal & Compliance',
    workers: ['Compliance Analyst', 'Data Protection and Records Officer'],
    skills: ['reality_checker'],
  },
  {
    name: 'Data & Analytics',
    mandate:
      'GA4, Matomo, conversion tracking and attribution, margin per build, campaign ROI, and the accuracy of every published number. Owns the claim that UK custom gaming PCs have the highest standard of build quality in the UK - and the evidence for it.',
    senior: 'Senior Manager, Data & Analytics',
    head: 'Head of Data & Analytics',
    workers: ['Analytics and Attribution Analyst', 'Reporting and Insight Analyst'],
    skills: ['seo_specialist', 'aeo_foundations_architect', 'reality_checker'],
  },
];

const findMember = (name) =>
  org.readOrg().members.find((m) => m.name.toLowerCase() === String(name).trim().toLowerCase());

const summary = { created: [], repaired: [], skipped: [] };

for (const spec of DEPARTMENTS) {
  let dept = org.readOrg().departments.find((d) => d.name.toLowerCase() === spec.name.toLowerCase());

  if (!dept) {
    const created = org.addDepartment({ name: spec.name, mandate: spec.mandate, note: 'Created 2026-10-05 by the CEO gap-check.' });
    // addDepartment returns { department, head? }, NOT the department itself.
    dept = created.department;
    summary.created.push(spec.name);
    console.log(`  + ${spec.name}  (${dept.id})`);
  }

  const existingSenior = findMember(spec.senior);
  const alreadyComplete = existingSenior && findMember(spec.head);
  if (alreadyComplete) {
    summary.skipped.push(spec.name);
    console.log(`  = ${spec.name} already complete`);
    continue;
  }
  if (existingSenior) {
    summary.repaired.push(spec.name);
    console.log(`  ~ ${spec.name} incomplete - building its chain`);
  }

  const senior = existingSenior || org.addMember({
    name: spec.senior,
    level: LEVELS.senior,
    deptId: dept.id,
    role: `${spec.name} Senior Manager - sets goals from CEO direction, may hire workers without permission, auto-implements quality-passed work, reports to the CEO`,
    reportsTo: null,
  });
  org.setDepartmentHead(dept.id, senior.id);

  const existingHead = findMember(spec.head);
  const head = existingHead || org.addMember({
    name: spec.head,
    level: LEVELS.head,
    deptId: dept.id,
    role: `${spec.name} Head - assigns worker workload, owns quality and integrity checks, reports to the Senior Manager when tasks pass quality`,
    reportsTo: senior.id,
    agentFile: spec.skills[0],
  });

  const wordy = spec.name.replace(/&/g, 'and');
  for (const wName of spec.workers) {
    const full = `${wordy} ${wName}`;
    if (findMember(full)) continue;
    org.addMember({
      name: full,
      level: LEVELS.worker,
      deptId: dept.id,
      role: `${spec.name} worker - executes tasks assigned by the Head`,
      reportsTo: head.id,
      agentFile: spec.skills[0],
    });
  }
}

console.log('\n=== result ===');
console.log(`  created : ${summary.created.length}${summary.created.length ? ' - ' + summary.created.join('; ') : ''}`);
console.log(`  repaired: ${summary.repaired.length}${summary.repaired.length ? ' - ' + summary.repaired.join('; ') : ''}`);
console.log(`  skipped : ${summary.skipped.length}${summary.skipped.length ? ' - ' + summary.skipped.join('; ') : ''}`);

const o = org.readOrg();
console.log(`\n  departments now: ${o.departments.length}, members now: ${o.members.length}`);