/**
 * full-workforce-seed.js
 * Full PCTechGuy AI workforce seed for the existing orgHierarchy.js model.
 *
 * This is the full org definition: 12 departments, a department head each, and
 * the managers and workers under them, with reporting lines wired so the org
 * chart renders as a real structure rather than a flat list.
 *
 * Usage - prime, seed, flush, in that order:
 *   import { seedFullWorkforce } from '@/lib/full-workforce-seed.js';
 *   import { primeOrg, flushOrg } from '@/lib/orgHierarchy.js';
 *
 *   await primeOrg();               // load the durable org into memory
 *   const result = seedFullWorkforce();
 *   const storage = await flushOrg(); // AWAIT this on Vercel
 *
 * Why primeOrg() is mandatory rather than advisory: without it the org is read
 * from a cold cache, and every addDepartment/addMember in here starts from a
 * value that may not be what is in the database. On a cold serverless instance
 * that is the difference between updating 9 existing department heads and
 * creating 12 duplicate departments. The guard below throws instead of guessing.
 *
 * Why flushOrg() must be awaited: Vercel can freeze the lambda the moment the
 * response is returned, which kills an in-flight database write. Fire-and-forget
 * here means the workforce silently vanishes.
 */
import {
  LEVELS,
  readOrg,
  addDepartment,
  updateDepartment,
  addMember,
  updateMember,
  setDepartmentHead,
} from './orgHierarchy.js';

