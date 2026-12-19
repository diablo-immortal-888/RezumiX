import {
  ArrowRight,
  Briefcase,
  Check,
  Compass,
  FolderGit2,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Zap,
} from 'lucide-react';
import { FormEvent, useState } from 'react';
import { optionalAuthFetch } from '../lib/firebase';
import {
  RoadmapModule,
  SkillFieldExplorerResult,
  SkillFieldOpportunity,
  TransitionRoadmap,
  UserProfile,
} from '../types/career';
import { getCachedEntry, hasCachedEntry, setCachedEntry } from '../utils/smartCache';
import { ToastVariant } from './ToastContainer';

interface SkillFieldExplorerProps {
  profile: UserProfile;
  activeRoadmap: TransitionRoadmap | null;
  generatingRoadmap: boolean;
  onAddModuleToRoadmap: (roadmapId: string, module: RoadmapModule) => Promise<void>;
  onGenerateRoadmapForRole: (targetRole: string) => Promise<void>;
  onNotify?: (message: string, variant?: ToastVariant) => void;
}

const EXAMPLE_SKILLS = [
  'Python',
  'SQL',
  'Figma',
  'Prompt Engineering',
  'IoT',
  'Power BI',
  'React & TypeScript',
];

type TierFilter = 'All' | 'Primary' | 'Adjacent' | 'Emerging';

