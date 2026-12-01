/**
 * REGRESSION GUARD - product roots must resolve inside the container.
 *
 * MEASURED 2026-10-11: every product except `aigen` is listed by its Windows HOST
 * path (C:/Users/simon/OneDrive/PCTECHGUY/...) while the studio runs in a Linux
 * container. That made product-qc report four of five products unhealthy because it
 * could not SEE them, and the R&D app-engineer refuse every optimizer finding with
 * "area ... is not one of the 0 offered areas ()" - an empty file list reported as a
 * refusal to work. The mount in deployment/self-hosted/docker-compose.yml plus
 * productRoot() in src/lib/productControl.js are the two halves of the fix.
 *
 * This asserts the half that can silently regress without any error: if productRoot()
 * ever starts handing back a Windows path, or invents a directory that is not there,
 * the studio goes blind again and reports it as broken products.
 *
 * Run: node scripts/verify-product-root-mapping.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const mount = fs.mkdtempSync(path.join(os.tmpdir(), 'products-root-'));
const MOUNTED = 'pc-builder';
const UNMOUNTED = 'crimsoncore-os-advert';
fs.mkdirSync(path.join(mount, MOUNTED), { recursive: true });
fs.writeFileSync(path.join(mount, MOUNTED, 'package.json'), '{}');

const realPlatform = process.platform;
Object.defineProperty(process, 'platform', { value: 'linux', configurable: true });

const moduleUrl = pathToFileURL(path.join(process.cwd(), 'src', 'lib', 'productControl.js')).href;
const { productRoot } = await import(moduleUrl);

const HOST = 'C:/Users/simon/OneDrive/PCTECHGUY/';
const results = [];
const check = (name, pass) => results.push([name, pass]);

// 1. No env: the host path comes back untouched. In here it does not exist, which is
//    exactly what the existing reachability check reports as "not checkable here".
delete process.env.PCTG_PRODUCTS_ROOT;
check('no PCTG_PRODUCTS_ROOT: host path returned unchanged',
  productRoot({ root: HOST + MOUNTED }) === HOST + MOUNTED);

// 2. Env set and the tree mounted: the host path maps into the container.
process.env.PCTG_PRODUCTS_ROOT = mount;
check('mounted product maps to the container path',
  productRoot({ root: HOST + MOUNTED }) === path.join(mount, MOUNTED));

// 3. A product with no mounted tree must NOT be remapped to a directory that does
//    not exist. Falling back keeps it honestly "not checkable" instead of making a
//    missing tree look present.
check('unmounted product falls back rather than inventing a path',
  productRoot({ root: HOST + UNMOUNTED }) === HOST + UNMOUNTED);

// 4. aigen's own root is process.cwd(), not a Windows path - never remapped.
check('non-Windows root is left alone',
  productRoot({ root: '/app' }) === '/app');

// 5. Directory names containing a space still map (two of the four products).
const SPACED = 'pctg-system optimizer';
fs.mkdirSync(path.join(mount, SPACED), { recursive: true });
check('directory names containing a space map correctly',
  productRoot({ root: HOST + SPACED }) === path.join(mount, SPACED));

// 6. An empty product object must not throw - the checker must stay able to report.
let noThrow = true;
try { productRoot({}); } catch { noThrow = false; }
check('a product with no root does not throw', noThrow);

Object.defineProperty(process, 'platform', { value: realPlatform, configurable: true });
fs.rmSync(mount, { recursive: true, force: true });

let failed = 0;
for (const [name, pass] of results) {
  if (!pass) failed++;
  console.log((pass ? 'PASS' : 'FAIL') + '  ' + name);
}
console.log(`${results.length - failed}/${results.length} passed`);
if (failed) {
  console.error('\nThe studio can no longer see its product trees - product-qc and the');
  console.error('R&D app-engineer will report them as broken products.');
}
process.exit(failed ? 1 : 0);