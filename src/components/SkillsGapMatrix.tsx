import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Grid2x2,
  Layers,
  ListChecks,
  Loader2,
  Plus,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { CareerPathRecommendation, DiscoveryResult } from '../types/career';
import {
  BENCHMARK_ROLE_SPECS,
  buildCrossRoleMatrixRows,
  buildSpecsFromDiscovery,
  evaluateRoleGap,
  RoleGapAnalysis,
  SkillMatchStatus,
} from '../utils/skillsGapMatrix';

interface SkillsGapMatrixProps {
  userSkills: string[];
  targetRoleHint: string;
  discovery: DiscoveryResult | null;
  onAddUserSkill: (skill: string) => void;
  onSelectPathForRoadmap?: (path: CareerPathRecommendation) => Promise<void>;
  generatingRoadmapRole: string | null;
}

type FilterStatus = 'all' | SkillMatchStatus;
type MatrixViewMode = 'mapping' | 'cross-role';

function getScoreTone(pct: number) {
  if (pct >= 75) {
    return {
      text: 'text-emerald-700 dark:text-teal-300',
      bar: 'bg-emerald-600 dark:bg-teal-400',
      badge:
        'bg-emerald-50 dark:bg-teal-950/60 text-emerald-800 dark:text-teal-200 border-emerald-200 dark:border-teal-800',
    };
  }
  if (pct >= 45) {
    return {
      text: 'text-accent-text',
      bar: 'bg-accent',
      badge: 'bg-accent-soft text-accent-text border-accent-line',
    };
  }
  return {
    text: 'text-amber-700 dark:text-amber-300',
    bar: 'bg-amber-500 dark:bg-amber-400',
    badge:
      'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800',
  };
}

function StatusBadge({ status, matchPercent }: { status: SkillMatchStatus; matchPercent: number }) {
  if (status === 'matched') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded border bg-emerald-50 dark:bg-teal-950/60 text-emerald-800 dark:text-teal-200 border-emerald-200 dark:border-teal-800 whitespace-nowrap tabular-nums">
        <CheckCircle2 className="w-3 h-3 shrink-0" />
        <span>Matched · {matchPercent}%</span>
      </span>
    );
  }
  if (status === 'partial') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded border bg-accent-soft text-accent-text border-accent-line whitespace-nowrap tabular-nums">
        <Layers className="w-3 h-3 shrink-0" />
        <span>Partial · {matchPercent}%</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded border bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800 whitespace-nowrap tabular-nums">
      <AlertCircle className="w-3 h-3 shrink-0" />
      <span>Gap · 0%</span>
    </span>
  );
}