const DEPARTMENTS = [
  {
    name: 'Marketing',
    mandate: 'Brand, campaigns, content, social media, advertising and campaign performance.',
    head: 'Brand & Campaigns Director',
    members: [
      ['Social Content Manager', LEVELS.manager, 'Social publishing and content operations', 'social publishing', ''],
      ['Social Copywriter', LEVELS.worker, 'Creates social copy and campaign messaging', 'social copy', 'copywriter_social'],
      ['Persona Builder', LEVELS.worker, 'Builds audience and customer personas', 'audience personas', 'persona_builder'],
      ['Platform Formatter', LEVELS.worker, 'Adapts approved content for each publishing platform', 'platform formatting', 'platform_formatter'],
      ['Carousel Growth Agent', LEVELS.worker, 'Creates carousel concepts and growth-focused content', 'carousel growth', 'carousel_growth_engine'],
      ['Advert Production Manager', LEVELS.manager, 'Leads advert production workflows', 'advert production', ''],
      ['Video Scriptwriter', LEVELS.worker, 'Creates scripts for approved video campaigns', 'video scripts', 'video_scriptwriter'],
      ['Campaign Content Strategist', LEVELS.worker, 'Plans campaign content before production', 'campaign strategy', 'pre_campaign_content_strategist'],
      ['Creative Production Agent', LEVELS.worker, 'Coordinates approved campaign creative assets', 'creative production', ''],
      ['Campaign Analytics Agent', LEVELS.worker, 'Measures campaign results and reports performance', 'campaign analytics', ''],
    ],
  },
  {
    name: 'Sales', mandate: 'Lead discovery, qualification, CRM, outreach, follow-ups, quotations and conversion.', head: 'Sales Director', members: [
      ['Lead Generation Manager', LEVELS.manager, 'Leads buyer-intent discovery and qualification', 'lead generation', ''],
      ['Facebook Lead Scout', LEVELS.worker, 'Discovers relevant buyer-intent opportunities from approved sources', 'Facebook lead discovery', 'facebook_group_lead_scout'],
      ['Reddit Community Scout', LEVELS.worker, 'Discovers relevant buyer-intent opportunities from Reddit', 'Reddit lead discovery', 'reddit_community'],
      ['Web Lead Scout', LEVELS.worker, 'Finds potential customers from approved public web sources', 'web lead discovery', ''],
      ['Lead Qualification Agent', LEVELS.worker, 'Qualifies and scores incoming opportunities', 'lead qualification', ''],
      ['Outreach Manager', LEVELS.manager, 'Coordinates approved outreach and follow-up flows', 'outreach', ''],
      ['Outreach Executor', LEVELS.worker, 'Prepares and executes permitted prospect outreach', 'outreach execution', ''],
      ['Follow-up Agent', LEVELS.worker, 'Tracks and performs permitted sales follow-ups', 'sales follow-ups', ''],
      ['Quote Manager', LEVELS.manager, 'Owns quotation workflow and quote readiness', 'quotations', ''],
      ['Quote Builder', LEVELS.worker, 'Builds customer quotations from verified inputs', 'quote building', ''],
      ['Product Configuration Agent', LEVELS.worker, 'Builds compatible customer configurations', 'product configuration', ''],
      ['Pricing Agent', LEVELS.worker, 'Calculates prices and margins from verified costs and policy', 'pricing and margin', ''],
      ['Quote QA Agent', LEVELS.worker, 'Independently validates quotes before release', 'quote quality assurance', ''],
    ],
  },
  {
    name: 'Finance', mandate: 'Funding, customer finance options, costing, margins, invoicing and financial performance.', head: 'Finance Director', members: [
      ['Capital Sourcing Analyst', LEVELS.manager, 'Researches appropriate business funding opportunities', 'capital generation', ''],
      ['Client Finance Analyst', LEVELS.manager, 'Maintains available customer financing options', 'client financing', ''],
      ['Margin Agent', LEVELS.worker, 'Checks proposed transactions against margin rules', 'margin control', ''],
      ['Invoice Agent', LEVELS.worker, 'Prepares invoice workflows and tracks invoice status', 'invoicing', ''],
      ['Financial Performance Agent', LEVELS.worker, 'Produces management performance summaries', 'financial performance', ''],
    ],
  },
  {
    name: 'Procurement', mandate: 'Supplier intelligence, verified component costs, availability, purchasing proposals and inbound delivery tracking.', head: 'Procurement Director', members: [
      ['Supplier Research Manager', LEVELS.manager, 'Leads approved supplier discovery and assessment', 'supplier research', ''],
      ['Component Pricing Agent', LEVELS.worker, 'Retrieves verified current component costs', 'component pricing', ''],
      ['Availability Agent', LEVELS.worker, 'Checks component and supplier availability', 'stock availability', ''],
      ['Purchasing Agent', LEVELS.worker, 'Prepares purchase actions subject to business approval rules', 'purchasing', ''],
      ['Delivery Tracking Agent', LEVELS.worker, 'Tracks inbound supplier orders and exceptions', 'supplier delivery tracking', ''],
    ],
  },
  {
    name: 'Operations', mandate: 'Coordinate accepted orders, jobs, scheduling, fulfilment and operational quality.', head: 'Operations Director', members: [
      ['Order Manager', LEVELS.manager, 'Coordinates accepted customer orders', 'order management', ''],
      ['Job Scheduling Agent', LEVELS.worker, 'Prepares and monitors operational schedules', 'job scheduling', ''],
      ['Fulfilment Agent', LEVELS.worker, 'Coordinates fulfilment milestones and status', 'fulfilment', ''],
      ['Operations QA Agent', LEVELS.worker, 'Checks operational work against required gates', 'operations QA', ''],
    ],
  },
  {
    name: 'SEO / AEO', mandate: 'Search visibility and AI-answer/citation visibility for company web properties.', head: 'SEO Director', members: [
      ['SEO Specialist', LEVELS.worker, 'Search optimisation and technical/content recommendations', 'SEO', 'seo_specialist'],
      ['AEO Foundations Architect', LEVELS.worker, 'Answer-engine optimisation foundations', 'AEO foundations', 'aeo_foundations_architect'],
      ['AI Citation Strategist', LEVELS.worker, 'Improves citation-ready authoritative content', 'AI citation strategy', 'ai_citation_strategist'],
      ['Agentic Search Optimizer', LEVELS.worker, 'Optimises discovery for agentic search experiences', 'agentic search', 'agentic_search_optimizer'],
    ],
  },
  {
    name: 'Research & Intelligence', mandate: 'Market intelligence, competitive research, component intelligence, programmes and technology monitoring.', head: 'Head of Research', members: [
      ['Market Research Agent', LEVELS.worker, 'Researches markets and opportunities from approved sources', 'market research', ''],
      ['Competitor Intelligence Agent', LEVELS.worker, 'Tracks public competitor positioning and offers', 'competitor intelligence', ''],
      ['Component Intelligence Agent', LEVELS.worker, 'Researches components, changes and market availability', 'component intelligence', ''],
      ['OEM Programme Agent', LEVELS.worker, 'Researches relevant OEM and partner programmes', 'OEM programmes', ''],
      ['Model & Technology Intelligence Agent', LEVELS.worker, 'Tracks relevant technology and model developments', 'technology intelligence', ''],
    ],
  },
  {
    name: 'Development & Products', mandate: 'Engineering and product operations across AIgen, PC Builder, Crimson OS, PCTG System Optimizer and PCPitstop.', head: 'Head of Development', members: [
      ['AIgen Engineering Manager', LEVELS.manager, 'Leads AIgen engineering work', 'AIgen', ''],
      ['AIgen Engineering Agent', LEVELS.worker, 'Implements approved AIgen development tasks', 'AIgen engineering', ''],
      ['PC Builder Engineering Agent', LEVELS.worker, 'Implements approved PC Builder work', 'PC Builder engineering', ''],
      ['Crimson OS Engineering Agent', LEVELS.worker, 'Implements approved Crimson OS work', 'Crimson OS engineering', ''],
      ['System Optimizer Engineering Agent', LEVELS.worker, 'Implements approved PCTG System Optimizer work', 'System Optimizer engineering', ''],
      ['PCPitstop Engineering Agent', LEVELS.worker, 'Implements approved PCPitstop work', 'PCPitstop engineering', ''],
      ['Software QA Agent', LEVELS.worker, 'Tests product changes against defined acceptance criteria', 'software QA', ''],
      ['Product Research Agent', LEVELS.worker, 'Researches product requirements and improvement opportunities', 'product research', ''],
    ],
  },
  {
    name: 'Training & Onboarding', mandate: 'Agent onboarding, playbooks, capability development and workforce improvement.', head: 'Training Lead', members: [
      ['Agent Onboarding Agent', LEVELS.worker, 'Maintains onboarding workflows for new agents', 'agent onboarding', ''],
      ['Playbook Agent', LEVELS.worker, 'Maintains operational playbooks and procedures', 'playbooks', ''],
      ['Performance Coach', LEVELS.worker, 'Turns review findings into improvement recommendations', 'agent performance', ''],
    ],
  },
  {
    name: 'Knowledge & Brand Brain', mandate: 'Maintain grounded brand, product and business knowledge for the workforce.', head: 'Knowledge Lead', members: [
      ['Brand Brain Agent', LEVELS.worker, 'Maintains approved brand knowledge', 'brand knowledge', ''],
      ['Product Knowledge Agent', LEVELS.worker, 'Maintains product and service knowledge', 'product knowledge', ''],
      ['Business Knowledge Agent', LEVELS.worker, 'Maintains approved business knowledge', 'business knowledge', ''],
      ['Memory Curator', LEVELS.worker, 'Curates durable operational knowledge and flags stale information', 'memory curation', ''],
    ],
  },
  {
    name: 'Support & Social Operations (SSO)', mandate: 'Customer support, social responses, after-sales follow-up, review workflows and escalation.', head: 'Support Ops Lead', members: [
      ['Customer Service Manager', LEVELS.manager, 'Coordinates customer service workload and escalation', 'customer service', ''],
      ['Customer Service Agent', LEVELS.worker, 'Handles permitted routine customer service work', 'customer support', ''],
      ['Social Response Agent', LEVELS.worker, 'Prepares and handles permitted social responses', 'social support', ''],
      ['Review Agent', LEVELS.worker, 'Coordinates permitted customer review follow-up', 'reviews', ''],
      ['After-Sales Agent', LEVELS.worker, 'Coordinates post-purchase customer follow-up', 'after-sales', ''],
      ['Escalation Agent', LEVELS.worker, 'Routes high-risk or unresolved cases for human/Genie review', 'escalations', ''],
    ],
  },
  {
    name: 'Quality, Risk & Governance', mandate: 'Independent quality validation, policy enforcement, escalation and operational risk control.', head: 'QA & Risk Director', members: [
      ['Output QA Agent', LEVELS.worker, 'Validates important AI outputs against defined acceptance criteria', 'output QA', ''],
      ['Financial QA Agent', LEVELS.worker, 'Independently checks financial outputs before external effect', 'financial QA', ''],
      ['Communications QA Agent', LEVELS.worker, 'Checks important external communications against policy and source facts', 'communications QA', ''],
      ['Policy Agent', LEVELS.worker, 'Applies deterministic policy outcomes and escalates conflicts', 'policy control', ''],
      ['Audit Agent', LEVELS.worker, 'Reviews workflow traces for missing evidence or controls', 'audit', ''],
    ],
  },
];

