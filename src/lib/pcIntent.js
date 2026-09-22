/**
 * pcIntent.js — PC-relevance + UK/Eire-relevance gates shared by the lead pipeline.
 *
 * Deal boards and inboxes match broad "deal/discount/budget" keywords, so raw
 * leads frequently turn out to be TVs, blenders, trainers or boiler spam. This
 * module provides two quality gates:
 *   1. isPcLead  — only leads that mention PC parts make it into outreach.
 *   2. isUkLead  — only leads from UK or Eire sources get filed.  Non-UK/Eire
 *                  leads are rejected at the source (appendLead) so they never
 *                  enter the pipeline or waste outreach capacity.
 */

export const PC_RELEVANCE_RE = /(gaming|gamer|pc\b|desktop|computer|laptop|notebook|build|rig|gpu|graphics|video card|cpu|processor|ram|memory|ssd|drive|motherboard|mobo|psu|power supply|cooler|fan|case\b|keyboard|mouse|monitor|display|headset|webcam|5700x3d|7800x3d|9800x3d|intel|amd|ryzen|core i\d|rtx|g?tx|radeon|vega|arc\b|ddr4|ddr5|pcie|windows 1[01]|windows\s*update|fps|144hz|240hz|360hz|g-sync|free\s?sync|xbox|playstation|steam|esports|null\s?display|won?t\s*boot|wont\s*boot|boot\s*(loop|screen|disk|drive|up)|booting|bsod|safe\s*mode|driver|bios)/i;

/**
 * B2B / IT-operations signals. These are the computer-adjacent phrases that
 * power the PCTG Business + Crimson OS pipelines but don't always contain a
 * literal "pc"/"computer" (e.g. "manage a fleet of laptops", "RMM for our
 * endpoints", "roll out Windows 11 to 50 staff machines"). Any of them passes
 * the PC-relevance gate — BUT the NON_PC_SIGNALS override still wins, so a
 * food/grocery/vape blast that casually mentions "devices" can never sneak in.
 */
export const B2B_IT_RE = /(laptop|notebook|workstation|endpoints?|devices?|fleet|managed\s?(services|service|provider|it)|it\s?(provider|support|services|management|department|admin)|rmm\b|mdm\b|patch\s*management|deployment|roll\s*out|imaging|staff\s?(machines?|computers?|pcs?|laptops?)|employee\s?(machines?|computers?|pcs?|laptops?)|office\s*(computers?|pcs?|machines?|laptops?)|business\s*(computers?|pcs?|laptops?|machines?)|small\s*business|smb\b|cybersecurity|ticketing|remote\s*(management|support|monitoring|deployment)|sccm|intune\b)/i;

/**
 * Non-PC verticals that OVERRIDE any PC token hit. Broad PC tokens like
 * "steam", "fan", "case", "kit", "monitor" or "display" appear all over
 * non-PC marketing copy (vape shops, home goods, food deals), so a single
 * "steam" in a vape newsletter must NEVER turn into a PC-build lead. These
 * signals win regardless of anything else in the text — same rule as the
 * NON_UK_SIGNALS override in isUkLead.
 */
export const NON_PC_SIGNALS = /(\bvape\w*|e-?cig\w*|e-?liquid|eliquid|nicotine|tobacco|cigg\w*|cigarette|shisha|hookah|bong\w*|\bcbd\b|hemp|blender\w*|toaster\w*|kettle\w*|microwave\w*|coffee\s?machin\w*|vacuum\w*|hoover\w*|dishwasher|washing\s?machin\w*|fridge|freezer\w*|air\s?fryer|furniture|mattress|sofa\w*|wardrobe|dining\s?table|office\s?chair|bedding|pillow\w*|duvet|towels?|clothing|fashion|shoes?|sneakers?|trainers?|\bboots\b|jeans\b|jewellery|jewelry|\bwatches\b|watch\s?(ultra|series|se\b|fit\b)|apple\s?watch|galaxy\s?watch|fitbit|smart\s?watch(?:es)?|sunglasses|beauty|skincare|makeup|cosmetics|perfume|fragrance|shampoo|deodorant|toothpaste|toiletries|laundry|detergent|food\b|groceries|supermarket|recipe\w*|ingredients|meal\s?(delivery|plan|prep)|snack\w*|crisps?|chocolate|confectionery|candy\b|biscuits?|patisserie|bakery|garden\b|plants?\b|seeds?\b|flowers?\b|pet\s?(food|supplies|beds)|dog\s?food|cat\s?food|pharmacy|pharmac\w*|medicine|medication|prescription|vitamins?|supplements?|weight\s?loss|diet\s?(plan|pills?)|detox|protein\s?(powder|shake|bars?)|health\s?food|blood\s?pressure|heart\s?rate|pulse\s?oximeter|oximeter|thermometer|glucose|diabetes|fit\s?tracker|activity\s?tracker|fitness\s?(tracker|band)|smart\s?ring|health\s?monitor|baby\s?monitor|nanny\s?cam|raspberry\s?pi|starter\s?kit|lottery|betting|gambling|casino\w*|poker|slots?\b|bingo|scratch\s?cards|we (deliver|stock)|new\s?arrivals\b|clearance\s?store|\btvs?\b|television|ambilight|smart\s*tv|dolby|home\s*theatre|soundbar)/i;

