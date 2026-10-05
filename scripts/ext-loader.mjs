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
import { pathToFileURL, fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const SRC = path.join(ROOT, 'src');

/** Try the path as given, then with each of node's common JS extensions. */
function resolveWithExtensions(base) {
  const candidates = [
    base,
    path.join(base, 'index.js'),
    `${base}.js`,
    `${base}.mjs`,
    `${base}.jsx`,
    `${base}.ts`,
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return { url: pathToFileURL(candidate).href, shortCircuit: true };
    }
  }
  // null means "no such file", which is NOT the same as node's resolution result.
  // The caller must fall through to nextResolve rather than returning this: a
  // loader that returns null from resolve() throws ERR_INVALID_RETURN_VALUE
  // instead of the clearer ERR_MODULE_NOT_FOUND.
  return null;
}

export function resolve(specifier, context, nextResolve) {
  // Intercept the bare "@/..." alias. Everything else passes through to node's
  // normal resolution (node: builtins, npm packages, relative paths).
  if (specifier.startsWith('@/')) {
    const hit = resolveWithExtensions(path.join(SRC, specifier.slice(2)));
    if (hit) return hit;
    // Nothing matched. Fall through so node raises its own clear error.
  }

  // Extensionless RELATIVE imports too: '@/lib/auth' is reached through
  // src/lib/apiUtils.js as './auth', which is not an "@/" specifier at all.
  // Next's bundler resolves those; plain node does not. Missing this made the
  // proofs die on ERR_MODULE_NOT_FOUND partway through, discarding every
  // assertion that had already passed.
  if (specifier.startsWith('./') || specifier.startsWith('../')) {
    const parentPath = context.parentURL ? fileURLToPath(context.parentURL) : null;
    if (parentPath) {
      const abs = path.resolve(path.dirname(parentPath), specifier);
      const hit = resolveWithExtensions(abs);
      if (hit) return hit;
    }
  }

  // "next/server" is a directory import that only Next's own bundler resolves.
  // Proof scripts import REAL route modules, and route modules import this at
  // module scope, so plain node needs the explicit file or the route's exports
  // can never be tested: it throws ERR_MODULE_NOT_FOUND before any assertion runs.
  //
  // This is not cosmetic. Without it verify-tiktok-ux.mjs exits 1 on the import
  // and the 113 passing assertions before it are discarded - a green-looking run
  // that is actually a broken harness. Anything relying on this import needs the
  // route loaded, not stubbed.
  if (specifier === 'next/server') {
    const explicit = path.join(ROOT, 'node_modules', 'next', 'server.js');
    if (existsSync(explicit)) {
      return { url: pathToFileURL(explicit).href, shortCircuit: true };
    }
  }

  // Nothing matched. Let node raise its normal, clearer resolution error rather
  // than inventing a path here.
  return nextResolve(specifier, context);
}
