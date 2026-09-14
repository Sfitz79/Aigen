import { NextResponse } from 'next/server';
import { removeBackground, editBackground, generateBackground, imageToImage } from '@/lib/imageEditor';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const { op = 'remove-bg', imageUrl, prompt, params } = body;

  if (!imageUrl) {
    return NextResponse.json({ error: 'imageUrl is required.' }, { status: 400 });
  }

  try {
    let result;
    switch (op) {
      case 'remove-bg':
        result = await removeBackground(imageUrl);
        break;
      case 'edit-bg':
        result = await editBackground(imageUrl, prompt);
        break;
      case 'generate-bg':
        result = await generateBackground(imageUrl, prompt);
        break;
      case 'edit':
        result = await imageToImage(imageUrl, prompt, params);
        break;
      default:
        return NextResponse.json({ error: `Unknown operation: ${op}` }, { status: 400 });
    }
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 502 });
  }
}