/** UK + Eire identifying signals in a lead's text or source metadata. */
const UK_SIGNALS = /(\u00a3|gbp|uk\b|united kingdom|britain|british|england|scotland|wales|london|manchester|birmingham|leeds|liverpool|bristol|sheffield|newcastle|nottingham|southampton|derby|coventry|norwich|york|cambridge|oxford|brighton|bath|edinburgh|glasgow|cardiff|belfast|northern ireland|eire|ireland|dublin|cork|galway|limerick|waterford|wexford|donegal|kilkenny|sligo|mayo|clare|kerry|tipperary|meath|kildare|wicklow|scan\.co\.uk|overclockers\.uk|cclonline|amazon\.co\.uk|currys\.co\.uk|very\.co\.uk|ao\.com|ebuyer\.com|aria\.co\.uk|palicomp|cyberpowersystem\.uk|gamingpc\.uk|dabs\.com|novatech\.co\.uk| komplett\.ie|harvey\.ie|powercity\.ie|shop\.ie)/i;

/** Non-UK/Eire signals that override — these indicate the lead is NOT UK/Eire-based. */
const NON_UK_SIGNALS = /(\b\d{1,7}(?:,\d{3})*\s*(?:usd|cad|aud|nzd|sek|nok|dkk|eur|inr|aed|kwd|qar|sar|jpy|cny|kr\b|won\b|euros?)\b|\b(?:kuwait|denmark|sweden|norway|finland|netherlands|germany|france|spain|italy|canada|australia|new zealand|india|japan|china|south korea|korea|dubai|abu dhabi|singapore|hong kong|philippines|poland|usa|america|california|texas|florida|new york|colorado|ohio)\b|(?<!\w)(?:\$|€|¥)\s?\d{1,7}(?:,\d{3})*|(?<!\w)\d{1,7}(?:,\d{3})*\s*(?:\$|€|¥)(?!\w)|\bu\.?s\.?(?:\s|$))/i;

/** UK/Eire-specific subreddits and sources that don't need text-level proof. */
const UK_SOURCES = /(?:buildapcsalesuk|hotukdeals|uk(?:pc|gaming|build)|irishdeals|boards\.ie)/i;

/**
 * Determine whether a lead is UK or Eire-based.
 * Returns { uk: boolean, confidence: 'high'|'medium'|'low', reason: string }.
 *
 * Only UK and Eire leads are allowed through.  Everything else is rejected.
 *
 * Order of evaluation:
 *   1. EXPLICIT non-UK/Eire signals win ALWAYS (foreign currencies, named foreign
 *      countries/cities, u.s., "$" prices) — regardless of the source feed.
 *   2. UK or Eire signals in the text (pounds, towns, retailer URLs).
 *   3. UK/Eire-only source feeds (r/buildapcsalesuk, HotUKDeals, Boards.ie).
 *   4. No geographic signals at all — REJECT (we can't confirm UK/Eire).
 */
export function isUkLead(lead) {
  const text = `${lead.messageSnippet || ''} ${lead.leadName || ''} ${lead.groupName || ''} ${lead.source || ''}`;
  const groupName = lead.groupName || '';

  const hasNonUk = NON_UK_SIGNALS.test(text);
  if (hasNonUk) {
    return { uk: false, confidence: 'high', reason: 'Non-UK/Eire signals detected' };
  }

  const hasUk = UK_SIGNALS.test(text);
  if (hasUk) {
    return { uk: true, confidence: 'medium', reason: 'UK/Eire signals in text' };
  }

  if (UK_SOURCES.test(groupName) || UK_SOURCES.test(lead.source || '')) {
    return { uk: true, confidence: 'high', reason: 'UK/Eire source feed' };
  }

  // No geographic signals — reject.  We can't confirm this lead is UK/Eire.
  return { uk: false, confidence: 'low', reason: 'No UK/Eire geographic signals — rejected' };
}

export function isPcLead(lead) {
  const text = `${lead.messageSnippet || ''} ${lead.leadName || ''} ${lead.groupName || ''}`;
  // Non-PC verticals override ANY PC token hit — a "steam"/"case"/"fan" in a
  // vape newsletter, grocery deal or fashion blast must never become a lead.
  if (NON_PC_SIGNALS.test(text)) return false;
  return PC_RELEVANCE_RE.test(text) || B2B_IT_RE.test(text);
}

export default { PC_RELEVANCE_RE, isPcLead, isUkLead };