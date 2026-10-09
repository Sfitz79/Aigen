import { getDomains, getPrimaryDomain } from './config.js';

export function generateOrganizationSchema({
  name = 'PCTechGuy Online',
  url,
  logo,
  description = 'UK custom PC retailer specialising in gaming and productivity builds with price-to-performance value.',
  sameAs = [],
  contactPoint = {},
  address = {},
} = {}) {
  const primary = getPrimaryDomain();
  const domains = getDomains();
  const allSameAs = sameAs.length ? sameAs : domains.filter((d) => d !== primary).map((d) => `https://${d}`);
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name,
    url: url || `https://${primary}`,
    logo: logo || `https://${primary}/logo.png`,
    description,
    ...(allSameAs.length ? { sameAs: allSameAs } : {}),
    ...(contactPoint.phone || contactPoint.email ? {
      contactPoint: {
        '@type': 'ContactPoint',
        ...contactPoint,
      },
    } : {}),
    ...(address.streetAddress ? { address: { '@type': 'PostalAddress', ...address } } : {}),
  };
}

export function generateArticleSchema({
  headline,
  description,
  url,
  datePublished,
  dateModified,
  authorName = 'PCTechGuy',
  authorUrl,
  publisherName = 'PCTechGuy Online',
  publisherLogo,
  image,
} = {}) {
  const primary = getPrimaryDomain();
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline,
    description,
    url,
    datePublished: datePublished || new Date().toISOString(),
    dateModified: dateModified || new Date().toISOString(),
    author: {
      '@type': 'Person',
      name: authorName,
      url: authorUrl || `https://${primary}/about`,
    },
    publisher: {
      '@type': 'Organization',
      name: publisherName,
      logo: {
        '@type': 'ImageObject',
        url: publisherLogo || `https://${primary}/logo.png`,
      },
    },
    ...(image ? {
      image: {
        '@type': 'ImageObject',
        url: image,
      },
    } : {}),
  };
}

export function generateFAQSchema(faqs) {
  if (!faqs?.length) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.q || faq.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: faq.a || faq.answer,
      },
    })),
  };
}

export function generateHowToSchema({ name, description, steps = [], image }) {
  if (!steps.length) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'HowTo',
    name,
    description,
    ...(image ? { image } : {}),
    step: steps.map((step, i) => ({
      '@type': 'HowToStep',
      position: i + 1,
      name: step.name || `Step ${i + 1}`,
      text: step.text || step.description || '',
      ...(step.image ? { image: step.image } : {}),
    })),
  };
}

export function generateProductSchema({
  name,
  description,
  url,
  image,
  price,
  priceCurrency = 'GBP',
  availability = 'https://schema.org/InStock',
  brand,
  review,
  aggregateRating,
} = {}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name,
    description,
    ...(url ? { url } : {}),
    ...(image ? { image } : {}),
    ...(brand ? { brand: { '@type': 'Brand', name: brand } } : {}),
    ...(price !== undefined ? {
      offers: {
        '@type': 'Offer',
        price,
        priceCurrency,
        availability,
      },
    } : {}),
    ...(aggregateRating ? { aggregateRating } : {}),
    ...(review ? { review } : {}),
  };
}

export function generateBreadcrumbSchema(items) {
  if (!items?.length) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      item: item.url || undefined,
    })),
  };
}

export function generateSpeakableSchema(cssSelectors) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    speakable: {
      '@type': 'SpeakableSpecification',
      cssSelector: cssSelectors || ['.answer-summary', '.key-definition'],
    },
  };
}

export function generateSoftwareSchema({
  name,
  description,
  url,
  applicationCategory = 'DesignApplication',
  operatingSystem = 'Web',
  offers,
} = {}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name,
    description,
    url,
    applicationCategory,
    operatingSystem,
    ...(offers ? {
      offers: {
        '@type': 'Offer',
        price: offers.price || '0',
        priceCurrency: offers.currency || 'GBP',
      },
    } : {}),
  };
}

export function injectJsonLd(schema) {
  if (!schema) return '';
  return `<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ${JSON.stringify(JSON.stringify(schema))} }} />`;
}

export function generateAEOContent({ term, definition, features = [], benefits = [], comparison }) {
  const sections = [];
  sections.push({
    type: 'definition',
    heading: `What is ${term}?`,
    content: definition,
    className: 'answer-summary key-definition',
  });
  if (features.length) {
    sections.push({
      type: 'features',
      heading: `Key Features of ${term}`,
      items: features,
    });
  }
  if (benefits.length) {
    sections.push({
      type: 'benefits',
      heading: `Why Choose ${term}`,
      items: benefits,
    });
  }
  if (comparison) {
    sections.push({
      type: 'comparison',
      heading: `${term} vs Alternatives`,
      content: comparison,
    });
  }
  return sections;
}

export function generateLlmsTxt({ name, description, features = [], pages = [] } = {}) {
  let txt = `# ${name || 'PCTechGuy Online'}\n\n`;
  txt += `> ${description || 'UK custom PC retailer specialising in gaming and productivity builds.'}\n\n`;
  txt += `## Features\n\n`;
  for (const f of (features.length ? features : [
    'Custom gaming PC builds with benchmark-tested components',
    'Price-to-performance guarantees against major UK retailers',
    'Free build, cable management and testing service',
    'UK-wide delivery with finance options available',
    'Expert advice from real PC enthusiasts',
  ])) {
    txt += `- ${f}\n`;
  }
  txt += `\n## Pages\n\n`;
  for (const p of (pages.length ? pages : [
    { url: '/', title: 'Home' },
    { url: '/builds', title: 'Custom PC Builds' },
    { url: '/components', title: 'Component Catalogue' },
    { url: '/about', title: 'About Us' },
    { url: '/contact', title: 'Contact' },
  ])) {
    txt += `- [${p.title}](${p.url}): ${p.description || p.title}\n`;
  }
  return txt;
}
