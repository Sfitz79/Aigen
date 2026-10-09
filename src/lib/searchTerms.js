import { generateText } from './llm.js';

const SYSTEM = `You are a stock footage search specialist. Given a video script or topic, generate optimal search terms for finding relevant stock video clips.

Rules:
- Generate 5-10 search terms per script segment
- Each term should be 2-5 words (short, specific)
- Terms should match visual content, not abstract concepts
- Include both specific and broad terms
- Avoid brand names or copyrighted terms
- Use natural language that stock footage APIs understand
- Prioritise terms that return diverse visual results
- For a script about PCs/tech: focus on hardware visuals, office setups, people using computers, gaming scenes
- Return JSON array of objects with "segment" (script part) and "terms" (array of search strings)`;

export async function generateSearchTerms(script, { count = 8, ordered = true } = {}) {
  if (!script || !script.trim()) return [];

  const prompt = `Generate stock footage search terms for this video script:

"${script.slice(0, 2000)}"

Return JSON with:
{
  "terms": [
    { "segment": "first part of script", "keywords": ["term1", "term2"] },
    { "segment": "second part", "keywords": ["term3", "term4"] }
  ]
}

Generate ${count} segments with 2-3 keywords each. Terms should find relevant stock video clips.`;

  try {
    const raw = await generateText({
      system: SYSTEM,
      prompt,
      json: true,
      temperature: 0.5,
      maxTokens: 2000,
    });

    let data;
    try {
      data = typeof raw === 'string' ? JSON.parse(raw.replace(/```json|```/g, '').trim()) : raw;
    } catch {
      return generateFallbackTerms(script, count);
    }

    const terms = data.terms || data.search_terms || data;
    if (!Array.isArray(terms)) return generateFallbackTerms(script, count);

    if (ordered) return terms;
    const flat = [];
    for (const t of terms) {
      for (const kw of (t.keywords || t.terms || [])) {
        flat.push(kw);
      }
    }
    return shuffleArray(flat).slice(0, count * 2);
  } catch {
    return generateFallbackTerms(script, count);
  }
}

function generateFallbackTerms(script, count) {
  const words = script.toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .split(/\s+/)
    .filter((w) => w.length > 3);

  const stopWords = new Set(['this', 'that', 'with', 'from', 'have', 'been', 'were', 'they', 'their', 'about', 'would', 'could', 'should', 'will', 'just', 'also', 'more', 'than', 'into', 'some', 'very', 'when', 'what', 'which', 'where', 'there', 'here', 'your', 'only', 'other', 'each', 'make', 'like', 'over', 'such']);
  const keywords = words.filter((w) => !stopWords.has(w));

  const terms = [];
  for (let i = 0; i < Math.min(count, keywords.length); i++) {
    const window = keywords.slice(i, i + 2);
    terms.push({ segment: window.join(' '), keywords: window });
  }
  return terms;
}

function shuffleArray(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
