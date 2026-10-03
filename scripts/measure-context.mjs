/**
 * Measure what each context builder actually costs.
 *
 * The chat prompt was measured at 32,561 tokens against an 8,000 TPM provider
 * limit, which fails every tool-using request with a bare 413. Before trimming
 * anything, MEASURE the parts - a trim that removes the cheap builders and keeps
 * the expensive ones would look like work and change nothing.
 *
 * Run: node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/measure-context.mjs
 */
import { CONFIG } from '@/lib/config';
import {
  brandContext, capabilitiesContext, projectsContext, codebaseContext,
  pcpitstopContext, marketingBrainContext, schedulePipelineContext,
  competitorMatrixContext, marketingPlaybookContext, readRaw, primeKnowledge,
} from '@/lib/knowledge';
import { marketContext, readMarket } from '@/lib/market';
import { modelIntelContext } from '@/lib/modelIntel';
import { webIntelContext } from '@/lib/webIntel';
import { CAPABILITIES, CAPABILITIES_COMPACT, GENIE_TOOLS, genieSystemHeader } from '@/lib/genieTools';

await primeKnowledge().catch(() => {});

const approxTokens = (s) => Math.ceil(String(s || '').length / 4);

const parts = [
  ['genieSystemHeader FULL', genieSystemHeader()],
  ['genieSystemHeader COMPACT', genieSystemHeader({ compact: true })],
  ['  CAPABILITIES full', CAPABILITIES],
  ['  CAPABILITIES compact', CAPABILITIES_COMPACT],
  ['  GENIE_TOOLS spec (standalone)', JSON.stringify(GENIE_TOOLS)],
  ['brandContext', brandContext()],
  ['marketContext', marketContext()],
  ['capabilitiesContext', capabilitiesContext()],
  ['projectsContext', projectsContext()],
  ['codebaseContext', codebaseContext()],
  ['pcpitstopContext', pcpitstopContext()],
  ['marketingBrainContext', marketingBrainContext()],
  ['schedulePipelineContext', schedulePipelineContext()],
  ['competitorMatrixContext', competitorMatrixContext()],
  ['marketingPlaybookContext', marketingPlaybookContext()],
  ['modelIntelContext (DROPPED)', modelIntelContext()],
  ['webIntelContext (DROPPED)', webIntelContext()],
  ['knowledge entries', `${readRaw().length} entries`],
];

const rows = parts.map(([name, v]) => [name, String(v || '').length, approxTokens(v)]);
rows.sort((a, b) => b[1] - a[1]);

const totalChars = rows.reduce((s, r) => s + r[1], 0);
console.log('\n=== CONTEXT BUDGET (approximate, 1 token ~= 4 chars) ===');
console.log('  part                        chars      ~tokens   share');
for (const [name, chars, tok] of rows) {
  const share = totalChars ? ((chars / totalChars) * 100).toFixed(1) : '0.0';
  console.log(`  ${name.padEnd(26)} ${String(chars).padStart(7)} ${String(tok).padStart(10)}   ${share.padStart(5)}%`);
}
console.log(`  ${'TOTAL'.padEnd(26)} ${String(totalChars).padStart(7)} ${String(approxTokens(totalChars)).padStart(10)}`);
console.log(`\n  ollama model      : ${CONFIG.ollamaModel}`);
console.log(`  provider          : ${CONFIG.llmProvider}`);
console.log('  A 14b model on a 16GB card handles ~8k comfortably, ~16k slowly.');
console.log('  Anything past that should be fetched via a tool, not preloaded.');
