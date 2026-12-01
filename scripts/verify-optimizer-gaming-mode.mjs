// PROVES the Gaming Mode handler behaves, without launching Electron.
//
// main.js is not importable here (it builds a whole app at require time), so the
// same three claims are pinned against the real source text plus the real
// PowerShell-free HAGS reader: the endpoint exists, it is tier-gated on 'fps', it
// never writes the HAGS registry value, and its own disclaimer says what it does
// not do.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const ROOT = 'C:/Users/simon/OneDrive/PCTECHGUY/pctg-system optimizer/pctg-optimizer';
const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
const preload = fs.readFileSync(path.join(ROOT, 'preload.js'), 'utf8');
const renderer = fs.readFileSync(path.join(ROOT, 'app/renderer.js'), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'app/index.html'), 'utf8');

const start = main.indexOf("ipcMain.handle('pctg:gaming-mode'");
assert.ok(start > 0, 'the pctg:gaming-mode handler must exist');
const handler = main.slice(start, main.indexOf('});', main.indexOf('return {', start)));

// 1. Tier gate: it must refuse anyone without the fps entitlement, and it must use
//    the same gate the rest of the app uses (NOT a hand-rolled tier check).
assert.ok(/if \(!hasAccess\('fps'\)\)/.test(handler), 'Gaming Mode must gate on hasAccess("fps")');
assert.ok(!/activeTier === 'admin'/.test(handler), 'no admin short-circuit may reappear');
assert.ok(!/activeTier\s*!==\s*'pro'/.test(handler), 'it must not be Pro-only beyond what hasAccess says');

// 2. HAGS IS REPORTED, NEVER WRITTEN. This is the load-bearing safety property:
//    a silent HAGS toggle needs a reboot and regresses on some older drivers.
const hagsFn = main.slice(main.indexOf('function readHagsState()'), main.indexOf('ipcMain.handle(\'pctg:gaming-mode\''));
assert.ok(/execFileSync\('reg\.exe'/.test(hagsFn), 'HAGS must be read with reg.exe');
// The first version of this assertion looked for the subcommand as `, 'add'` and
// so MISSED a real mutation written as `['add', ...]`, which then passed green.
// Match the array form as well, and match the /f (force write) flag.
assert.ok(
  !/execFileSync\(\s*['"]reg\.exe['"]\s*,\s*\[?\s*['"](add|delete|regdelete|copy|import|restore)['"]/i.test(hagsFn),
  'HAGS must never be written - no reg.exe add/delete in the reader'
);
assert.ok(!/\/f\b/.test(hagsFn.replace(/\/\/.*$/gm, '')), 'no force-write /f flag in the HAGS reader');
assert.ok(!/set\s+HKLM/i.test(hagsFn), 'no registry write to the GraphicsDrivers key');
assert.ok(/enabled === 2|value === 2|=== 2/.test(hagsFn), 'HAGS state must be derived from HwSchMode');

// 3. Startup changes are opt-in and reversible.
assert.ok(/disableStartup = false/.test(main.slice(start, start + 400)), 'disableStartup must default to false');
assert.ok(/setStartupAppEnabled\(item\.id, false\)/.test(handler), 'the only startup write allowed is a reversible disable');

// 4. The disclaimer must exist and must not promise frames.
assert.ok(/disclaimer:/.test(handler), 'the response must carry a disclaimer');
const disclaimer = /disclaimer:\s*\n?\s*'([^']+)'/.exec(handler);
assert.ok(disclaimer, 'disclaimer text must be present');
assert.ok(/does not increase your frame rate|not increase/i.test(disclaimer[1]), 'the disclaimer must state it does not raise FPS');

// 5. Unreadable state must be reported, never swallowed.
assert.ok(/notChecked/.test(handler), 'anything that could not be checked must be reported');

// 6. The bridge and the UI are wired, with the opt-in checkbox OFF by default.
assert.ok(/runGamingMode: \(options\) => ipcRenderer\.invoke\('pctg:gaming-mode'/.test(preload), 'preload must expose runGamingMode');
assert.ok(/btn-gaming-mode/.test(renderer) && /runGamingMode/.test(renderer), 'the renderer must wire the button');
assert.ok(/id="btn-gaming-mode"/.test(html), 'the button must exist in the UI');
assert.ok(/id="gaming-disable-startup"\s*\/?>/.test(html), 'the startup opt-in checkbox must exist');
assert.ok(
  !/id="gaming-disable-startup"[^>]*\bchecked\b/.test(html),
  'the startup opt-in checkbox must NOT be checked by default - disabling launchers is the customer decision, not ours'
);
assert.ok(/gaming-disclaimer/.test(html), 'the visible disclaimer must be in the UI, not only in the response');

console.log('PASS Gaming Mode: tier-gated on fps, reports HAGS without writing it, startup changes opt-in and reversible, disclaimer visible, and anything unreadable is reported.');