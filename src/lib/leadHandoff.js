/**
 * One-click lead handoff (R&D finding 28f9a9a1cb).
 *
 * WHY IT EXISTS. The CRM lists leads with a status dropdown and a delete button, so
 * the only action available on a warm UK enquiry was to copy the number out by hand -
 * the pipeline could record a lead but not open a conversation with it. Every hour a
 * lead waits costs conversion, so the panel now offers WhatsApp and email in one click.
 *
 * RULES THIS FILE ENFORCES, because a wrong link is worse than no link:
 *   - a number that cannot be confidently turned into international format returns
 *     null and the UI renders NOTHING for it, rather than a wa.me link that opens an
 *     empty chat or the wrong person;
 *   - an invalid email returns null for the same reason;
 *   - the prefilled message contains no invented price, spec or promise. The only
 *     number it can ever quote is the lead's OWN recorded budget.
 */

/** Turn a UK-centric phone number into wa.me's expected international digits. */
export function normalisePhone(raw) {
  const input = String(raw || '').trim();
  if (!input) return null;
  const hadPlus = input.startsWith('+');
  const digits = input.replace(/[^\d]/g, '');
  if (!digits) return null;

  let out = digits;
  if (hadPlus) {
    out = digits;
  } else if (digits.startsWith('00')) {
    out = digits.slice(2);
  } else if (digits.startsWith('0')) {
    // UK national format: 07933 101083 -> 447933101083
    out = `44${digits.slice(1)}`;
  }

  // wa.me rejects anything outside this range, so refuse rather than guess.
  if (out.length < 8 || out.length > 15) return null;
  if (out.startsWith('0')) return null;
  return out;
}

export function isValidEmail(raw) {
  const email = String(raw || '').trim();
  if (!email || /[\s,;]/.test(email)) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

const firstNameOf = (name) => String(name || '').trim().split(/\s+/)[0] || 'there';

/**
 * The prefilled message. Deliberately short, UK English, and limited to facts that
 * are true of every build (2-year warranty, free build and testing). No FPS claim,
 * no price claim - the lead's own budget is the only figure it will ever echo.
 */
export function handoffMessage(lead = {}) {
  const name = firstNameOf(lead.name);
  const budget = Number(lead.budget || 0);
  const budgetLine = Number.isFinite(budget) && budget > 0
    ? ` You mentioned a budget of around £${budget.toLocaleString('en-GB')} - happy to work to that.`
    : '';
  return `Hi ${name}, thanks for your enquiry to PCTechGuy Online. Happy to help with your custom PC build - every system comes with a 2-year warranty plus free build and testing.${budgetLine} What will you mostly be playing, and is there anything you already know you want? Cheers, Simon - PCTechGuy Online`;
}

export function emailSubject(lead = {}) {
  return `Your custom PC enquiry - PCTechGuy Online`;
}

export function whatsappHref(lead = {}) {
  const number = normalisePhone(lead.phone);
  if (!number) return null;
  return `https://wa.me/${number}?text=${encodeURIComponent(handoffMessage(lead))}`;
}

export function emailHref(lead = {}) {
  const email = String(lead.email || '').trim();
  if (!isValidEmail(email)) return null;
  return `mailto:${email}?subject=${encodeURIComponent(emailSubject(lead))}&body=${encodeURIComponent(handoffMessage(lead))}`;
}

/**
 * What the panel should render for this lead. `missing` names the reason a channel
 * is unavailable so the UI can say so instead of showing a dead button.
 */
export function handoffOptions(lead = {}) {
  const options = [];
  const wa = whatsappHref(lead);
  if (wa) options.push({ kind: 'whatsapp', label: 'WhatsApp', href: wa });
  const mail = emailHref(lead);
  if (mail) options.push({ kind: 'email', label: 'Email', href: mail });
  const missing = [];
  if (!wa) missing.push(lead.phone ? 'phone number is not a usable international number' : 'no phone number');
  if (!mail) missing.push(lead.email ? 'email address does not look valid' : 'no email address');
  return { options, missing };
}
