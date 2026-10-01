/*
 * Node ESM resolve hook: retry extensionless relative specifiers with '.js', and
 * map the bundler's "@/" path alias onto src/.
 *
 * The app's modules import each other as './config', './durable.js' and
 * '@/lib/tts' - a mix. Next and webpack resolve both; raw Node ESM does not, and
 * fails with ERR_MODULE_NOT_FOUND. Rather than change the import style across the
 * codebase for the benefit of a test, this hook teaches Node the resolution the
 * bundler already does.
 *
 * Test-only. Nothing in src/ imports this.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const ROOT = process.cwd();
const SRC = path.join(ROOT, 'src');

export async function resolve(specifier, context, nextResolve) {
  // Next path alias: "@/lib/x" -> "<root>/src/lib/x"
  if (specifier.startsWith('@/')) {
    const base = pathToFileURL(path.join(SRC, specifier.slice(2)));
    for (const ext of ['', '.js', '/index.js']) {
      const candidate = new URL(base.href + ext);
      if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
    }
  }

  try {
    return await nextResolve(specifier, context);
  } catch (err) {
    const rel = specifier.startsWith('.') || specifier.startsWith('/');
    if (!rel) throw err;
    const parentPath = context.parentURL ? fileURLToPath(context.parentURL) : ROOT;
    const base = new URL(specifier, `file://${parentPath.replace(/\\/g, '/')}`);
    for (const ext of ['.js', '.json', '/index.js']) {
      const candidate = new URL(base.href + ext);
      if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
    }
    throw err;
  }
}