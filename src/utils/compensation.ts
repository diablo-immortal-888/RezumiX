export type RegionId =
  | 'us-national'
  | 'sf-bay'
  | 'nyc'
  | 'tier2-tech'
  | 'mid-us'
  | 'low-us'
  | 'canada'
  | 'uk-london'
  | 'eu-hub'
  | 'india-hub';

export type CareerLevelId = 'entry' | 'mid' | 'senior';
export type CompanyStageId = 'seed' | 'growth' | 'enterprise';
export type LeverageStatusId = 'none' | 'pipeline' | 'competing';

export interface RegionBenchmark {
  id: RegionId;
  label: string;
  multiplier: number;
  currency: string;
  symbol: string;
  fxFromUsd: number;
  note: string;
}

export const REGION_BENCHMARKS: RegionBenchmark[] = [
  {
    id: 'us-national',
    label: 'US National (Remote Baseline)',
    multiplier: 1.0,
    currency: 'USD',
    symbol: '$',
    fxFromUsd: 1,
    note: 'Baseline US national remote compensation index (1.00x)',
  },
  {
    id: 'sf-bay',
    label: 'San Francisco / Bay Area',
    multiplier: 1.28,
    currency: 'USD',
    symbol: '$',
    fxFromUsd: 1,
    note: '+28% Tier-1 coastal tech market premium',
  },
  {
    id: 'nyc',
    label: 'New York Metro',
    multiplier: 1.22,
    currency: 'USD',
    symbol: '$',
    fxFromUsd: 1,
    note: '+22% Northeast metro compensation premium',
  },
  {
    id: 'tier2-tech',
    label: 'Seattle / Austin / Boston',
    multiplier: 1.14,
    currency: 'USD',
    symbol: '$',
    fxFromUsd: 1,
    note: '+14% major tech hub index',
  },
  {
    id: 'mid-us',
    label: 'Chicago / Denver / Atlanta',
    multiplier: 1.03,
    currency: 'USD',
    symbol: '$',
    fxFromUsd: 1,
    note: '+3% regional metro benchmark',
  },
  {
    id: 'low-us',
    label: 'US Regional / Lower-Cost Hub',
    multiplier: 0.92,
    currency: 'USD',
    symbol: '$',
    fxFromUsd: 1,
    note: '-8% regional cost-of-labor adjustment',
  },
  {
    id: 'canada',
    label: 'Toronto / Vancouver (CAD)',
    multiplier: 0.86,
    currency: 'CAD',
    symbol: 'CA$',
    fxFromUsd: 1.38,
    note: '0.86x US market index · displayed in CAD',
  },
  {
    id: 'uk-london',
    label: 'London / UK (GBP)',
    multiplier: 0.88,
    currency: 'GBP',
    symbol: '£',
    fxFromUsd: 0.79,
    note: '0.88x US market index · displayed in GBP',
  },
  {
    id: 'eu-hub',
    label: 'Berlin / Amsterdam / Dublin (EUR)',
    multiplier: 0.8,
    currency: 'EUR',
    symbol: '€',
    fxFromUsd: 0.93,
    note: '0.80x US market index · displayed in EUR',
  },
  {
    id: 'india-hub',
    label: 'Bengaluru / Hyderabad (INR)',
    multiplier: 0.36,
    currency: 'INR',
    symbol: '₹',
    fxFromUsd: 84,
    note: '0.36x global USD index · local market equivalent in INR',
  },
];

export const LEVEL_TIERS: Array<{
  id: CareerLevelId;
  label: string;
  multiplier: number;
}> = [
  { id: 'entry', label: 'Transition / Entry Pivot', multiplier: 0.88 },
  { id: 'mid', label: 'Mid-Level', multiplier: 1.0 },
  { id: 'senior', label: 'Senior / Lead', multiplier: 1.22 },
];

