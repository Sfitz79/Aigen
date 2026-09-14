import { NextResponse } from 'next/server';
import { businessPlan } from '@/lib/businessOps';
import { requireAuth } from '@/lib/apiUtils';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;

  try {
    const body = await request.json().catch(() => ({}));
    const plan = businessPlan({
      monthlyRevenue: body.monthlyRevenue,
      operatingCosts: body.operatingCosts,
      marketingBudget: body.marketingBudget,
      desiredMargin: body.desiredMargin,
      growthRate: body.growthRate,
      requiredCapital: body.requiredCapital,
    });

    return NextResponse.json({ ok: true, plan });
  } catch (error) {
    return NextResponse.json({ ok: false, error: String(error?.message || error) }, { status: 500 });
  }
}