function norm(s) { return String(s || '').trim().toLowerCase(); }
function current() { return readOrg(); }
function department(name) { return current().departments.find((d) => norm(d.name) === norm(name)); }
function member(name) { return current().members.find((m) => norm(m.name) === norm(name)); }

function ensureDepartment(spec) {
  let d = department(spec.name);
  if (!d) {
    addDepartment({ name: spec.name, mandate: spec.mandate });
    d = department(spec.name);
  } else {
    updateDepartment(d.id, { mandate: spec.mandate, active: true });
  }
  return d;
}

function ensureMember({ name, level, deptId, role, focus, agentFile, reportsTo }) {
  let m = member(name);
  const patch = { level, deptId, role, focus, agentFile, reportsTo, status: 'active' };
  if (!m) return addMember({ name, ...patch });
  updateMember(m.id, patch);
  return member(name);
}

/**
 * Idempotent: safe to run repeatedly. Existing matching names are updated, not
 * duplicated.
 *
 * DOES NOT DELETE ANYTHING. Measured against the current production org
 * (10 departments, 16 members) before this was wired in:
 *   - 9 of the 12 department heads already exist, so they are updated in place
 *   - 3 departments are new: Procurement, Operations, Quality Risk & Governance
 *   - 2 real orphans would linger, because this seed only adds and updates:
 *       - the department "Rapid QA Completion"
 *       - the member "Rapid QA Completion Director"
 *       - the member "Lead Scout" (superseded by Facebook/Reddit/Web Lead Scout)
 * Removing them is a destructive write and is deliberately left to an explicit
 * decision - they are REPORTED in the return value instead, so nothing is
 * silently dropped and nothing is silently deleted.
 */
