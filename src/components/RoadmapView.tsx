import {
  ArrowRight,
  Calculator,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  FileDown,
  FilePlus2,
  Loader2,
  Save,
  Trash2,
} from 'lucide-react';
import { FormEvent, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { optionalAuthFetch } from '../lib/firebase';
import { ModuleFeedback, RoadmapModule, TransitionRoadmap, UserProfile } from '../types/career';
import { exportRoadmapToPdf } from '../utils/roadmapPdfExport';
import { RoadmapReportOptions } from '../utils/roadmapReport';
import { CompensationBenchmarkCalculator } from './CompensationBenchmarkCalculator';
import { RoadmapExportModal } from './RoadmapExportModal';
import { RoadmapReportDocument } from './RoadmapReportDocument';
import { SkillFieldExplorer } from './SkillFieldExplorer';
import { ToastVariant } from './ToastContainer';

interface RoadmapViewProps {
  profile: UserProfile;
  roadmaps: TransitionRoadmap[];
  activeRoadmapId: string | null;
  onSelectRoadmap: (id: string) => void;
  onGenerateCustomRoadmap: (targetRole: string) => Promise<void>;
  onAddModuleToRoadmap: (roadmapId: string, module: RoadmapModule) => Promise<void>;
  onToggleModule: (roadmapId: string, moduleId: string) => Promise<void>;
  onCompleteAndAddCapstoneToResume: (roadmapId: string, moduleId: string) => Promise<void>;
  onOpenResumeLab: () => void;
  onSaveModuleDrill: (
    roadmapId: string,
    moduleId: string,
    drillDraft: string,
    drillFeedback?: ModuleFeedback
  ) => Promise<void>;
  onDeleteRoadmap: (roadmapId: string) => Promise<void>;
  generating: boolean;
  onNotify?: (message: string, variant?: ToastVariant) => void;
}

function isCapstoneProjectModule(mod: RoadmapModule): boolean {
  return (
    Boolean(mod.capstoneMeta) ||
    /capstone|project|portfolio/i.test(mod.resourceType || '') ||
    /portfolio|front-face|capstone/i.test(mod.phase || '') ||
    /^front-face project:/i.test(mod.title || '')
  );
}

export function RoadmapView({
  profile,
  roadmaps,
  activeRoadmapId,
  onSelectRoadmap,
  onGenerateCustomRoadmap,
  onAddModuleToRoadmap,
  onToggleModule,
  onCompleteAndAddCapstoneToResume,
  onOpenResumeLab,
  onSaveModuleDrill,
  onDeleteRoadmap,
  generating,
  onNotify,
}: RoadmapViewProps) {
  const [customRole, setCustomRole] = useState('');
  const [expandedModuleId, setExpandedModuleId] = useState<string | null>(null);
  const [drillDrafts, setDrillDrafts] = useState<Record<string, string>>({});
  const [drillFeedback, setDrillFeedback] = useState<Record<string, ModuleFeedback>>({});
  const [drillLoadingId, setDrillLoadingId] = useState<string | null>(null);
  const [savingDraftId, setSavingDraftId] = useState<string | null>(null);
  const [addingCapstoneId, setAddingCapstoneId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [printPortalEl, setPrintPortalEl] = useState<HTMLElement | null>(null);
  const [reportOptions, setReportOptions] = useState<RoadmapReportOptions>({
    includePracticePrompts: true,
    includePersonalDrafts: true,
    includeOfflineTracker: true,
    pageFormat: 'letter',
  });

  useEffect(() => {
    setPrintPortalEl(document.getElementById('roadmap-print-portal'));
  }, []);

  const activeRoadmap =
    roadmaps.find((r) => r.id === activeRoadmapId) || roadmaps[0] || null;

  useEffect(() => {
    if (!activeRoadmap) {
      setDrillDrafts({});
      setDrillFeedback({});
      return;
    }
    const drafts: Record<string, string> = {};
    const feedbacks: Record<string, ModuleFeedback> = {};
    for (const mod of activeRoadmap.modules) {
      if (mod.drillDraft) {
        drafts[mod.id] = mod.drillDraft;
      }
      if (mod.drillFeedback) {
        feedbacks[mod.id] = mod.drillFeedback;
      }
    }
    setDrillDrafts(drafts);
    setDrillFeedback(feedbacks);
    setError(null);
  }, [activeRoadmap?.id]);

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    const clean = customRole.trim();
    if (clean.length < 2) {
      setError('Enter a target role with at least 2 characters.');
      return;
    }
    setError(null);
    try {
      await onGenerateCustomRoadmap(clean);
      setCustomRole('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate roadmap.');
    }
  };

  const handleSaveDraft = async (mod: RoadmapModule) => {
    if (!activeRoadmap?.id) return;
    const draft = (drillDrafts[mod.id] || '').trim();
    setSavingDraftId(mod.id);
    setError(null);
    try {
      await onSaveModuleDrill(activeRoadmap.id, mod.id, draft, drillFeedback[mod.id]);
      onNotify?.('Practice draft saved.', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save practice draft.');
    } finally {
      setSavingDraftId(null);
    }
  };

  const handleCoachDrill = async (mod: RoadmapModule) => {
    if (!activeRoadmap) return;
    const draft = (drillDrafts[mod.id] || '').trim();
    if (draft.length < 10) {
      setError('Write at least 10 characters for your practice response before requesting AI coach feedback.');
      return;
    }
    setDrillLoadingId(mod.id);
    setError(null);
    try {
      const res = await optionalAuthFetch('/api/coach/module-feedback', {
        method: 'POST',
        body: JSON.stringify({
          targetRole: activeRoadmap.targetRole,
          moduleTitle: mod.title,
          drillPrompt: mod.drillPrompt,
          userResponse: draft,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to evaluate practice drill.');
      }
      const fb = data as ModuleFeedback;
      setDrillFeedback((prev) => ({ ...prev, [mod.id]: fb }));
      if (activeRoadmap.id) {
        await onSaveModuleDrill(activeRoadmap.id, mod.id, draft, fb);
      }
      onNotify?.('AI coach feedback saved to this module.', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to coach practice response.');
    } finally {
      setDrillLoadingId(null);
    }
  };

  const handleQuickDownloadPdf = () => {
    if (!activeRoadmap) return;
    setExportingPdf(true);
    setError(null);
    try {
      const { filename, pageCount } = exportRoadmapToPdf(
        activeRoadmap,
        profile,
        drillDrafts,
        drillFeedback,
        reportOptions
      );
      onNotify?.(
        `Downloaded ${filename} (${pageCount} ${pageCount === 1 ? 'page' : 'pages'}).`,
        'success'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate roadmap PDF.');
    } finally {
      setExportingPdf(false);
    }
  };

  const completedCount = activeRoadmap
    ? activeRoadmap.modules.filter((m) => m.completed).length
    : 0;
  const totalCount = activeRoadmap ? activeRoadmap.modules.length : 0;
  const totalHours = activeRoadmap
    ? activeRoadmap.modules.reduce((acc, m) => acc + (Number(m.estimatedHours) || 0), 0)
    : 0;
  const progressPercent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  return (
    <div className="space-y-8">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-line pb-5">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink text-balance">
            Interactive Transition Roadmap
          </h1>
          <p className="text-sm text-ink-muted mt-1">
            Step through sequenced modules, complete practice drills with real-time coaching, and track completion.
          </p>
        </div>

        <form onSubmit={handleGenerate} className="flex flex-wrap sm:flex-nowrap items-center gap-2">
          <input
            type="text"
            value={customRole}
            onChange={(e) => setCustomRole(e.target.value)}
            placeholder="Generate roadmap for a target role..."
            className="w-full sm:w-72 px-3.5 py-2 text-sm text-ink bg-surface border border-line-strong rounded-lg placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-accent"
          />
          <button
            type="submit"
            disabled={generating || customRole.trim().length < 2}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-accent-ink bg-accent hover:bg-accent-hover disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {generating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{generating ? 'Building...' : 'Build Plan'}</span>
          </button>
        </form>
      </div>

      {error && (
        <div
          role="alert"
          className="bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 rounded-lg px-4 py-3 text-sm text-red-800 dark:text-red-200"
        >
          {error}
        </div>
      )}

      {/* Smart Skill / Course-to-Field Explorer & Front-Face Capstone Generator */}
      <SkillFieldExplorer
        profile={profile}
        activeRoadmap={activeRoadmap}
        generatingRoadmap={generating}
        onAddModuleToRoadmap={onAddModuleToRoadmap}
        onGenerateRoadmapForRole={onGenerateCustomRoadmap}
        onNotify={onNotify}
      />

      {roadmaps.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-ink-muted mr-1">
            Saved roadmaps:
          </span>
          {roadmaps.map((rm) => {
            const isSelected = rm.id === activeRoadmap?.id;
            return (
              <button
                key={rm.id}
                type="button"
                onClick={() => rm.id && onSelectRoadmap(rm.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isSelected
                    ? 'bg-accent text-accent-ink'
                    : 'bg-surface border border-line-strong text-ink-secondary hover:bg-subtle'
                }`}
              >
                {rm.targetRole}
              </button>
            );
          })}
        </div>
      )}

      {!activeRoadmap ? (
        <div className="bg-surface border border-line rounded-xl p-12 text-center space-y-3">
          <h2 className="font-display text-xl font-semibold text-ink">
            No learning roadmap generated yet
          </h2>
          <p className="text-sm text-ink-muted max-w-md mx-auto leading-relaxed">
            Enter a target role above (for example, Product Manager or Applied AI Engineer) or select a recommended path in the Skill Profiler to generate your phased curriculum.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Roadmap Summary Strip */}
          <div className="bg-surface border border-line rounded-xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted mb-1 tabular-nums">
                  <span>{activeRoadmap.salaryBand}</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeRoadmap.demandOutlook}</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeRoadmap.estimatedWeeks} weeks</span>
                  <span aria-hidden="true">·</span>
                  <span>{totalHours} study hours</span>
                </div>
                <h2 className="font-display text-2xl font-bold text-ink">
                  {activeRoadmap.targetRole}
                </h2>
                <p className="text-sm text-ink-secondary mt-2 max-w-3xl leading-relaxed">
                  {activeRoadmap.rationale}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    document
                      .getElementById('compensation-calculator')
                      ?.scrollIntoView({ behavior: 'smooth' })
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-ink-secondary bg-subtle hover:bg-subtle-hover border border-line-strong rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Calculator className="w-3.5 h-3.5 text-accent-text" />
                  <span>Comp & Negotiation</span>
                </button>

                <button
                  type="button"
                  disabled={exportingPdf}
                  onClick={handleQuickDownloadPdf}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-accent-ink bg-accent hover:bg-accent-hover disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {exportingPdf ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>{exportingPdf ? 'Building PDF...' : 'Download PDF'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setExportOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-ink-secondary bg-subtle hover:bg-subtle-hover border border-line-strong rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FileDown className="w-3.5 h-3.5 text-accent-text" />
                  <span>Export Options</span>
                </button>

                {activeRoadmap.id && (
                  <button
                    type="button"
                    onClick={() => activeRoadmap.id && onDeleteRoadmap(activeRoadmap.id)}
                    title="Delete roadmap"
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-ink-secondary hover:text-red-700 dark:hover:text-red-400 border border-line-strong rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-line">
              <div className="flex items-center justify-between text-xs font-medium">
                <span className="text-ink-secondary">
                  Completion Progress ({completedCount} of {totalCount} modules)
                </span>
                <span className="font-mono text-ink tabular-nums">
                  {progressPercent}%
                </span>
              </div>
              <div className="h-2 w-full bg-subtle rounded-full overflow-hidden">
                <div
                  className="h-full bg-accent transition-all duration-300"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
          </div>

          {/* Interactive Module List */}
          <div className="bg-surface border border-line rounded-xl divide-y divide-line">
            {activeRoadmap.modules.map((mod, idx) => {
              const isExpanded = expandedModuleId === mod.id;
              const feedback = drillFeedback[mod.id];
              const isEvaluating = drillLoadingId === mod.id;
              const isCapstone = isCapstoneProjectModule(mod);
              const isAddingCapstone = addingCapstoneId === mod.id;

              return (
                <div key={mod.id} className="p-6">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    <div className="flex items-start gap-4 min-w-0">
                      <button
                        type="button"
                        onClick={() => activeRoadmap.id && onToggleModule(activeRoadmap.id, mod.id)}
                        aria-label={
                          mod.completed
                            ? `Mark ${mod.title} as incomplete`
                            : `Mark ${mod.title} as completed`
                        }
                        className={`mt-0.5 w-6 h-6 rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                          mod.completed
                            ? 'bg-accent border-accent text-accent-ink'
                            : 'bg-canvas border-line-strong text-transparent hover:border-accent-line'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted tabular-nums">
                          <span>0{idx + 1}. {mod.phase}</span>
                          <span aria-hidden="true">·</span>
                          <span>{mod.resourceType}</span>
                          <span aria-hidden="true">·</span>
                          <span>{mod.estimatedHours} hrs</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              mod.completed
                                ? 'text-emerald-700 dark:text-teal-300 font-semibold'
                                : 'text-amber-700 dark:text-amber-400 font-medium'
                            }
                          >
                            {mod.completed ? 'Completed' : 'In Progress'}
                          </span>
                        </div>
                        <h3 className="font-display text-lg font-semibold text-ink mt-1">
                          {mod.title}
                        </h3>
                        <p className="text-sm text-ink-secondary mt-1 leading-relaxed">
                          {mod.description}
                        </p>
                        <p className="text-xs text-ink-muted mt-2">
                          <span className="font-semibold text-ink-secondary">
                            Recommended deliverable:{' '}
                          </span>
                          {mod.resourceTitle}
                        </p>

                        {mod.capstoneMeta?.techStack && mod.capstoneMeta.techStack.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                            {mod.capstoneMeta.techStack.slice(0, 6).map((tech) => (
                              <span
                                key={tech}
                                className="px-2 py-0.5 text-[11px] font-medium text-ink-secondary bg-subtle border border-line rounded"
                              >
                                {tech}
                              </span>
                            ))}
                          </div>
                        )}

                        {isCapstone && (
                          <div className="flex flex-wrap items-center gap-2.5 mt-3 pt-3 border-t border-line/70">
                            {mod.completed && mod.addedToResume ? (
                              <>
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-emerald-800 dark:text-teal-200 bg-emerald-50 dark:bg-teal-950/60 border border-emerald-200 dark:border-teal-800 rounded-md">
                                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                  <span>Completed · Added to Resume</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={onOpenResumeLab}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-accent-text hover:opacity-80 cursor-pointer"
                                >
                                  <span>View in Resume Lab</span>
                                  <ArrowRight className="w-3.5 h-3.5" />
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                disabled={isAddingCapstone || !activeRoadmap.id}
                                onClick={async () => {
                                  if (!activeRoadmap.id) return;
                                  setAddingCapstoneId(mod.id);
                                  setError(null);
                                  try {
                                    await onCompleteAndAddCapstoneToResume(activeRoadmap.id, mod.id);
                                  } catch (err) {
                                    setError(
                                      err instanceof Error
                                        ? err.message
                                        : 'Unable to add completed project to Resume Lab.'
                                    );
                                  } finally {
                                    setAddingCapstoneId(null);
                                  }
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-accent-ink bg-accent hover:bg-accent-hover disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                              >
                                {isAddingCapstone ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <FilePlus2 className="w-3.5 h-3.5" />
                                )}
                                <span>
                                  {isAddingCapstone
                                    ? 'Adding to Resume...'
                                    : 'Mark Complete & Add to Resume'}
                                </span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setExpandedModuleId(isExpanded ? null : mod.id)}
                      className="self-start inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-ink-secondary bg-subtle hover:bg-subtle-hover border border-line rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <span>{isExpanded ? 'Hide Lab' : 'Open Practice Lab'}</span>
                      {isExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>

                  {isExpanded && (
                    <div className="mt-5 pt-5 border-t border-line sm:pl-10 space-y-4">
                      <div>
                        <p className="text-xs font-semibold text-ink-secondary mb-1">
                          Interactive Practice Prompt
                        </p>
                        <p className="text-sm text-ink-secondary bg-canvas border border-line rounded-lg p-4 leading-relaxed">
                          {mod.drillPrompt}
                        </p>
                      </div>

                      <div>
                        <label
                          htmlFor={`drill-${mod.id}`}
                          className="block text-xs font-semibold text-ink-secondary mb-1.5"
                        >
                          Your Draft Deliverable / Response
                        </label>
                        <textarea
                          id={`drill-${mod.id}`}
                          rows={4}
                          value={drillDrafts[mod.id] || ''}
                          onChange={(e) =>
                            setDrillDrafts((prev) => ({ ...prev, [mod.id]: e.target.value }))
                          }
                          placeholder="Draft your outline, STAR story, or technical breakdown here to get coaching feedback..."
                          className="w-full px-3.5 py-2.5 text-sm text-ink bg-canvas border border-line-strong rounded-lg placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-accent"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={() => handleCoachDrill(mod)}
                          disabled={isEvaluating}
                          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-accent-ink bg-accent hover:bg-accent-hover disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                        >
                          {isEvaluating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>{isEvaluating ? 'Reviewing Draft...' : 'Get AI Coach Feedback'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleSaveDraft(mod)}
                          disabled={savingDraftId === mod.id}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-ink-secondary bg-surface border border-line-strong hover:bg-subtle disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                        >
                          {savingDraftId === mod.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Save className="w-3.5 h-3.5" />
                          )}
                          <span>{savingDraftId === mod.id ? 'Saving...' : 'Save Draft'}</span>
                        </button>
                      </div>

                      {feedback && (
                        <div className="bg-canvas border border-line rounded-lg p-5 space-y-4">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                            <div>
                              <h4 className="text-xs font-semibold text-emerald-700 dark:text-teal-300 mb-2">
                                What Works Well
                              </h4>
                              <ul className="space-y-1.5 text-sm text-ink-secondary list-disc pl-4">
                                {feedback.strengths.map((s, i) => (
                                  <li key={i}>{s}</li>
                                ))}
                              </ul>
                            </div>
                            <div>
                              <h4 className="text-xs font-semibold text-amber-700 dark:text-amber-400 mb-2">
                                Concrete Refinements
                              </h4>
                              <ul className="space-y-1.5 text-sm text-ink-secondary list-disc pl-4">
                                {feedback.refinements.map((r, i) => (
                                  <li key={i}>{r}</li>
                                ))}
                              </ul>
                            </div>
                          </div>
                          <div className="pt-3 border-t border-line text-sm text-ink-secondary">
                            <span className="font-semibold text-ink">Immediate next step: </span>
                            {feedback.nextAction}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <CompensationBenchmarkCalculator
            roadmap={activeRoadmap}
            profile={profile}
            progressPercent={progressPercent}
            onNotify={onNotify}
          />
        </div>
      )}

      {activeRoadmap && (
        <RoadmapExportModal
          open={exportOpen}
          onClose={() => setExportOpen(false)}
          roadmap={activeRoadmap}
          profile={profile}
          drillDrafts={drillDrafts}
          drillFeedback={drillFeedback}
          options={reportOptions}
          onChangeOptions={setReportOptions}
          onNotify={onNotify}
        />
      )}

      {activeRoadmap &&
        printPortalEl &&
        createPortal(
          <RoadmapReportDocument
            roadmap={activeRoadmap}
            profile={profile}
            drillDrafts={drillDrafts}
            drillFeedback={drillFeedback}
            options={reportOptions}
            isPrintSheet
          />,
          printPortalEl
        )}
    </div>
  );
}