export function SkillFieldExplorer({
  profile,
  activeRoadmap,
  generatingRoadmap,
  onAddModuleToRoadmap,
  onGenerateRoadmapForRole,
  onNotify,
}: SkillFieldExplorerProps) {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SkillFieldExplorerResult | null>(null);
  const [servedFromCache, setServedFromCache] = useState(false);
  const [tierFilter, setTierFilter] = useState<TierFilter>('All');
  const [addingId, setAddingId] = useState<string | null>(null);
  const [addedKeys, setAddedKeys] = useState<Set<string>>(new Set());

  const runExplorer = async (rawInput: string, forceRefresh = false) => {
    const clean = rawInput.trim();
    if (clean.length < 2) {
      setError('Enter any skill, course, certification, or technology (at least 2 characters).');
      return;
    }

    setError(null);
    setTierFilter('All');

    if (!forceRefresh) {
      const cached = getCachedEntry<SkillFieldExplorerResult>('skill_field_explorer', clean);
      if (cached && cached.data && Array.isArray(cached.data.fields) && cached.data.fields.length > 0) {
        setResult(cached.data);
        setServedFromCache(true);
        return;
      }
    }

    setLoading(true);
    setServedFromCache(false);
    try {
      const res = await optionalAuthFetch('/api/coach/skill-field-explorer', {
        method: 'POST',
        body: JSON.stringify({
          query: clean,
          currentRole: profile.currentRole,
          existingSkills: profile.existingSkills,
          targetRole: activeRoadmap?.targetRole || profile.targetRole,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Unable to explore applicable career fields right now.');
      }
      const typed = data as SkillFieldExplorerResult;
      setResult(typed);
      setServedFromCache(false);
      setCachedEntry('skill_field_explorer', clean, typed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to explore skill-to-field paths.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runExplorer(query, false);
  };

  const handleAddCapstoneProject = async (field: SkillFieldOpportunity) => {
    if (!activeRoadmap?.id) {
      onNotify?.('Generate or select a roadmap first, or click "Build Plan" on this field.', 'info');
      return;
    }

    const key = `proj-${field.id}`;
    if (addedKeys.has(key)) return;

    setAddingId(key);
    try {
      const proj = field.capstoneProject;
      const newModule: RoadmapModule = {
        id: `exp_cap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: `Capstone: ${proj.title}`,
        phase: 'Portfolio Front-Face',
        description: `Front-face portfolio build for ${field.targetRole} (${field.fieldName}) leveraging ${result?.query || query}: ${proj.problemSolved}`,
        resourceTitle: `${proj.showcaseFormat} · Deliverables: ${proj.deliverables.join('; ')}`,
        resourceType: 'Capstone Project',
        estimatedHours: proj.estimatedHours || 12,
        drillPrompt: `Design and ship "${proj.title}" for ${field.targetRole}.\nProblem Solved: ${proj.problemSolved}\nCore Deliverables: ${proj.deliverables.join(', ')}\nTech Stack / Tools: ${proj.techStack.join(', ')}\nPublic Showcase: ${proj.showcaseFormat}\n\nDraft your architecture/approach outline, measurable outcome target, and public README or case-study summary below.`,
        completed: false,
        capstoneMeta: {
          projectTitle: proj.title,
          problemSolved: proj.problemSolved,
          deliverables: proj.deliverables,
          techStack: proj.techStack,
          showcaseFormat: proj.showcaseFormat,
          targetRole: field.targetRole,
        },
      };
      await onAddModuleToRoadmap(activeRoadmap.id, newModule);
      setAddedKeys((prev) => new Set(prev).add(key));
      onNotify?.(`Added "${proj.title}" to ${activeRoadmap.targetRole} roadmap.`, 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add capstone project to roadmap.');
    } finally {
      setAddingId(null);
    }
  };

  const handleAddFieldStage = async (field: SkillFieldOpportunity) => {
    if (!activeRoadmap?.id) {
      onNotify?.('Generate or select a roadmap first, or click "Build Plan" on this field.', 'info');
      return;
    }

    const key = `field-${field.id}`;
    if (addedKeys.has(key)) return;

    setAddingId(key);
    try {
      const newModule: RoadmapModule = {
        id: `exp_fld_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: `${field.fieldName} Bridge: ${field.targetRole}`,
        phase: 'Specialization Track',
        description: `${field.whyItMatters} Industry niche: ${field.industryNiche}.`,
        resourceTitle: `Core complementary skills: ${field.complementarySkills.join(', ')}`,
        resourceType: 'Field Exploration',
        estimatedHours: 8,
        drillPrompt: `Map how your background in "${result?.query || query}" solves a high-value workflow in ${field.fieldName} as a ${field.targetRole} (${field.industryNiche}). Pair it with ${field.complementarySkills.slice(0, 3).join(', ')} and outline a 2-week proof-of-work deliverable.`,
        completed: false,
      };
      await onAddModuleToRoadmap(activeRoadmap.id, newModule);
      setAddedKeys((prev) => new Set(prev).add(key));
      onNotify?.(`Added "${field.fieldName}" stage to ${activeRoadmap.targetRole} roadmap.`, 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add field stage to roadmap.');
    } finally {
      setAddingId(null);
    }
  };

  const filteredFields = result
    ? tierFilter === 'All'
      ? result.fields
      : result.fields.filter((f) => f.leverageTier === tierFilter)
    : [];

  return (
    <section
      aria-label="Smart Skill and Course to Field Explorer"
      className="bg-surface border border-line rounded-xl p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-line pb-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-xs font-semibold text-accent-text">
            <Compass className="w-3.5 h-3.5 shrink-0" />
            <span>Smart Skill / Course-to-Field Explorer</span>
          </div>
          <h2 className="font-display text-xl font-bold text-ink text-balance">
            Turn any skill, course, or tech into real career fields &amp; front-face projects
          </h2>
          <p className="text-xs sm:text-sm text-ink-muted max-w-2xl leading-relaxed">
            Type any skill, certification, or technology to uncover primary, adjacent, and emerging fields where it creates leverage—plus concrete portfolio capstones you can add straight to your roadmap.
          </p>
        </div>
      </div>

      {/* Prominent Search Input */}
      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder='Enter any skill, course, or tech (e.g., "Python", "SQL", "Figma", "Prompt Engineering", "IoT")...'
              className="w-full pl-10 pr-4 py-2.5 text-sm text-ink bg-canvas border border-line-strong rounded-lg placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </div>
          <button
            type="submit"
            disabled={loading || query.trim().length < 2}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold text-accent-ink bg-accent hover:bg-accent-hover disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            <span>{loading ? 'Mapping Fields & Projects...' : 'Explore Fields & Projects'}</span>
          </button>
        </div>

        {/* Quick Example Prompts */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-ink-muted mr-1">Try:</span>
          {EXAMPLE_SKILLS.map((sample) => {
            const isCached = hasCachedEntry('skill_field_explorer', sample);
            return (
              <button
                key={sample}
                type="button"
                disabled={loading}
                onClick={() => {
                  setQuery(sample);
                  void runExplorer(sample, false);
                }}
                title={isCached ? 'Cached — instant result (0 AI credits)' : `Explore ${sample}`}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-ink-secondary bg-subtle hover:bg-subtle-hover border border-line rounded-md transition-colors cursor-pointer disabled:opacity-50"
              >
                {isCached && <Zap className="w-2.5 h-2.5 text-emerald-600 dark:text-teal-300 shrink-0" />}
                <span>{sample}</span>
              </button>
            );
          })}
        </div>
      </form>

      {error && (
        <div
          role="alert"
          className="bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 rounded-lg px-4 py-3 text-xs text-red-800 dark:text-red-200"
        >
          {error}
        </div>
      )}

      {loading && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="p-5 rounded-xl bg-canvas border border-line space-y-3 animate-pulse"
            >
              <div className="h-4 bg-subtle rounded w-1/3" />
              <div className="h-5 bg-subtle rounded w-2/3" />
              <div className="h-12 bg-subtle rounded w-full" />
              <div className="h-24 bg-subtle rounded w-full" />
            </div>
          ))}
        </div>
      )}

      {result && !loading && (
        <div className="space-y-4 pt-1">
          {/* Overview + Cache Indicator + Tier Filter Bar */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-4 rounded-lg bg-canvas border border-line">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs font-semibold text-accent-text">
                  Leverage Map for &ldquo;{result.query}&rdquo; ({result.fields.length} applicable &amp; adjacent fields)
                </p>
                {servedFromCache && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold rounded border bg-emerald-50 dark:bg-teal-950/60 text-emerald-800 dark:text-teal-200 border-emerald-200 dark:border-teal-800 whitespace-nowrap">
                    <Zap className="w-2.5 h-2.5 shrink-0" />
                    <span>Instant Cached Result</span>
                  </span>
                )}
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void runExplorer(result.query, true)}
                  title="Generate a fresh live AI response (uses 1 AI credit)"
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold text-ink-muted hover:text-ink bg-surface border border-line rounded transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className="w-2.5 h-2.5 shrink-0" />
                  <span>Refresh Live</span>
                </button>
              </div>
              <p className="text-xs sm:text-sm text-ink-secondary leading-relaxed">
                {result.overview}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 bg-subtle border border-line rounded-lg shrink-0 self-start md:self-center">
              {(['All', 'Primary', 'Adjacent', 'Emerging'] as const).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setTierFilter(tier)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    tierFilter === tier
                      ? 'bg-surface text-ink font-semibold shadow-sm'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {tier}
                </button>
              ))}
            </div>
          </div>

          {!activeRoadmap && (
            <p className="text-xs text-ink-muted px-3.5 py-2 rounded-lg bg-subtle/70 border border-line">
              Tip: Click <span className="font-semibold text-ink">Build Full Plan</span> on any field below to create your active roadmap, then add extra capstones or adjacent stages directly into it.
            </p>
          )}

          {/* Field & Front-Face Project Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filteredFields.map((field) => {
              const proj = field.capstoneProject;
              const projKey = `proj-${field.id}`;
              const fieldKey = `field-${field.id}`;
              const projAdded = addedKeys.has(projKey);
              const fieldAdded = addedKeys.has(fieldKey);

              const tierStyle =
                field.leverageTier === 'Primary'
                  ? 'text-emerald-800 dark:text-teal-200 bg-emerald-50 dark:bg-teal-950/60 border-emerald-200 dark:border-teal-800'
                  : field.leverageTier === 'Adjacent'
                  ? 'text-accent-text bg-accent-soft border-accent-line'
                  : 'text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800';

              return (
                <div
                  key={field.id}
                  className="bg-canvas border border-line rounded-xl p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3.5">
                    {/* Field Header */}
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-ink-muted">
                          <Briefcase className="w-3 h-3 text-accent-text shrink-0" />
                          <span>{field.fieldName}</span>
                          <span aria-hidden="true">·</span>
                          <span>{field.industryNiche}</span>
                        </span>
                        <span
                          className={`px-2 py-0.5 text-[10px] font-mono font-semibold uppercase tracking-wide rounded border whitespace-nowrap ${tierStyle}`}
                        >
                          {field.leverageTier} Leverage
                        </span>
                      </div>

                      <h3 className="font-display text-base sm:text-lg font-bold text-ink">
                        {field.targetRole}
                      </h3>

                      <p className="text-xs sm:text-sm text-ink-secondary leading-relaxed">
                        {field.whyItMatters}
                      </p>

                      {field.complementarySkills.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="text-[11px] font-medium text-ink-muted">Pair with:</span>
                          {field.complementarySkills.map((sk) => (
                            <span
                              key={sk}
                              className="px-2 py-0.5 text-[11px] text-ink-secondary bg-surface border border-line rounded"
                            >
                              {sk}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Front-Face Capstone Project Box */}
                    <div className="p-4 rounded-lg bg-surface border border-line-strong space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-accent-text">
                          <FolderGit2 className="w-3.5 h-3.5 shrink-0" />
                          <span>Front-Face Capstone Project</span>
                        </span>
                        <span className="text-[11px] font-mono text-ink-muted tabular-nums">
                          ~{proj.estimatedHours} hrs
                        </span>
                      </div>

                      <p className="text-sm font-bold text-ink">{proj.title}</p>

                      <p className="text-xs text-ink-secondary leading-relaxed">
                        <span className="font-semibold text-ink">Problem solved: </span>
                        {proj.problemSolved}
                      </p>

                      {proj.deliverables.length > 0 && (
                        <div className="space-y-1">
                          <p className="text-[11px] font-semibold text-ink-muted">
                            Core Deliverables:
                          </p>
                          <ul className="list-disc pl-4 space-y-0.5 text-xs text-ink-secondary">
                            {proj.deliverables.map((del, idx) => (
                              <li key={idx}>{del}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      <div className="pt-2 border-t border-line space-y-1.5 text-xs">
                        {proj.techStack.length > 0 && (
                          <p className="text-ink-secondary">
                            <span className="font-semibold text-ink">Stack / Tools: </span>
                            {proj.techStack.join(' · ')}
                          </p>
                        )}
                        <p className="text-ink-secondary">
                          <span className="font-semibold text-ink">How to showcase: </span>
                          {proj.showcaseFormat}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Interactive Roadmap Integration Actions */}
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-line">
                    {activeRoadmap && (
                      <>
                        <button
                          type="button"
                          disabled={projAdded || addingId === projKey}
                          onClick={() => void handleAddCapstoneProject(field)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                            projAdded
                              ? 'bg-emerald-50 dark:bg-teal-950/60 text-emerald-800 dark:text-teal-200 border border-emerald-200 dark:border-teal-800 cursor-default'
                              : 'bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60'
                          }`}
                        >
                          {addingId === projKey ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : projAdded ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Plus className="w-3.5 h-3.5" />
                          )}
                          <span>{projAdded ? 'Capstone Added' : 'Add Capstone to Roadmap'}</span>
                        </button>

                        <button
                          type="button"
                          disabled={fieldAdded || addingId === fieldKey}
                          onClick={() => void handleAddFieldStage(field)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                            fieldAdded
                              ? 'bg-subtle text-ink-muted border-line cursor-default'
                              : 'bg-surface text-ink-secondary border-line-strong hover:bg-subtle disabled:opacity-60'
                          }`}
                        >
                          {addingId === fieldKey ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : fieldAdded ? (
                            <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-teal-300" />
                          ) : (
                            <Layers className="w-3.5 h-3.5" />
                          )}
                          <span>{fieldAdded ? 'Field Stage Added' : 'Add Field Stage'}</span>
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      disabled={generatingRoadmap}
                      onClick={() => void onGenerateRoadmapForRole(field.targetRole)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60 ${
                        activeRoadmap
                          ? 'text-accent-text hover:bg-accent-soft ml-auto'
                          : 'bg-accent text-accent-ink hover:bg-accent-hover'
                      }`}
                    >
                      <span>Build Full Plan</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
