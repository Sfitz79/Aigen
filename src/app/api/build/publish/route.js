import { NextResponse } from 'next/server';
import {
  flatParts,
  buildTotal,
  generateBuildIdentity,
  buildCsvRow,
  upsertCatalogRow,
  catalogUrl,
  validateRealBuildParts,
} from '@/lib/catalog';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const build = body.build || body;
  if (!build || (!build.name && !build.id)) {
    return NextResponse.json({ error: 'A build with a name or id is required.' }, { status: 400 });
  }
  if (!build.name) build.name = `Custom Build ${String(build.id).slice(0, 8)}`;

  const parts = flatParts(build.selections);
  const validation = validateRealBuildParts(parts);
  if (!validation.ok) {
    return NextResponse.json({ error: `Build validation failed: ${validation.issues.join('; ')}` }, { status: 400 });
  }

  const total = buildTotal(parts);
  const price = Math.ceil(total * 1.03);

  try {
    const identity = await generateBuildIdentity(build, parts, price);
    const row = buildCsvRow(build, parts, total, identity);
    const { added, rowCount } = upsertCatalogRow(row);

    return NextResponse.json({
      name: identity.name,
      sku: identity.sku,
      headline: identity.headline,
      description: identity.description,
      price,
      csvUrl: catalogUrl(),
      added,
      rowCount,
    });
  } catch (error) {
    return NextResponse.json({ error: `Could not publish build: ${error.message}` }, { status: 500 });
  }
}
