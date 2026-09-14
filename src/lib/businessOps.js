const DEFAULTS = {
  monthlyRevenue: 18000,
  operatingCosts: 7200,
  marketingBudget: 1800,
  desiredMargin: 28,
  growthRate: 18,
  requiredCapital: 12000,
};

export function businessPlan(input = {}) {
  const revenue = Number(input.monthlyRevenue ?? DEFAULTS.monthlyRevenue) || DEFAULTS.monthlyRevenue;
  const operatingCosts = Number(input.operatingCosts ?? DEFAULTS.operatingCosts) || DEFAULTS.operatingCosts;
  const marketingBudget = Number(input.marketingBudget ?? DEFAULTS.marketingBudget) || DEFAULTS.marketingBudget;
  const desiredMargin = Number(input.desiredMargin ?? DEFAULTS.desiredMargin) || DEFAULTS.desiredMargin;
  const growthRate = Number(input.growthRate ?? DEFAULTS.growthRate) || DEFAULTS.growthRate;
  const requiredCapital = Number(input.requiredCapital ?? DEFAULTS.requiredCapital) || DEFAULTS.requiredCapital;

  const grossProfit = revenue - operatingCosts - marketingBudget;
  const margin = revenue ? ((grossProfit / revenue) * 100) : 0;
  const runwayMonths = Math.max(1, Math.round((requiredCapital / Math.max(grossProfit, 1)) * 12));

  const forecast = Array.from({ length: 6 }, (_, index) => {
    const monthNumber = index + 1;
    const growthFactor = 1 + (growthRate / 100) * (monthNumber / 12);
    const revenueValue = Math.round(revenue * growthFactor);
    const marketingSpend = Math.round(marketingBudget * (1 + index * 0.08));
    const costs = Math.round(operatingCosts * (1 + index * 0.04));
    const gross = revenueValue - costs - marketingSpend;
    return {
      month: `M${monthNumber}`,
      revenue: revenueValue,
      costs,
      marketing: marketingSpend,
      gross,
      margin: revenueValue ? ((gross / revenueValue) * 100) : 0,
    };
  });

  const fundingOptions = [
    {
      type: 'Revenue-based finance',
      amount: Math.min(requiredCapital * 1.4, 25000),
      rate: '12–18% effective',
      bestFor: 'Stock, shipping or cash-buffer support',
    },
    {
      type: 'Business overdraft / working capital line',
      amount: Math.min(requiredCapital * 1.1, 20000),
      rate: 'Variable',
      bestFor: 'Short-term cash gap and ad spend scaling',
    },
    {
      type: 'Government-backed growth support',
      amount: Math.min(requiredCapital * 1.3, 15000),
      rate: 'Grant or low-interest',
      bestFor: 'Digital marketing, export expansion or training',
    },
    {
      type: 'Equipment or inventory finance',
      amount: Math.min(requiredCapital * 1.8, 35000),
      rate: 'Fixed cost lease',
      bestFor: 'High-value stock and builder hardware purchases',
    },
  ];

  const priorities = [
    {
      title: 'Increase conversion before spending more on ads',
      detail: `Your projected margin sits at ${margin.toFixed(1)}% with current costs. Focus on improving conversion to increase cash, then scale spend.`,
    },
    {
      title: 'Protect gross margin on every quote',
      detail: `Target a minimum of ${desiredMargin}% gross margin. Re-price slow-selling SKUs and bundle higher-margin add-ons.`,
    },
    {
      title: 'Build a standing cash reserve',
      detail: `Using a reserve of ${requiredCapital.toLocaleString('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 })} can support ${runwayMonths} months of working capital.` ,
    },
  ];

  const weeklyActions = [
    'Review quote close rate weekly and chase all leads older than 3 days.',
    'Tighten the ad mix toward top-performing audiences and pause underperformers.',
    'Re-price slow-moving components and push upsells with warranty / installation packages.',
    'Measure supplier lead time and move riskier stock into a 2-week buffer level.',
    'Capture a testimonial from each won customer within 48 hours of delivery.',
  ];

  return {
    summary: {
      monthlyRevenue: revenue,
      operatingCosts,
      marketingBudget,
      grossProfit,
      margin,
      desiredMargin,
      growthRate,
      requiredCapital,
      runwayMonths,
    },
    forecast,
    fundingOptions,
    priorities,
    weeklyActions,
  };
}