export function seedFullWorkforce() {
  const org0 = current();
  if (!org0 || !Array.isArray(org0.departments)) {
    throw new Error('seedFullWorkforce: readOrg() returned nothing usable. Did you forget await primeOrg()?');
  }

  const touched = { departments: [], members: [] };
  const created = { departments: [], members: [] };

  for (const spec of DEPARTMENTS) {
    const existed = !!department(spec.name);
    let d = ensureDepartment(spec);
    touched.departments.push(d.name);
    if (!existed) created.departments.push(d.name);

    // Every department head is a senior and reports to the Genie conceptually.
    // reportsTo stays null because the model keeps Genie in org.chain rather
    // than org.members.
    const head = ensureMember({
      name: spec.head,
      level: LEVELS.senior,
      deptId: d.id,
      role: `${spec.name} department head`,
      focus: spec.mandate,
      agentFile: '',
      reportsTo: null,
    });
    if (!existed) created.members.push(head.name);
    touched.members.push(head.name);

    // setDepartmentHead(), NOT updateDepartment(d.id, { headId }).
    // setDepartmentHead validates that the head is actually a senior and moves
    // their deptId to the department. Writing headId directly bypasses both
    // checks, so a mistyped level would leave a department headed by a worker
    // and the chart would render it wrongly with no error.
    d = department(spec.name);
    if (d.headId !== head.id) setDepartmentHead(d.id, head.id);

    const managers = {};
    for (const [name, level, role, focus, agentFile] of spec.members.filter((x) => x[1] === LEVELS.manager)) {
      const m = ensureMember({ name, level, deptId: d.id, role, focus, agentFile, reportsTo: head.id });
      managers[name] = m;
      touched.members.push(m.name);
      if (!existed) created.members.push(m.name);
    }

    const managerFor = (name) => {
      if (spec.name === 'Marketing') return /copy|persona|platform|carousel|analytics/i.test(name) ? managers['Social Content Manager'] : managers['Advert Production Manager'];
      if (spec.name === 'Sales') {
        if (/lead|facebook|reddit|web/i.test(name)) return managers['Lead Generation Manager'];
        if (/outreach|follow/i.test(name)) return managers['Outreach Manager'];
        if (/quote|product configuration|pricing/i.test(name)) return managers['Quote Manager'];
      }
      if (spec.name === 'Procurement') return managers['Supplier Research Manager'];
      if (spec.name === 'Operations') return managers['Order Manager'];
      if (spec.name === 'Development & Products') return managers['AIgen Engineering Manager'];
      if (spec.name === 'Support & Social Operations (SSO)') return managers['Customer Service Manager'];
      return null;
    };

    for (const [name, level, role, focus, agentFile] of spec.members.filter((x) => x[1] !== LEVELS.manager)) {
      const mgr = managerFor(name);
      const m = ensureMember({ name, level, deptId: d.id, role, focus, agentFile, reportsTo: mgr?.id || head.id });
      touched.members.push(m.name);
      if (!existed) created.members.push(m.name);
    }
  }

  const org = current();

  // Report, do not delete. Anything in the org that this seed does not describe
  // is surfaced so the Boss can decide, rather than vanishing or lingering
  // unnoticed.
  const seededDepts = new Set(DEPARTMENTS.map((d) => norm(d.name)));
  const seededMembers = new Set([
    ...DEPARTMENTS.map((d) => norm(d.head)),
    ...DEPARTMENTS.flatMap((d) => d.members.map((m) => norm(m[0]))),
  ]);
  const orphanDepartments = org.departments.filter((d) => !seededDepts.has(norm(d.name))).map((d) => d.name);
  const orphanMembers = org.members.filter((m) => !seededMembers.has(norm(m.name))).map((m) => m.name);

  // Agent-file conflicts. Found by running this, not by reading it: the existing
  // org already had a member "Lead Scout" bound to facebook_group_lead_scout,
  // and this seed adds "Facebook Lead Scout" bound to the same file. Because
  // ensureMember() matches on NAME, the two are treated as different people and
  // the same agent file ends up claimed twice - which makes agent dispatch
  // ambiguous at exactly the moment the Boss wonders why the wrong agent ran.
  // Detected and reported; resolving it is a rename or a removal, both of which
  // are decisions rather than side effects of a seed.
  const byFile = new Map();
  for (const m of org.members) {
    if (!m.agentFile) continue;
    byFile.set(m.agentFile, [...(byFile.get(m.agentFile) || []), m.name]);
  }
  const agentFileConflicts = [...byFile]
    .filter(([, names]) => names.length > 1)
    .map(([file, names]) => ({ agentFile: file, claimedBy: names }));

  return {
    ok: true,
    departments: org.departments.length,
    members: org.members.length,
    touchedDepartments: touched.departments.length,
    touchedMembers: touched.members.length,
    createdDepartments: created.departments,
    createdMembers: created.members.length,
    // Surfaced, never removed. See the note on seedFullWorkforce().
    orphanDepartments,
    orphanMembers,
    agentFileConflicts,
    note: 'Full workforce seed applied. Await flushOrg() before returning from a Vercel mutation route.',
    ...(orphanDepartments.length || orphanMembers.length
      ? { warning: `${orphanDepartments.length} department(s) and ${orphanMembers.length} member(s) exist in the org but are not in this seed: ${[...orphanDepartments, ...orphanMembers].join(', ')}. They were left in place deliberately - say the word and they can be removed.` }
      : {}),
    ...(agentFileConflicts.length
      ? { warning2: `${agentFileConflicts.length} agent file(s) are claimed by more than one member: ${agentFileConflicts.map((c) => `${c.agentFile} (${c.claimedBy.join(' + ')})`).join('; ')}. One of each pair should be renamed or removed, or agent dispatch will be ambiguous.` }
      : {}),
  };
}

export { DEPARTMENTS as FULL_WORKFORCE };
export default seedFullWorkforce;