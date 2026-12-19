import {
  Check,
  Copy,
  Globe2,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { optionalAuthFetch } from '../lib/firebase';
import {
  NegotiationPlaybookResult,
  TransitionRoadmap,
  UserProfile,
} from '../types/career';
import {
  CareerLevelId,
  COMPANY_STAGES,
  CompanyStageId,
  computeCompensationBenchmark,
  formatCurrencyValue,
  LEVEL_TIERS,
  LEVERAGE_OPTIONS,
  LeverageStatusId,
  parseSalaryBand,
  REGION_BENCHMARKS,
  RegionId,
} from '../utils/compensation';
import { ToastVariant } from './ToastContainer';

interface CompensationBenchmarkCalculatorProps {
  roadmap: TransitionRoadmap;
  profile: UserProfile;
  progressPercent: number;
  onNotify?: (message: string, variant?: ToastVariant) => void;
}

export function CompensationBenchmarkCalculator({
  roadmap,
  profile,
  progressPercent,
  onNotify,
}: CompensationBenchmarkCalculatorProps) {
  const parsedBand = useMemo(
    () => parseSalaryBand(roadmap.salaryBand || '', roadmap.targetRole),
    [roadmap.salaryBand, roadmap.targetRole]
  );

  const [regionId, setRegionId] = useState<RegionId>('us-national');
  const [remoteNationalPolicy, setRemoteNationalPolicy] = useState(false);
  const [showLocalCurrency, setShowLocalCurrency] = useState(true);
  const [levelId, setLevelId] = useState<CareerLevelId>(
    profile.yearsExperience >= 6 ? 'senior' : profile.yearsExperience >= 2 ? 'mid' : 'entry'
  );
  const [stageId, setStageId] = useState<CompanyStageId>('growth');
  const [leverageId, setLeverageId] = useState<LeverageStatusId>('none');

  const [baselineLowUsd, setBaselineLowUsd] = useState<number>(parsedBand.lowUsd);
  const [baselineHighUsd, setBaselineHighUsd] = useState<number>(parsedBand.highUsd);

  const [offerBase, setOfferBase] = useState<number>(0);
  const [offerBonus, setOfferBonus] = useState<number>(0);
  const [offerEquity, setOfferEquity] = useState<number>(0);
  const [walkAwayMin, setWalkAwayMin] = useState<number>(0);
  const [offerCustomized, setOfferCustomized] = useState(false);

  const [customNotes, setCustomNotes] = useState('');
  const [playbook, setPlaybook] = useState<NegotiationPlaybookResult | null>(null);
  const [loadingPlaybook, setLoadingPlaybook] = useState(false);
  const [playbookError, setPlaybookError] = useState<string | null>(null);
  const [copiedEmail, setCopiedEmail] = useState(false);

  // Sync baseline when switching active roadmap
  useEffect(() => {
    setBaselineLowUsd(parsedBand.lowUsd);
    setBaselineHighUsd(parsedBand.highUsd);
    setOfferCustomized(false);
    setPlaybook(null);
    setPlaybookError(null);
  }, [roadmap.id, parsedBand.lowUsd, parsedBand.highUsd]);

  const benchmark = useMemo(
    () =>
      computeCompensationBenchmark({
        baselineLowUsd,
        baselineHighUsd,
        regionId,
        remoteNationalPolicy,
        levelId,
        stageId,
        yearsExperience: profile.yearsExperience,
        roadmapProgressPercent: progressPercent,
        leverageId,
        showLocalCurrency,
        offerBaseLocal: offerBase,
        offerBonusLocal: offerBonus,
        offerEquityLocal: offerEquity,
        walkAwayLocal: walkAwayMin,
      }),
    [
      baselineLowUsd,
      baselineHighUsd,
      regionId,
      remoteNationalPolicy,
      levelId,
      stageId,
      profile.yearsExperience,
      progressPercent,
      leverageId,
      showLocalCurrency,
      offerBase,
      offerBonus,
      offerEquity,
      walkAwayMin,
    ]
  );

  // Keep offer fields seeded near ~35th percentile until user manually edits them
  useEffect(() => {
    if (!offerCustomized) {
      const seedBase = Math.round((benchmark.p25.base + benchmark.p50.base) / 2);
      setOfferBase(seedBase);
      setOfferBonus(benchmark.p25.bonus);
      setOfferEquity(benchmark.p25.equity);
      setWalkAwayMin(benchmark.p25.total);
    }
  }, [
    offerCustomized,
    benchmark.p25.base,
    benchmark.p50.base,
    benchmark.p25.bonus,
    benchmark.p25.equity,
    benchmark.p25.total,
  ]);

  const fmt = (val: number, compact = false) =>
    formatCurrencyValue(val, benchmark.currencyCode, benchmark.currencySymbol, compact);

  const selectedRegion = benchmark.region;
  const selectedLevel = LEVEL_TIERS.find((l) => l.id === levelId) || LEVEL_TIERS[1];
  const selectedStage = COMPANY_STAGES.find((s) => s.id === stageId) || COMPANY_STAGES[1];
  const selectedLeverage =
    LEVERAGE_OPTIONS.find((l) => l.id === leverageId) || LEVERAGE_OPTIONS[0];

  const handleResetOfferToBenchmark = () => {
    setBaselineLowUsd(parsedBand.lowUsd);
    setBaselineHighUsd(parsedBand.highUsd);
    setOfferCustomized(false);
    setPlaybook(null);
    onNotify?.('Reset offer and baseline band to market benchmarks.', 'info');
  };

  const handleGeneratePlaybook = async () => {
    setLoadingPlaybook(true);
    setPlaybookError(null);
    try {
      const res = await optionalAuthFetch('/api/coach/negotiation-playbook', {
        method: 'POST',
        body: JSON.stringify({
          targetRole: roadmap.targetRole,
          currentRole: profile.currentRole,
          regionLabel: `${selectedRegion.label} (${benchmark.currencyCode}${
            remoteNationalPolicy ? ', national remote band' : ''
          })`,
          levelLabel: selectedLevel.label,
          companyStageLabel: selectedStage.label,
          transferableSkills: roadmap.transferableSkills,
          roadmapProgressPercent: progressPercent,
          offerBaseFormatted: fmt(offerBase),
          offerTotalFormatted: fmt(benchmark.offerTotal),
          medianTotalFormatted: fmt(benchmark.p50.total),
          counterBaseFormatted: fmt(benchmark.recommendedCounterBase),
          signOnBridgeFormatted: fmt(benchmark.yearOneBridgeSignOn),
          leverageStatus: selectedLeverage.label,
          customNotes: customNotes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Unable to generate negotiation playbook.');
      }
      setPlaybook(data as NegotiationPlaybookResult);
      onNotify?.('Generated custom counter-offer negotiation playbook.', 'success');
    } catch (err) {
      setPlaybookError(
        err instanceof Error ? err.message : 'Unable to generate negotiation strategy.'
      );
    } finally {
      setLoadingPlaybook(false);
    }
  };

  const handleCopyEmail = async () => {
    if (!playbook?.counterEmailDraft) return;
    try {
      await navigator.clipboard.writeText(playbook.counterEmailDraft);
      setCopiedEmail(true);
      onNotify?.('Copied counter-offer email draft.', 'success');
      setTimeout(() => setCopiedEmail(false), 2000);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = playbook.counterEmailDraft;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      setCopiedEmail(true);
      onNotify?.('Copied counter-offer email draft.', 'success');
      setTimeout(() => setCopiedEmail(false), 2000);
    }
  };

  const deltaSign = benchmark.offerTotalDeltaVsMedian >= 0 ? '+' : '-';
  const absDeltaTotal = Math.abs(benchmark.offerTotalDeltaVsMedian);

  return (
    <section
      id="compensation-calculator"
      aria-labelledby="comp-calc-heading"
      className="bg-surface border border-line rounded-xl p-6 sm:p-8 space-y-8"
    >
      {/* Section Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-line pb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-accent-text mb-1">
            <span>Compensation Calibration</span>
            <span aria-hidden="true">·</span>
            <span>{roadmap.targetRole}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Roadmap readiness: {progressPercent}%
            </span>
          </div>
          <h2
            id="comp-calc-heading"
            className="font-display text-xl sm:text-2xl font-bold text-ink text-balance"
          >
            Salary Negotiation & Regional Benchmark Calculator
          </h2>
          <p className="text-sm text-ink-muted mt-1 max-w-2xl">
            Adjust geographic market multipliers, company stage equity mixes, and offer details to benchmark total compensation and generate tailored counter-offer scripts.
          </p>
        </div>

        <button
          type="button"
          onClick={handleResetOfferToBenchmark}
          className="self-start lg:self-auto inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-ink-secondary bg-subtle hover:bg-subtle-hover border border-line rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset Offer to Market Floor</span>
        </button>
      </div>

      {/* Main 12-Column Split: Controls Left (5) + Live Market & Offer Readout Right (7) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left: Market Parameters & Offer Inputs */}
        <div className="lg:col-span-5 space-y-6">
          {/* Regional Market Selector */}
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-ink-secondary">
              <Globe2 className="w-3.5 h-3.5 text-accent-text" />
              <span>Regional Market & Role Calibration</span>
            </div>

            <div>
              <label
                htmlFor="compRegionSelect"
                className="block text-xs font-medium text-ink-secondary mb-1.5"
              >
                Target Region / Metro Hub
              </label>
              <select
                id="compRegionSelect"
                value={regionId}
                onChange={(e) => {
                  setRegionId(e.target.value as RegionId);
                  setOfferCustomized(false);
                }}
                className="w-full px-3.5 py-2.5 text-sm text-ink bg-canvas border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
              >
                {REGION_BENCHMARKS.map((reg) => (
                  <option key={reg.id} value={reg.id}>
                    {reg.label} ({reg.multiplier.toFixed(2)}x)
                  </option>
                ))}
              </select>
              <p className="text-xs text-ink-muted mt-1.5">{selectedRegion.note}</p>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-ink-secondary">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={remoteNationalPolicy}
                  onChange={(e) => {
                    setRemoteNationalPolicy(e.target.checked);
                    setOfferCustomized(false);
                  }}
                  className="w-4 h-4 rounded accent-[var(--accent-bg)]"
                />
                <span>Location-agnostic remote band</span>
              </label>

              {selectedRegion.currency !== 'USD' && (
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showLocalCurrency}
                    onChange={(e) => {
                      setShowLocalCurrency(e.target.checked);
                      setOfferCustomized(false);
                    }}
                    className="w-4 h-4 rounded accent-[var(--accent-bg)]"
                  />
                  <span>Display in {selectedRegion.currency}</span>
                </label>
              )}
            </div>

            {/* Target Level */}
            <div>
              <span className="block text-xs font-medium text-ink-secondary mb-1.5">
                Target Role Level
              </span>
              <div className="grid grid-cols-3 gap-1 p-1 bg-subtle border border-line rounded-lg">
                {LEVEL_TIERS.map((lvl) => {
                  const active = levelId === lvl.id;
                  return (
                    <button
                      key={lvl.id}
                      type="button"
                      onClick={() => {
                        setLevelId(lvl.id);
                        setOfferCustomized(false);
                      }}
                      className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors truncate cursor-pointer ${
                        active
                          ? 'bg-surface text-ink shadow-sm font-semibold'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      {lvl.id === 'entry'
                        ? 'Entry Pivot'
                        : lvl.id === 'mid'
                        ? 'Mid-Level'
                        : 'Senior'}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Company Stage */}
            <div>
              <label
                htmlFor="compStageSelect"
                className="block text-xs font-medium text-ink-secondary mb-1.5"
              >
                Company Stage & Equity Structure
              </label>
              <select
                id="compStageSelect"
                value={stageId}
                onChange={(e) => {
                  setStageId(e.target.value as CompanyStageId);
                  setOfferCustomized(false);
                }}
                className="w-full px-3.5 py-2.5 text-sm text-ink bg-canvas border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
              >
                {COMPANY_STAGES.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.label} (Bonus {Math.round(st.bonusPct * 100)}% · Equity{' '}
                    {Math.round(st.equityPct * 100)}%)
                  </option>
                ))}
              </select>
            </div>

            {/* US National Baseline Override */}
            <div className="pt-3 border-t border-line space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-ink-secondary">
                  US National Base Range (USD)
                </span>
                <span className="text-ink-muted">
                  {parsedBand.parsedFromRoadmap ? 'From roadmap band' : 'Role benchmark'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="baseLowUsd" className="block text-[11px] text-ink-muted mb-1">
                    Band Min ($)
                  </label>
                  <input
                    id="baseLowUsd"
                    type="number"
                    min={30000}
                    max={500000}
                    step={2500}
                    value={baselineLowUsd}
                    onChange={(e) => {
                      setBaselineLowUsd(Number(e.target.value) || 30000);
                      setOfferCustomized(false);
                    }}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums text-ink bg-canvas border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                  />
                </div>
                <div>
                  <label htmlFor="baseHighUsd" className="block text-[11px] text-ink-muted mb-1">
                    Band Max ($)
                  </label>
                  <input
                    id="baseHighUsd"
                    type="number"
                    min={35000}
                    max={600000}
                    step={2500}
                    value={baselineHighUsd}
                    onChange={(e) => {
                      setBaselineHighUsd(Number(e.target.value) || 35000);
                      setOfferCustomized(false);
                    }}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums text-ink bg-canvas border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                  />
                </div>
              </div>
              {baselineLowUsd > baselineHighUsd && (
                <p className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                  Band Min exceeds Band Max; calculations automatically normalize the upper bound.
                </p>
              )}
            </div>
          </div>

          {/* Current / Target Offer Inputs */}
          <div className="pt-5 border-t border-line space-y-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-ink-secondary">
              <SlidersHorizontal className="w-3.5 h-3.5 text-accent-text" />
              <span>Your Offer & Negotiation Anchor Inputs ({benchmark.currencyCode})</span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="offerBaseInput" className="block text-[11px] text-ink-muted mb-1">
                  Offered Base ({benchmark.currencySymbol})
                </label>
                <input
                  id="offerBaseInput"
                  type="number"
                  min={0}
                  step={benchmark.fxMultiplier >= 20 ? 25000 : 1000}
                  value={offerBase}
                  onChange={(e) => {
                    setOfferCustomized(true);
                    setOfferBase(Math.max(0, Number(e.target.value) || 0));
                  }}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums text-ink bg-canvas border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>

              <div>
                <label htmlFor="offerBonusInput" className="block text-[11px] text-ink-muted mb-1">
                  Annual Bonus ({benchmark.currencySymbol})
                </label>
                <input
                  id="offerBonusInput"
                  type="number"
                  min={0}
                  step={benchmark.fxMultiplier >= 20 ? 10000 : 500}
                  value={offerBonus}
                  onChange={(e) => {
                    setOfferCustomized(true);
                    setOfferBonus(Math.max(0, Number(e.target.value) || 0));
                  }}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums text-ink bg-canvas border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>

              <div>
                <label htmlFor="offerEquityInput" className="block text-[11px] text-ink-muted mb-1">
                  Annual Equity ({benchmark.currencySymbol}/yr)
                </label>
                <input
                  id="offerEquityInput"
                  type="number"
                  min={0}
                  step={benchmark.fxMultiplier >= 20 ? 10000 : 1000}
                  value={offerEquity}
                  onChange={(e) => {
                    setOfferCustomized(true);
                    setOfferEquity(Math.max(0, Number(e.target.value) || 0));
                  }}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums text-ink bg-canvas border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>

              <div>
                <label htmlFor="walkAwayInput" className="block text-[11px] text-ink-muted mb-1">
                  Walk-Away Total ({benchmark.currencySymbol})
                </label>
                <input
                  id="walkAwayInput"
                  type="number"
                  min={0}
                  step={benchmark.fxMultiplier >= 20 ? 25000 : 1000}
                  value={walkAwayMin}
                  onChange={(e) => {
                    setOfferCustomized(true);
                    setWalkAwayMin(Math.max(0, Number(e.target.value) || 0));
                  }}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums text-ink bg-canvas border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="leverageSelect"
                className="block text-xs font-medium text-ink-secondary mb-1.5"
              >
                Negotiation Leverage Position
              </label>
              <select
                id="leverageSelect"
                value={leverageId}
                onChange={(e) => setLeverageId(e.target.value as LeverageStatusId)}
                className="w-full px-3.5 py-2 text-sm text-ink bg-canvas border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
              >
                {LEVERAGE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Right: Regional Benchmark Matrix, Position Bar, Counter-Offer & Levers */}
        <div className="lg:col-span-7 space-y-6">
          {/* 3-Column Market Benchmark Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 bg-canvas border border-line rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-line">
            <div className="p-4">
              <p className="text-xs font-medium text-ink-muted">25th Percentile · Floor</p>
              <p className="mt-1.5 font-mono text-xl font-bold text-ink tabular-nums">
                {fmt(benchmark.p25.total)}
              </p>
              <p className="mt-1 text-xs text-ink-muted font-mono tabular-nums">
                Base {fmt(benchmark.p25.base, true)} · Var {fmt(benchmark.p25.bonus + benchmark.p25.equity, true)}
              </p>
            </div>

            <div className="p-4">
              <p className="text-xs font-semibold text-accent-text">
                50th Percentile · Median
              </p>
              <p className="mt-1.5 font-mono text-xl font-bold text-ink tabular-nums">
                {fmt(benchmark.p50.total)}
              </p>
              <p className="mt-1 text-xs text-ink-muted font-mono tabular-nums">
                Base {fmt(benchmark.p50.base, true)} · Var {fmt(benchmark.p50.bonus + benchmark.p50.equity, true)}
              </p>
            </div>

            <div className="p-4">
              <p className="text-xs font-medium text-ink-muted">
                75th Percentile · Top Target
              </p>
              <p className="mt-1.5 font-mono text-xl font-bold text-ink tabular-nums">
                {fmt(benchmark.p75.total)}
              </p>
              <p className="mt-1 text-xs text-ink-muted font-mono tabular-nums">
                Base {fmt(benchmark.p75.base, true)} · Var {fmt(benchmark.p75.bonus + benchmark.p75.equity, true)}
              </p>
            </div>
          </div>

          {/* Visual Range Position Track */}
          <div className="bg-canvas border border-line rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-medium text-ink-muted">
                  Your Offer vs Regional Market ({selectedRegion.label})
                </p>
                <div className="flex flex-wrap items-baseline gap-3 mt-1">
                  <span className="font-mono text-2xl font-bold text-ink tabular-nums">
                    {fmt(benchmark.offerTotal)}
                  </span>
                  <span
                    className={`text-xs font-semibold font-mono tabular-nums ${
                      benchmark.offerTotalDeltaVsMedian >= 0
                        ? 'text-emerald-700 dark:text-teal-300'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {deltaSign}
                    {fmt(absDeltaTotal)} ({deltaSign}
                    {Math.abs(benchmark.offerTotalDeltaPct)}% vs median)
                  </span>
                </div>
              </div>

              <div className="text-right">
                <p className="text-xs text-ink-muted">Market Placement</p>
                <p className="font-mono text-sm font-bold text-ink tabular-nums">
                  {benchmark.estimatedPercentile}th percentile ·{' '}
                  <span
                    className={
                      benchmark.meetsWalkAway
                        ? 'text-emerald-700 dark:text-teal-300'
                        : 'text-red-700 dark:text-red-400'
                    }
                  >
                    {benchmark.meetsWalkAway ? 'Above Walk-Away' : 'Below Walk-Away'}
                  </span>
                </p>
              </div>
            </div>

            {/* Proportional Track */}
            <div className="space-y-2 pt-1">
              <div className="relative h-3 bg-subtle border border-line rounded-full">
                {/* Median marker */}
                <div
                  title={`Market Median: ${fmt(benchmark.p50.total)}`}
                  style={{ left: `${benchmark.medianPositionPct}%` }}
                  className="absolute top-0 bottom-0 w-0.5 bg-ink-muted/60 -translate-x-1/2"
                />
                {/* Counter-offer anchor target */}
                <div
                  title={`Recommended Counter Total: ${fmt(benchmark.recommendedCounterTotal)}`}
                  style={{ left: `${benchmark.counterPositionPct}%` }}
                  className="absolute top-1/2 w-3 h-3 rounded-full bg-accent border-2 border-surface -translate-x-1/2 -translate-y-1/2"
                />
                {/* Current offer marker */}
                <div
                  title={`Your Offer Total: ${fmt(benchmark.offerTotal)}`}
                  style={{ left: `${benchmark.offerPositionPct}%` }}
                  className="absolute top-1/2 w-3 h-3 rounded-full bg-ink border-2 border-surface -translate-x-1/2 -translate-y-1/2"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted font-mono tabular-nums">
                <span>Offer: {fmt(benchmark.offerTotal, true)}</span>
                <span>Median: {fmt(benchmark.p50.total, true)}</span>
                <span className="text-accent-text font-semibold">
                  Counter Target: {fmt(benchmark.recommendedCounterTotal, true)}
                </span>
              </div>
            </div>
          </div>

          {/* Counter-Offer & Negotiation Levers */}
          <div className="bg-accent-soft/45 border border-accent-line rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-accent-text">
                  Recommended Counter-Offer Strategy
                </p>
                <p className="font-mono text-xl font-bold text-ink tabular-nums mt-0.5">
                  Anchor Base at {fmt(benchmark.recommendedCounterBase)}
                </p>
                <p className="text-xs text-ink-secondary mt-1">
                  Target Total Comp{' '}
                  <span className="font-mono font-semibold tabular-nums">
                    {fmt(benchmark.recommendedCounterTotal)}
                  </span>{' '}
                  · Grounded in {selectedLeverage.label.toLowerCase()} &{' '}
                  {profile.yearsExperience} yrs adjacent experience
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-accent-line/60 text-xs">
              <div>
                <p className="text-ink-muted">If Base Is Capped</p>
                <p className="font-mono font-bold text-ink tabular-nums mt-0.5">
                  {fmt(benchmark.yearOneBridgeSignOn)} Sign-On
                </p>
                <p className="text-ink-secondary mt-0.5">
                  Bridges Year-1 cash gap cleanly
                </p>
              </div>
              <div>
                <p className="text-ink-muted">Accelerated Review</p>
                <p className="font-semibold text-ink mt-0.5">6-Month Merit Check</p>
                <p className="text-ink-secondary mt-0.5">
                  Lock milestone criteria in writing
                </p>
              </div>
              <div>
                <p className="text-ink-muted">Non-Salary Package</p>
                <p className="font-semibold text-ink mt-0.5">
                  {selectedStage.id === 'seed' ? 'Equity + L&D Stipend' : 'RSU Refresh + Stipend'}
                </p>
                <p className="text-ink-secondary mt-0.5">
                  Target certification & relocation cover
                </p>
              </div>
            </div>
          </div>

          {/* Optional AI Counter-Offer Script & Objection Playbook */}
          <div className="border-t border-line pt-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div className="flex-1">
                <label
                  htmlFor="negCustomNotes"
                  className="block text-xs font-semibold text-ink-secondary mb-1.5"
                >
                  Offer Context or Recruiter Constraints (optional)
                </label>
                <input
                  id="negCustomNotes"
                  type="text"
                  maxLength={500}
                  value={customNotes}
                  onChange={(e) => setCustomNotes(e.target.value)}
                  placeholder="e.g., Recruiter mentioned top of junior band, remote flexible, deadline Friday..."
                  className="w-full px-3.5 py-2 text-sm text-ink bg-canvas border border-line-strong rounded-lg placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>
              <button
                type="button"
                onClick={handleGeneratePlaybook}
                disabled={loadingPlaybook}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-accent-ink bg-accent hover:bg-accent-hover disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {loadingPlaybook ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>
                  {loadingPlaybook ? 'Drafting Scripts...' : 'Generate Counter-Offer Playbook'}
                </span>
              </button>
            </div>

            {playbookError && (
              <div
                role="alert"
                className="bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 rounded-lg px-4 py-3 text-sm text-red-800 dark:text-red-200"
              >
                {playbookError}
              </div>
            )}

            {playbook && (
              <div className="bg-canvas border border-line rounded-xl p-5 space-y-5">
                <div>
                  <p className="text-xs font-semibold text-accent-text mb-1">
                    Positioning Angle
                  </p>
                  <p className="text-sm text-ink-secondary leading-relaxed">
                    {playbook.strategySummary}
                  </p>
                </div>

                <div className="pt-4 border-t border-line space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-ink">
                      Counter-Offer Email Draft
                    </p>
                    <button
                      type="button"
                      onClick={handleCopyEmail}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-ink-secondary bg-surface border border-line-strong hover:bg-subtle rounded-md cursor-pointer"
                    >
                      {copiedEmail ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-teal-300" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedEmail ? 'Copied Email' : 'Copy Email'}</span>
                    </button>
                  </div>
                  <pre className="text-xs sm:text-sm text-ink-secondary bg-surface border border-line rounded-lg p-4 whitespace-pre-wrap font-sans leading-relaxed">
                    {playbook.counterEmailDraft}
                  </pre>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-4 border-t border-line">
                  <div>
                    <p className="text-xs font-semibold text-ink mb-2">
                      Live Recruiter Call Talk Track
                    </p>
                    <ul className="space-y-1.5 text-sm text-ink-secondary list-disc pl-4">
                      {playbook.liveCallTalkTrack.map((point, idx) => (
                        <li key={idx}>{point}</li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-ink mb-2">
                      If Base Salary Is Capped
                    </p>
                    <p className="text-sm text-ink-secondary leading-relaxed">
                      {playbook.ifBaseIsCappedFallback}
                    </p>
                  </div>
                </div>

                {playbook.objectionResponses.length > 0 && (
                  <div className="pt-4 border-t border-line space-y-3">
                    <p className="text-xs font-semibold text-ink">
                      Handling Likely Objections
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {playbook.objectionResponses.map((item, idx) => (
                        <div
                          key={idx}
                          className="bg-surface border border-line rounded-lg p-3.5 space-y-1"
                        >
                          <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                            “{item.objection}”
                          </p>
                          <p className="text-xs sm:text-sm text-ink-secondary leading-relaxed">
                            {item.response}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <p className="text-[11px] text-ink-muted leading-relaxed border-t border-line pt-4">
        Benchmark note: Compensation percentiles and counter-offer anchors combine generalized metro multipliers, company stage equity mixes, and roadmap readiness math for planning purposes. Calculator scenarios work completely offline; verify live company pay bands independently before anchoring final negotiations.
      </p>
    </section>
  );
}
