/**
 * partnerships.js — partnership scout pipeline.
 *
 * Priority 2: brand-aware marketing + partnership scout with immediate CTA.
 * For a sole trader with no company/VAT registration and limited credit,
 * traditional lending is closed — but OEM partnership programs, ambassadors
 * and free-to-us finance/client-financing options are real, zero-cost routes.
 *
 * This module:
 *  1. Maintains a target partnership list (salvaged from docs/financing-plan.md).
 *  2. Tracks outreach status per partner (new → prepared → sent → replied).
 *  3. Generates on-brand intro/application copy for each partner.
 *  4. Files the whole pipeline so the Genie/dashboard can drive it to a CTA.
 *
 * State: .local/partnerships.json
 */

import fs from 'node:fs';
import path from 'node:path';
import { brandProofContext } from './brandProof.js';
import { dataFile } from './config.js';
import { asciiSafe } from './text.js';

const STATE_FILE = () => dataFile('partnerships.json');

/**
 * Curated, current (2026) partnership / funding targets for a UK sole trader
 * with limited credit. Each entry carries the source note from the financing
 * research so the copy stays accurate and specific.
 */
export const PARTNERSHIP_TARGETS = [
  {
    id: 'intel-partner-alliance',
    name: 'Intel Partner Alliance (fastest OEM badge)',
    type: 'partnership',
    channel: 'oem',
    cta: 'Join Now on intel.com -> Intel Partner Alliance (Partner tier, free)',
    note: 'Free to join. Needs valid business website + @pctechguyonline.com email; ~3 business day review; accept T&C within 45 days. Unlocks Partner University, Solutions Marketplace, Marketing Studio, co-marketing assets, points/rewards + Intel badge. Zero purchase threshold at Partner tier.',
    url: 'https://www.intel.com/content/www/us/en/partner-alliance/overview.html',
  },
  {
    id: 'amd-partner-network',
    name: 'AMD Partner Network (Sell Partner)',
    type: 'partnership',
    channel: 'oem',
    cta: 'Complete the APN application on amd.com',
    note: 'AMD Partner Network - join as Sell Partner (system builder/VAR). APN portal: marketing assets, sales tools, campaign kits, seed systems, POC support, MDF, AMD Partner Rewards points. Requires business info + NDA. 5-star partner program per CRN.',
    url: 'https://www.amd.com/en/partner/partner-network.html',
  },
  {
    id: 'nvidia-select-builder',
    name: 'NVIDIA Select Builder / NPN',
    type: 'partnership',
    channel: 'oem',
    cta: 'Register via NVIDIA partner self-registration + contact EMEA system-builder channel',
    note: 'NVIDIA Select Builder (system integrators/builders) + NVIDIA Partner Network Registered tier. Licensed NVIDIA logo use on qualifying builds, co-op marketing funds (discretionary), sales/marketing tools. Buy boards via approved Solution Providers (UK distributors). HBS-documented program built for small system builders.',
    url: 'https://www.nvidia.com/en-us/about-nvidia/partners/',
  },
  {
    id: 'corsair-ambassador',
    name: 'Corsair Gaming Ambassador',
    type: 'partnership',
    channel: 'oem',
    cta: 'Apply via the Corsair Gaming Ambassador form (grin.live)',
    note: 'Creator scheme: early product drops, content opportunities, creator shoutouts, commission via own affiliate link. Applies via corsair.grin.live/ambassadorapplication. Also Corsair Channel Partner & Reseller program (deal registration, dedicated support). Corsair parts in nearly every build we quote.',
    url: 'https://corsair.grin.live/ambassadorapplication',
  },
  {
    id: 'nzxt-system-partner',
    name: 'NZXT System Partner Program',
    type: 'partnership',
    channel: 'oem',
    cta: 'Apply to be a UK System Partner (Powered by NZXT)',
    note: 'Since Q1 2025 NZXT sells EU gaming PC products ONLY through local system partners/specialists. Exact fit for a UK custom builder: genuine NZXT components builds + local support, NZXT directs gamers to partners. Apply via partner page; marketing@nzxt.com for sponsorship-style enquiries.',
    url: 'https://www.nzxt.com/pages/system-partner-program',
  },
  {
    id: 'asus-partner-alliance',
    name: 'ASUS Partner Alliance + Awin affiliate',
    type: 'partnership',
    channel: 'oem',
    cta: 'Join ASUS affine Awin (UK) + apply Partner Alliance; request product loans',
    note: 'ASUS Partner Alliance (business/commercial) + Systems Reseller via authorised distributors. ASUS affiliate on Awin (1% default commission, 30-day cookie, PRODUCT LOANS for select partners - hardware in hand for zero cash). ROG channel via ASUS UK distributors.',
    url: 'https://www.asus.com/uk/',
  },
  {
    id: 'msi-partner-portal',
    name: 'MSI Partner Portal + UK channel',
    type: 'partnership',
    channel: 'oem',
    cta: 'Register partner.msi.com; UK via ukdps@msi.com',
    note: 'MSI Partner Portal (partner.msi.com) + Reseller Authorisation per region. UK contact ukdps@msi.com. MSI UK eShop affiliate on Impact for content links. MSI GPUs/motherboards appear in many recommended builds.',
    url: 'https://partner.msi.com/',
  },
  {
    id: 'gigabyte-aorus',
    name: 'Gigabyte / Aorus (via distributors)',
    type: 'partnership',
    channel: 'oem',
    cta: 'Formalise via UK distributor channel (CCL/Box/eBuyer) + UK channel contact',
    note: 'No public self-serve builder program found (2026 research); Gigabyte UK runs via authorised distributors + key channel accounts (LinkedIn confirms UK channel managers covering motherboards/GFX/storage/monitors). Gigabyte boards (A520M, B860-I) already in top-seller quotes.',
    url: 'https://www.gigabyte.com/WheretoBuy/Consumer',
  },
  {
    id: 'hyperx-creator',
    name: 'HyperX Creator / Ambassador',
    type: 'partnership',
    channel: 'oem',
    cta: 'Apply to the HyperX creator program',
    note: 'Peripherals partnership for UK PC creators/builders.',
    url: 'https://www.hyperx.com',
  },
  {
    id: 'start-up-loan',
    name: 'Start Up Loan (British Business Bank)',
    type: 'funding',
    channel: 'gov',
    cta: 'Apply online via the Start Up Loans portal',
    note: 'GBP 500 - 25,000 at ~7.5% fixed over 1-5 years. Sole traders eligible. Poor credit is not an automatic block — only bankruptcy/IVA/DRO rules you out.',
    url: 'https://www.startuploans.co.uk',
  },
  {
    id: 'local-growth-hub',
    name: 'Local Growth Hub (replaced LEPs)',
    type: 'support',
    channel: 'gov',
    cta: 'Book a free business adviser session',
    note: 'Free-to-use Government-funded business support. Best first stop for a sole trader; grants and signposting.',
    url: 'https://www.businesssupport.gov.uk',
  },
  {
    id: 'paypal-pay-in-3',
    name: 'PayPal Pay in 3 (client finance)',
    type: 'client-finance',
    channel: 'fintech',
    cta: 'Enable Pay in 3 in the PayPal dashboard',
    note: 'Free-to-us instant client financing at checkout. No credit checks on the merchant. Highest-impact free finance for buyers.',
    url: 'https://www.paypal.com/uk/business/buy-now-pay-later',
  },
  {
    id: 'klarna',
    name: 'Klarna Pay Later (UK)',
    type: 'client-finance',
    channel: 'fintech',
    cta: 'Apply for Klarna at your PSP/acquirer',
    note: 'Free-to-merchant BNPL option at checkout; funded by merchant fees only. Explore rates.',
    url: 'https://www.klarna.com/uk/business/',
  },
  {
    id: 'amazon-associates',
    name: 'Amazon Associates (affiliate)',
    type: 'affiliate',
    channel: 'affiliate',
    cta: 'Activate the existing Associates tag on shop links',
    note: 'Existing PartnerTag already in suppliers.js. Adds small % back on component links in content.',
    url: 'https://affiliate-program.amazon.co.uk',
  },
  {
    id: 'overclockers-affiliate',
    name: 'Overclockers UK affiliate',
    type: 'affiliate',
    channel: 'affiliate',
    cta: 'Apply to the OCUK affiliate program',
    note: 'PC-component retail affiliate program (UK builder/tech sites).',
    url: 'https://www.overclockers.co.uk',
  },
  {
    id: 'scan-affiliate',
    name: 'Scan / eBuyer referral',
    type: 'affiliate',
    channel: 'affiliate',
    cta: 'Check Scan partner/referral scheme for tech creators',
    note: 'UK tech retail referral routes for builders.',
    url: 'https://www.scan.co.uk',
  },
  {
    id: 'british-business-bank-grants',
    name: 'British Business Bank grant signposting',
    type: 'funding',
    channel: 'gov',
    cta: 'Check the BBB match-funding/grant finder',
    note: 'Government-backed loan/grant support for small businesses. Worth recurring checks.',
    url: 'https://www.british-business-bank.co.uk',
  },
  {
    id: 'awin-publisher',
    name: 'Awin publisher network (UK price feeds)',
    type: 'affiliate',
    channel: 'affiliate',
    cta: 'Nudge pending applications once reviews slip past ~1 week',
    note: 'Publisher account 2850823 (pctechguyonline), userOwner. API token verified live 2026-10-24 (GET /accounts 200). 5 programmes approved: Alphacores, PCHUB.UK, CJS CD Keys, Amazon Sellers UK, GMKtec US. 11 applications PENDING for the pctechguy.app feed set: Scan, Overclockers UK, Currys, Box.co.uk, Laptops Direct, ASUS UK, AO.com, Inside Tech, Back Market. Feed lane needs the separate Product-Data access key (Awin > Product Data) once approvals land. Keys in pc-builder .env + .local/stack-secrets.env.',
    url: 'https://ui.awin.com',
  },
  {
    id: 'partnerize-network',
    name: 'Partnerize publisher network',
    type: 'affiliate',
    channel: 'affiliate',
    cta: 'Simon: finish signup/profile in console.partnerize.com (company + website details)',
    note: 'User 1110l47236 (pctguk, info@pctechguyonline.com) created 2026-10-24; HTTP Basic pair verified live (GET /user/{id} 200). Publisher entity does not exist yet via API (v2 discovery publisher not found) - profile setup must be completed in the console before applications and feeds are touchable. Keys in pc-builder .env + .local/stack-secrets.env.',
    url: 'https://console.partnerize.com',
  },
];

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE(), 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return {};
  }
}

