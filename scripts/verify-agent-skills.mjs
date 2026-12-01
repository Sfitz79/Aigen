import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listAgentSkills, readAgentSkill, agentSkillsContext } from '../src/lib/agentSkills.js';

const originalRoot = process.env.AIGEN_SKILLS_DIR;
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'aigen-skills-proof-'));
const root = path.join(temporary, 'skills');
fs.mkdirSync(root);
process.env.AIGEN_SKILLS_DIR = root;
try {
  const skill = path.join(root, 'example-source');
  fs.mkdirSync(path.join(skill, 'references'), { recursive: true });
  fs.writeFileSync(path.join(skill, 'SKILL.md'), '---\nname: example\ndescription: >-\n  A folded workflow\n  description for marketing.\n---\nRead references/guide.md.\n');
  fs.writeFileSync(path.join(skill, 'references', 'guide.md'), 'x'.repeat(40000) + '\nEnd of full reference.');
  fs.writeFileSync(path.join(skill, 'script.ps1'), 'throw "A skill reader must never execute this script"');
  fs.writeFileSync(path.join(skill, '.env'), 'PRIVATE_FIXTURE_ONLY=hidden');
  fs.mkdirSync(path.join(root, 'malformed'));
  fs.writeFileSync(path.join(root, 'malformed', 'SKILL.md'), 'Missing metadata');
  fs.mkdirSync(path.join(root, 'second-source'));
  fs.writeFileSync(path.join(root, 'second-source', 'SKILL.md'), '---\nname: example\ndescription: Another example\n---\nSecond workflow.');

  const catalog = listAgentSkills({ query: 'marketing' });
  assert.equal(catalog.installed, 2);
  assert.equal(catalog.skills[0].id, 'example-source');
  assert.equal(catalog.skills[0].description, 'A folded workflow description for marketing.');
  assert.equal(catalog.issues.length, 1);
  assert.equal(listAgentSkills({ limit: 1 }).nextOffset, 1);
  assert.throws(() => readAgentSkill({ id: 'example' }), /ambiguous/);
  const main = readAgentSkill({ id: 'example-source' });
  assert(main.resources.includes('references/guide.md'));
  assert(!main.resources.includes('.env'));
  assert(readAgentSkill({ id: 'example-source', resource: 'script.ps1' }).content.includes('never execute'));
  const first = readAgentSkill({ id: 'example-source', resource: 'references/guide.md' });
  assert.equal(first.content.length, 6000);
  const second = readAgentSkill({ id: 'example-source', resource: 'references/guide.md', offset: first.nextOffset });
  assert.equal(second.offset, 6000);
  const tail = readAgentSkill({ id: 'example-source', resource: 'references/guide.md', offset: 39000 });
  assert(tail.content.endsWith('End of full reference.'));
  assert.equal(tail.nextOffset, null);
  for (const resource of ['../outside.txt', '.env', '/etc/passwd', 'C:/Windows/win.ini', 'references\\guide.md']) {
    assert.throws(() => readAgentSkill({ id: 'example-source', resource }));
  }
  const outside = path.join(temporary, 'outside');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'private.md'), 'Outside the skill');
  fs.symlinkSync(outside, path.join(skill, 'escape'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => readAgentSkill({ id: 'example-source', resource: 'escape/private.md' }), /outside/);
  assert(agentSkillsContext('marketing').includes('example-source'));
  process.env.AIGEN_SKILLS_DIR = path.join(temporary, 'missing');
  assert.equal(listAgentSkills().ok, false);
  assert(agentSkillsContext().includes('unavailable'));
  console.log('PASS: metadata, duplicate names, discovery, resource pagination, script read-only access, traversal, symlink escape and unavailable root.');
} finally {
  if (originalRoot === undefined) delete process.env.AIGEN_SKILLS_DIR;
  else process.env.AIGEN_SKILLS_DIR = originalRoot;
  // temporary is the exact directory created by mkdtemp above.
  fs.rmSync(temporary, { recursive: true, force: true });
}

const installed = listAgentSkills({ limit: 30 });
console.log(`Installed skills visible to this runtime: ${installed.installed}.`);
if (installed.installed) assert(installed.ok);
