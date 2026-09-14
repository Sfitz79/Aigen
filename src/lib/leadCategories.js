/**
 * leadCategories.js — lead categorisation for the Owner Portal.
 *
 * Every filed lead is sorted into one of the five revenue buckets so Simon can
 * see, at a glance, what side of the business each buyer is interested in:
 *   1. New PC build        (P1 core product — gaming/build/parts intent)
 *   2. PCTG local service  (hands-on services: repair, clean, setup, data)
 *   3. PC optimizer        (P2 software — slow/lag/FPS optimisation intent)
 *   4. PCTG Business       (office/business/workstation/commercial intent)
 *   5. Crimson OS          (P3 B2B suite — IT providers/managed fleets)
 *   6. Uncategorised       (fallback — kept visible, never dropped)
 *
 * Checks are ordered most-specific-first so a lead that mentions both CPU
 * parts (build) and a freeze (optimizer) lands on the highest-intent bucket.
 */

export const LEAD_CATEGORIES = [
  { id: 'new-pc-build', label: 'New PC build', short: 'build' },
  { id: 'pctg-local-service', label: 'PCTG local service', short: 'service' },
  { id: 'pc-optimizer', label: 'PC optimizer', short: 'optimizer' },
  { id: 'pctg-business', label: 'PCTG Business', short: 'business' },
  { id: 'crimson-os', label: 'Crimson OS', short: 'crimson' },
  { id: 'uncategorised', label: 'Uncategorised', short: 'other' },
];

const RULES = [
  {
    id: 'crimson-os',
    re: /(crimson|business\s*os|os\s*for\s*business|it\s*(provider|support|management|services)|fleet\s*management|remote\s*(management|support|deploy)|deploy(ing|ed)?\s*(software|os)|manage(ed|ing)?\s*(pcs?|computers?|endpoints?|devices?)|employee\s*computers|endpoints?|\brmm\b|\bsmb\b)/i,
  },
  {
    id: 'pctg-business',
    re: /(business\s*(pc|computer|laptop|desktop|workstation)|office\s*(pc|computer|laptop|desktop)|small\s*business|company\s*(pc|computers|workstations)|accounting|trading\s*pc|stock\s*(market|trading)|editor\s*pcs?|render\s*workstation|production\s*pc|work[\s-]*pc|commercial|for\s*work\b)/i,
  },
  {
    id: 'new-pc-build',
    re: /(gaming\s*(pc|desktop|rig|computer|build)|build(ing)?\s*(a\s*)?(pc|rig|desktop|system)|new\s*(gaming\s*)?pc|first\s*pc|pc\s*for\s*(gaming|editing|streaming|school|uni|studying|3d|work)|pre[\s-]?built|trade\s*pc|upgrad(e|ing)|recommend|which\s*(one|cpu|gpu|monitor)|\b(psu|gpu|cpu|ram|ssd|motherboard|mobo|monitor|cooler|rtx|g[rt]x|radeon|ryzen)\b|core\s*i\d|ddr[45]\b)/i,
  },
  {
    id: 'pc-optimizer',
    re: /(slow\s*(pc|computer|windows|startup|boot|performance)|lag(g(ing|y)?)?\b|fps|stutter(ing)?|freeze(s|ing)?|optimiz(e|ing|ation)|speed\s*up|startup\s*(times?|speed)|boot\s*(time|loop)|bloatware|performance\s*(issue|problem|boost))/i,
  },
  {
    id: 'pctg-local-service',
    re: /(repair|fix(ing)?\s*(my\s*|this\s*|the\s*|it\b)?|cleaning|clean\s*(pc|case|fan)|dust|thermal\s*paste|virus|malware|diagnos|wont\s*(turn\s*on|boot|start)|no\s*(boot|display|signal|post)|overheat|data\s*(recovery|transfer|backup)|reinstall\s*windows|setup\s*(a\s*)?(pc|computer|wifi|printer)|near\s*me|call[\s-]?out|local|pickup|delivery|stripdown)/i,
  },
];

function leadText(lead) {
  return [
    lead.messageSnippet || '',
    lead.leadName || '',
    lead.groupName || '',
    lead.source || '',
    lead.url || '',
  ].join(' ');
}

/**
 * Categorise a lead into one of the five business buckets.
 * Returns { category, label, matched: true|false } (matched=false when no
 * rule fired — the lead is filed under 'uncategorised', never dropped).
 */
export function categorizeLead(lead = {}) {
  const text = leadText(lead);
  for (const rule of RULES) {
    if (rule.re.test(text)) {
      const def = LEAD_CATEGORIES.find((c) => c.id === rule.id);
      return { category: rule.id, label: def ? def.label : rule.id, matched: true };
    }
  }
  return { category: 'uncategorised', label: 'Uncategorised', matched: false };
}

export function categorizeMany(leads = []) {
  const buckets = Object.fromEntries(LEAD_CATEGORIES.map((c) => [c.id, []]));
  for (const lead of leads) {
    const { category } = categorizeLead(lead);
    buckets[category].push(lead);
  }
  return buckets;
}

export default { LEAD_CATEGORIES, categorizeLead, categorizeMany };