export function SkillsGapMatrix({
  userSkills,
  targetRoleHint,
  discovery,
  onAddUserSkill,
  onSelectPathForRoadmap,
  generatingRoadmapRole,
}: SkillsGapMatrixProps) {
  const recommendedSpecs = useMemo(() => buildSpecsFromDiscovery(discovery), [discovery]);
  const hasRecommended = recommendedSpecs.length > 0;

  const [sourceMode, setSourceMode] = useState<'recommended' | 'benchmarks'>(
    hasRecommended ? 'recommended' : 'benchmarks'
  );
  const [viewMode, setViewMode] = useState<MatrixViewMode>('mapping');
  const [filterStatus, setFilterStatus] = useState<FilterStatus>('all');
  const [selectedRoleId, setSelectedRoleId] = useState<string>('');

  // Auto-switch to recommended paths when AI discovery finishes
  useEffect(() => {
    if (recommendedSpecs.length > 0) {
      setSourceMode('recommended');
      setSelectedRoleId(recommendedSpecs[0].id);
    }
  }, [recommendedSpecs]);

  const activeSpecs = useMemo(() => {
    if (sourceMode === 'recommended' && recommendedSpecs.length > 0) {
      return recommendedSpecs;
    }
    // Order benchmark specs so any role matching user's targetRoleHint appears first
    const hint = targetRoleHint.trim().toLowerCase();
    if (!hint) return BENCHMARK_ROLE_SPECS.slice(0, 3);
    const sorted = [...BENCHMARK_ROLE_SPECS].sort((a, b) => {
      const aHit = a.targetRole.toLowerCase().includes(hint) || hint.includes(a.targetRole.toLowerCase()) ? 1 : 0;
      const bHit = b.targetRole.toLowerCase().includes(hint) || hint.includes(b.targetRole.toLowerCase()) ? 1 : 0;
      return bHit - aHit;
    });
    return sorted.slice(0, 3);
  }, [sourceMode, recommendedSpecs, targetRoleHint]);

  const analyses: RoleGapAnalysis[] = useMemo(
    () =>
      activeSpecs
        .map((spec) => evaluateRoleGap(spec, userSkills))
        .sort((a, b) => b.overallMatchPercent - a.overallMatchPercent),
    [activeSpecs, userSkills]
  );

  const selectedAnalysis = useMemo(
    () => analyses.find((a) => a.role.id === selectedRoleId) || analyses[0] || null,
    [analyses, selectedRoleId]
  );

  const filteredEvaluations = useMemo(() => {
    if (!selectedAnalysis) return [];
    const list =
      filterStatus === 'all'
        ? selectedAnalysis.evaluations
        : selectedAnalysis.evaluations.filter((e) => e.status === filterStatus);
    return [...list].sort((a, b) => a.matchPercent - b.matchPercent);
  }, [selectedAnalysis, filterStatus]);

  const crossRoleRows = useMemo(() => buildCrossRoleMatrixRows(analyses), [analyses]);

  return (
    <section
      aria-label="Visual Skills Gap Comparison Matrix"
      className="bg-surface border border-line rounded-xl p-5 sm:p-6 space-y-5"
    >
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-line pb-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold text-accent-text">
            Real-Time Competency Comparison
          </p>
          <h2 className="font-display text-lg sm:text-xl font-bold text-ink">
            Skills Gap Comparison Matrix
          </h2>
          <p className="text-xs sm:text-sm text-ink-muted">
            Maps your {userSkills.length} current {userSkills.length === 1 ? 'skill' : 'skills'} directly against target role requirements with live weighted match percentages.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {hasRecommended && (
            <div className="inline-flex items-center gap-1 p-1 bg-subtle border border-line rounded-lg">
              <button
                type="button"
                onClick={() => setSourceMode('recommended')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  sourceMode === 'recommended'
                    ? 'bg-surface text-ink shadow-sm'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                AI Recommended ({recommendedSpecs.length})
              </button>
              <button
                type="button"
                onClick={() => setSourceMode('benchmarks')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  sourceMode === 'benchmarks'
                    ? 'bg-surface text-ink shadow-sm'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                Role Benchmarks
              </button>
            </div>
          )}

          <div className="inline-flex items-center gap-1 p-1 bg-subtle border border-line rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('mapping')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'mapping'
                  ? 'bg-surface text-ink shadow-sm'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <ListChecks className="w-3.5 h-3.5" />
              <span>Direct Mapping</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cross-role')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'cross-role'
                  ? 'bg-surface text-ink shadow-sm'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <Grid2x2 className="w-3.5 h-3.5" />
              <span>Multi-Role Matrix</span>
            </button>
          </div>
        </div>
      </div>

      {/* Role Match Scoreboard Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        {analyses.map((item) => {
          const isSelected = selectedAnalysis?.role.id === item.role.id;
          const tone = getScoreTone(item.overallMatchPercent);
          return (
            <button
              key={item.role.id}
              type="button"
              onClick={() => {
                setSelectedRoleId(item.role.id);
                setViewMode('mapping');
              }}
              className={`text-left p-4 rounded-xl border transition-all space-y-3 cursor-pointer ${
                isSelected
                  ? 'bg-accent-soft/60 border-accent-line ring-1 ring-accent-line'
                  : 'bg-canvas border-line hover:border-line-strong'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-ink-muted">
                    {item.role.source === 'recommended' ? 'AI Pivot Match' : 'Role Benchmark'}
                  </p>
                  <h3 className="font-display text-sm sm:text-base font-bold text-ink truncate mt-0.5">
                    {item.role.targetRole}
                  </h3>
                </div>
                <span
                  className={`font-mono text-xl font-bold tabular-nums shrink-0 ${tone.text}`}
                >
                  {item.overallMatchPercent}%
                </span>
              </div>

              <div className="h-2 w-full bg-subtle rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${tone.bar}`}
                  style={{ width: `${Math.max(4, item.overallMatchPercent)}%` }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-ink-muted">
                <span className="text-emerald-700 dark:text-teal-300">
                  {item.matchedCount} matched
                </span>
                <span className="text-accent-text">{item.partialCount} partial</span>
                <span className="text-amber-700 dark:text-amber-300">{item.gapCount} gaps</span>
              </div>
            </button>
          );
        })}
      </div>

      {userSkills.length === 0 && (
        <div className="p-3.5 rounded-lg bg-canvas border border-dashed border-line-strong text-xs text-ink-secondary">
          Add your existing skills on the left (or load a Starter Profile above) to watch each target role match percentage update live.
        </div>
      )}

      {/* VIEW 1: Direct Requirement-to-User-Skill Mapping */}
      {viewMode === 'mapping' && selectedAnalysis && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `All (${selectedAnalysis.totalRequirements})` },
                  { id: 'gap', label: `Gaps (${selectedAnalysis.gapCount})` },
                  { id: 'partial', label: `Partial (${selectedAnalysis.partialCount})` },
                  { id: 'matched', label: `Matched (${selectedAnalysis.matchedCount})` },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setFilterStatus(chip.id)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                    filterStatus === chip.id
                      ? 'bg-accent text-accent-ink border-accent'
                      : 'bg-canvas text-ink-secondary border-line-strong hover:bg-subtle'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            {selectedAnalysis.role.recommendation && onSelectPathForRoadmap && (
              <button
                type="button"
                disabled={Boolean(generatingRoadmapRole)}
                onClick={() =>
                  selectedAnalysis.role.recommendation &&
                  void onSelectPathForRoadmap(selectedAnalysis.role.recommendation)
                }
                className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-accent-ink bg-accent hover:bg-accent-hover disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {generatingRoadmapRole === selectedAnalysis.role.targetRole ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ArrowRight className="w-3.5 h-3.5" />
                )}
                <span>
                  {generatingRoadmapRole === selectedAnalysis.role.targetRole
                    ? 'Building Roadmap...'
                    : `Close ${selectedAnalysis.gapCount} Gap${selectedAnalysis.gapCount === 1 ? '' : 's'} in Roadmap`}
                </span>
              </button>
            )}
          </div>

          <div className="border border-line rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[580px]">
                <thead>
                  <tr className="bg-canvas border-b border-line text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    <th className="py-2.5 px-4">Target Role Requirement</th>
                    <th className="py-2.5 px-4">Your Mapped Skill(s)</th>
                    <th className="py-2.5 px-4">Match Score</th>
                    <th className="py-2.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line text-xs">
                  {filteredEvaluations.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-6 px-4 text-center text-ink-muted">
                        No requirements match the selected filter.
                      </td>
                    </tr>
                  ) : (
                    filteredEvaluations.map((ev) => {
                      const tone = getScoreTone(ev.matchPercent);
                      const alreadyInSkills = userSkills.some(
                        (s) => s.toLowerCase() === ev.requirement.toLowerCase()
                      );
                      return (
                        <tr key={ev.requirement} className="hover:bg-subtle/40 transition-colors">
                          <td className="py-3 px-4 align-top">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-ink text-xs sm:text-sm">
                                {ev.requirement}
                              </span>
                              <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold text-ink-muted bg-subtle border border-line rounded">
                                {ev.priority}
                              </span>
                            </div>
                            <p className="text-[11px] text-ink-muted mt-1">{ev.reason}</p>
                          </td>

                          <td className="py-3 px-4 align-top">
                            {ev.matchedUserSkills.length > 0 ? (
                              <div className="flex flex-wrap gap-1.5">
                                {ev.matchedUserSkills.map((skill) => (
                                  <span
                                    key={skill}
                                    className="px-2 py-0.5 text-[11px] font-medium text-ink bg-canvas border border-line-strong rounded-md"
                                  >
                                    {skill}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="text-[11px] text-ink-muted italic">
                                No matching skill listed
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-4 align-top w-44">
                            <div className="space-y-1.5">
                              <StatusBadge status={ev.status} matchPercent={ev.matchPercent} />
                              <div className="h-1.5 w-full bg-subtle rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${tone.bar}`}
                                  style={{ width: `${Math.max(4, ev.matchPercent)}%` }}
                                />
                              </div>
                            </div>
                          </td>

                          <td className="py-3 px-4 align-top text-right whitespace-nowrap">
                            {ev.status === 'matched' || alreadyInSkills ? (
                              <span className="text-[11px] font-semibold text-emerald-700 dark:text-teal-300">
                                Covered
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onAddUserSkill(ev.requirement)}
                                title="Already have this skill? Add it to your profile"
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-ink-secondary bg-canvas hover:bg-accent-soft hover:text-accent-text border border-line-strong rounded-md transition-colors cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                                <span>I Have This</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 2: Cross-Role Comparison Matrix Heatmap */}
      {viewMode === 'cross-role' && (
        <div className="border border-line rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[620px]">
              <thead>
                <tr className="bg-canvas border-b border-line text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  <th className="py-3 px-4">Competency / Requirement</th>
                  <th className="py-3 px-3">Your Skill Match</th>
                  {analyses.map((a) => (
                    <th key={a.role.id} className="py-3 px-3 text-center">
                      <span className="block text-ink font-bold normal-case text-xs">
                        {a.role.targetRole}
                      </span>
                      <span
                        className={`font-mono text-[11px] tabular-nums ${getScoreTone(a.overallMatchPercent).text}`}
                      >
                        {a.overallMatchPercent}% overall
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line text-xs">
                {crossRoleRows.map((row) => (
                  <tr key={row.requirementKey} className="hover:bg-subtle/40 transition-colors">
                    <td className="py-2.5 px-4 font-semibold text-ink">
                      {row.requirementLabel}
                    </td>
                    <td className="py-2.5 px-3">
                      {row.matchedUserSkills.length > 0 ? (
                        <span className="text-[11px] text-ink-secondary">
                          {row.matchedUserSkills.slice(0, 2).join(', ')}
                        </span>
                      ) : (
                        <span className="text-[11px] text-ink-muted">—</span>
                      )}
                    </td>
                    {analyses.map((a) => {
                      const cell = row.cells[a.role.id];
                      if (!cell || !cell.required) {
                        return (
                          <td
                            key={a.role.id}
                            className="py-2.5 px-3 text-center text-ink-muted font-mono text-[11px]"
                          >
                            —
                          </td>
                        );
                      }
                      const pct = cell.matchPercent ?? 0;
                      const tone = getScoreTone(pct);
                      return (
                        <td key={a.role.id} className="py-2.5 px-3 text-center">
                          <span
                            className={`inline-flex items-center justify-center min-w-[60px] px-2 py-0.5 text-[11px] font-mono font-semibold rounded border tabular-nums ${tone.badge}`}
                          >
                            {pct}%
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-canvas border-t border-line font-semibold">
                  <td colSpan={2} className="py-3 px-4 text-xs text-ink">
                    Weighted Target Role Match
                  </td>
                  {analyses.map((a) => (
                    <td key={a.role.id} className="py-3 px-3 text-center">
                      <span
                        className={`font-mono text-sm font-bold tabular-nums ${getScoreTone(a.overallMatchPercent).text}`}
                      >
                        {a.overallMatchPercent}%
                      </span>
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