function writeState(st) {
  try {
    fs.mkdirSync(path.dirname(STATE_FILE()), { recursive: true });
    fs.writeFileSync(STATE_FILE(), JSON.stringify(st, null, 2), 'utf8');
  } catch {}
}

function ensureState() {
  const st = readState();
  if (!Array.isArray(st.partners)) {
    st.partners = PARTNERSHIP_TARGETS.map((p) => ({
      ...p,
      status: 'new',
      firstTouchedAt: null,
      lastActivityAt: null,
      notes: '',
      outreachCount: 0,
    }));
    writeState(st);
  }
  return st;
}

/** List all partnership targets with outreach status. */
export function readPartnerships() {
  return ensureState();
}

/** Mark a partner as prepared/sent/replied with a tailored note. */
export function updatePartnership(id, patch = {}) {
  const st = ensureState();
  const partner = st.partners.find((p) => p.id === id);
  if (!partner) return { ok: false, error: `Unknown partner "${id}".` };
  Object.assign(partner, patch, {
    lastActivityAt: new Date().toISOString(),
  });
  if (!partner.firstTouchedAt) partner.firstTouchedAt = new Date().toISOString();
  if (patch.status === 'sent' || patch.status === 'replied') partner.outreachCount = (partner.outreachCount || 0) + 1;
  writeState(st);
  return { ok: true, partner };
}

