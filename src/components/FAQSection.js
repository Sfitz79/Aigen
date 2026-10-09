'use client';

import React, { useState } from 'react';
import { FAQSchema } from './JsonLd.js';

export function FAQSection({ items = [], title = 'Frequently Asked Questions', className = '' }) {
  const [openIndex, setOpenIndex] = useState(null);

  if (!items.length) return null;

  return (
    <section className={`faq-section ${className}`} style={{ maxWidth: 800, margin: '0 auto', padding: '2rem 1rem' }}>
      <FAQSchema items={items} />
      <h2 style={{ fontSize: '1.5rem', fontWeight: 700, marginBottom: '1.5rem', textAlign: 'center' }}>
        {title}
      </h2>
      <div itemScope itemType="https://schema.org/FAQPage">
        {items.map((item, i) => {
          const question = item.q || item.question;
          const answer = item.a || item.answer;
          const isOpen = openIndex === i;
          return (
            <div
              key={i}
              itemScope
              itemProp="mainEntity"
              itemType="https://schema.org/Question"
              style={{
                borderBottom: '1px solid rgba(255,255,255,0.1)',
                padding: '1rem 0',
              }}
            >
              <button
                onClick={() => setOpenIndex(isOpen ? null : i)}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  width: '100%',
                  background: 'none',
                  border: 'none',
                  color: 'inherit',
                  cursor: 'pointer',
                  padding: '0.5rem 0',
                  textAlign: 'left',
                  fontSize: '1rem',
                  fontWeight: 600,
                }}
              >
                <span itemProp="name">{question}</span>
                <span style={{
                  transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                  transition: 'transform 0.2s',
                  fontSize: '1.2rem',
                  flexShrink: 0,
                  marginLeft: '1rem',
                }}>
                  ▼
                </span>
              </button>
              {isOpen && (
                <div
                  itemScope
                  itemProp="acceptedAnswer"
                  itemType="https://schema.org/Answer"
                  style={{
                    padding: '0.5rem 0 1rem',
                    opacity: 0.85,
                    lineHeight: 1.6,
                    fontSize: '0.95rem',
                  }}
                >
                  <div itemProp="text">{answer}</div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function AEODefinition({ term, definition, className = '' }) {
  if (!definition) return null;
  return (
    <section className={`aeo-definition ${className}`} style={{ maxWidth: 800, margin: '0 auto', padding: '1rem' }}>
      <h2 style={{ fontSize: '1.3rem', fontWeight: 700, marginBottom: '0.75rem' }}>What is {term}?</h2>
      <p
        className="answer-summary key-definition"
        itemProp="description"
        style={{ fontSize: '1.05rem', lineHeight: 1.6, opacity: 0.9 }}
      >
        {definition}
      </p>
    </section>
  );
}

export function AEOFeatureList({ title, items = [], className = '' }) {
  if (!items.length) return null;
  return (
    <section className={`aeo-features ${className}`} style={{ maxWidth: 800, margin: '0 auto', padding: '1rem' }}>
      {title && <h3 style={{ fontSize: '1.1rem', fontWeight: 600, marginBottom: '0.75rem' }}>{title}</h3>}
      <ul style={{ listStyle: 'disc', paddingLeft: '1.5rem' }}>
        {items.map((item, i) => (
          <li key={i} style={{ marginBottom: '0.5rem', lineHeight: 1.5 }}>{item}</li>
        ))}
      </ul>
    </section>
  );
}

export function AEOTab({ aeoData, showFaqs = true, showDefinition = true, showFeatures = true }) {
  if (!aeoData) return null;
  return (
    <div style={{ padding: '1rem 0' }}>
      {showDefinition && aeoData.definition && (
        <AEODefinition term={aeoData.term || 'This Product'} definition={aeoData.definition} />
      )}
      {showFeatures && aeoData.features?.length > 0 && (
        <AEOFeatureList title="Key Features" items={aeoData.features} />
      )}
      {showFeatures && aeoData.benefits?.length > 0 && (
        <AEOFeatureList title="Benefits" items={aeoData.benefits} />
      )}
      {showFaqs && aeoData.faqs?.length > 0 && (
        <FAQSection items={aeoData.faqs} />
      )}
    </div>
  );
}

export default FAQSection;
