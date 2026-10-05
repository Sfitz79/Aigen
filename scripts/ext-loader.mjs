/**
 * ESM loader that resolves the "@/" path alias used throughout src/.
 *
 * MISSING FROM THE REPO as of 2026-10-04 - several proof scripts
 * (verify-tiktok-ux.mjs, and previously verify-auth-gate.mjs) document an
 * invocation like:
 *
 *   node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/verify-tiktok-ux.mjs
 *
 * Without this file those proofs cannot run at all, which means a passing
 * "TIKTOK UX PROOF PASSED" cannot be reproduced or trusted. Restored so the
 * verification lane works again.
 *
 * Next.js maps "@/" to the project root's src/ directory (see jsconfig.json /
 * tsconfig.json paths). This loader does the same thing for plain node, so the
 * proofs exercise the REAL modules rather than a copy.
 */
import { pathToFileURL } from 'node:url';
import { existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const SRC = path.join(ROOT, 'src');

export function resolve(specifier, context, nextResolve) {
  // Only intercept the bare "@/..." alias and let everything else pass through
  // to node's normal resolution (node: builtins, npm packages, relative paths).
  if (!specifier.startsWith('@/')) {
    return nextResolve(specifier, context);
  }

  const rest = specifier.slice(2);
  const candidates = [
    path.join(SRC, rest),
    path.join(SRC, rest, 'index.js'),
    `${path.join(SRC, rest)}.js`,
    `${path.join(SRC, rest)}.mjs`,
    `${path.join(SRC, rest)}.jsx`,
    `${path.join(SRC, rest)}.ts`,
  ];

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return { url: pathToFileURL(candidate).href, shortCircuit: true };
    }
  }

  // Nothing matched. Let node raise its normal, clearer resolution error rather
  // than inventing a path here.
  return nextResolve(specifier, context);
}
