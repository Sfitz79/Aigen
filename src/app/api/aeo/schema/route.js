import { NextResponse } from 'next/server';
import {
  generateOrganizationSchema,
  generateArticleSchema,
  generateFAQSchema,
  generateHowToSchema,
  generateProductSchema,
  generateBreadcrumbSchema,
  generateSpeakableSchema,
  generateSoftwareSchema,
  generateAEOContent,
  generateLlmsTxt,
} from '@/lib/aeo';
import { generateText } from '@/lib/llm';

export const dynamic = 'force-dynamic';

const AEO_SYSTEM = `You are an AEO (Answer Engine Optimisation) specialist for pctechguyonline.com, a UK custom PC retailer.

Given a topic, page content, or product description, generate:
1. Structured FAQ entries (3-5 questions and answers)
2. A speakable definition (40-60 words, perfect for AI voice answers)
3. Key features and benefits for the product/page
4. HowTo steps if applicable
5. SEO-optimised title and meta description

Return JSON with:
{
  "definition": "40-60 word definition suitable for AI answer engines",
  "faqs": [{"q": "question", "a": "answer (keep under 2 sentences)"}],
  "features": ["feature1", "feature2"],
  "benefits": ["benefit1", "benefit2"],
  "howToSteps": [{"name": "Step name", "text": "Step description"}],
  "seoTitle": "Title under 60 chars",
  "metaDescription": "Description under 155 chars"
}

Use UK English. Be concise and factual. AI engines prefer specific data and verifiable claims.`;

export async function POST(request) {
  try {
    const { type, topic, content, productData } = await request.json();

    let schemas = [];

    if (type === 'faq' || type === 'all') {
      const prompt = topic
        ? `Generate FAQ entries for: "${topic}"`
        : `Generate FAQ entries for this content: "${(content || '').slice(0, 1000)}"`;

      const raw = await generateText({ system: AEO_SYSTEM, prompt, json: true, temperature: 0.4 });
      let data;
      try {
        data = typeof raw === 'string' ? JSON.parse(raw.replace(/```json|```/g, '').trim()) : raw;
      } catch {
        data = { faqs: [], definition: raw.slice(0, 200), features: [], benefits: [], howToSteps: [] };
      }

      if (data.faqs?.length) schemas.push(generateFAQSchema(data.faqs));
      if (data.definition) schemas.push(generateSpeakableSchema(['.answer-summary']));
      if (data.howToSteps?.length) schemas.push(generateHowToSchema({ name: topic || 'Guide', description: data.definition || '', steps: data.howToSteps }));

      const aeoContent = generateAEOContent({
        term: topic || 'Product',
        definition: data.definition || '',
        features: data.features || [],
        benefits: data.benefits || [],
      });

      return NextResponse.json({
        schemas: schemas.filter(Boolean),
        aeoContent,
        faqs: data.faqs || [],
        definition: data.definition || '',
        features: data.features || [],
        benefits: data.benefits || [],
        seoTitle: data.seoTitle || '',
        metaDescription: data.metaDescription || '',
      });
    }

    if (type === 'product') {
      if (productData?.name) {
        schemas.push(generateProductSchema(productData));
      }
      schemas.push(generateOrganizationSchema({}));
      schemas.push(generateBreadcrumbSchema([
        { name: 'Home', url: 'https://pctechguyonline.com' },
        { name: 'Builds', url: 'https://pctechguyonline.com/builds' },
        { name: productData?.name || 'Custom Build' },
      ]));
      return NextResponse.json({ schemas: schemas.filter(Boolean) });
    }

    if (type === 'article') {
      schemas.push(generateArticleSchema({
        headline: topic || content?.slice(0, 60),
        description: content?.slice(0, 160),
        url: productData?.url,
      }));
      schemas.push(generateOrganizationSchema({}));
      return NextResponse.json({ schemas: schemas.filter(Boolean) });
    }

    schemas.push(generateOrganizationSchema({}));
    schemas.push(generateSpeakableSchema(['.answer-summary']));

    return NextResponse.json({ schemas: schemas.filter(Boolean) });
  } catch (error) {
    return NextResponse.json({ error: `AEO generation failed: ${error.message}` }, { status: 500 });
  }
}

export async function GET() {
  const llmsTxt = generateLlmsTxt({});
  return new NextResponse(llmsTxt, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}
