import { NextResponse } from 'next/server';
import { CONFIG } from '@/lib/config';
import { readRaw, readBrief, pullLocalAds, pullLocalHistory } from '@/lib/knowledge';

export const dynamic = 'force-dynamic';

export async function GET() {
  const brief = readBrief();
  const localAds = pullLocalAds().entries.length;
  const history = pullLocalHistory().length;
  return NextResponse.json({
    website: true,
    facebook: !!(CONFIG.fbPageId && CONFIG.fbPageToken),
    instagram: !!(CONFIG.instagramAccountId && CONFIG.instagramToken),
    localAds: true,
    localAdsCount: localAds,
    historyCount: history,
    rawCount: readRaw().length,
    brief,
    briefAt: brief?.createdAt || null,
  });
}