export const COMPANY_STAGES: Array<{
  id: CompanyStageId;
  label: string;
  cashMultiplier: number;
  bonusPct: number;
  equityPct: number;
}> = [
  {
    id: 'seed',
    label: 'Seed / Early Startup',
    cashMultiplier: 0.92,
    bonusPct: 0.04,
    equityPct: 0.16,
  },
  {
    id: 'growth',
    label: 'Growth (Series B–D)',
    cashMultiplier: 1.0,
    bonusPct: 0.08,
    equityPct: 0.12,
  },
  {
    id: 'enterprise',
    label: 'Public / Enterprise Tech',
    cashMultiplier: 1.07,
    bonusPct: 0.12,
    equityPct: 0.18,
  },
];

export const LEVERAGE_OPTIONS: Array<{
  id: LeverageStatusId;
  label: string;
  anchorBoostPct: number;
}> = [
  { id: 'none', label: 'Single Offer (Market Anchor)', anchorBoostPct: 0.08 },
  { id: 'pipeline', label: 'Final-Round Interviews Active', anchorBoostPct: 0.11 },
  { id: 'competing', label: 'Written Competing Offer', anchorBoostPct: 0.15 },
];

export interface ParsedSalaryBand {
  lowUsd: number;
  highUsd: number;
  parsedFromRoadmap: boolean;
}

function inferRoleFallbackBand(targetRole: string): { lowUsd: number; highUsd: number } {
  const lower = targetRole.toLowerCase();
  if (lower.includes('ai') || lower.includes('machine learning') || lower.includes('ml')) {
    return { lowUsd: 140000, highUsd: 190000 };
  }
  if (lower.includes('staff') || lower.includes('principal') || lower.includes('architect')) {
    return { lowUsd: 160000, highUsd: 215000 };
  }
  if (lower.includes('product manager') || lower.includes('product lead')) {
    return { lowUsd: 125000, highUsd: 165000 };
  }
  if (lower.includes('engineer') || lower.includes('developer') || lower.includes('devops')) {
    return { lowUsd: 115000, highUsd: 158000 };
  }
  if (lower.includes('data scientist') || lower.includes('data')) {
    return { lowUsd: 110000, highUsd: 150000 };
  }
  if (lower.includes('design') || lower.includes('ux') || lower.includes('research')) {
    return { lowUsd: 105000, highUsd: 142000 };
  }
  if (lower.includes('analyst') || lower.includes('operations')) {
    return { lowUsd: 82000, highUsd: 115000 };
  }
  return { lowUsd: 98000, highUsd: 135000 };
}

