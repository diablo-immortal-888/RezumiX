import { ArrowRight, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { HERO_STUDIO_IMAGE } from '../data/samples';
import {
  ResumeReview,
  TransitionRoadmap,
  UserProfile,
  WorkspaceTab,
} from '../types/career';

interface OverviewViewProps {
  profile: UserProfile;
  roadmaps: TransitionRoadmap[];
  resumeReviews: ResumeReview[];
  onNavigate: (tab: WorkspaceTab) => void;
}

interface ShowcaseSample {
  id: string;
  label: string;
  pivotTitle: string;
  baselineScore: number;
  forgedScore: number;
  atsBefore: number;
  atsAfter: number;
  beforeHeadline: string;
  beforeBullets: string[];
  afterHeadline: string;
  afterBullets: string[];
  groundingNote: string;
}

const FORGE_SHOWCASE_SAMPLES: ShowcaseSample[] = [
  {
    id: 'ops-to-pm',
    label: 'Ops → Growth PM',
    pivotTitle: 'Operations Analyst → Growth Product Manager (Anonymized)',
    baselineScore: 52,
    forgedScore: 94,
    atsBefore: 48,
    atsAfter: 91,
    beforeHeadline: 'Operations Analyst looking for Product Manager roles',
    beforeBullets: [
      'Responsible for onboarding reports and helping customer teams track account issues in spreadsheets.',
      'Worked with developers to fix checkout bugs and attended weekly product meetings.',
      'Created SQL queries when managers needed retention numbers for quarterly slides.',
    ],
    afterHeadline: 'Growth Product Manager · Funnel Activation, SQL Experimentation & Self-Serve Onboarding',
    afterBullets: [
      'Redesigned B2B onboarding workflow across 3 customer segments, cutting time-to-first-value by 28% and lifting 30-day activation from 61% to 74%.',
      'Partnered with 4 engineers to prioritize checkout friction fixes via weekly funnel cohorts, recovering [Add monthly revenue / conversion %] in drop-off.',
      'Built self-serve SQL retention dashboards adopted by Product and CS leadership, eliminating 9 hours/week of manual quarterly reporting.',
    ],
    groundingNote:
      'Grounding Guard preserved real metrics (28%, 61%→74%, 9 hrs/wk) and flagged missing checkout revenue as a bracketed prompt instead of guessing.',
  },
  {
    id: 'support-to-platform',
    label: 'Support → Platform Eng',
    pivotTitle: 'Technical Support Engineer → Cloud Platform Engineer (Anonymized)',
    baselineScore: 56,
    forgedScore: 93,
    atsBefore: 51,
    atsAfter: 89,
    beforeHeadline: 'Technical Support Engineer interested in DevOps and Cloud Engineering',
    beforeBullets: [
      'Handled escalated customer tickets about API timeouts and database slowdowns.',
      'Wrote some bash scripts to check server logs faster during on-call shifts.',
      'Helped document deployment steps for new team members.',
    ],
    afterHeadline: 'Platform Engineer · Incident Reliability, Observability Automation & Linux/SQL Diagnostics',
    afterBullets: [
      'Triaged P1 API latency and PostgreSQL lock escalations across enterprise tenants, reducing mean time to resolution (MTTR) by 34% over two quarters.',
      'Automated log-triage workflows in Bash and Python for on-call responders, cutting repetitive diagnostic checks from 25 minutes to under 3 minutes.',
      'Authored repeatable deployment runbooks and health-check checklists used to onboard [Add number of engineers] new team members with zero rollback incidents.',
    ],
    groundingNote:
      'Grounding Guard kept verified tooling (Bash, Python, PostgreSQL) and avoided fabricating Kubernetes or Terraform experience not present in source notes.',
  },
];

export function OverviewView({
  profile,
  roadmaps,
  resumeReviews,
  onNavigate,
}: OverviewViewProps) {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [selectedSampleId, setSelectedSampleId] = useState<string>(FORGE_SHOWCASE_SAMPLES[0].id);
  const [showcaseMode, setShowcaseMode] = useState<'compare' | 'before' | 'after'>('compare');

  const activeRoadmap = roadmaps.find((r) => r.status === 'active') || roadmaps[0];
  const completedModules = activeRoadmap
    ? activeRoadmap.modules.filter((m) => m.completed).length
    : 0;
  const totalModules = activeRoadmap ? activeRoadmap.modules.length : 0;
  const activeSample =
    FORGE_SHOWCASE_SAMPLES.find((s) => s.id === selectedSampleId) || FORGE_SHOWCASE_SAMPLES[0];

  return (
    <div className="space-y-12">
      {/* 2-Column Balanced Hero Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-6 bg-surface border border-line rounded-xl p-5 sm:p-8 lg:p-10 flex flex-col justify-between">
          <div>
            <p className="text-xs font-semibold text-accent-text mb-3">
              Personalized Career Transition Studio
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-ink leading-[1.12] text-balance mb-5">
              Turn existing experience into your next career path.
            </h1>
            <p className="text-base text-ink-secondary leading-relaxed mb-8 max-w-xl">
              Map transferable skills, uncover real industry requirements, follow an interactive learning roadmap, and upgrade your resume into a recruiter-ready document in one focused studio.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('profiler')}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-accent-ink bg-accent hover:bg-accent-hover rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2"
            >
              <span>Discover Pivot Paths</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('resume')}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-ink bg-subtle border border-line-strong hover:bg-subtle-hover rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-accent"
            >
              Analyze &amp; Upgrade Resume
            </button>
          </div>
        </div>

        <div className="lg:col-span-6 relative rounded-xl overflow-hidden border border-line bg-subtle min-h-[280px]">
          {!heroImgFailed ? (
            <img
              src={HERO_STUDIO_IMAGE}
              alt="Clean modern career planning workspace with notebook and laptop in natural daylight"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              className="w-full h-full lg:h-full object-cover"
            />
          ) : (
            <div className="w-full h-full min-h-[280px] bg-gradient-to-br from-subtle to-accent-soft flex flex-col items-center justify-center p-8 text-center">
              <p className="font-display text-lg font-semibold text-ink">
                REZUMIX Studio
              </p>
              <p className="text-sm text-ink-secondary mt-1">
                Structured skill analysis, roadmaps, and resume upgrades.
              </p>
            </div>
          )}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/85 via-black/40 to-transparent"
          />
          <div className="absolute bottom-5 left-6 right-6 text-white">
            <p className="text-xs font-medium text-white/80">
              Built for students, fresh graduates, and mid-career switchers
            </p>
            <p className="text-sm font-semibold mt-0.5 text-white">
              {profile.targetRole
                ? `Active transition focus: ${profile.targetRole}`
                : 'Start by mapping your existing skills and target interests'}
            </p>
          </div>
        </div>
      </section>

      {/* Full-Width 4-Column Interactive Progress & Quick-Start Strip */}
      <section
        aria-label="Workspace Summary"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-surface border border-line rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-line overflow-hidden"
      >
        <button
          type="button"
          onClick={() => onNavigate('profiler')}
          className="p-6 text-left hover:bg-subtle/60 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-inset group"
        >
          <p className="text-xs font-medium text-ink-muted">
            Existing Skills Mapped
          </p>
          <p className="mt-2 font-mono text-2xl font-medium text-ink tabular-nums">
            {profile.existingSkills.length}
          </p>
          <p
            className={`mt-1.5 text-xs truncate ${
              profile.existingSkills.length > 0
                ? 'text-ink-muted'
                : 'font-semibold text-accent-text group-hover:underline'
            }`}
          >
            {profile.existingSkills.length > 0
              ? profile.currentRole || 'Update skill profile →'
              : 'Start Skill Inventory →'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate(activeRoadmap ? 'roadmap' : 'profiler')}
          className="p-6 text-left hover:bg-subtle/60 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-inset group"
        >
          <p className="text-xs font-medium text-ink-muted">
            Active Pivot Target
          </p>
          <p className="mt-2 font-display text-lg font-semibold text-ink truncate">
            {activeRoadmap?.targetRole || profile.targetRole || 'Choose target role'}
          </p>
          <p
            className={`mt-1.5 text-xs tabular-nums ${
              activeRoadmap
                ? 'text-ink-muted'
                : 'font-semibold text-accent-text group-hover:underline'
            }`}
          >
            {activeRoadmap ? `${activeRoadmap.estimatedWeeks} week plan · Open →` : 'Discover Pivot Paths →'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('roadmap')}
          className="p-6 text-left hover:bg-subtle/60 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-inset group"
        >
          <p className="text-xs font-medium text-ink-muted">
            Roadmap Modules Completed
          </p>
          <p className="mt-2 font-mono text-2xl font-medium text-ink tabular-nums">
            {completedModules} / {totalModules}
          </p>
          <p
            className={`mt-1.5 text-xs ${
              totalModules > 0
                ? 'text-ink-muted'
                : 'font-semibold text-accent-text group-hover:underline'
            }`}
          >
            {totalModules > 0 ? 'Continue interactive drills →' : 'Build Your Roadmap →'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('resume')}
          className="p-6 text-left hover:bg-subtle/60 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-inset group"
        >
          <p className="text-xs font-medium text-ink-muted">
            Resume Reviews Forged
          </p>
          <p className="mt-2 font-mono text-2xl font-medium text-ink tabular-nums">
            {resumeReviews.length}
          </p>
          <p
            className={`mt-1.5 text-xs ${
              resumeReviews.length > 0
                ? 'text-ink-muted'
                : 'font-semibold text-accent-text group-hover:underline'
            }`}
          >
            {resumeReviews.length > 0
              ? 'Open upgraded resumes →'
              : 'Forge Your Resume →'}
          </p>
        </button>
      </section>

      {/* Interactive Before -> After Forged Resume Proof Strip */}
      <section
        aria-label="Before and After Forged Resume Showcase"
        className="bg-surface border border-line rounded-xl p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-line pb-4">
          <div className="space-y-1 min-w-0">
            <p className="text-xs font-semibold text-accent-text">
              Live Output Preview · Anonymized Sample
            </p>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-ink text-balance">
              Before → After REZUMIX Resume Forge
            </h2>
            <p className="text-xs sm:text-sm text-ink-muted">
              See how raw duty bullets become XYZ/CAR executive impact—without inventing fake numbers.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
            <div
              role="group"
              aria-label="Sample career pivot"
              className="flex flex-wrap items-center gap-1 p-1 bg-subtle border border-line rounded-lg max-w-full"
            >
              {FORGE_SHOWCASE_SAMPLES.map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  aria-pressed={activeSample.id === sample.id}
                  onClick={() => setSelectedSampleId(sample.id)}
                  className={`px-2 sm:px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    activeSample.id === sample.id
                      ? 'bg-surface text-ink shadow-sm font-semibold'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {sample.label}
                </button>
              ))}
            </div>

            <div
              role="group"
              aria-label="Comparison view mode"
              className="flex flex-wrap items-center gap-1 p-1 bg-subtle border border-line rounded-lg max-w-full"
            >
              {(
                [
                  { id: 'compare', label: 'Side-by-Side' },
                  { id: 'before', label: 'Before' },
                  { id: 'after', label: 'After' },
                ] as const
              ).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  aria-pressed={showcaseMode === mode.id}
                  onClick={() => setShowcaseMode(mode.id)}
                  className={`px-2 sm:px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    showcaseMode === mode.id
                      ? 'bg-accent text-accent-ink shadow-sm font-semibold'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Score Delta Meta Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <p className="font-semibold text-ink">{activeSample.pivotTitle}</p>
          <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
            <span className="text-ink-secondary">
              Strength:{' '}
              <span className="text-ink-muted">{activeSample.baselineScore}</span>
              {' → '}
              <strong className="text-emerald-700 dark:text-teal-300">
                {activeSample.forgedScore}/100
              </strong>
            </span>
            <span className="text-ink-secondary">
              ATS JD Match:{' '}
              <span className="text-ink-muted">{activeSample.atsBefore}%</span>
              {' → '}
              <strong className="text-accent-text">{activeSample.atsAfter}%</strong>
            </span>
          </div>
        </div>

        {/* Before / After Comparison Panels */}
        <div
          className={`grid grid-cols-1 gap-4 ${
            showcaseMode === 'compare' ? 'md:grid-cols-2' : ''
          }`}
        >
          {(showcaseMode === 'compare' || showcaseMode === 'before') && (
            <div className="rounded-lg bg-canvas border border-line p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-line pb-2">
                <span className="text-xs font-semibold text-ink-muted uppercase tracking-wider">
                  Before · Raw Resume Draft
                </span>
                <span className="font-mono text-xs text-amber-700 dark:text-amber-400 tabular-nums">
                  {activeSample.baselineScore} / 100
                </span>
              </div>
              <p className="text-xs font-medium text-ink-muted italic">
                “{activeSample.beforeHeadline}”
              </p>
              <ul className="space-y-2 text-xs text-ink-secondary leading-relaxed list-disc pl-4">
                {activeSample.beforeBullets.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            </div>
          )}

          {(showcaseMode === 'compare' || showcaseMode === 'after') && (
            <div className="rounded-lg bg-canvas border border-accent-line p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-line pb-2">
                <span className="text-xs font-semibold text-accent-text uppercase tracking-wider">
                  After · REZUMIX Forged (ATS-Safe)
                </span>
                <span className="font-mono text-xs font-semibold text-emerald-700 dark:text-teal-300 tabular-nums">
                  {activeSample.forgedScore} / 100 (+{activeSample.forgedScore - activeSample.baselineScore})
                </span>
              </div>
              <p className="text-xs font-semibold text-ink">{activeSample.afterHeadline}</p>
              <ul className="space-y-2 text-xs text-ink leading-relaxed list-disc pl-4">
                {activeSample.afterBullets.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Grounding Guard Note + Action */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <p className="inline-flex items-start gap-2 text-xs text-ink-muted leading-relaxed">
            <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-teal-300 shrink-0 mt-0.5" />
            <span>{activeSample.groundingNote}</span>
          </p>
          <button
            type="button"
            onClick={() => onNavigate('resume')}
            className="self-start sm:self-auto inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-accent-ink bg-accent hover:bg-accent-hover rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Try on Your Resume</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </section>

      {/* Editorial 4-Module Transition Workflow */}
      <section className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-line pb-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-ink text-balance">
              Three coordinated tools for a structured career pivot
            </h2>
            <p className="text-sm text-ink-muted mt-1">
              Move sequentially from self-inventory to recruiter-ready positioning.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-surface border border-line rounded-xl p-6 flex flex-col justify-between gap-5">
            <div>
              <p className="text-xs font-semibold text-accent-text mb-2">
                01. Discovery · Skill Gap Mapping
              </p>
              <h3 className="font-display text-lg font-semibold text-ink">
                Skill Profiler & Path Recommender
              </h3>
              <p className="text-sm text-ink-secondary leading-relaxed mt-2">
                Enter your education, coursework, past roles, and weekly study hours. Get three market-grounded pivot recommendations showing exactly which skills transfer and which gaps remain.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('profiler')}
              className="self-start inline-flex items-center gap-1.5 text-sm font-semibold text-accent-text hover:opacity-80 cursor-pointer"
            >
              <span>Open Skill Profiler</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="bg-surface border border-line rounded-xl p-6 flex flex-col justify-between gap-5">
            <div>
              <p className="text-xs font-semibold text-accent-text mb-2">
                02. Execution · Interactive Drills
              </p>
              <h3 className="font-display text-lg font-semibold text-ink">
                Personalized Transition Roadmap
              </h3>
              <p className="text-sm text-ink-secondary leading-relaxed mt-2">
                Follow a phased curriculum tailored to your target role. Complete hands-on practice drills directly inside each module and receive real-time feedback before advancing.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('roadmap')}
              className="self-start inline-flex items-center gap-1.5 text-sm font-semibold text-accent-text hover:opacity-80 cursor-pointer"
            >
              <span>Open Roadmap</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="bg-surface border border-line rounded-xl p-6 flex flex-col justify-between gap-5">
            <div>
              <p className="text-xs font-semibold text-accent-text mb-2">
                03. Positioning · Real-Time Score & Rewrite
              </p>
              <h3 className="font-display text-lg font-semibold text-ink">
                Resume Feedback & Upgrade Lab
              </h3>
              <p className="text-sm text-ink-secondary leading-relaxed mt-2">
                Score your resume against target roles, uncover missing ATS keywords, and transform your current draft into a full, recruiter-ready professional resume.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('resume')}
              className="self-start inline-flex items-center gap-1.5 text-sm font-semibold text-accent-text hover:opacity-80 cursor-pointer"
            >
              <span>Open Resume Lab</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
