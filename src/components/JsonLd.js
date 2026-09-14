'use client';

import React from 'react';

function JsonLdScript({ schema }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }}
    />
  );
}

export function OrganizationSchema(props = {}) {
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: props.name || 'PCTechGuy Online',
    url: props.url || 'https://pctechguyonline.com',
    logo: props.logo || 'https://pctechguyonline.com/logo.png',
    description: props.description || 'UK custom PC retailer specialising in gaming and productivity builds with price-to-performance value.',
    ...(props.sameAs?.length ? { sameAs: props.sameAs } : {}),
    contactPoint: props.contactPoint || {
      '@type': 'ContactPoint',
      contactType: 'customer service',
      availableLanguage: 'English',
    },
  };
  return <JsonLdScript schema={schema} />;
}

export function ArticleSchema({ headline, description, url, datePublished, dateModified, author, image }) {
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline,
    description,
    url,
    datePublished: datePublished || new Date().toISOString(),
    dateModified: dateModified || new Date().toISOString(),
    author: {
      '@type': 'Person',
      name: author || 'PCTechGuy',
      url: 'https://pctechguyonline.com/about',
    },
    publisher: {
      '@type': 'Organization',
      name: 'PCTechGuy Online',
      logo: {
        '@type': 'ImageObject',
        url: 'https://pctechguyonline.com/logo.png',
      },
    },
    ...(image ? { image: { '@type': 'ImageObject', url: image } } : {}),
  };
  return <JsonLdScript schema={schema} />;
}

export function FAQSchema({ items }) {
  if (!items?.length) return null;
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.q || item.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.a || item.answer,
      },
    })),
  };
  return <JsonLdScript schema={schema} />;
}

export function ProductSchema({ name, description, url, image, price, priceCurrency = 'GBP', availability, brand, aggregateRating }) {
  const schema = {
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
        availability: availability || 'https://schema.org/InStock',
      },
    } : {}),
    ...(aggregateRating ? { aggregateRating } : {}),
  };
  return <JsonLdScript schema={schema} />;
}

export function BreadcrumbSchema({ items }) {
  if (!items?.length) return null;
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      item: item.url,
    })),
  };
  return <JsonLdScript schema={schema} />;
}

export function SpeakableSchema({ selectors = ['.answer-summary', '.key-definition'] }) {
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: 'PCTechGuy Online',
    speakable: {
      '@type': 'SpeakableSpecification',
      cssSelector: selectors,
    },
  };
  return <JsonLdScript schema={schema} />;
}

export function HowToSchema({ name, description, steps, image }) {
  if (!steps?.length) return null;
  const schema = {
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
    })),
  };
  return <JsonLdScript schema={schema} />;
}

export function WebPageSchema({ name, description, speakableSelectors }) {
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: name || 'PCTechGuy Online',
    description: description || 'UK custom PC retailer',
    ...(speakableSelectors?.length ? {
      speakable: {
        '@type': 'SpeakableSpecification',
        cssSelector: speakableSelectors,
      },
    } : {}),
  };
  return <JsonLdScript schema={schema} />;
}

export function SoftwareAppSchema({ name, description, url, applicationCategory, operatingSystem, offers }) {
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name,
    description,
    url,
    applicationCategory: applicationCategory || 'DesignApplication',
    operatingSystem: operatingSystem || 'Web',
    ...(offers ? {
      offers: {
        '@type': 'Offer',
        price: offers.price || '0',
        priceCurrency: offers.currency || 'GBP',
      },
    } : {}),
  };
  return <JsonLdScript schema={schema} />;
}

export function GraphSchema({ schemas = [] }) {
  if (!schemas.length) return null;
  const schema = {
    '@context': 'https://schema.org',
    '@graph': schemas,
  };
  return <JsonLdScript schema={schema} />;
}

export default JsonLdScript;