export function parseSalaryBand(salaryBand: string, targetRole: string): ParsedSalaryBand {
  const normalized = salaryBand.replace(/[–—]/g, '-');
  const matches = Array.from(
    normalized.matchAll(/\$?\s*(\d{2,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*([kKmM]?)/g)
  );

  const values: number[] = [];
  for (const m of matches) {
    const rawNum = Number(m[1].replace(/,/g, ''));
    if (!Number.isFinite(rawNum) || rawNum <= 0) continue;
    const suffix = (m[2] || '').toLowerCase();
    let usd = rawNum;
    if (suffix === 'k' || (suffix === '' && rawNum >= 30 && rawNum < 1000)) {
      usd = rawNum * 1000;
    } else if (suffix === 'm') {
      usd = rawNum * 1000000;
    }
    if (usd >= 30000 && usd <= 600000) {
      values.push(Math.round(usd));
    }
  }

  if (values.length >= 2) {
    const lowUsd = Math.min(values[0], values[1]);
    const highUsd = Math.max(values[0], values[1]);
    if (highUsd > lowUsd) {
      return { lowUsd, highUsd, parsedFromRoadmap: true };
    }
  }

  if (values.length === 1) {
    const center = values[0];
    return {
      lowUsd: Math.round(center * 0.9),
      highUsd: Math.round(center * 1.15),
      parsedFromRoadmap: true,
    };
  }

  const fallback = inferRoleFallbackBand(targetRole);
  return {
    ...fallback,
    parsedFromRoadmap: false,
  };
}

export interface BenchmarkComputationInput {
  baselineLowUsd: number;
  baselineHighUsd: number;
  regionId: RegionId;
  remoteNationalPolicy: boolean;
  levelId: CareerLevelId;
  stageId: CompanyStageId;
  yearsExperience: number;
  roadmapProgressPercent: number;
  leverageId: LeverageStatusId;
  showLocalCurrency: boolean;
  offerBaseLocal: number;
  offerBonusLocal: number;
  offerEquityLocal: number;
  walkAwayLocal: number;
}

export interface CompTierBreakdown {
  base: number;
  bonus: number;
  equity: number;
  total: number;
}

export interface BenchmarkComputationResult {
  region: RegionBenchmark;
  currencyCode: string;
  currencySymbol: string;
  fxMultiplier: number;
  effectiveGeoMultiplier: number;
  p25: CompTierBreakdown;
  p50: CompTierBreakdown;
  p75: CompTierBreakdown;
  offerTotal: number;
  offerBaseDeltaVsMedian: number;
  offerTotalDeltaVsMedian: number;
  offerTotalDeltaPct: number;
  estimatedPercentile: number;
  recommendedCounterBase: number;
  recommendedCounterTotal: number;
  yearOneBridgeSignOn: number;
  meetsWalkAway: boolean;
  offerPositionPct: number;
  counterPositionPct: number;
  medianPositionPct: number;
}

function roundToCleanIncrement(amount: number, fxMultiplier: number): number {
  const step = fxMultiplier >= 20 ? 10000 : 1000;
  return Math.max(0, Math.round(amount / step) * step);
}

export function computeCompensationBenchmark(
  input: BenchmarkComputationInput
): BenchmarkComputationResult {
  const region =
    REGION_BENCHMARKS.find((r) => r.id === input.regionId) || REGION_BENCHMARKS[0];
  const level =
    LEVEL_TIERS.find((l) => l.id === input.levelId) || LEVEL_TIERS[1];
  const stage =
    COMPANY_STAGES.find((s) => s.id === input.stageId) || COMPANY_STAGES[1];
  const leverage =
    LEVERAGE_OPTIONS.find((lv) => lv.id === input.leverageId) || LEVERAGE_OPTIONS[0];

  const useLocal = input.showLocalCurrency && region.currency !== 'USD';
  const currencyCode = useLocal ? region.currency : 'USD';
  const currencySymbol = useLocal ? region.symbol : '$';
  const fxMultiplier = useLocal ? region.fxFromUsd : 1;

  // Location-agnostic national US policy retains 1.00x for US regions and softens international gap slightly
  const effectiveGeoMultiplier = input.remoteNationalPolicy
    ? region.currency === 'USD'
      ? 1.0
      : Math.min(1.0, region.multiplier + 0.1)
    : region.multiplier;

  // Experience & roadmap completion nudges realistic positioning within band (0% to +8%)
  const expBoost = Math.min(0.06, Math.max(0, (Number(input.yearsExperience) || 0) * 0.008));
  const roadmapBoost = Math.min(0.04, Math.max(0, (input.roadmapProgressPercent / 100) * 0.04));
  const combinedCashScale =
    effectiveGeoMultiplier *
    level.multiplier *
    stage.cashMultiplier *
    (1 + expBoost + roadmapBoost) *
    fxMultiplier;

  const safeLow = Math.max(30000, Math.min(input.baselineLowUsd, input.baselineHighUsd));
  const safeHigh = Math.max(safeLow + 5000, Math.max(input.baselineLowUsd, input.baselineHighUsd));
  const midUsd = (safeLow + safeHigh) / 2;

  const buildTier = (usdBase: number, bonusFactor: number, equityFactor: number): CompTierBreakdown => {
    const base = roundToCleanIncrement(usdBase * combinedCashScale, fxMultiplier);
    const bonus = roundToCleanIncrement(base * stage.bonusPct * bonusFactor, fxMultiplier);
    const equity = roundToCleanIncrement(base * stage.equityPct * equityFactor, fxMultiplier);
    return {
      base,
      bonus,
      equity,
      total: base + bonus + equity,
    };
  };

  const p25 = buildTier(safeLow, 0.85, 0.8);
  const p50 = buildTier(midUsd, 1.0, 1.0);
  const p75 = buildTier(safeHigh, 1.15, 1.25);

  const offerBase = Math.max(0, Number(input.offerBaseLocal) || 0);
  const offerBonus = Math.max(0, Number(input.offerBonusLocal) || 0);
  const offerEquity = Math.max(0, Number(input.offerEquityLocal) || 0);
  const offerTotal = offerBase + offerBonus + offerEquity;

  const offerBaseDeltaVsMedian = offerBase - p50.base;
  const offerTotalDeltaVsMedian = offerTotal - p50.total;
  const offerTotalDeltaPct =
    p50.total > 0 ? Math.round((offerTotalDeltaVsMedian / p50.total) * 100) : 0;

  // Estimate percentile inside [p25.total, p75.total]
  let estimatedPercentile = 50;
  if (p75.total > p25.total) {
    const ratio = (offerTotal - p25.total) / (p75.total - p25.total);
    estimatedPercentile = Math.max(5, Math.min(95, Math.round(25 + ratio * 50)));
  }

  // Counter anchor: max of 75th percentile or offer + leverage boost, capped cleanly at 1.18x p75
  const boostCandidate = offerBase > 0 ? offerBase * (1 + leverage.anchorBoostPct) : p75.base;
  const rawCounterBase = Math.max(p50.base, Math.min(p75.base * 1.15, Math.max(p75.base * 0.96, boostCandidate)));
  const recommendedCounterBase = roundToCleanIncrement(rawCounterBase, fxMultiplier);
  const recommendedCounterTotal =
    recommendedCounterBase +
    Math.max(offerBonus, p50.bonus) +
    Math.max(offerEquity, p50.equity);

  const yearOneBridgeSignOn = roundToCleanIncrement(
    Math.max(p50.base * 0.06, recommendedCounterBase - offerBase),
    fxMultiplier
  );

  const meetsWalkAway = offerTotal >= (Number(input.walkAwayLocal) || 0);

  // Scale positions on a [p25 * 0.8, p75 * 1.2] track for visual range bar
  const minTrack = p25.total * 0.8;
  const maxTrack = p75.total * 1.2;
  const toTrackPct = (val: number) =>
    maxTrack > minTrack
      ? Math.max(2, Math.min(98, Math.round(((val - minTrack) / (maxTrack - minTrack)) * 100)))
      : 50;

  return {
    region,
    currencyCode,
    currencySymbol,
    fxMultiplier,
    effectiveGeoMultiplier,
    p25,
    p50,
    p75,
    offerTotal,
    offerBaseDeltaVsMedian,
    offerTotalDeltaVsMedian,
    offerTotalDeltaPct,
    estimatedPercentile,
    recommendedCounterBase,
    recommendedCounterTotal,
    yearOneBridgeSignOn,
    meetsWalkAway,
    offerPositionPct: toTrackPct(offerTotal),
    counterPositionPct: toTrackPct(recommendedCounterTotal),
    medianPositionPct: toTrackPct(p50.total),
  };
}

export function formatCurrencyValue(
  amount: number,
  currencyCode: string,
  symbol: string,
  compact = false
): string {
  const safe = Math.round(Number(amount) || 0);
  if (compact) {
    if (currencyCode === 'INR') {
      const lakhs = safe / 100000;
      return `${symbol}${lakhs >= 10 ? lakhs.toFixed(1) : lakhs.toFixed(2)}L`;
    }
    return `${symbol}${(safe / 1000).toFixed(0)}k`;
  }
  const locale = currencyCode === 'INR' ? 'en-IN' : 'en-US';
  return `${symbol}${safe.toLocaleString(locale)}`;
}
