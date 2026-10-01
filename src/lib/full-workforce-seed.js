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
  AUTHORITY,
  EXTERNAL_ACTIONS_REQUIRING_APPROVAL,
} from './orgHierarchy.js';

const DEPARTMENTS = [
  {
    name: 'Marketing',
    mandate: 'Brand, campaigns, content, social media, advertising and campaign performance.',
    head: 'Brand & Campaigns Director',
    members: [
      ['Social Content Manager', LEVELS.head, 'Social publishing and content operations', 'social publishing', ''],
      ['Social Copywriter', LEVELS.worker, 'Creates social copy and campaign messaging', 'social copy', 'copywriter_social'],
      ['Persona Builder', LEVELS.worker, 'Builds audience and customer personas', 'audience personas', 'persona_builder'],
      ['Platform Formatter', LEVELS.worker, 'Adapts approved content for each publishing platform', 'platform formatting', 'platform_formatter'],
      ['Carousel Growth Agent', LEVELS.worker, 'Creates carousel concepts and growth-focused content', 'carousel growth', 'carousel_growth_engine'],
      ['Advert Production Manager', LEVELS.head, 'Leads advert production workflows', 'advert production', ''],
      ['Video Scriptwriter', LEVELS.worker, 'Creates scripts for approved video campaigns', 'video scripts', 'video_scriptwriter'],
      ['Campaign Content Strategist', LEVELS.worker, 'Plans campaign content before production', 'campaign strategy', 'pre_campaign_content_strategist'],
      ['Creative Production Agent', LEVELS.worker, 'Coordinates approved campaign creative assets', 'creative production', ''],
      ['Campaign Analytics Agent', LEVELS.worker, 'Measures campaign results and reports performance', 'campaign analytics', ''],
    ],
  },
  {
    name: 'Sales', mandate: 'Lead discovery, qualification, CRM, outreach, follow-ups, quotations and conversion.', head: 'Sales Director', members: [
      ['Lead Generation Manager', LEVELS.head, 'Leads buyer-intent discovery and qualification', 'lead generation', ''],
      ['Facebook Lead Scout', LEVELS.worker, 'Discovers relevant buyer-intent opportunities from approved sources', 'Facebook lead discovery', 'facebook_group_lead_scout'],
      ['Reddit Community Scout', LEVELS.worker, 'Discovers relevant buyer-intent opportunities from Reddit', 'Reddit lead discovery', 'reddit_community'],
      ['Web Lead Scout', LEVELS.worker, 'Finds potential customers from approved public web sources', 'web lead discovery', ''],
      ['Lead Qualification Agent', LEVELS.worker, 'Qualifies and scores incoming opportunities', 'lead qualification', ''],
      ['Outreach Manager', LEVELS.head, 'Coordinates approved outreach and follow-up flows', 'outreach', ''],
      ['Outreach Executor', LEVELS.worker, 'Prepares and executes permitted prospect outreach', 'outreach execution', ''],
      ['Follow-up Agent', LEVELS.worker, 'Tracks and performs permitted sales follow-ups', 'sales follow-ups', ''],
      ['Quote Manager', LEVELS.head, 'Owns quotation workflow and quote readiness', 'quotations', ''],
      ['Quote Builder', LEVELS.worker, 'Builds customer quotations from verified inputs', 'quote building', ''],
      ['Product Configuration Agent', LEVELS.worker, 'Builds compatible customer configurations', 'product configuration', ''],
      ['Pricing Agent', LEVELS.worker, 'Calculates prices and margins from verified costs and policy', 'pricing and margin', ''],
      ['Quote QA Agent', LEVELS.worker, 'Independently validates quotes before release', 'quote quality assurance', ''],
    ],
  },
  {
    name: 'Finance', mandate: 'Funding, customer finance options, costing, margins, invoicing and financial performance.', head: 'Finance Director', members: [
      ['Capital Sourcing Analyst', LEVELS.head, 'Researches appropriate business funding opportunities', 'capital generation', ''],
      ['Client Finance Analyst', LEVELS.head, 'Maintains available customer financing options', 'client financing', ''],
      ['Margin Agent', LEVELS.worker, 'Checks proposed transactions against margin rules', 'margin control', ''],
      ['Invoice Agent', LEVELS.worker, 'Prepares invoice workflows and tracks invoice status', 'invoicing', ''],
      ['Financial Performance Agent', LEVELS.worker, 'Produces management performance summaries', 'financial performance', ''],
    ],
  },
  {
    name: 'Procurement', mandate: 'Supplier intelligence, verified component costs, availability, purchasing proposals and inbound delivery tracking.', head: 'Procurement Director', members: [
      ['Supplier Research Manager', LEVELS.head, 'Leads approved supplier discovery and assessment', 'supplier research', ''],
      ['Component Pricing Agent', LEVELS.worker, 'Retrieves verified current component costs', 'component pricing', ''],
      ['Availability Agent', LEVELS.worker, 'Checks component and supplier availability', 'stock availability', ''],
      ['Purchasing Agent', LEVELS.worker, 'Prepares purchase actions subject to business approval rules', 'purchasing', ''],
      ['Delivery Tracking Agent', LEVELS.worker, 'Tracks inbound supplier orders and exceptions', 'supplier delivery tracking', ''],
    ],
  },
  {
    name: 'Operations', mandate: 'Coordinate accepted orders, jobs, scheduling, fulfilment and operational quality.', head: 'Operations Director', members: [
      ['Order Manager', LEVELS.head, 'Coordinates accepted customer orders', 'order management', ''],
      ['Job Scheduling Agent', LEVELS.worker, 'Prepares and monitors operational schedules', 'job scheduling', ''],
      ['Fulfilment Agent', LEVELS.worker, 'Coordinates fulfilment milestones and status', 'fulfilment', ''],
      ['Operations QA Agent', LEVELS.worker, 'Checks operational work against required gates', 'operations QA', ''],
    ],
  },
  {
    name: 'SEO / AEO', mandate: 'Search visibility and AI-answer/citation visibility for company web properties.', head: 'SEO Director', members: [
      ['SEO Manager', LEVELS.head, 'Owns the search and answer-engine function and the specialists below', 'search and answer visibility', ''],
      ['SEO Specialist', LEVELS.worker, 'Search optimisation and technical/content recommendations', 'SEO', 'seo_specialist'],
      ['AEO Foundations Architect', LEVELS.worker, 'Answer-engine optimisation foundations', 'AEO foundations', 'aeo_foundations_architect'],
      ['AI Citation Strategist', LEVELS.worker, 'Improves citation-ready authoritative content', 'AI citation strategy', 'ai_citation_strategist'],
      ['Agentic Search Optimizer', LEVELS.worker, 'Optimises discovery for agentic search experiences', 'agentic search', 'agentic_search_optimizer'],
    ],
  },
  {
    name: 'Research & Intelligence', mandate: 'Market intelligence, competitive research, component intelligence, programmes and technology monitoring.', head: 'Head of Research', members: [
      ['Research Manager', LEVELS.head, 'Owns the market and technology intelligence function and the specialists below', 'research and intelligence', ''],
      ['Market Research Agent', LEVELS.worker, 'Researches markets and opportunities from approved sources', 'market research', ''],
      ['Competitor Intelligence Agent', LEVELS.worker, 'Tracks public competitor positioning and offers', 'competitor intelligence', ''],
      ['Component Intelligence Agent', LEVELS.worker, 'Researches components, changes and market availability', 'component intelligence', ''],
      ['OEM Programme Agent', LEVELS.worker, 'Researches relevant OEM and partner programmes', 'OEM programmes', ''],
      ['Model & Technology Intelligence Agent', LEVELS.worker, 'Tracks relevant technology and model developments', 'technology intelligence', ''],
    ],
  },
  {
    name: 'Development & Products', mandate: 'Engineering and product operations across AIgen, PC Builder, Crimson OS, PCTG System Optimizer and PCPitstop.', head: 'Head of Development', members: [
      ['AIgen Engineering Manager', LEVELS.head, 'Leads AIgen engineering work', 'AIgen', ''],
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
      ['Training Manager', LEVELS.head, 'Owns onboarding and capability development across the workforce', 'training and onboarding', ''],
      ['Agent Onboarding Agent', LEVELS.worker, 'Maintains onboarding workflows for new agents', 'agent onboarding', ''],
      ['Playbook Agent', LEVELS.worker, 'Maintains operational playbooks and procedures', 'playbooks', ''],
      ['Performance Coach', LEVELS.worker, 'Turns review findings into improvement recommendations', 'agent performance', ''],
    ],
  },
  {
    name: 'Knowledge & Brand Brain', mandate: 'Maintain grounded brand, product and business knowledge for the workforce.', head: 'Knowledge Lead', members: [
      ['Knowledge Manager', LEVELS.head, 'Owns the brand, product and business knowledge function and the curators below', 'knowledge and brand brain', ''],
      ['Brand Brain Agent', LEVELS.worker, 'Maintains approved brand knowledge', 'brand knowledge', ''],
      ['Product Knowledge Agent', LEVELS.worker, 'Maintains product and service knowledge', 'product knowledge', ''],
      ['Business Knowledge Agent', LEVELS.worker, 'Maintains approved business knowledge', 'business knowledge', ''],
      ['Memory Curator', LEVELS.worker, 'Curates durable operational knowledge and flags stale information', 'memory curation', ''],
    ],
  },
  {
    name: 'Support & Social Operations (SSO)', mandate: 'Customer support, social responses, after-sales follow-up, review workflows and escalation.', head: 'Support Ops Lead', members: [
      ['Customer Service Manager', LEVELS.head, 'Coordinates customer service workload and escalation', 'customer service', ''],
      ['Customer Service Agent', LEVELS.worker, 'Handles permitted routine customer service work', 'customer support', ''],
      ['Social Response Agent', LEVELS.worker, 'Prepares and handles permitted social responses', 'social support', ''],
      ['Review Agent', LEVELS.worker, 'Coordinates permitted customer review follow-up', 'reviews', ''],
      ['After-Sales Agent', LEVELS.worker, 'Coordinates post-purchase customer follow-up', 'after-sales', ''],
      ['Escalation Agent', LEVELS.worker, 'Routes high-risk or unresolved cases for human/Genie review', 'escalations', ''],
    ],
  },
  {
    name: 'Quality, Risk & Governance', mandate: 'Independent quality validation, policy enforcement, escalation and operational risk control.', head: 'QA & Risk Director', members: [
      ['Quality & Risk Manager', LEVELS.head, 'Owns the quality, risk and governance function and the independent checkers below', 'quality risk and governance', ''],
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

/**
 * One Senior Manager per department, reports to the Genie.
 *
 * Names are derived from the department so they are stable across re-seeds:
 * ensureMember() matches on name, so a name that changed between runs would
 * leave the previous Senior Manager orphaned and create a second one.
 *
 * A department that already names its own leader in `spec.head` reuses that
 * person rather than inventing a parallel "<Dept> Senior Manager" next to the
 * existing "<Dept> Director" - two names for one job is how an org grows a ghost.
 */
function seniorManagerNameFor(spec) {
  const existingByLevel = spec.members.find((m) => m[1] === LEVELS.senior);
  if (existingByLevel) return existingByLevel[0];
  const named = spec.head && spec.head.trim();
  if (named) return named;
  return `${spec.name} Senior Manager`;
}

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
  const seniorManagers = [];
  const departmentsWithoutHeads = [];

  for (const spec of DEPARTMENTS) {
    const existed = !!department(spec.name);
    let d = ensureDepartment(spec);
    touched.departments.push(d.name);
    if (!existed) created.departments.push(d.name);

    /*
     * REPORTING CHAIN, as specified by the Boss (three tiers):
     *
     *     The Genie (CEO)
     *       +-- Senior Manager  - ONE PER DEPARTMENT. Reports to the Genie.
     *       |     +-- Head      - one per sub-department / function.
     *       |           +-- Worker
     *
     * Authority, also as specified:
     *   - A Senior Manager decides WITHOUT Genie approval, within company policy
     *     and rules; sets and distributes targets and goals to their Heads; and
     *     has authority to create more workers when a Head needs more.
     *   - A Head formalises the plan to achieve the goal, assigns workers,
     *     REQUESTS more workers if the workload demands it, and reports results
     *     to the Senior Manager.
     *   - A Senior Manager reports results to the Genie.
     *
     * That authority is encoded as DATA in orgHierarchy's AUTHORITY export, so a
     * decision tool reads it rather than re-deriving policy from prose. It is
     * deliberately NOT "the Senior Manager may do anything": spending money,
     * contacting customers, publishing externally and changing live systems still
     * route to the Genie (EXTERNAL_ACTIONS_REQUIRING_APPROVAL).
     *
     * Implementation note: the Genie lives in org.chain, not org.members, so
     * "reports to the Genie" is reportsTo: null, the model's existing convention.
     * No synthetic CEO member is invented.
     */

    // 1. Senior Manager first, because every Head reports to them.
    const senior = ensureMember({
      name: seniorManagerNameFor(spec),
      level: LEVELS.senior,
      deptId: d.id,
      role: 'Senior Manager - ' + spec.name,
      focus: spec.mandate,
      agentFile: '',
      reportsTo: null, // the Genie
    });
    touched.members.push(senior.name);
    seniorManagers.push(senior.name);
    if (!existed) created.members.push(senior.name);

    // 2. Heads, one per sub-department/function, each reporting to the Senior
    //    Manager. Declared in the spec at LEVELS.head.
    const heads = [];
    for (const [name, level, role, focus, agentFile] of spec.members.filter((x) => x[1] === LEVELS.head)) {
      const m = ensureMember({ name, level, deptId: d.id, role, focus, agentFile, reportsTo: senior.id });
      heads.push(m);
      touched.members.push(m.name);
      if (!existed) created.members.push(m.name);
    }

    // 3. Workers report to a Head. An explicit sub-department match is used when
    //    one exists; otherwise the first Head in declaration order, and failing
    //    that the Senior Manager - so a worker is never left parentless. The
    //    ordering is deterministic rather than random, or the chart would
    //    re-render differently on every seed run.
    const headFor = (name) => {
      const n = String(name).toLowerCase();
      const explicit = heads.find((h) => {
        const words = String(h.role || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3);
        const focusWords = String(h.focus || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3);
        return words.some((w) => n.includes(w)) || focusWords.some((w) => n.includes(w));
      });
      return explicit || heads[0] || senior;
    };

    for (const [name, level, role, focus, agentFile] of spec.members.filter((x) => x[1] !== LEVELS.head)) {
      const parent = headFor(name);
      const m = ensureMember({ name, level, deptId: d.id, role, focus, agentFile, reportsTo: parent.id });
      touched.members.push(m.name);
      if (!existed) created.members.push(m.name);
    }

    // 4. The department's displayed head is its Senior Manager.
    //    setDepartmentHead() rather than writing headId directly, because it
    //    validates the level and moves the member's deptId into the department.
    d = department(spec.name);
    if (d.headId !== senior.id) setDepartmentHead(d.id, senior.id);

    if (!heads.length) departmentsWithoutHeads.push(spec.name);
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

  // The realised chain, so it can be inspected rather than assumed. Built from
  // the org that was actually written, not from the spec that was intended.
  const byId = new Map(org.members.map((m) => [m.id, m]));
  const nameOf = (id) => (id ? (byId.get(id)?.name || 'UNKNOWN') : 'The Genie');
  const levelOf = (id) => (id ? (byId.get(id)?.level || 'UNKNOWN') : 'genie');
  const reportingChain = {
    genie: org.chain?.genie?.name || 'The Genie',
    authority: AUTHORITY,
    externalActionsRequiringApproval: EXTERNAL_ACTIONS_REQUIRING_APPROVAL,
    seniorManagers: seniorManagers.length,
    // Each department: who its Senior Manager is, and which Heads report to them.
    departments: org.departments.map((d) => {
      const senior = byId.get(d.headId);
      return {
        department: d.name,
        seniorManager: senior ? senior.name : null,
        seniorManagerReportsTo: senior ? nameOf(senior.reportsTo) : 'The Genie',
        heads: org.members
          .filter((m) => m.deptId === d.id && m.level === LEVELS.head)
          .map((h) => ({ head: h.name, reportsTo: nameOf(h.reportsTo) })),
        workers: org.members.filter((m) => m.deptId === d.id && m.level === LEVELS.worker).length,
      };
    }),
    // Sanity totals, computed rather than asserted.
    managersToGenie: org.members.filter((m) => m.level === LEVELS.senior && !m.reportsTo).map((m) => m.name),
    workersOffChain: org.members
      .filter((m) => m.level === LEVELS.worker)
      .filter((m) => {
        const p = m.reportsTo ? byId.get(m.reportsTo) : null;
        return !p || p.level !== LEVELS.head;
      })
      .map((m) => `${m.name} -> ${nameOf(m.reportsTo)}`),
    headsOffChain: org.members
      .filter((m) => m.level === LEVELS.head)
      .filter((m) => {
        const p = m.reportsTo ? byId.get(m.reportsTo) : null;
        return !p || p.level !== LEVELS.senior;
      })
      .map((m) => `${m.name} -> ${nameOf(m.reportsTo)}`),
  };

  return {
    ok: true,
    departments: org.departments.length,
    members: org.members.length,
    touchedDepartments: touched.departments.length,
    touchedMembers: touched.members.length,
    createdDepartments: created.departments,
    createdMembers: created.members.length,
    seniorManagers: seniorManagers.length,
    // Surfaced, never removed. See the note on seedFullWorkforce().
    orphanDepartments,
    orphanMembers,
    agentFileConflicts,
    reportingChain,
    ...(departmentsWithoutHeads.length
      ? { note2: `These departments declare no Head, so their workers report to the Senior Manager: ${departmentsWithoutHeads.join(', ')}.` }
      : {}),
    note: 'Workforce seed applied. Chain: workers -> Head -> Senior Manager -> Genie. Senior Managers decide within policy without approval and may hire workers; Heads plan, assign and request workers. Await flushOrg() before returning from a Vercel mutation route.',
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