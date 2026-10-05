#!/usr/bin/env node
/**
 * Preload worker skills and record the authority each level carries.
 *
 * Run: node scripts/preload-org-skills.mjs
 *
 * CEO MANDATE, 2026-10-05:
 *   - All workers are to be PRELOADED with the skills they need to carry out the
 *     job asked.
 *   - Senior Managers are operations-manager experts in their field and may access
 *     the WEB to gather/increase skill and knowledge.
 *   - Heads are experts in coding/planning/executing/designing in their designated
 *     field and may REQUEST knowledge from their Senior Manager.
 *
 * WHY THIS SCRIPT. Measured before it ran: only 4 of 33 org members had an
 * agentFile wired, and three of those four predate the current structure. So most
 * workers - including every worker created by the senior-manager restructure -
 * would have started a job with no skills loaded at all.
 *
 * Skills are expressed as agent files from .agents/, which is the same seed
 * /api/agents serves and the same thing src/lib/agents.js resolves
 * (process.cwd()/.agents). Skills are ADDITIVE in a `skills` array; the existing
 * `agentFile` field is preserved and left pointing at the primary skill, because
 * code already reads it and silently rewriting it would be a behavioural change.
 *
 * Idempotent, and it backs up org.json first.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const ORG = path.join(ROOT, '.local', 'org.json');
const AGENT_DIR = path.join(ROOT, '.agents');

const org = JSON.parse(fs.readFileSync(ORG, 'utf8').replace(/^\uFEFF/, ''));

// Only wire skills to agents that actually exist on disk. A skill pointing at a
// missing file is worse than no skill: it looks configured and fails at run time.
const available = new Set(
  fs.existsSync(AGENT_DIR)
    ? fs.readdirSync(AGENT_DIR).filter((f) => f.endsWith('.md')).map((f) => f.replace(/\.md$/, ''))
    : []
);

const wanted = (list) => list.filter((s) => available.has(s));

// Department -> the skills a worker there is likely to need first.
const DEPT_SKILLS = {
  Marketing: ['copywriter_social', 'video_scriptwriter', 'platform_formatter', 'persona_builder', 'socialmediascout', 'carousel_growth_engine', 'pre_campaign_content_strategist'],
  Sales: ['uk_buyer_hunter_final', 'facebook_group_lead_scout', 'reddit_community', 'reddit_connection_manager', 'socialmediascout'],
  Finance: ['reality_checker', 'copywriter_social'],
  'SEO / AEO': ['seo_specialist', 'aeo_foundations_architect', 'ai_citation_strategist', 'agentic_search_optimizer'],
  'Research & Intelligence': ['reality_checker', 'optimizerscout', 'multi_agent_systems_architect'],
  'Development & Products': ['laravel_senior_developer', 'multi_agent_systems_architect', 'optimizerscout', 'reality_checker'],
  'Training & Onboarding': ['persona_builder', 'copywriter_social', 'reality_checker'],
  'Knowledge & Brand Brain': ['reality_checker', 'copywriter_social', 'seo_specialist'],
  'Support & Social Operations (SSO)': ['socialmediascout', 'reddit_community', 'reddit_connection_manager', 'copywriter_social'],
  'Rapid QA Completion': ['reality_checker', 'rapid_qa_completion_agent'],
};

// Senior Managers are field experts who may research the web to grow their own
// knowledge. Heads are coding/planning/execution experts who request knowledge from
// their Senior Manager. Workers execute.
const AUTHORITY = {
  senior: {
    isOperationsExpert: true,
    maySetDepartmentGoals: true,
    mayCreateWorkersWithoutPermission: true,
    mayAutoImplementQualityPassedWork: true,
    mayWebResearchForSkills: true,
    mayRequestKnowledgeFrom: null, // nobody - they answer Heads, they do not ask
    reportsTo: 'CEO',
  },
  head: {
    isCodingPlanningExecutionDesignExpert: true,
    ownsQualityChecks: true,
    ownsIntegrityChecks: true,
    assignsWorkerWorkload: true,
    mayWebResearchForSkills: false,
    mayRequestKnowledgeFrom: 'senior',
    reportsTo: 'senior',
  },
  worker: {
    executesAssignedTasks: true,
    mayWebResearchForSkills: false,
    mayRequestKnowledgeFrom: 'head',
    reportsTo: 'head',
  },
};

const deptById = new Map(org.departments.map((d) => [d.id, d.name]));
const changes = [];

for (const m of org.members) {
  // --- authority by level ---
  const auth = AUTHORITY[m.level];
  if (auth) {
    m.authority = { ...auth };
  }

  // --- skill preload: workers only ---
  if (m.level === 'worker') {
    const deptName = deptById.get(m.deptId);
    let skills = wanted(DEPT_SKILLS[deptName] || []);

    // Keep any skill already wired explicitly, so nothing is taken away.
    if (m.agentFile && available.has(m.agentFile) && !skills.includes(m.agentFile)) {
      skills = [m.agentFile, ...skills];
    }
    if (m.skills?.length) {
      skills = [...new Set([...skills, ...wanted(m.skills)])];
    }

    // Primary skill: keep the existing agentFile if valid, else the first.
    if (!m.agentFile || !available.has(m.agentFile)) {
      m.agentFile = skills[0] || '';
    }
    m.skills = skills;
    if (skills.length === 0) changes.push(`${m.name}: NO skills available for ${deptName} - needs a decision`);
    else changes.push(`${m.name} [${deptName}]: ${skills.length} skill(s) -> ${skills.join(', ')}`);
  }
}

org.updatedAt = new Date().toISOString();
fs.writeFileSync(`${ORG}.bak-${Date.now()}`, JSON.stringify(JSON.parse(fs.readFileSync(ORG, 'utf8').replace(/^\uFEFF/, '')), null, 2));
fs.writeFileSync(ORG, JSON.stringify(org, null, 2));

console.log('=== worker skill preload ===');
for (const c of changes) console.log(`  - ${c}`);

console.log('\n=== coverage ===');
const workers = org.members.filter((m) => m.level === 'worker');
const withSkills = workers.filter((m) => (m.skills || []).length > 0);
console.log(`  workers: ${workers.length}`);
console.log(`  preloaded with >=1 skill: ${withSkills.length}`);
const noSkill = workers.filter((m) => !(m.skills || []).length);
if (noSkill.length) for (const m of noSkill) console.log(`  MISSING SKILLS: ${m.name}`);

console.log('\n=== authority recorded ===');
for (const level of ['senior', 'head', 'worker']) {
  const n = org.members.filter((m) => m.level === level && m.authority).length;
  const total = org.members.filter((m) => m.level === level).length;
  console.log(`  ${level}: ${n}/${total} carry an authority block`);
}

const ok = withSkills.length === workers.length;
console.log(`\n${ok ? 'SKILL PRELOAD COMPLETE' : 'SKILL PRELOAD INCOMPLETE'}`);
process.exit(ok ? 0 : 1);