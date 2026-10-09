import { stripTags } from './utils.js';

export async function fetchHtml(url, timeoutMs = 20000) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; aigen-seo/1.0)', accept: 'text/html,application/xhtml+xml' },
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const text = await res.text();
  return { html: text, finalUrl: res.url };
}

function metaContent(html, attr) {
  const re = new RegExp(`<meta[^>]*${attr}[^>]*>`, 'i');
  const hit = html.match(re);
  if (!hit) return '';
  const m = hit[0].match(/content\s*=\s*"([^"]*)"|content\s*=\s*'([^']*)'|content\s*=\s*([^\s>]*)/i);
  return (m?.[1] || m?.[2] || m?.[3] || '').trim();
}

export function auditPage(url, html) {
  const doc = String(html || '');
  const titleMatch = doc.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = stripTags(titleMatch?.[1] || '');
  const metaDesc = metaContent(doc, 'name="description"') || metaContent(doc, "name='description'");
  const robots = metaContent(doc, 'name="robots"') || metaContent(doc, "name='robots'");
  const canonical = (doc.match(/<link[^>]*rel="canonical"[^>]*>/i) || [])[0]?.match(/href\s*=\s*"([^"]*)"/i)?.[1] || '';
  const h1s = [...doc.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => stripTags(m[1])).filter(Boolean);
  const h2Count = (doc.match(/<h2[\s>]/gi) || []).length;
  const imgs = [...doc.matchAll(/<img[^>]*>/gi)];
  const imgsNoAlt = imgs.filter((m) => !/alt\s*=\s*["']{1}[^"']+["']/i.test(m[0]) && !/\salt\s*=\s*["']{2}/i.test(m[0])).length;
  const links = (doc.match(/<a[\s>]/gi) || []).length;
  const text = stripTags(doc);
  const wordCount = text.split(/\s+/).length;
  const hasSchema = /application\/ld\+json/i.test(doc);
  const hasOg = /property\s*=\s*["']og:/i.test(doc);
  const hasViewport = /name\s*=\s*["']viewport/i.test(doc);
  const hasHttps = /^https:\/\//i.test(url);

  const hasFaqSchema = /"@type"\s*:\s*"FAQPage"/i.test(doc);
  const hasSpeakable = /"@type"\s*:\s*"SpeakableSpecification"/i.test(doc);
  const hasHowTo = /"@type"\s*:\s*"HowTo"/i.test(doc);
  const hasProduct = /"@type"\s*:\s*"Product"/i.test(doc);
  const hasArticle = /"@type"\s*:\s*"Article"/i.test(doc) || /"@type"\s*:\s*"BlogPosting"/i.test(doc);
  const hasBreadcrumb = /"@type"\s*:\s*"BreadcrumbList"/i.test(doc);
  const hasOrganization = /"@type"\s*:\s*"Organization"/i.test(doc);
  const hasLlmsTxt = /llms\.txt/i.test(doc);
  const hasAnswerFirst = checkAnswerFirst(doc);
  const hasTableOfContents = /<nav/i.test(doc) || /<h2[\s>]/i.test(doc);

  const schemaCount = [hasFaqSchema, hasSpeakable, hasHowTo, hasProduct, hasArticle, hasBreadcrumb, hasOrganization].filter(Boolean).length;

  const issues = [];
  if (!title) issues.push('Missing <title> tag.');
  else if (title.length < 30) issues.push('Title too short (under 30 chars).');
  else if (title.length > 65) issues.push('Title may be truncated in search results (over 65 chars).');
  if (!metaDesc) issues.push('Missing meta description.');
  else if (metaDesc.length < 70 || metaDesc.length > 160) issues.push('Meta description length outside the ideal 70–160 chars.');
  if (!canonical) issues.push('No canonical URL declared.');
  if (h1s.length === 0) issues.push('No <h1> heading found.');
  else if (h1s.length > 1) issues.push('More than one <h1> heading.');
  if (imgs.length > 0 && imgsNoAlt === imgs.length) issues.push('No images have alt text.');
  else if (imgsNoAlt > 0) issues.push(`${imgsNoAlt} of ${imgs.length} images missing alt text.`);
  if (!hasViewport) issues.push('Missing viewport meta tag (mobile UX).');
  if (!hasSchema) issues.push('No structured data (JSON-LD schema) detected.');
  if (!hasOg) issues.push('No Open Graph tags for social sharing.');
  if (!hasHttps) issues.push('Page is not served over HTTPS.');
  if (robots && /noindex/i.test(robots)) issues.push('Page is set to noindex — not shown in search.');
  if (wordCount > 0 && wordCount < 200) issues.push('Very thin content (under ~200 words).');
  if (links === 0) issues.push('No internal links found.');

  if (!hasFaqSchema && wordCount > 300) issues.push('[AEO] No FAQ schema detected — add FAQPage structured data for AI answer engines.');
  if (!hasSpeakable) issues.push('[AEO] No Speakable schema — add speakable markup for voice assistant optimisation.');
  if (!hasOrganization) issues.push('[AEO] No Organization schema — add brand identity for AI citation.');
  if (!hasBreadcrumb) issues.push('[AEO] No BreadcrumbList schema — add breadcrumbs for content hierarchy.');
  if (!hasAnswerFirst && wordCount > 200) issues.push('[AEO] Content does not follow answer-first structure — lead with a direct answer in the first paragraph.');

  const aeoScore = Math.max(0, 100 - [!hasFaqSchema, !hasSpeakable, !hasOrganization, !hasBreadcrumb, !hasAnswerFirst].filter(Boolean).length * 20);
  const score = Math.max(0, 100 - issues.length * 7 - (title.length > 65 ? 4 : 0) - (wordCount < 200 ? 6 : 0));

  return {
    url,
    title,
    metaDesc,
    canonical,
    robots,
    h1s,
    h2Count,
    imgCount: imgs.length,
    imgsNoAlt,
    linkCount: links,
    wordCount,
    hasSchema,
    hasOg,
    hasViewport,
    hasHttps,
    score,
    issues,
    textPreview: text.slice(0, 4000),
    aeo: {
      hasFaqSchema,
      hasSpeakable,
      hasHowTo,
      hasProduct,
      hasArticle,
      hasBreadcrumb,
      hasOrganization,
      hasLlmsTxt,
      hasAnswerFirst,
      hasTableOfContents,
      schemaCount,
      aeoScore,
    },
  };
}

export function countSitemapUrls(xml) {
  const str = String(xml || '');
  const urls = (str.match(/<url>[\s\S]*?<\/url>/gi) || []).length;
  if (urls > 0) return urls;
  const sitemaps = (str.match(/<sitemap>[\s\S]*?<\/sitemap>/gi) || []).length;
  if (sitemaps > 0) return { subSitemaps: sitemaps, total: null };
  return 0;
}

export async function seoProbe(domain) {
  const base = `https://${domain}`;
  const out = { domain, homepage: null, sitemap: null, robots: '' };
  try {
    const { html } = await fetchHtml(base);
    out.homepage = auditPage(base, html);
  } catch (err) {
    out.homepageError = err.message;
  }
  for (const p of ['/sitemap_index.xml', '/sitemap.xml']) {
    try {
      const res = await fetch(`${base}${p}`, { signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; aigen-seo/1.0)' } });
      if (!res.ok) continue;
      const xml = await res.text();
      const count = countSitemapUrls(xml);
      out.sitemap = { path: p, count };
      break;
    } catch {}
  }
  try {
    const res = await fetch(`${base}/robots.txt`, { signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; aigen-seo/1.0)' } });
    if (res.ok) {
      const robots = await res.text();
      out.robots = robots.slice(0, 2000);
      out.robotsSitemap = (robots.match(/Sitemap:\s*(\S+)/i) || [])[1] || '';
    }
  } catch {}
  return out;
}

export function domainFromRef(ref) {
  let r = String(ref || '').trim();
  if (!r) return '';
  if (/^https?:\/\//i.test(r)) {
    try {
      r = new URL(r).hostname;
    } catch {}
  }
  return r.replace(/^www\./, '').toLowerCase();
}

function checkAnswerFirst(html) {
  const doc = String(html || '');
  const firstParagraph = doc.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
  if (!firstParagraph) return false;
  const text = stripTags(firstParagraph[1]);
  const sentences = text.split(/[.!?]+/).filter((s) => s.trim().length > 10);
  if (sentences.length < 2) return false;
  const firstSentence = sentences[0].trim().toLowerCase();
  const hasQuestionAnswerPattern = /^(what|how|why|when|where|which|who) /i.test(firstSentence);
  const hasDefinitionPattern = /\b(is|are|refers to|means|involves|provides|offers|delivers)\b/i.test(firstSentence);
  const isConcise = firstSentence.length < 200;
  return (hasQuestionAnswerPattern || hasDefinitionPattern) && isConcise;
}
