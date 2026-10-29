#!/usr/bin/env node
/**
 * Gate: one-click lead handoff (R&D finding 28f9a9a1cb) must link to the RIGHT
 * person or to nobody at all, and must never put an invented price or spec in a
 * prefilled message.
 *
 * The fail-closed rule is the important one: a wa.me link built from a number we
 * could not confidently internationalise opens an empty chat or a stranger's phone,
 * which is worse than showing no button.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  normalisePhone,
  isValidEmail,
  handoffMessage,
  whatsappHref,
  emailHref,
  handoffOptions,
} from '../src/lib/leadHandoff.js';

let failures = 0;
const ok = (msg) => console.log(`  PASS  ${msg}`);
const bad = (msg) => {
  failures += 1;
  console.log(`  FAIL  ${msg}`);
};
const eq = (actual, expected, label) => {
  if (String(actual) === String(expected)) ok(`${label} -> ${actual}`);
  else bad(`${label}: expected ${expected}, got ${actual}`);
};

// --- phone normalisation ---------------------------------------------------
eq(normalisePhone('07933 101083'), '447933101083', 'UK national mobile');
eq(normalisePhone('+44 7933 101083'), '447933101083', 'UK international with spaces');
eq(normalisePhone('0044 7933 101083'), '447933101083', '00-prefixed international');
eq(normalisePhone('(07933) 101-083'), '447933101083', 'punctuated national');
if (normalisePhone('') === null) ok('empty phone -> null (no link invented)');
else bad('empty phone produced a number');
if (normalisePhone('12345') === null) ok('too-short phone -> null');
else bad('a 5-digit number was accepted as international');
if (normalisePhone('not a number') === null) ok('non-numeric phone -> null');
else bad('"not a number" produced a number');

// --- email -----------------------------------------------------------------
if (isValidEmail('info@pctechguyonline.com')) ok('valid email accepted');
else bad('a real email was rejected');
for (const junk of ['', 'nope', 'a@b', 'a b@c.com', 'a@b..com, c@d.com']) {
  if (!isValidEmail(junk)) ok(`invalid email rejected: "${junk}"`);
  else bad(`invalid email accepted: "${junk}"`);
}

// --- links -----------------------------------------------------------------
const lead = { name: 'Alex Smith', phone: '07933 101083', email: 'alex@example.co.uk', budget: 1500 };
const wa = whatsappHref(lead);
if (wa && wa.startsWith('https://wa.me/447933101083?text=')) ok('WhatsApp link targets the international number');
else bad(`WhatsApp link wrong: ${wa}`);
if (wa && !/ /.test(wa.split('?text=')[1])) ok('the prefilled text is fully URL-encoded');
else bad('the prefilled text contains raw spaces');

const mail = emailHref(lead);
if (mail && mail.startsWith('mailto:alex@example.co.uk?subject=') && mail.includes('&body=')) ok('email link carries subject and body');
else bad(`email link wrong: ${mail}`);

if (whatsappHref({ phone: 'junk' }) === null) ok('unusable phone produces no WhatsApp link');
else bad('a WhatsApp link was invented from a junk number');
if (emailHref({ email: 'junk' }) === null) ok('invalid email produces no mail link');
else bad('a mail link was invented from a junk email');

// --- message integrity -----------------------------------------------------
const withBudget = handoffMessage(lead);
const noBudget = handoffMessage({ name: 'Sam' });
if (withBudget.includes('£1,500')) ok('only the LEAD OWN budget is echoed (£1,500)');
else bad(`the lead's own budget is missing from the message: ${withBudget}`);
if (!/£/.test(noBudget)) ok('no price is quoted when the lead gave no budget');
else bad(`a price appeared without a budget: ${noBudget}`);
const banned = [/FPS/i, /\bRTX\b/i, /\bDDR5\b/i, /%|per cent|percent/i, /\bsave £/i, /\bdiscount/i];
const invented = banned.filter((re) => re.test(withBudget) || re.test(noBudget));
if (!invented.length) ok('no invented spec, performance or discount claim in either message');
else bad(`invented claim(s) in the prefilled message: ${invented.map(String).join(', ')}`);
if (/2-year warranty/.test(withBudget) && /free build and testing/.test(withBudget)) {
  ok('the two standing brand promises (2-year warranty, free build and testing) are present');
} else {
  bad('the standing brand promises are missing from the message');
}
if (handoffMessage({ name: '' }).startsWith('Hi there,')) ok('a nameless lead still gets a usable greeting');
else bad('a nameless lead produced a broken greeting');

// --- options + missing reasons --------------------------------------------
const full = handoffOptions(lead);
if (full.options.length === 2 && full.missing.length === 0) ok('a lead with phone + email gets both channels');
else bad(`expected 2 channels with no gaps, got ${JSON.stringify(full)}`);
const phoneOnly = handoffOptions({ phone: '07933 101083' });
if (phoneOnly.options.length === 1 && phoneOnly.missing.some((m) => /no email/.test(m))) {
  ok('a phone-only lead gets WhatsApp and an explicit "no email" reason');
} else {
  bad(`phone-only lead reporting is wrong: ${JSON.stringify(phoneOnly)}`);
}
const none = handoffOptions({});
if (!none.options.length && none.missing.length === 2) ok('a lead with no contact data gets no buttons and two reasons');
else bad(`empty lead reporting is wrong: ${JSON.stringify(none)}`);

// --- the panel actually uses it -------------------------------------------
const panel = fs.readFileSync(path.join(process.cwd(), 'src/components/studio/panels/CRMPanel.js'), 'utf8');
if (/from '\.\.\/\.\.\/\.\.\/lib\/leadHandoff'/.test(panel) && /<LeadHandoff lead=\{lead\} \/>/.test(panel)) {
  ok('CRMPanel renders the handoff for every lead');
} else {
  bad('CRMPanel does not import/render the handoff - the finding is not actually shipped');
}
if (!/onContacted/.test(panel)) ok('opening a chat never auto-writes the "contacted" status');
else bad('a click is still recorded as "contacted", which is an unverified claim');

console.log('');
if (failures === 0) {
  console.log('LEAD HANDOFF PROOF PASSED');
  process.exitCode = 0;
} else {
  console.log(`LEAD HANDOFF PROOF FAILED — ${failures} problem(s)`);
  process.exitCode = 1;
}