/**
 * Generate on-brand intro / application copy for a partner.
 * Falls back to a solid template if the LLM is unavailable.
 */
export async function generatePartnershipCopy(partner) {
  const ref = brandProofContext();
  const name = partner.name || 'your program';
  const url = partner.url || '';
  const note = partner.note || '';

  let copy;
  try {
    const { generateText } = await import('./llm');
    copy = await generateText({
      system: `You are the outreach assistant for pctechguyonline.com, a UK custom gaming PC builder (sole trader). Write a short, warm, credible outreach message to apply for a partnership/funding/finance program. UK English. No corporate jargon. Be genuine and specific about being a UK custom builder, the 100% 5-star reputation and a clear CTA to reply. ${ref}`,
      prompt: `Partner target: ${name}
Program detail: ${note}
Link: ${url}

Write a 50-70 word outreach message:
- Why we're a good fit (UK custom gaming PC builder, sole trader, 100% 5-star reputation)
- What we're applying for / asking for
- ONE clear CTA (reply / apply / book a call)
Keep it warm and human.`,
      temperature: 0.75,
      maxTokens: 260,
    });
  } catch {
    copy = '';
  }

  return asciiSafe(copy && copy.trim().length > 15 ? copy : templateCopy(partner));
}

function templateCopy(partner) {
  const name = partner.name || 'your program';
  const url = partner.url || '';
  return `Hi ${name} team,

We're pctechguyonline.com, a UK custom gaming PC builder (sole trader) with a 100% 5-star reputation. We'd love to apply for / discuss ${name}. We build photo-real, honest, quality machines for UK gamers and streamers, and we're ready to work with you. See ${url} and reply to this message to take it forward.

Best,
PCTechGuy`;
}

/** Summary for the dashboard / Genie: what's prepped, sent, awaiting reply. */
export function partnershipsSummary() {
  const st = ensureState();
  const byStatus = st.partners.reduce((a, p) => ({ ...a, [p.status]: (a[p.status] || 0) + 1 }), {});
  return {
    total: st.partners.length,
    byStatus,
    pipeline: st.partners.map((p) => ({ id: p.id, name: p.name, type: p.type, status: p.status, cta: p.cta, url: p.url })),
  };
}

export function partnershipsState() {
  return ensureState();
}

export default { readPartnerships, updatePartnership, generatePartnershipCopy, partnershipsSummary };