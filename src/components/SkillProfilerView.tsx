import {
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  FileUp,
  Gauge,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { ChangeEvent, DragEvent, FormEvent, useEffect, useRef, useState } from 'react';
import { SAMPLE_PROFILES } from '../data/samples';
import { optionalAuthFetch } from '../lib/firebase';
import {
  CareerPathRecommendation,
  DecisionFitResult,
  DiscoveryResult,
  GroundedSearchResult,
  LIMITS,
  ResumeAutoFillResult,
  UploadedResumeSource,
  UserProfile,
} from '../types/career';
import { getCachedEntry, setCachedEntry } from '../utils/smartCache';
import { SkillsGapMatrix } from './SkillsGapMatrix';
import { ToastVariant } from './ToastContainer';

const PROFILER_DRAFT_KEY = 'cpc_draft_profiler';

function readProfilerDraft(): Partial<UserProfile> | null {
  try {
    const raw = localStorage.getItem(PROFILER_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<UserProfile>;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

const TRACK_LABELS: Record<string, string> = {
  bridge_role: 'Bridge Role Entry',
  direct_application: 'Direct Application',
  portfolio_sprint: 'Portfolio Sprint First',
  upskill_first: 'Structured Upskilling First',
};

interface SkillProfilerViewProps {
  profile: UserProfile;
  onUpdateProfile: (next: UserProfile) => Promise<void>;
  discovery: DiscoveryResult | null;
  onDiscoveryResult: (result: DiscoveryResult) => void;
  onSelectPathForRoadmap: (path: CareerPathRecommendation) => Promise<void>;
  generatingRoadmapRole: string | null;
  uploadedResumeSource: UploadedResumeSource | null;
  onResumeAutoFilled: (source: UploadedResumeSource) => void;
  onClearUploadedResume: () => void;
  onOpenResumeLab: () => void;
  onNotify?: (message: string, variant?: ToastVariant) => void;
}

export function SkillProfilerView({
  profile,
  onUpdateProfile,
  discovery,
  onDiscoveryResult,
  onSelectPathForRoadmap,
  generatingRoadmapRole,
  uploadedResumeSource,
  onResumeAutoFilled,
  onClearUploadedResume,
  onOpenResumeLab,
  onNotify,
}: SkillProfilerViewProps) {
  const [form, setForm] = useState<UserProfile>(() => {
    const draft = readProfilerDraft();
    if (!draft) return profile;
    return {
      ...profile,
      currentRole: draft.currentRole ?? profile.currentRole,
      educationBackground: draft.educationBackground ?? profile.educationBackground,
      yearsExperience:
        typeof draft.yearsExperience === 'number' ? draft.yearsExperience : profile.yearsExperience,
      existingSkills: Array.isArray(draft.existingSkills)
        ? draft.existingSkills
        : profile.existingSkills,
      interests: Array.isArray(draft.interests) ? draft.interests : profile.interests,
      careerGoals: draft.careerGoals ?? profile.careerGoals,
      targetRole: draft.targetRole ?? profile.targetRole,
      weeklyHoursAvailable:
        typeof draft.weeklyHoursAvailable === 'number'
          ? draft.weeklyHoursAvailable
          : profile.weeklyHoursAvailable,
    };
  });
  const [skillInput, setSkillInput] = useState('');
  const [interestInput, setInterestInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [triageResults, setTriageResults] = useState<Record<string, DecisionFitResult>>({});
  const [triageLoadingRole, setTriageLoadingRole] = useState<string | null>(null);
  const [marketQuery, setMarketQuery] = useState('');
  const [marketSearching, setMarketSearching] = useState(false);
  const [marketError, setMarketError] = useState<string | null>(null);
  const [marketResult, setMarketResult] = useState<GroundedSearchResult | null>(null);
  const [marketFromCache, setMarketFromCache] = useState(false);
  const [lastMarketKey, setLastMarketKey] = useState<{ q: string; role: string } | null>(null);

  // Resume Auto-Fill Intake state
  const [autoFilling, setAutoFilling] = useState(false);
  const [resumeDragActive, setResumeDragActive] = useState(false);
  const [autoFillError, setAutoFillError] = useState<string | null>(null);
  const resumeUploadRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const draft = readProfilerDraft();
    if (draft) {
      setForm({
        ...profile,
        currentRole: draft.currentRole ?? profile.currentRole,
        educationBackground: draft.educationBackground ?? profile.educationBackground,
        yearsExperience:
          typeof draft.yearsExperience === 'number'
            ? draft.yearsExperience
            : profile.yearsExperience,
        existingSkills: Array.isArray(draft.existingSkills)
          ? draft.existingSkills
          : profile.existingSkills,
        interests: Array.isArray(draft.interests) ? draft.interests : profile.interests,
        careerGoals: draft.careerGoals ?? profile.careerGoals,
        targetRole: draft.targetRole ?? profile.targetRole,
        weeklyHoursAvailable:
          typeof draft.weeklyHoursAvailable === 'number'
            ? draft.weeklyHoursAvailable
            : profile.weeklyHoursAvailable,
      });
    } else {
      setForm(profile);
    }
  }, [profile.uid, profile.targetRole]);

  useEffect(() => {
    const hasContent =
      form.currentRole.trim().length > 0 ||
      form.educationBackground.trim().length > 0 ||
      form.existingSkills.length > 0 ||
      form.interests.length > 0 ||
      form.careerGoals.trim().length > 0;
    try {
      if (hasContent) {
        localStorage.setItem(
          PROFILER_DRAFT_KEY,
          JSON.stringify({
            currentRole: form.currentRole,
            educationBackground: form.educationBackground,
            yearsExperience: form.yearsExperience,
            existingSkills: form.existingSkills,
            interests: form.interests,
            careerGoals: form.careerGoals,
            targetRole: form.targetRole,
            weeklyHoursAvailable: form.weeklyHoursAvailable,
          })
        );
      } else {
        localStorage.removeItem(PROFILER_DRAFT_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }, [form]);

  const applySample = (sample: Partial<UserProfile>) => {
    setForm((prev) => ({
      ...prev,
      ...sample,
      existingSkills: sample.existingSkills ?? prev.existingSkills,
      interests: sample.interests ?? prev.interests,
    }));
    setError(null);
  };

  const addSkill = () => {
    const clean = skillInput.trim();
    if (!clean) return;
    if (form.existingSkills.length >= LIMITS.SKILLS_MAX) {
      setError(`Maximum ${LIMITS.SKILLS_MAX} skills allowed.`);
      return;
    }
    if (!form.existingSkills.some((s) => s.toLowerCase() === clean.toLowerCase())) {
      setForm((prev) => ({ ...prev, existingSkills: [...prev.existingSkills, clean] }));
    }
    setSkillInput('');
    setError(null);
  };

  const removeSkill = (skill: string) => {
    setForm((prev) => ({
      ...prev,
      existingSkills: prev.existingSkills.filter((s) => s !== skill),
    }));
  };

  const handleQuickAddSkillFromMatrix = (skill: string) => {
    const clean = skill.trim();
    if (!clean) return;
    if (form.existingSkills.length >= LIMITS.SKILLS_MAX) {
      setError(`Maximum ${LIMITS.SKILLS_MAX} skills allowed.`);
      return;
    }
    if (form.existingSkills.some((s) => s.toLowerCase() === clean.toLowerCase())) {
      return;
    }
    setForm((prev) => ({ ...prev, existingSkills: [...prev.existingSkills, clean] }));
    setError(null);
    onNotify?.(`Added "${clean}" to your existing skills.`, 'success');
  };

  const addInterest = () => {
    const clean = interestInput.trim();
    if (!clean) return;
    if (form.interests.length >= LIMITS.INTERESTS_MAX) {
      setError(`Maximum ${LIMITS.INTERESTS_MAX} interests allowed.`);
      return;
    }
    if (!form.interests.some((i) => i.toLowerCase() === clean.toLowerCase())) {
      setForm((prev) => ({ ...prev, interests: [...prev.interests, clean] }));
    }
    setInterestInput('');
    setError(null);
  };

  const removeInterest = (interest: string) => {
    setForm((prev) => ({
      ...prev,
      interests: prev.interests.filter((i) => i !== interest),
    }));
  };

  const handleSaveOnly = async () => {
    setSaving(true);
    setError(null);
    setSaveNotice(null);
    try {
      await onUpdateProfile(form);
      try {
        localStorage.removeItem(PROFILER_DRAFT_KEY);
      } catch {
        // ignore
      }
      setSaveNotice('Profile saved.');
      setTimeout(() => setSaveNotice(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleAnalyze = async (e: FormEvent) => {
    e.preventDefault();
    if (form.existingSkills.length === 0) {
      setError('Add at least one existing skill or load a starter profile before running analysis.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      await onUpdateProfile(form);
      const res = await optionalAuthFetch('/api/coach/discover', {
        method: 'POST',
        body: JSON.stringify({
          currentRole: form.currentRole,
          educationBackground: form.educationBackground,
          yearsExperience: form.yearsExperience,
          existingSkills: form.existingSkills,
          interests: form.interests,
          careerGoals: form.careerGoals,
          weeklyHoursAvailable: form.weeklyHoursAvailable,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to analyze career profile.');
      }
      onDiscoveryResult(data as DiscoveryResult);
      onNotify?.('Generated tailored career path recommendations.', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate career recommendations.');
    } finally {
      setLoading(false);
    }
  };

  const handleRunTriage = async (targetRole: string) => {
    setTriageLoadingRole(targetRole);
    setError(null);
    try {
      const res = await optionalAuthFetch('/api/coach/decide-fit', {
        method: 'POST',
        body: JSON.stringify({
          targetRole,
          currentRole: form.currentRole,
          educationBackground: form.educationBackground,
          yearsExperience: form.yearsExperience,
          existingSkills: form.existingSkills,
          careerGoals: form.careerGoals,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to evaluate transition readiness.');
      }
      setTriageResults((prev) => ({
        ...prev,
        [targetRole]: data as DecisionFitResult,
      }));
      onNotify?.(`Scored readiness fit for ${targetRole}.`, 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run readiness triage.');
    } finally {
      setTriageLoadingRole(null);
    }
  };

  const handleResumeAutoFillFile = async (file: File) => {
    setAutoFillError(null);
    if (file.size === 0) {
      setAutoFillError('Selected file is empty (0 bytes). Choose a valid PDF, DOCX, or TXT resume.');
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      setAutoFillError('Please select a file smaller than 12 MB.');
      return;
    }

    setAutoFilling(true);
    try {
      const fileBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          const resultStr = String(reader.result || '');
          const commaIdx = resultStr.indexOf(',');
          resolve(commaIdx >= 0 ? resultStr.slice(commaIdx + 1) : resultStr);
        };
        reader.onerror = () => reject(new Error(`Unable to read "${file.name}".`));
        reader.readAsDataURL(file);
      });

      const res = await optionalAuthFetch('/api/coach/resume-autofill-profile', {
        method: 'POST',
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type,
          fileBase64,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Unable to parse resume for auto-fill.');
      }

      const result = data as ResumeAutoFillResult;
      const ext = result.extractedProfile;

      const nextProfile: UserProfile = {
        ...form,
        currentRole: ext.currentRole || form.currentRole,
        educationBackground: ext.educationBackground || form.educationBackground,
        yearsExperience:
          typeof ext.yearsExperience === 'number' ? ext.yearsExperience : form.yearsExperience,
        existingSkills:
          ext.existingSkills.length > 0 ? ext.existingSkills.slice(0, LIMITS.SKILLS_MAX) : form.existingSkills,
        interests:
          ext.interests.length > 0 ? ext.interests.slice(0, LIMITS.INTERESTS_MAX) : form.interests,
        careerGoals: ext.careerGoals || form.careerGoals,
        targetRole: ext.targetRole || form.targetRole,
      };

      setForm(nextProfile);
      onResumeAutoFilled({
        rawText: result.rawResumeText,
        fileName: result.fileName,
        detectedFormat: result.detectedFormat,
        extractedSkillCount: ext.existingSkills.length,
        uploadedAt: new Date().toISOString(),
      });

      onNotify?.(
        `Auto-filled profile with ${ext.existingSkills.length} extracted skills and loaded resume into Resume Lab.`,
        'success'
      );
    } catch (err) {
      setAutoFillError(
        err instanceof Error ? err.message : 'Unable to parse uploaded resume.'
      );
    } finally {
      setAutoFilling(false);
      if (resumeUploadRef.current) {
        resumeUploadRef.current.value = '';
      }
    }
  };

  const handleResumeFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void handleResumeAutoFillFile(file);
    }
  };

  const handleResumeDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setResumeDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleResumeAutoFillFile(file);
    }
  };

  const handleClearAutoFill = () => {
    onClearUploadedResume();
    setAutoFillError(null);
    setForm((prev) => ({
      ...prev,
      currentRole: '',
      educationBackground: '',
      yearsExperience: 0,
      existingSkills: [],
      interests: [],
      careerGoals: '',
    }));
    if (resumeUploadRef.current) {
      resumeUploadRef.current.value = '';
    }
    onNotify?.('Cleared auto-filled resume data. Ready to upload another file.', 'info');
  };

  const handleMarketSearch = async (
    queryOverride?: string,
    roleOverride?: string,
    forceRefresh = false
  ) => {
    const q = (queryOverride ?? marketQuery).trim();
    const role = (roleOverride ?? form.targetRole).trim();
    if (!q && !role) {
      setMarketError('Enter a role or market question to run a live Google Search brief.');
      return;
    }

    const cacheKey = `${q}||${role}`;
    setMarketError(null);
    setLastMarketKey({ q, role });

    if (!forceRefresh) {
      const cached = getCachedEntry<GroundedSearchResult>('market_search', cacheKey);
      if (cached && cached.data && cached.data.answer) {
        setMarketResult(cached.data);
        setMarketFromCache(true);
        return;
      }
    }

    setMarketSearching(true);
    setMarketFromCache(false);
    try {
      const res = await optionalAuthFetch('/api/coach/market-search', {
        method: 'POST',
        body: JSON.stringify({ query: q, targetRole: role }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Live market search failed.');
      }
      const typed = data as GroundedSearchResult;
      setMarketResult(typed);
      setMarketFromCache(false);
      setCachedEntry('market_search', cacheKey, typed);
    } catch (err) {
      setMarketError(err instanceof Error ? err.message : 'Unable to fetch live market data.');
    } finally {
      setMarketSearching(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-line pb-5">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink text-balance">
            Skill Profiler & Career Path Discovery
          </h1>
          <p className="text-sm text-ink-muted mt-1">
            Inventory your current experience, education, and learning bandwidth to uncover realistic career pivots.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-ink-muted mr-1">Starter profiles:</span>
          {SAMPLE_PROFILES.map((sample) => (
            <button
              key={sample.label}
              type="button"
              onClick={() => applySample(sample.data)}
              className="px-3 py-1.5 text-xs font-medium text-ink-secondary bg-surface border border-line-strong hover:bg-subtle rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {sample.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 rounded-lg px-4 py-3 text-sm text-red-800 dark:text-red-200"
        >
          {error}
        </div>
      )}

      {/* Prominent One-Upload Resume Auto-Fill Card */}
      <section
        aria-label="Start from Your Resume"
        onDragOver={(e) => {
          e.preventDefault();
          setResumeDragActive(true);
        }}
        onDragLeave={() => setResumeDragActive(false)}
        onDrop={handleResumeDrop}
        className={`rounded-xl border border-dashed p-5 transition-colors ${
          resumeDragActive
            ? 'border-accent bg-accent-soft'
            : 'border-line-strong bg-surface'
        }`}
      >
        <input
          ref={resumeUploadRef}
          id="profilerResumeAutoFill"
          type="file"
          accept=".pdf,.docx,.doc,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
          onChange={handleResumeFileChange}
          className="sr-only"
        />

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-lg bg-accent-soft border border-accent-line flex items-center justify-center shrink-0">
              {autoFilling ? (
                <Loader2 className="w-5 h-5 text-accent-text animate-spin" />
              ) : (
                <FileUp className="w-5 h-5 text-accent-text" />
              )}
            </div>
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base font-bold text-ink">
                  Start from Your Resume
                </h2>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider rounded border bg-accent-soft text-accent-text border-accent-line">
                  <Sparkles className="w-2.5 h-2.5" />
                  <span>One-Upload Auto-Fill</span>
                </span>
              </div>
              <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
                {autoFilling
                  ? 'Extracting role, education, experience, skills, and goals — and syncing raw text to Resume Lab...'
                  : 'Drop a PDF, DOCX, or TXT resume to auto-populate your profile, update the Skills Gap Matrix instantly, and pre-load Resume Lab without uploading twice.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={autoFilling}
              onClick={() => resumeUploadRef.current?.click()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-accent-ink bg-accent hover:bg-accent-hover disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {autoFilling ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileUp className="w-3.5 h-3.5" />
              )}
              <span>
                {autoFilling
                  ? 'Parsing Resume...'
                  : uploadedResumeSource
                  ? 'Re-upload Resume'
                  : 'Upload Resume (PDF / DOCX / TXT)'}
              </span>
            </button>
          </div>
        </div>

        {autoFillError && (
          <div
            role="alert"
            className="mt-3 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 rounded-lg px-3.5 py-2.5 text-xs text-red-800 dark:text-red-200"
          >
            {autoFillError}
          </div>
        )}

        {uploadedResumeSource && !autoFilling && (
          <div className="mt-3.5 pt-3.5 border-t border-line flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
            <div className="flex items-center gap-2 text-emerald-700 dark:text-teal-300 font-medium min-w-0">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span className="truncate">
                Parsed <strong className="font-semibold text-ink">{uploadedResumeSource.fileName}</strong> ·{' '}
                {uploadedResumeSource.extractedSkillCount} skills extracted · Ready in Resume Lab
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onOpenResumeLab}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-accent-text hover:bg-accent-soft rounded-md transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>Open in Resume Lab</span>
                <ArrowRight className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={handleClearAutoFill}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-ink-muted hover:text-ink bg-subtle border border-line rounded-md transition-colors whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Clear / Re-upload</span>
              </button>
            </div>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Profile Input Form */}
        <form
          onSubmit={handleAnalyze}
          className="lg:col-span-5 bg-surface border border-line rounded-xl p-6 space-y-5"
        >
          <div>
            <label htmlFor="currentRole" className="block text-xs font-semibold text-ink-secondary mb-1.5">
              Current Role or Student Status
            </label>
            <input
              id="currentRole"
              type="text"
              maxLength={LIMITS.ROLE_MAX}
              value={form.currentRole}
              onChange={(e) => setForm({ ...form, currentRole: e.target.value })}
              placeholder="e.g., Operations Coordinator or Final-Year CS Student"
              className="w-full px-3.5 py-2 text-sm text-ink bg-canvas border border-line-strong rounded-lg placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </div>

          <div>
            <label htmlFor="educationBackground" className="block text-xs font-semibold text-ink-secondary mb-1.5">
              Educational Background
            </label>
            <input
              id="educationBackground"
              type="text"
              maxLength={LIMITS.EDUCATION_MAX}
              value={form.educationBackground}
              onChange={(e) => setForm({ ...form, educationBackground: e.target.value })}
              placeholder="e.g., B.S. in Biology, Bootcamp Certificate"
              className="w-full px-3.5 py-2 text-sm text-ink bg-canvas border border-line-strong rounded-lg placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="yearsExp" className="block text-xs font-semibold text-ink-secondary mb-1.5">
                Years Experience
              </label>
              <input
                id="yearsExp"
                type="number"
                min={0}
                max={LIMITS.YEARS_MAX}
                value={form.yearsExperience}
                onChange={(e) => {
                  const val = Math.max(0, Math.min(LIMITS.YEARS_MAX, Number(e.target.value) || 0));
                  setForm({ ...form, yearsExperience: val });
                }}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums text-ink bg-canvas border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </div>

            <div>
              <label htmlFor="weeklyHours" className="block text-xs font-semibold text-ink-secondary mb-1.5">
                Weekly Study Hours
              </label>
              <input
                id="weeklyHours"
                type="number"
                min={LIMITS.WEEKLY_HOURS_MIN}
                max={LIMITS.WEEKLY_HOURS_MAX}
                value={form.weeklyHoursAvailable}
                onChange={(e) => {
                  const val = Math.max(
                    LIMITS.WEEKLY_HOURS_MIN,
                    Math.min(LIMITS.WEEKLY_HOURS_MAX, Number(e.target.value) || 8)
                  );
                  setForm({ ...form, weeklyHoursAvailable: val });
                }}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums text-ink bg-canvas border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </div>
          </div>

          {/* Existing Skills */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="skillInput" className="text-xs font-semibold text-ink-secondary">
                Existing Skills
              </label>
              <span className="text-xs font-mono text-ink-muted tabular-nums">
                {form.existingSkills.length}/{LIMITS.SKILLS_MAX}
              </span>
            </div>
            <div className="flex gap-2">
              <input
                id="skillInput"
                type="text"
                value={skillInput}
                onChange={(e) => setSkillInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addSkill();
                  }
                }}
                placeholder="Type a skill and press Add"
                className="flex-1 px-3.5 py-2 text-sm text-ink bg-canvas border border-line-strong rounded-lg placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-accent"
              />
              <button
                type="button"
                onClick={addSkill}
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-ink-secondary bg-subtle hover:bg-subtle-hover border border-line rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>
            {form.existingSkills.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {form.existingSkills.map((skill) => (
                  <button
                    key={skill}
                    type="button"
                    onClick={() => removeSkill(skill)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-ink-secondary bg-subtle hover:bg-subtle-hover border border-line rounded-md transition-colors cursor-pointer"
                    title="Click to remove skill"
                  >
                    <span>{skill}</span>
                    <X className="w-3 h-3 text-ink-muted" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Interests */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="interestInput" className="text-xs font-semibold text-ink-secondary">
                Target Industries & Interests
              </label>
              <span className="text-xs font-mono text-ink-muted tabular-nums">
                {form.interests.length}/{LIMITS.INTERESTS_MAX}
              </span>
            </div>
            <div className="flex gap-2">
              <input
                id="interestInput"
                type="text"
                value={interestInput}
                onChange={(e) => setInterestInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addInterest();
                  }
                }}
                placeholder="e.g., FinTech, Climate Tech, UX"
                className="flex-1 px-3.5 py-2 text-sm text-ink bg-canvas border border-line-strong rounded-lg placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-accent"
              />
              <button
                type="button"
                onClick={addInterest}
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-ink-secondary bg-subtle hover:bg-subtle-hover border border-line rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>
            {form.interests.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {form.interests.map((interest) => (
                  <button
                    key={interest}
                    type="button"
                    onClick={() => removeInterest(interest)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-ink-secondary bg-subtle hover:bg-subtle-hover border border-line rounded-md transition-colors cursor-pointer"
                    title="Click to remove interest"
                  >
                    <span>{interest}</span>
                    <X className="w-3 h-3 text-ink-muted" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Career Goals */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="careerGoals" className="text-xs font-semibold text-ink-secondary">
                Career Goals & Constraints
              </label>
              <span className="text-xs font-mono text-ink-muted tabular-nums">
                {form.careerGoals.length}/{LIMITS.GOALS_MAX}
              </span>
            </div>
            <textarea
              id="careerGoals"
              rows={3}
              maxLength={LIMITS.GOALS_MAX}
              value={form.careerGoals}
              onChange={(e) => setForm({ ...form, careerGoals: e.target.value })}
              placeholder="Describe what kind of problems you enjoy solving, compensation goals, or remote/location needs."
              className="w-full px-3.5 py-2 text-sm text-ink bg-canvas border border-line-strong rounded-lg placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="submit"
              disabled={loading}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-accent-ink bg-accent hover:bg-accent-hover disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{loading ? 'Analyzing Profile...' : 'Recommend Career Paths'}</span>
            </button>
            <button
              type="button"
              onClick={handleSaveOnly}
              disabled={saving}
              className="px-4 py-2.5 text-sm font-medium text-ink-secondary bg-surface border border-line-strong hover:bg-subtle rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save Profile'}
            </button>
          </div>
          {saveNotice && (
            <p className="text-xs font-medium text-emerald-700 dark:text-teal-300">{saveNotice}</p>
          )}
        </form>

        {/* Right: Visual Skills Gap Matrix & AI Recommendations */}
        <div className="lg:col-span-7 space-y-6">
          <SkillsGapMatrix
            userSkills={form.existingSkills}
            targetRoleHint={form.targetRole}
            discovery={discovery}
            onAddUserSkill={handleQuickAddSkillFromMatrix}
            onSelectPathForRoadmap={onSelectPathForRoadmap}
            generatingRoadmapRole={generatingRoadmapRole}
          />

          {!discovery && !loading && (
            <div className="bg-surface border border-line rounded-xl p-8 text-center space-y-2.5">
              <h2 className="font-display text-lg font-semibold text-ink">
                Run AI Career Discovery for custom target paths
              </h2>
              <p className="text-sm text-ink-muted max-w-md mx-auto leading-relaxed">
                Complete your skills and career goals on the left, or pick a starter profile above, then click Recommend Career Paths to compare three AI-tailored pivot targets in the matrix above.
              </p>
            </div>
          )}

          {loading && (
            <div className="bg-surface border border-line rounded-xl p-10 space-y-4">
              <div className="flex items-center gap-3 text-sm font-medium text-ink-secondary">
                <Loader2 className="w-4 h-4 animate-spin text-accent-text" />
                <span>Evaluating transferable skills and industry requirements...</span>
              </div>
              <div className="h-4 bg-subtle rounded w-3/4" />
              <div className="h-4 bg-subtle rounded w-5/6" />
              <div className="h-24 bg-subtle rounded w-full mt-4" />
            </div>
          )}

          {discovery && !loading && (
            <>
              <div className="bg-surface border border-line rounded-xl p-6">
                <p className="text-xs font-semibold text-accent-text mb-1.5">
                  Transferable Positioning Summary
                </p>
                <p className="text-sm text-ink-secondary leading-relaxed">
                  {discovery.skillInventoryInsight}
                </p>
              </div>

              <div className="space-y-5">
                {discovery.recommendedPaths.map((path, index) => {
                  const isBuilding = generatingRoadmapRole === path.targetRole;
                  const isTriaging = triageLoadingRole === path.targetRole;
                  const triage = triageResults[path.targetRole];
                  return (
                    <article
                      key={`${path.targetRole}-${index}`}
                      className="bg-surface border border-line rounded-xl p-6 space-y-5"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-line pb-4">
                        <div>
                          <p className="text-xs font-semibold text-accent-text mb-1">
                            0{index + 1}. Recommended Transition Path
                          </p>
                          <h3 className="font-display text-xl font-bold text-ink">
                            {path.targetRole}
                          </h3>
                          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-ink-muted tabular-nums">
                            <span>{path.salaryBand}</span>
                            <span aria-hidden="true">·</span>
                            <span>{path.demandOutlook}</span>
                            <span aria-hidden="true">·</span>
                            <span>Est. {path.estimatedWeeks} weeks</span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleRunTriage(path.targetRole)}
                            disabled={Boolean(triageLoadingRole)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-ink-secondary bg-subtle hover:bg-subtle-hover border border-line disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {isTriaging ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Gauge className="w-3.5 h-3.5" />
                            )}
                            <span>{isTriaging ? 'Scoring...' : triage ? 'Re-Score Fit' : 'Readiness Triage'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => onSelectPathForRoadmap(path)}
                            disabled={Boolean(generatingRoadmapRole)}
                            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-accent-ink bg-accent hover:bg-accent-hover disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {isBuilding && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                            <span>{isBuilding ? 'Building Roadmap...' : 'Build Transition Roadmap'}</span>
                            {!isBuilding && <ArrowRight className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>

                      {triage && (
                        <div className="bg-canvas border border-line rounded-lg p-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
                          <div>
                            <p className="text-[11px] font-medium text-ink-muted">
                              Interview-Ready Probability
                            </p>
                            <p className="font-mono text-lg font-bold text-ink tabular-nums mt-0.5">
                              {Math.round(triage.interviewReadyProbability * 100)}%
                            </p>
                            <p className="text-[11px] text-ink-muted tabular-nums">
                              Confidence: {Math.round(triage.interviewReadyConfidence * 100)}%
                            </p>
                          </div>

                          <div>
                            <p className="text-[11px] font-medium text-ink-muted">
                              Recommended Track
                            </p>
                            <p className="text-sm font-semibold text-accent-text mt-1">
                              {TRACK_LABELS[triage.recommendedTrack] || triage.recommendedTrack}
                            </p>
                            <p className="text-[11px] text-ink-muted tabular-nums">
                              Confidence: {Math.round(triage.trackConfidence * 100)}%
                            </p>
                          </div>

                          <div>
                            <p className="text-[11px] font-medium text-ink-muted">
                              Alignment Rubric (0–{triage.rubricMax})
                            </p>
                            <p className="font-mono text-sm font-bold text-ink tabular-nums mt-1">
                              Level {triage.rubricScore} / {triage.rubricMax}
                            </p>
                            <p className="text-xs text-ink-secondary leading-snug mt-0.5">
                              {triage.rubricLabel}
                            </p>
                          </div>
                        </div>
                      )}

                      <p className="text-sm text-ink-secondary leading-relaxed">
                        {path.rationale}
                      </p>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-1">
                        <div>
                          <h4 className="text-xs font-semibold text-emerald-700 dark:text-teal-300 mb-2">
                            Existing Skills That Transfer ({path.transferableSkills.length})
                          </h4>
                          <ul className="space-y-1 text-sm text-ink-secondary">
                            {path.transferableSkills.map((skill) => (
                              <li key={skill} className="leading-snug">
                                {skill}
                              </li>
                            ))}
                          </ul>
                        </div>

                        <div>
                          <h4 className="text-xs font-semibold text-amber-700 dark:text-amber-400 mb-2">
                            Skill Gaps to Close ({path.skillGaps.length})
                          </h4>
                          <ul className="space-y-1 text-sm text-ink-secondary">
                            {path.skillGaps.map((gap) => (
                              <li key={gap} className="leading-snug">
                                {gap}
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-line text-xs text-ink-muted">
                        <span className="font-semibold text-ink-secondary">
                          Target job titles:{' '}
                        </span>
                        <span>{path.sampleJobTitles.join(' · ')}</span>
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}

          {/* Live Google Search Market Grounding */}
          <section className="bg-surface border border-line rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-accent-text">
                  Live Web Market Grounding
                </p>
                <h2 className="font-display text-lg font-bold text-ink">
                  Search Current Hiring Demand &amp; Role Trends
                </h2>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={marketQuery}
                onChange={(e) => setMarketQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleMarketSearch();
                  }
                }}
                placeholder="e.g., Top required skills for AI Product Managers in 2026..."
                className="flex-1 px-3.5 py-2 text-sm text-ink bg-canvas border border-line-strong rounded-lg placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-accent"
              />
              <button
                type="button"
                disabled={marketSearching}
                onClick={() => void handleMarketSearch()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-accent-ink bg-accent hover:bg-accent-hover disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {marketSearching ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Globe className="w-3.5 h-3.5" />
                )}
                <span>{marketSearching ? 'Searching Web...' : 'Live Market Search'}</span>
              </button>
            </div>

            {marketError && (
              <div
                role="alert"
                className="bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900 rounded-lg px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200"
              >
                {marketError}
              </div>
            )}

            {marketResult && (
              <div className="bg-canvas border border-line rounded-lg p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-line">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold text-ink-muted">
                      Market Research Brief
                    </span>
                    {marketFromCache && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold rounded border bg-emerald-50 dark:bg-teal-950/60 text-emerald-800 dark:text-teal-200 border-emerald-200 dark:border-teal-800 whitespace-nowrap">
                        <Zap className="w-2.5 h-2.5 shrink-0" />
                        <span>Instant Cached Result</span>
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={marketSearching}
                    onClick={() =>
                      void handleMarketSearch(
                        lastMarketKey?.q ?? marketQuery,
                        lastMarketKey?.role ?? form.targetRole,
                        true
                      )
                    }
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold text-ink-muted hover:text-ink bg-surface border border-line rounded transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className="w-2.5 h-2.5 shrink-0" />
                    <span>Refresh Live</span>
                  </button>
                </div>
                <p className="text-sm text-ink-secondary leading-relaxed whitespace-pre-wrap">
                  {marketResult.answer}
                </p>
                {marketResult.sources.length > 0 && (
                  <div className="pt-3 border-t border-line space-y-1.5">
                    <p className="text-xs font-semibold text-ink-muted">
                      Cited Web Sources ({marketResult.sources.length})
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {marketResult.sources.map((src, idx) => (
                        <a
                          key={idx}
                          href={src.uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-accent-text bg-surface border border-line hover:border-accent-line rounded-md transition-colors"
                        >
                          <span className="truncate max-w-[220px]">{src.title}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
