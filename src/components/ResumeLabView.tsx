import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileSearch,
  FileText,
  Layers,
  Loader2,
  Printer,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { ChangeEvent, DragEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { SAMPLE_RESUME_EXCERPT } from '../data/samples';
import { optionalAuthFetch } from '../lib/firebase';
import {
  CompanyPovAudit,
  DocumentAnalysisResult,
  ForgedResumeData,
  JobDescriptionMatchData,
  LIMITS,
  MergedProfileResult,
  ResumeRegionFormat,
  ResumeReview,
  ResumeSeniorityTier,
  ResumeTemplateId,
  UploadedResumeSource,
  UserProfile,
} from '../types/career';
import {
  buildStarterForgedResume,
  computeLiveStrength,
  computeQuickJdOverlap,
  extractGroundingPlaceholders,
  forgedResumeToPlainText,
  PlaceholderTarget,
  replacePlaceholderInForgedData,
} from '../utils/resumeForge';
import { computeOnePageFitPlan, exportResumeToPdf } from '../utils/resumePdfExport';
import { MetricQuickFillPopover } from './MetricQuickFillPopover';
import { ResumeSectionEditor } from './ResumeSectionEditor';
import { ResumeSheetPreview } from './ResumeSheetPreview';
import { ToastVariant } from './ToastContainer';

export interface ResumeUpdatePayload {
  improvedResumeText?: string;
  projectedScore?: number;
  positioningHeadline?: string;
  forgedData?: ForgedResumeData;
}

interface ResumeLabViewProps {
  profile: UserProfile;
  reviews: ResumeReview[];
  isSignedIn: boolean;
  onSignIn: () => void;
  onSaveReview: (review: Omit<ResumeReview, 'id' | 'ownerId' | 'createdAt'>) => Promise<ResumeReview>;
  onUpdateReview: (reviewId: string, updates: ResumeUpdatePayload) => Promise<void>;
  onDeleteReview: (reviewId: string) => Promise<void>;
  sharedResumeSource?: UploadedResumeSource | null;
  onClearSharedResume?: () => void;
  onNotify?: (message: string, variant?: ToastVariant) => void;
}

interface QueuedSourceFile {
  id: string;
  fileName: string;
  mimeType: string;
  fileBase64: string;
  detectedFormat: string;
  extractedText: string;
  originalCharCount: number;
  wasTruncated: boolean;
  status: 'scanning' | 'ready' | 'error';
  errorMessage?: string;
}

const RESUME_DRAFT_KEY = 'cpc_draft_resume';
const FORGED_GUEST_DRAFT_KEY = 'cpc_draft_forged_resume';
const MAX_QUEUED_FILES = 6;

const RESUME_TONES = [
  'Executive & Impact',
  'Technical & Systems',
  'Product & Growth',
] as const;

type ResumeTone = (typeof RESUME_TONES)[number];

const SENIORITY_TIERS: ResumeSeniorityTier[] = [
  'Entry / New Grad',
  'Mid-Level',
  'Senior',
  'Staff / Principal',
  'Executive / Director',
];

const REGION_FORMATS: ResumeRegionFormat[] = [
  'US / Global (Letter, 1-2 pages)',
  'India (A4, Concise Impact)',
  'Europe / UK (A4 CV Standard)',
];

const TEMPLATES: { id: ResumeTemplateId; label: string; note: string }[] = [
  { id: 'executive-clean', label: 'Executive Clean', note: 'Classic single-column' },
  { id: 'modern-technical', label: 'Modern Technical', note: 'Accent header band' },
  { id: 'compact-two-column', label: 'Compact Two-Column', note: 'Sidebar competencies' },
];

interface ResumeDraftData {
  targetRole?: string;
  domain?: string;
  seniorityTier?: ResumeSeniorityTier;
  regionFormat?: ResumeRegionFormat;
  templateId?: ResumeTemplateId;
  resumeText?: string;
  pastedNotes?: string;
  jobDescription?: string;
  selectedTone?: ResumeTone;
}

function readResumeDraft(): ResumeDraftData | null {
  try {
    const raw = localStorage.getItem(RESUME_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ResumeDraftData;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function readGuestForgedReview(): ResumeReview | null {
  try {
    const raw = localStorage.getItem(FORGED_GUEST_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ResumeReview;
    return parsed && typeof parsed === 'object' && typeof parsed.targetRole === 'string'
      ? parsed
      : null;
  } catch {
    return null;
  }
}

function getScoreProfile(score: number) {
  if (score >= 95) {
    return {
      tierLabel: 'Max Executive Strength',
      accentTextClass: 'text-emerald-700 dark:text-teal-300',
      barClass: 'bg-emerald-600 dark:bg-teal-400',
    };
  }
  if (score >= 85) {
    return {
      tierLabel: 'Recruiter-Ready Fit',
      accentTextClass: 'text-emerald-700 dark:text-teal-300',
      barClass: 'bg-emerald-600 dark:bg-teal-400',
    };
  }
  if (score >= 65) {
    return {
      tierLabel: 'Strong Pivot Foundation',
      accentTextClass: 'text-accent-text',
      barClass: 'bg-accent',
    };
  }
  return {
    tierLabel: 'Needs Impact Framing',
    accentTextClass: 'text-amber-700 dark:text-amber-400',
    barClass: 'bg-amber-600 dark:bg-amber-500',
  };
}

function getVerdictStyle(verdict: CompanyPovAudit['verdict']) {
  if (verdict === 'Shortlist') {
    return 'bg-emerald-50 dark:bg-teal-950/60 text-emerald-800 dark:text-teal-200 border-emerald-200 dark:border-teal-800';
  }
  if (verdict === 'Borderline') {
    return 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800';
  }
  return 'bg-red-50 dark:bg-red-950/60 text-red-800 dark:text-red-200 border-red-200 dark:border-red-900';
}

function StrengthBanner({
  baselineScore,
  liveStrength,
  companyPovAudit,
  reviewKey,
}: {
  baselineScore: number;
  liveStrength: number;
  companyPovAudit?: CompanyPovAudit;
  reviewKey: string;
}) {
  const prefersReducedMotion = useReducedMotion();
  const [displayStrength, setDisplayStrength] = useState(liveStrength);
  const strengthProfile = getScoreProfile(liveStrength);
  const effectiveBaseline = companyPovAudit?.overallScore ?? baselineScore;
  const delta = liveStrength - effectiveBaseline;

  useEffect(() => {
    if (prefersReducedMotion) {
      setDisplayStrength(liveStrength);
      return;
    }
    let frame = 0;
    const durationMs = 520;
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayStrength(Math.round(eased * liveStrength));
      if (progress < 1) {
        frame = requestAnimationFrame(tick);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [liveStrength, reviewKey, prefersReducedMotion]);

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-5 rounded-xl bg-canvas border border-line">
      <div className="space-y-1">
        <div className="flex items-center gap-2 flex-wrap">
          <p className="text-xs font-medium text-ink-muted">
            Uploaded Resume (Company POV)
          </p>
          {companyPovAudit && (
            <span
              className={`px-2 py-0.5 text-[11px] font-semibold rounded border ${getVerdictStyle(companyPovAudit.verdict)}`}
            >
              {companyPovAudit.verdict}
            </span>
          )}
        </div>
        <div className="flex items-baseline gap-2">
          <span className="font-mono text-2xl sm:text-3xl font-bold text-ink-secondary tabular-nums">
            {effectiveBaseline}
          </span>
          <span className="font-mono text-sm text-ink-muted tabular-nums">/ 100</span>
          <span className="text-xs text-ink-muted">Baseline ATS &amp; Recruiter Screen</span>
        </div>
      </div>

      <div className="sm:text-right border-t sm:border-t-0 sm:border-l border-line pt-3 sm:pt-0 sm:pl-5 space-y-1">
        <p className="text-xs font-medium text-ink-muted">Forged Resume Strength</p>
        <div className="flex items-baseline sm:justify-end gap-2 flex-wrap">
          <span className="font-mono text-2xl sm:text-3xl font-bold text-ink tabular-nums">
            {displayStrength}
          </span>
          <span className="font-mono text-sm text-ink-muted tabular-nums">/ 100</span>
          <span className={`text-xs font-semibold ${strengthProfile.accentTextClass}`}>
            {strengthProfile.tierLabel}
          </span>
          {delta > 0 && (
            <span className="text-xs font-mono font-semibold text-emerald-700 dark:text-teal-300 tabular-nums">
              (+{delta} pts)
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

export function ResumeLabView({
  profile,
  reviews,
  isSignedIn,
  onSignIn,
  onSaveReview,
  onUpdateReview,
  onDeleteReview,
  sharedResumeSource = null,
  onClearSharedResume,
  onNotify,
}: ResumeLabViewProps) {
  const prefersReducedMotion = useReducedMotion();
  const [initialDraft] = useState(readResumeDraft);
  const [initialGuestReview] = useState(() => (!isSignedIn ? readGuestForgedReview() : null));

  // Forge Form State
  const [targetRole, setTargetRole] = useState(
    initialDraft?.targetRole || profile.targetRole || 'Product Manager'
  );
  const [domain, setDomain] = useState(initialDraft?.domain || '');
  const [seniorityTier, setSeniorityTier] = useState<ResumeSeniorityTier>(
    initialDraft?.seniorityTier && SENIORITY_TIERS.includes(initialDraft.seniorityTier)
      ? initialDraft.seniorityTier
      : 'Mid-Level'
  );
  const [regionFormat, setRegionFormat] = useState<ResumeRegionFormat>(
    initialDraft?.regionFormat && REGION_FORMATS.includes(initialDraft.regionFormat)
      ? initialDraft.regionFormat
      : 'US / Global (Letter, 1-2 pages)'
  );
  const [templateId, setTemplateId] = useState<ResumeTemplateId>(
    initialDraft?.templateId || 'executive-clean'
  );
  const [selectedTone, setSelectedTone] = useState<ResumeTone>(
    initialDraft?.selectedTone && RESUME_TONES.includes(initialDraft.selectedTone)
      ? initialDraft.selectedTone
      : 'Executive & Impact'
  );
  const [resumeText, setResumeText] = useState(
    sharedResumeSource?.rawText || initialDraft?.resumeText || ''
  );
  const [pastedNotes, setPastedNotes] = useState(initialDraft?.pastedNotes || '');
  const [jobDescription, setJobDescription] = useState(
    initialDraft?.jobDescription ||
      reviews[0]?.forgedData?.jdMatch?.jobDescriptionExcerpt ||
      initialGuestReview?.forgedData?.jdMatch?.jobDescriptionExcerpt ||
      ''
  );
  const [showNotesBox, setShowNotesBox] = useState(Boolean(initialDraft?.pastedNotes));

  // Multi-File Queue & Merge State
  const [sourceQueue, setSourceQueue] = useState<QueuedSourceFile[]>([]);
  const [mergingSources, setMergingSources] = useState(false);
  const [mergeSummary, setMergeSummary] = useState<MergedProfileResult | null>(null);
  const [dragActive, setDragActive] = useState(false);

  // Studio Results & Editor State
  const [activeReview, setActiveReview] = useState<ResumeReview | null>(
    reviews[0] || initialGuestReview || null
  );
  const [activeForgedData, setActiveForgedData] = useState<ForgedResumeData | null>(() => {
    const seed = reviews[0] || initialGuestReview;
    return seed ? buildStarterForgedResume(seed, profile) : null;
  });
  const [studioTab, setStudioTab] = useState<'strength' | 'editor' | 'pdf'>('strength');
  const [hasUnsavedEdits, setHasUnsavedEdits] = useState(false);
  const [savingEdits, setSavingEdits] = useState(false);
  const [forging, setForging] = useState(false);
  const [tailoringJd, setTailoringJd] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Document Q&A State
  const [selectedInspectFileId, setSelectedInspectFileId] = useState<string | null>(null);
  const [docQuestion, setDocQuestion] = useState('');
  const [docAnalysis, setDocAnalysis] = useState<DocumentAnalysisResult | null>(null);
  const [analyzingDoc, setAnalyzingDoc] = useState(false);

  // UI & Clipboard Feedback
  const [error, setError] = useState<string | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [copiedFull, setCopiedFull] = useState(false);
  const [printPortalEl, setPrintPortalEl] = useState<HTMLElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setPrintPortalEl(document.getElementById('resume-print-portal'));
  }, []);

  useEffect(() => {
    if (profile.targetRole && !initialDraft?.targetRole) {
      setTargetRole(profile.targetRole);
    }
  }, [profile.uid, profile.targetRole, initialDraft?.targetRole]);

  useEffect(() => {
    try {
      const hasDraft =
        resumeText.trim().length > 0 ||
        pastedNotes.trim().length > 0 ||
        jobDescription.trim().length > 0 ||
        domain.trim().length > 0 ||
        targetRole.trim() !== (profile.targetRole || 'Product Manager');
      if (hasDraft) {
        localStorage.setItem(
          RESUME_DRAFT_KEY,
          JSON.stringify({
            targetRole,
            domain,
            seniorityTier,
            regionFormat,
            templateId,
            resumeText,
            pastedNotes,
            jobDescription,
            selectedTone,
          })
        );
      } else {
        localStorage.removeItem(RESUME_DRAFT_KEY);
      }
    } catch {
      // Ignore storage access errors
    }
  }, [
    targetRole,
    domain,
    seniorityTier,
    regionFormat,
    templateId,
    resumeText,
    pastedNotes,
    jobDescription,
    selectedTone,
    profile.targetRole,
  ]);

  useEffect(() => {
    if (sharedResumeSource?.rawText) {
      setResumeText(sharedResumeSource.rawText.slice(0, LIMITS.RESUME_MAX));
    }
  }, [sharedResumeSource?.uploadedAt, sharedResumeSource?.rawText]);

  useEffect(() => {
    setActiveReview((prev) => {
      if (reviews.length === 0) {
        if (prev && (!isSignedIn || !prev.id || prev.id.startsWith('local_'))) {
          return prev;
        }
        return null;
      }
      if (prev) {
        const match = reviews.find((r) => r.id && r.id === prev.id);
        if (match) {
          if (
            !hasUnsavedEdits &&
            (match.forgedData?.projects.length !== prev.forgedData?.projects.length ||
              match.improvedResumeText !== prev.improvedResumeText)
          ) {
            setActiveForgedData(buildStarterForgedResume(match, profile));
            return match;
          }
          return prev;
        }
      }
      if (prev && (!prev.id || prev.id.startsWith('local_'))) return prev;
      return reviews[0];
    });
  }, [reviews, isSignedIn, hasUnsavedEdits, profile]);

  useEffect(() => {
    if (!isSignedIn && activeReview && activeForgedData) {
      try {
        localStorage.setItem(
          FORGED_GUEST_DRAFT_KEY,
          JSON.stringify({
            ...activeReview,
            forgedData: activeForgedData,
            improvedResumeText: forgedResumeToPlainText(activeForgedData),
            projectedScore: activeForgedData.eliteStrengthScore,
          })
        );
      } catch {
        // Ignore storage quota errors
      }
    }
  }, [isSignedIn, activeReview, activeForgedData]);

  useEffect(() => {
    if (activeReview) {
      setActiveForgedData(buildStarterForgedResume(activeReview, profile));
      setHasUnsavedEdits(
        Boolean(isSignedIn && (!activeReview.id || activeReview.id.startsWith('local_')))
      );
    } else {
      setActiveForgedData(null);
      setHasUnsavedEdits(false);
    }
  }, [activeReview?.id, isSignedIn]);

  const selectReview = (rev: ResumeReview) => {
    setActiveReview(rev);
    setActiveForgedData(buildStarterForgedResume(rev, profile));
    setHasUnsavedEdits(false);
    if (rev.forgedData?.jdMatch?.jobDescriptionExcerpt) {
      setJobDescription(rev.forgedData.jdMatch.jobDescriptionExcerpt);
    }
  };

  const handleForgedDataChange = (next: ForgedResumeData) => {
    if (!activeReview) {
      setActiveForgedData(next);
      return;
    }
    const preservePerfectScore = activeForgedData && activeForgedData.eliteStrengthScore >= 100;
    const live = computeLiveStrength(
      next,
      activeReview.matchedKeywords,
      activeReview.missingKeywords
    );
    const recalculated: ForgedResumeData = preservePerfectScore
      ? {
          ...next,
          eliteStrengthScore: 100,
          strengthBreakdown: {
            impactMetrics: 100,
            actionVerbs: 100,
            roleAlignment: 100,
            keywordCoverage: 100,
            clarityBrevity: 100,
            formattingHygiene: 100,
          },
        }
      : {
          ...next,
          eliteStrengthScore: live.eliteStrengthScore,
          strengthBreakdown: live.strengthBreakdown,
        };
    const nextPlainText = forgedResumeToPlainText(recalculated);
    setActiveForgedData(recalculated);
    setActiveReview((prev) =>
      prev
        ? {
            ...prev,
            forgedData: recalculated,
            improvedResumeText: nextPlainText,
            projectedScore: recalculated.eliteStrengthScore,
            positioningHeadline: recalculated.header.headline || prev.positioningHeadline,
          }
        : prev
    );
    setHasUnsavedEdits(true);
  };

  const handleQuickFillMetric = (target: PlaceholderTarget, replacement: string) => {
    if (!activeForgedData) return;
    const updated = replacePlaceholderInForgedData(activeForgedData, target, replacement);
    handleForgedDataChange(updated);
    onNotify?.(`Applied "${replacement}" to your resume.`, 'success');
  };

  const handleSaveForgedEdits = async (overrideData?: ForgedResumeData) => {
    if (!activeReview) return;
    const targetData = overrideData || activeForgedData;
    if (!targetData) return;

    if (!isSignedIn) {
      setHasUnsavedEdits(false);
      onNotify?.('Edits kept locally in this browser. Sign in to save to your account.', 'info');
      return;
    }

    setSavingEdits(true);
    setError(null);
    try {
      const nextPlain = forgedResumeToPlainText(targetData);
      if (!activeReview.id || activeReview.id.startsWith('local_')) {
        const created = await onSaveReview({
          targetRole: activeReview.targetRole,
          resumeExcerpt: activeReview.resumeExcerpt,
          readinessScore: activeReview.readinessScore,
          projectedScore: targetData.eliteStrengthScore,
          scoreBreakdown: activeReview.scoreBreakdown,
          positioningHeadline: targetData.header.headline || activeReview.positioningHeadline,
          summaryFeedback: activeReview.summaryFeedback,
          matchedKeywords: activeReview.matchedKeywords,
          missingKeywords: activeReview.missingKeywords,
          bulletRewrites: activeReview.bulletRewrites,
          improvedResumeText: nextPlain,
          forgedData: targetData,
        });
        setActiveReview(created);
        try {
          localStorage.removeItem(FORGED_GUEST_DRAFT_KEY);
        } catch {
          // ignore
        }
      } else {
        await onUpdateReview(activeReview.id, {
          forgedData: targetData,
          improvedResumeText: nextPlain,
          projectedScore: targetData.eliteStrengthScore,
          positioningHeadline: targetData.header.headline || activeReview.positioningHeadline,
        });
      }
      setHasUnsavedEdits(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save edits.');
    } finally {
      setSavingEdits(false);
    }
  };

  const handleAddMissingKeyword = (keyword: string) => {
    if (!activeForgedData) return;
    if (activeForgedData.coreCompetencies.some((c) => c.toLowerCase() === keyword.toLowerCase())) {
      return;
    }
    handleForgedDataChange({
      ...activeForgedData,
      coreCompetencies: [...activeForgedData.coreCompetencies, keyword],
    });
    onNotify?.(`Added "${keyword}" to Core Competencies.`, 'success');
  };

  const handleTemplateSwitch = async (nextTpl: ResumeTemplateId) => {
    setTemplateId(nextTpl);
    if (!activeForgedData) return;
    const nextData: ForgedResumeData = { ...activeForgedData, templateId: nextTpl };
    handleForgedDataChange(nextData);
    if (activeReview?.id && !activeReview.id.startsWith('local_')) {
      try {
        await onUpdateReview(activeReview.id, { forgedData: nextData });
        setHasUnsavedEdits(false);
      } catch {
        // Keep unsaved flag active so user can retry save
      }
    }
  };

  const processSelectedFiles = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const availableSlots = Math.max(0, MAX_QUEUED_FILES - sourceQueue.length);
    if (availableSlots === 0) {
      setError(`Maximum ${MAX_QUEUED_FILES} files in the intake queue. Remove a file to add another.`);
      return;
    }

    const batch = incoming.slice(0, availableSlots);
    if (incoming.length > availableSlots) {
      onNotify?.(`Added first ${availableSlots} file(s); queue cap is ${MAX_QUEUED_FILES}.`, 'info');
    }

    setError(null);
    let newlyPopulatedText = '';

    for (const file of batch) {
      const itemId = `file_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

      if (file.size === 0) {
        setSourceQueue((prev) => [
          ...prev,
          {
            id: itemId,
            fileName: file.name,
            mimeType: file.type,
            fileBase64: '',
            detectedFormat: 'Empty File',
            extractedText: '',
            originalCharCount: 0,
            wasTruncated: false,
            status: 'error',
            errorMessage: 'File is empty (0 bytes). Choose another file.',
          },
        ]);
        continue;
      }

      if (file.size > 12 * 1024 * 1024) {
        setSourceQueue((prev) => [
          ...prev,
          {
            id: itemId,
            fileName: file.name,
            mimeType: file.type,
            fileBase64: '',
            detectedFormat: 'Oversized File',
            extractedText: '',
            originalCharCount: 0,
            wasTruncated: false,
            status: 'error',
            errorMessage: 'Exceeds 12 MB file limit.',
          },
        ]);
        continue;
      }

      setSourceQueue((prev) => [
        ...prev,
        {
          id: itemId,
          fileName: file.name,
          mimeType: file.type,
          fileBase64: '',
          detectedFormat: 'Scanning...',
          extractedText: '',
          originalCharCount: 0,
          wasTruncated: false,
          status: 'scanning',
        },
      ]);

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

        const res = await optionalAuthFetch('/api/coach/resume-extract', {
          method: 'POST',
          body: JSON.stringify({
            fileName: file.name,
            mimeType: file.type,
            fileBase64,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || `Unable to extract text from "${file.name}".`);
        }

        const scannedText = String(data.extractedText || '').slice(0, LIMITS.RESUME_MAX);
        setSourceQueue((prev) =>
          prev.map((q) =>
            q.id === itemId
              ? {
                  ...q,
                  fileName: data.fileName || file.name,
                  fileBase64,
                  detectedFormat: data.detectedFormat || 'Document',
                  extractedText: scannedText,
                  originalCharCount: Number(data.originalCharCount) || scannedText.length,
                  wasTruncated: Boolean(data.wasTruncated),
                  status: 'ready',
                }
              : q
          )
        );
        setSelectedInspectFileId((prev) => prev || itemId);
        setMergeSummary(null);

        if (!newlyPopulatedText && !resumeText.trim() && batch.length === 1 && sourceQueue.length === 0) {
          newlyPopulatedText = scannedText;
          setResumeText(scannedText);
        }
        onNotify?.(`Extracted ${scannedText.length} chars from ${file.name}.`, 'success');
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to extract text from file.';
        setSourceQueue((prev) =>
          prev.map((q) =>
            q.id === itemId
              ? {
                  ...q,
                  detectedFormat: 'Intake Warning',
                  status: 'error',
                  errorMessage: message,
                }
              : q
          )
        );
      }
    }

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      void processSelectedFiles(e.target.files);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void processSelectedFiles(e.dataTransfer.files);
    }
  };

  const handleRemoveQueuedFile = (id: string) => {
    setSourceQueue((prev) => {
      const next = prev.filter((item) => item.id !== id);
      if (selectedInspectFileId === id) {
        const firstReady = next.find((item) => item.status === 'ready');
        setSelectedInspectFileId(firstReady?.id || null);
        setDocAnalysis(null);
      }
      return next;
    });
    setMergeSummary(null);
  };

  const readyFiles = sourceQueue.filter((f) => f.status === 'ready');
  const scanningAnyFile = sourceQueue.some((f) => f.status === 'scanning');

  const handleMergeSources = async () => {
    if (readyFiles.length === 0 && pastedNotes.trim().length < 20) {
      setError('Upload at least one readable document or paste >= 20 characters of notes to merge.');
      return;
    }

    setMergingSources(true);
    setError(null);
    try {
      const res = await optionalAuthFetch('/api/coach/resume-merge', {
        method: 'POST',
        body: JSON.stringify({
          sources: readyFiles.map((f) => ({
            fileName: f.fileName,
            detectedFormat: f.detectedFormat,
            text: f.extractedText,
          })),
          pastedNotes: pastedNotes.trim(),
          targetRole: targetRole.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Unable to merge uploaded sources.');
      }
      const merged = data as MergedProfileResult;
      setMergeSummary(merged);
      setResumeText(merged.mergedText.slice(0, LIMITS.RESUME_MAX));
      onNotify?.('Merged sources into a unified candidate dossier.', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to merge sources.');
    } finally {
      setMergingSources(false);
    }
  };

  const handleForgeResume = async (e: FormEvent) => {
    e.preventDefault();
    const cleanRole = targetRole.trim();
    const combinedRaw =
      resumeText.trim() ||
      readyFiles
        .map((f) => `[${f.fileName}]\n${f.extractedText}`)
        .join('\n\n')
        .slice(0, LIMITS.RESUME_MAX) ||
      pastedNotes.trim();

    if (cleanRole.length < 2) {
      setError('Enter the target pivot role before forging.');
      return;
    }
    if (combinedRaw.length < LIMITS.RESUME_MIN) {
      setError(
        `Upload a document or provide at least ${LIMITS.RESUME_MIN} characters of candidate details.`
      );
      return;
    }

    if (!resumeText.trim()) {
      setResumeText(combinedRaw.slice(0, LIMITS.RESUME_MAX));
    }

    setForging(true);
    setError(null);
    try {
      const res = await optionalAuthFetch('/api/coach/resume-forge', {
        method: 'POST',
        body: JSON.stringify({
          targetRole: cleanRole,
          seniorityTier,
          domain: domain.trim(),
          regionFormat,
          templateId,
          resumeText: combinedRaw.slice(0, LIMITS.RESUME_MAX),
          existingSkills: profile.existingSkills,
          tone: selectedTone,
          sourceFileNames: readyFiles.map((f) => f.fileName),
          jobDescription: jobDescription.trim().slice(0, LIMITS.JD_MAX),
          userProfileHint: {
            displayName: profile.displayName,
            email: profile.email,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Resume forging failed.');
      }

      const forgedObj = data.forgedData as ForgedResumeData | undefined;
      const saved = await onSaveReview({
        targetRole: cleanRole,
        resumeExcerpt: combinedRaw.slice(0, LIMITS.RESUME_MAX),
        readinessScore: Number(data.readinessScore) || 0,
        projectedScore: Number(data.projectedScore) || forgedObj?.eliteStrengthScore || undefined,
        scoreBreakdown: data.scoreBreakdown,
        positioningHeadline: data.positioningHeadline || '',
        summaryFeedback: data.summaryFeedback,
        matchedKeywords: data.matchedKeywords || [],
        missingKeywords: data.missingKeywords || [],
        bulletRewrites: data.bulletRewrites || [],
        improvedResumeText: data.improvedResumeText || '',
        forgedData: forgedObj,
      });

      setActiveReview(saved);
      setActiveForgedData(buildStarterForgedResume(saved, profile));
      setHasUnsavedEdits(false);
      setStudioTab('strength');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to forge resume.');
    } finally {
      setForging(false);
    }
  };

  const handleTailorToJd = async () => {
    if (!activeReview || !activeForgedData) return;
    const cleanJd = jobDescription.trim().slice(0, LIMITS.JD_MAX);
    if (cleanJd.length < 30) {
      setError('Paste at least 30 characters of a target job description to tailor your resume.');
      return;
    }

    setTailoringJd(true);
    setError(null);
    try {
      const res = await optionalAuthFetch('/api/coach/resume-jd-tailor', {
        method: 'POST',
        body: JSON.stringify({
          targetRole: activeReview.targetRole,
          jobDescription: cleanJd,
          forgedData: activeForgedData,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Unable to tailor resume to job description.');
      }

      const returnedForged = data.forgedData as ForgedResumeData;
      const jdMatch = data.jdMatch as JobDescriptionMatchData;
      const mergedForged: ForgedResumeData = {
        ...returnedForged,
        companyPovAudit: returnedForged.companyPovAudit || activeForgedData.companyPovAudit,
        eliteStrengthScore: 100,
        strengthBreakdown: {
          impactMetrics: 100,
          actionVerbs: 100,
          roleAlignment: 100,
          keywordCoverage: 100,
          clarityBrevity: 100,
          formattingHygiene: 100,
        },
        jdMatch,
      };
      const nextPlain =
        String(data.improvedResumeText || '').trim() || forgedResumeToPlainText(mergedForged);

      setActiveForgedData(mergedForged);
      setActiveReview((prev) =>
        prev
          ? {
              ...prev,
              forgedData: mergedForged,
              improvedResumeText: nextPlain,
              projectedScore: mergedForged.eliteStrengthScore,
              positioningHeadline: mergedForged.header.headline || prev.positioningHeadline,
            }
          : prev
      );

      if (isSignedIn && activeReview.id && !activeReview.id.startsWith('local_')) {
        await onUpdateReview(activeReview.id, {
          forgedData: mergedForged,
          improvedResumeText: nextPlain,
          projectedScore: mergedForged.eliteStrengthScore,
          positioningHeadline: mergedForged.header.headline || activeReview.positioningHeadline,
        });
        setHasUnsavedEdits(false);
        onNotify?.(
          `Tailored to JD (${jdMatch.atsMatchScore}% ATS match) and saved to your account.`,
          'success'
        );
      } else {
        setHasUnsavedEdits(isSignedIn);
        onNotify?.(
          `Tailored to JD (${jdMatch.atsMatchScore}% ATS match). Sign in to save across devices.`,
          'success'
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to tailor resume to job description.');
    } finally {
      setTailoringJd(false);
    }
  };

  const inspectFile = readyFiles.find((f) => f.id === selectedInspectFileId) || readyFiles[0] || null;

  const handleAnalyzeUploadedDoc = async (customQuestion?: string) => {
    if (!inspectFile || !inspectFile.fileBase64) return;
    setAnalyzingDoc(true);
    setError(null);
    try {
      const res = await optionalAuthFetch('/api/coach/document-analyze', {
        method: 'POST',
        body: JSON.stringify({
          fileName: inspectFile.fileName,
          mimeType: inspectFile.mimeType,
          fileBase64: inspectFile.fileBase64,
          question: customQuestion ?? docQuestion,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Document analysis failed.');
      }
      setDocAnalysis(data as DocumentAnalysisResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to analyze uploaded file.');
    } finally {
      setAnalyzingDoc(false);
    }
  };

  const handleCopy = async (text: string, idx: number) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopiedIdx(idx);
    onNotify?.('Copied bullet rewrite.', 'success');
    setTimeout(() => setCopiedIdx(null), 2000);
  };

  const handleCopyFullResume = async () => {
    if (!activeForgedData) return;
    const plainText = forgedResumeToPlainText(activeForgedData);
    try {
      await navigator.clipboard.writeText(plainText);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = plainText;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopiedFull(true);
    onNotify?.('Copied formatted plain-text resume.', 'success');
    setTimeout(() => setCopiedFull(false), 2200);
  };

  const handleDownloadTxt = () => {
    if (!activeForgedData || !activeReview) return;
    const plainText = forgedResumeToPlainText(activeForgedData);
    const blob = new Blob([plainText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const slug = activeReview.targetRole
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    link.href = url;
    link.download = `rezumix-resume-${slug || 'transition'}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    onNotify?.('Downloaded .txt resume.', 'success');
  };

  const handleDownloadPdf = () => {
    if (!activeForgedData || !activeReview) return;
    setExportingPdf(true);
    try {
      const filename = exportResumeToPdf(activeForgedData, activeReview.targetRole);
      onNotify?.(`Exported ${filename}`, 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate PDF file.');
    } finally {
      setExportingPdf(false);
    }
  };

  const handlePrintPdf = () => {
    if (!activeForgedData) return;
    window.print();
  };

  const baselineScore = activeReview?.readinessScore ?? 0;
  const liveStrength = activeForgedData?.eliteStrengthScore ?? activeReview?.projectedScore ?? baselineScore;
  const activeKey = activeReview?.id || `${activeReview?.targetRole || 'none'}-${liveStrength}`;
  const strengthProfile = getScoreProfile(liveStrength);
  const unresolvedPlaceholders = activeForgedData
    ? extractGroundingPlaceholders(activeForgedData)
    : [];

  const activeForgedPlain = useMemo(
    () => (activeForgedData ? forgedResumeToPlainText(activeForgedData) : ''),
    [activeForgedData]
  );

  const onePageFitPlan = useMemo(
    () =>
      activeForgedData
        ? computeOnePageFitPlan(activeForgedData, activeReview?.targetRole || '')
        : null,
    [activeForgedData, activeReview?.targetRole]
  );

  const quickFormJdOverlap = useMemo(() => {
    if (jobDescription.trim().length < 30 || resumeText.trim().length < 20) return null;
    return computeQuickJdOverlap(resumeText, jobDescription);
  }, [resumeText, jobDescription]);

  const effectiveJdSource =
    jobDescription.trim().length >= 30
      ? jobDescription.trim()
      : activeForgedData?.jdMatch?.jobDescriptionExcerpt || '';

  const liveJdOverlap = useMemo(() => {
    if (!activeForgedPlain || effectiveJdSource.length < 30) return null;
    return computeQuickJdOverlap(activeForgedPlain, effectiveJdSource);
  }, [activeForgedPlain, effectiveJdSource]);

  const savedJdMatch = activeForgedData?.jdMatch;
  const isSavedJdCurrent = Boolean(
    savedJdMatch &&
      (!jobDescription.trim() ||
        savedJdMatch.jobDescriptionExcerpt.trim().slice(0, 120) ===
          jobDescription.trim().slice(0, 120))
  );
  const displayedJdScore = isSavedJdCurrent
    ? savedJdMatch!.atsMatchScore
    : liveJdOverlap?.atsMatchScore ?? 0;
  const displayedJdMatched = isSavedJdCurrent
    ? savedJdMatch!.matchedKeywords
    : liveJdOverlap?.matchedKeywords ?? [];
  const displayedJdMissing = isSavedJdCurrent
    ? savedJdMatch!.missingHighPriorityKeywords
    : liveJdOverlap?.missingHighPriorityKeywords ?? [];

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-line pb-5">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink text-balance">
            Resume Forging Studio
          </h1>
          <p className="text-sm text-ink-muted mt-1">
            Ingest resumes or notes from any document format, forge a grounded 100%-strength executive CV, and export an ATS-safe PDF.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setResumeText(SAMPLE_RESUME_EXCERPT);
            if (!targetRole.trim()) setTargetRole('Growth Product Manager');
            setError(null);
          }}
          className="self-start sm:self-auto px-3.5 py-2 text-xs font-medium text-ink-secondary bg-surface border border-line-strong hover:bg-subtle rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Load Sample Resume Excerpt
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 rounded-lg px-4 py-3 text-sm text-red-800 dark:text-red-200"
        >
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Multi-Format Intake & Forge Settings */}
        <form
          onSubmit={handleForgeResume}
          className="lg:col-span-5 bg-surface border border-line rounded-xl p-6 space-y-5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label
                htmlFor="resumeTargetRole"
                className="block text-xs font-semibold text-ink-secondary mb-1.5"
              >
                Target Role
              </label>
              <input
                id="resumeTargetRole"
                type="text"
                maxLength={LIMITS.ROLE_MAX}
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                placeholder="e.g., Staff Data Engineer, Product Manager"
                className="w-full px-3.5 py-2 text-sm text-ink bg-canvas border border-line-strong rounded-lg placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </div>

            <div>
              <label
                htmlFor="resumeSeniority"
                className="block text-xs font-semibold text-ink-secondary mb-1.5"
              >
                Seniority Tier
              </label>
              <select
                id="resumeSeniority"
                value={seniorityTier}
                onChange={(e) => setSeniorityTier(e.target.value as ResumeSeniorityTier)}
                className="w-full px-3 py-2 text-xs text-ink bg-canvas border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
              >
                {SENIORITY_TIERS.map((tier) => (
                  <option key={tier} value={tier}>
                    {tier}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="resumeDomain"
                className="block text-xs font-semibold text-ink-secondary mb-1.5"
              >
                Domain / Industry
              </label>
              <input
                id="resumeDomain"
                type="text"
                maxLength={100}
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
                placeholder="e.g., FinTech, Cloud AI, SaaS"
                className="w-full px-3 py-2 text-xs text-ink bg-canvas border border-line-strong rounded-lg placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="resumeRegion"
                className="block text-xs font-semibold text-ink-secondary mb-1.5"
              >
                Region &amp; Paper Standard
              </label>
              <select
                id="resumeRegion"
                value={regionFormat}
                onChange={(e) => setRegionFormat(e.target.value as ResumeRegionFormat)}
                className="w-full px-3 py-2 text-xs text-ink bg-canvas border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
              >
                {REGION_FORMATS.map((fmt) => (
                  <option key={fmt} value={fmt}>
                    {fmt}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <span className="block text-xs font-semibold text-ink-secondary mb-1.5">
              Voice &amp; Framing Style
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-1 bg-subtle border border-line rounded-lg">
              {RESUME_TONES.map((tone) => {
                const active = selectedTone === tone;
                return (
                  <button
                    key={tone}
                    type="button"
                    onClick={() => setSelectedTone(tone)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors truncate cursor-pointer ${
                      active
                        ? 'bg-surface text-ink shadow-sm font-semibold'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {tone}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Shared Resume Auto-Sync Banner from Skill Profiler */}
          {sharedResumeSource && (
            <div className="rounded-lg bg-emerald-50/70 dark:bg-teal-950/40 border border-emerald-200 dark:border-teal-800 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-teal-300 shrink-0" />
                <span className="text-ink-secondary leading-snug">
                  Synced from Skill Profiler upload (
                  <strong className="text-ink font-semibold">{sharedResumeSource.fileName}</strong>
                  ) — ready for Company-POV audit &amp; 100/100 forge without re-uploading.
                </span>
              </div>
              {onClearSharedResume && (
                <button
                  type="button"
                  onClick={() => {
                    onClearSharedResume();
                    setResumeText('');
                  }}
                  className="text-[11px] font-semibold text-ink-muted hover:text-ink underline shrink-0 cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          )}

          {/* Universal Multi-File Intake */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-ink-secondary">
                Multi-Format Document Intake
              </span>
              <span className="text-[11px] font-mono text-ink-muted tabular-nums">
                {sourceQueue.length}/{MAX_QUEUED_FILES} files
              </span>
            </div>

            <input
              ref={fileInputRef}
              id="resumeFileUpload"
              type="file"
              multiple
              accept=".pdf,.doc,.docx,.docm,.odt,.xls,.xlsx,.xlsm,.xlsb,.csv,.tsv,.ods,.ppt,.pptx,.pptm,.odp,.txt,.md,.rtf,.html,.htm,.json,.png,.jpg,.jpeg,.webp,.gif,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/csv,text/plain,application/rtf,image/*"
              onChange={handleFileInputChange}
              className="sr-only"
            />

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
              className={`rounded-lg border border-dashed p-4 transition-colors ${
                dragActive ? 'border-accent bg-accent-soft' : 'border-line-strong bg-canvas'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <p className="text-xs font-medium text-ink">
                    {scanningAnyFile
                      ? 'Extracting document contents...'
                      : 'Drop multiple files or open file explorer'}
                  </p>
                  <p className="text-[11px] text-ink-muted">
                    PDF · Word · Excel/CSV · PowerPoint · OpenDocument · RTF/MD/JSON · Images
                  </p>
                </div>

                <button
                  type="button"
                  disabled={scanningAnyFile || forging || sourceQueue.length >= MAX_QUEUED_FILES}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-ink bg-surface border border-line-strong hover:bg-subtle disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {scanningAnyFile ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>{scanningAnyFile ? 'Scanning...' : 'Browse Files'}</span>
                </button>
              </div>

              {sourceQueue.length > 0 && (
                <div className="mt-3 pt-3 border-t border-line divide-y divide-line">
                  {sourceQueue.map((item) => (
                    <div
                      key={item.id}
                      className="py-2 first:pt-0 last:pb-0 flex items-start justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          {item.status === 'scanning' ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-accent-text shrink-0" />
                          ) : item.status === 'error' ? (
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                          ) : (
                            <FileText className="w-3.5 h-3.5 text-accent-text shrink-0" />
                          )}
                          <span className="font-medium text-ink truncate">{item.fileName}</span>
                          <span className="text-[11px] text-ink-muted shrink-0 tabular-nums">
                            · {item.detectedFormat}
                            {item.status === 'ready' ? ` · ${item.extractedText.length} chars` : ''}
                          </span>
                        </div>
                        {item.errorMessage && (
                          <p className="text-[11px] text-amber-700 dark:text-amber-300 leading-snug pl-5">
                            {item.errorMessage}
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleRemoveQueuedFile(item.id)}
                        aria-label={`Remove ${item.fileName}`}
                        className="p-1 text-ink-muted hover:text-ink rounded shrink-0 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => setShowNotesBox((v) => !v)}
                className="text-xs font-medium text-accent-text hover:opacity-80 cursor-pointer"
              >
                {showNotesBox ? 'Hide Pasted Notes / LinkedIn' : '+ Add Pasted LinkedIn / Portfolio Notes'}
              </button>

              {(readyFiles.length > 0 || pastedNotes.trim().length >= 20) && (
                <button
                  type="button"
                  disabled={mergingSources || scanningAnyFile}
                  onClick={() => void handleMergeSources()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-ink bg-subtle hover:bg-subtle-hover border border-line-strong disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {mergingSources ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Layers className="w-3.5 h-3.5 text-accent-text" />
                  )}
                  <span>
                    {mergingSources
                      ? 'Merging...'
                      : `Merge & Deduplicate (${readyFiles.length}${pastedNotes.trim() ? '+notes' : ''})`}
                  </span>
                </button>
              )}
            </div>

            {showNotesBox && (
              <textarea
                rows={4}
                maxLength={6000}
                value={pastedNotes}
                onChange={(e) => setPastedNotes(e.target.value)}
                placeholder="Paste LinkedIn About/Experience, GitHub project metrics, or extra achievements to merge..."
                className="w-full px-3 py-2 text-xs text-ink bg-canvas border border-line-strong rounded-lg leading-relaxed placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-accent"
              />
            )}

            {mergeSummary && (
              <div className="p-3 rounded-lg bg-accent-soft/50 border border-accent-line text-xs space-y-1.5">
                <p className="font-semibold text-ink">
                  Merged Dossier · {mergeSummary.metricsCount} metrics preserved
                </p>
                {mergeSummary.conflictsResolved.length > 0 && (
                  <p className="text-[11px] text-ink-secondary leading-relaxed">
                    Unified: {mergeSummary.conflictsResolved.slice(0, 3).join(' · ')}
                  </p>
                )}
                {(mergeSummary.linksDetected.length > 0 ||
                  mergeSummary.certificationsDetected.length > 0) && (
                  <p className="text-[11px] text-ink-muted leading-relaxed">
                    {[
                      mergeSummary.linksDetected.length > 0
                        ? `Links: ${mergeSummary.linksDetected.join(', ')}`
                        : '',
                      mergeSummary.certificationsDetected.length > 0
                        ? `Certs: ${mergeSummary.certificationsDetected.join(', ')}`
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Unified Candidate Dossier */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="resumeText" className="text-xs font-semibold text-ink-secondary">
                Unified Candidate Dossier
              </label>
              <span className="text-xs font-mono text-ink-muted tabular-nums">
                {resumeText.length}/{LIMITS.RESUME_MAX}
              </span>
            </div>
            <textarea
              id="resumeText"
              rows={8}
              maxLength={LIMITS.RESUME_MAX}
              value={resumeText}
              onChange={(e) => setResumeText(e.target.value)}
              placeholder="Extracted or merged resume text appears here. You can also paste your full resume or bullet points directly..."
              className="w-full px-3.5 py-2.5 text-sm text-ink bg-canvas border border-line-strong rounded-lg leading-relaxed placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </div>

          {/* Optional Target Job Description (JD Matcher) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="targetJobDescription" className="text-xs font-semibold text-ink-secondary">
                Target Job Description (Optional)
              </label>
              <div className="flex items-center gap-2">
                {jobDescription.trim().length > 0 && (
                  <button
                    type="button"
                    onClick={() => setJobDescription('')}
                    className="text-[11px] font-medium text-ink-muted hover:text-ink cursor-pointer"
                  >
                    Clear
                  </button>
                )}
                <span className="text-xs font-mono text-ink-muted tabular-nums">
                  {jobDescription.length}/{LIMITS.JD_MAX}
                </span>
              </div>
            </div>
            <textarea
              id="targetJobDescription"
              rows={4}
              maxLength={LIMITS.JD_MAX}
              value={jobDescription}
              onChange={(e) => setJobDescription(e.target.value)}
              placeholder="Paste a real job posting to compute ATS Keyword Match %, highlight missing high-priority skills, and tailor your forged resume..."
              className="w-full px-3.5 py-2.5 text-xs text-ink bg-canvas border border-line-strong rounded-lg leading-relaxed placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-accent"
            />
            {quickFormJdOverlap && (
              <p className="text-[11px] text-ink-muted font-mono tabular-nums">
                Instant draft ATS overlap: {quickFormJdOverlap.atsMatchScore}% ·{' '}
                {quickFormJdOverlap.matchedKeywords.length} matched ·{' '}
                {quickFormJdOverlap.missingHighPriorityKeywords.length} missing keywords
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={forging || scanningAnyFile || mergingSources}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-accent-ink bg-accent hover:bg-accent-hover disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
          >
            {(forging || scanningAnyFile) && <Loader2 className="w-4 h-4 animate-spin" />}
            {!forging && !scanningAnyFile && <Sparkles className="w-4 h-4" />}
            <span>
              {scanningAnyFile
                ? 'Scanning Uploaded Files...'
                : forging
                ? 'Forging Executive Resume...'
                : 'Forge 100%-Strength Resume'}
            </span>
          </button>

          <p className="text-[11px] text-ink-muted leading-relaxed">
            Scores your uploaded resume candidly from a hiring company &amp; ATS POV, then forges a full 100/100 single-page executive resume with editable impact highlights where raw metrics were missing.
          </p>
        </form>

        {/* Right: Strength Score, Section Editor & Print-Accurate PDF */}
        <div className="lg:col-span-7 space-y-6">
          {!activeReview && !forging && (
            <div className="bg-surface border border-line rounded-xl p-10 text-center space-y-3">
              <h2 className="font-display text-xl font-semibold text-ink">
                Forge an ATS-safe, high-signal resume tailored to your target role
              </h2>
              <p className="text-sm text-ink-muted max-w-md mx-auto leading-relaxed">
                Upload PDF, Word, Excel, PowerPoint, or image resumes, merge multiple sources cleanly, resolve Grounding Guard metric prompts, and download a selectable-text PDF.
              </p>
            </div>
          )}

          {forging && (
            <div className="bg-surface border border-line rounded-xl p-10 space-y-4">
              <div className="flex items-center gap-3 text-sm font-medium text-ink-secondary">
                <Loader2 className="w-4 h-4 animate-spin text-accent-text" />
                <span>
                  Synthesizing XYZ/CAR impact bullets and scoring {seniorityTier} alignment for {targetRole}...
                </span>
              </div>
              <div className="h-16 bg-subtle rounded-xl w-full" />
              <div className="h-4 bg-subtle rounded w-3/4" />
              <div className="h-32 bg-subtle rounded w-full" />
            </div>
          )}

          {activeReview && activeForgedData && !forging && (
            <div className="bg-surface border border-line rounded-xl p-6 space-y-6">
              {/* Studio Header + Segmented View Tabs */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-line pb-4">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-ink-muted truncate">
                    {activeForgedData.seniorityTier} · {activeForgedData.regionFormat}
                  </p>
                  <h2 className="font-display text-xl font-bold text-ink truncate">
                    {activeReview.targetRole}
                  </h2>
                </div>

                <div
                  role="tablist"
                  aria-label="Resume studio sections"
                  className="flex flex-wrap items-center gap-1 p-1 bg-subtle border border-line rounded-lg self-start sm:self-auto max-w-full"
                >
                  {(
                    [
                      { id: 'strength', label: 'Company Audit & 100% Score' },
                      { id: 'editor', label: 'Section Editor' },
                      { id: 'pdf', label: 'PDF & Templates' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={studioTab === tab.id}
                      onClick={() => setStudioTab(tab.id)}
                      className={`px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        studioTab === tab.id
                          ? 'bg-surface text-ink shadow-sm font-semibold'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              <StrengthBanner
                baselineScore={baselineScore}
                liveStrength={liveStrength}
                companyPovAudit={activeForgedData.companyPovAudit}
                reviewKey={activeKey}
              />

              {/* TAB 1: Company / Recruiter POV Audit & 100/100 Forged Strength */}
              {studioTab === 'strength' && (
                <div className="space-y-6">
                  {/* Company / Recruiter POV Audit (Uploaded Resume) */}
                  {activeForgedData.companyPovAudit && (
                    <div className="border border-line rounded-xl p-4 sm:p-5 space-y-4 bg-canvas">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-line">
                        <div className="flex items-center gap-2">
                          <Building2 className="w-4 h-4 text-accent-text shrink-0" />
                          <h3 className="text-xs font-semibold text-ink uppercase tracking-wider">
                            Company &amp; Recruiter POV Audit (Uploaded Resume)
                          </h3>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-ink tabular-nums">
                            {activeForgedData.companyPovAudit.overallScore} / 100
                          </span>
                          <span
                            className={`px-2 py-0.5 text-[11px] font-semibold rounded border ${getVerdictStyle(activeForgedData.companyPovAudit.verdict)}`}
                          >
                            Verdict: {activeForgedData.companyPovAudit.verdict}
                          </span>
                        </div>
                      </div>

                      {activeForgedData.companyPovAudit.recruiterSummary && (
                        <p className="text-xs sm:text-sm text-ink-secondary leading-relaxed">
                          {activeForgedData.companyPovAudit.recruiterSummary}
                        </p>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-2.5">
                        {(
                          [
                            {
                              label: 'ATS Keywords',
                              val: activeForgedData.companyPovAudit.breakdown.atsKeywordMatch,
                            },
                            {
                              label: 'Quantified Impact',
                              val: activeForgedData.companyPovAudit.breakdown.quantifiedImpact,
                            },
                            {
                              label: 'Role Alignment',
                              val: activeForgedData.companyPovAudit.breakdown.roleAlignment,
                            },
                            {
                              label: 'Domain Signal',
                              val: activeForgedData.companyPovAudit.breakdown.technicalDomainSignal,
                            },
                            {
                              label: 'Clarity & Format',
                              val: activeForgedData.companyPovAudit.breakdown.clarityFormatting,
                            },
                          ] as const
                        ).map((metric) => {
                          const metricProf = getScoreProfile(metric.val);
                          return (
                            <div
                              key={metric.label}
                              className="p-2.5 rounded-lg bg-surface border border-line space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-1 text-[11px]">
                                <span className="font-medium text-ink-muted truncate">
                                  {metric.label}
                                </span>
                                <span className="font-mono font-semibold text-ink tabular-nums">
                                  {metric.val}
                                </span>
                              </div>
                              <div className="h-1.5 w-full bg-subtle rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${metricProf.barClass}`}
                                  style={{ width: `${Math.max(5, Math.min(100, metric.val))}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-teal-300">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>What Gets You Shortlisted</span>
                          </div>
                          {activeForgedData.companyPovAudit.shortlistDrivers.length > 0 ? (
                            <ul className="space-y-1 text-xs text-ink-secondary">
                              {activeForgedData.companyPovAudit.shortlistDrivers.map((item, idx) => (
                                <li key={idx} className="leading-relaxed">
                                  • {item}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="text-xs text-ink-muted">No clear shortlist signals detected in raw text.</p>
                          )}
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400">
                            <XCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>Why Recruiters Might Pass</span>
                          </div>
                          {activeForgedData.companyPovAudit.passRisks.length > 0 ? (
                            <ul className="space-y-1 text-xs text-ink-secondary">
                              {activeForgedData.companyPovAudit.passRisks.map((item, idx) => (
                                <li key={idx} className="leading-relaxed">
                                  • {item}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="text-xs text-ink-muted">No major screening blockers flagged.</p>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Forged 100/100 Resume 6-Dimension Breakdown */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold text-ink uppercase tracking-wider">
                        Forged Resume Strength Breakdown ({liveStrength}/100)
                      </h3>
                      <span className="text-[11px] font-medium text-emerald-700 dark:text-teal-300">
                        All dimensions maximized for ATS &amp; hiring managers
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3.5">
                      {(
                        [
                          { label: 'Impact Metrics', val: activeForgedData.strengthBreakdown.impactMetrics },
                          { label: 'Action Verbs', val: activeForgedData.strengthBreakdown.actionVerbs },
                          { label: 'Role Alignment', val: activeForgedData.strengthBreakdown.roleAlignment },
                          { label: 'Keyword Coverage', val: activeForgedData.strengthBreakdown.keywordCoverage },
                          { label: 'Clarity & Brevity', val: activeForgedData.strengthBreakdown.clarityBrevity },
                          { label: 'Formatting Hygiene', val: activeForgedData.strengthBreakdown.formattingHygiene },
                        ] as const
                      ).map((dim) => (
                        <div
                          key={dim.label}
                          className="p-3 rounded-lg bg-canvas border border-line space-y-2"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-ink-muted">{dim.label}</span>
                            <span className="font-mono font-semibold text-ink tabular-nums">
                              {dim.val}%
                            </span>
                          </div>
                          <div className="h-1.5 w-full bg-subtle rounded-full overflow-hidden">
                            <motion.div
                              key={`${activeKey}-${dim.label}-${dim.val}`}
                              initial={prefersReducedMotion ? false : { scaleX: 0 }}
                              animate={{ scaleX: Math.max(0.05, Math.min(1, dim.val / 100)) }}
                              transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                              className={`h-full origin-left rounded-full ${strengthProfile.barClass}`}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Editable Impact Highlights (Non-Penalizing Customization Prompts) */}
                  <div className="border border-line rounded-xl p-4 space-y-3 bg-canvas">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-700 dark:text-teal-300" />
                        <h3 className="text-xs font-semibold text-ink uppercase tracking-wider">
                          Editable Impact Highlights &amp; Quick Polish
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => setStudioTab('editor')}
                        className="self-start sm:self-auto text-xs font-semibold text-accent-text hover:opacity-80 cursor-pointer"
                      >
                        Customize in Section Editor →
                      </button>
                    </div>

                    {unresolvedPlaceholders.length > 0 ? (
                      <div className="space-y-2">
                        <p className="text-xs text-ink-secondary">
                          {unresolvedPlaceholders.length} editable impact highlight
                          {unresolvedPlaceholders.length === 1 ? '' : 's'} drafted to keep your bullets at 100% impact — click any highlighted chip below to quick-fill a contextual metric or custom figure:
                        </p>
                        <ul className="divide-y divide-line border border-line rounded-lg bg-surface">
                          {unresolvedPlaceholders.slice(0, 8).map((item, idx) => (
                            <li
                              key={`${item.location}-${idx}`}
                              className="px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2"
                            >
                              <span className="font-medium text-ink">{item.location}</span>
                              <MetricQuickFillPopover
                                placeholder={item.placeholder}
                                contextText={item.contextText}
                                onApply={(val) =>
                                  handleQuickFillMetric(
                                    {
                                      section: item.section,
                                      itemId: item.itemId,
                                      bulletIdx: item.bulletIdx,
                                      placeholder: item.placeholder,
                                    },
                                    val
                                  )
                                }
                              />
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : (
                      <p className="text-xs text-emerald-700 dark:text-teal-300">
                        All Summary, Experience, and Project impact metrics are finalized and export-ready.
                      </p>
                    )}

                    {activeForgedData.groundingFlags.length > 0 && (
                      <div className="pt-1 space-y-1">
                        <p className="text-[11px] font-semibold text-ink-muted">
                          Quick polish tips to personalize further:
                        </p>
                        <ul className="list-disc pl-4 text-xs text-ink-secondary space-y-0.5">
                          {activeForgedData.groundingFlags.slice(0, 4).map((flag, i) => (
                            <li key={i}>{flag}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {activeForgedData.missingHighSignalSections.length > 0 && (
                      <p className="text-xs text-ink-muted pt-1 border-t border-line">
                        <span className="font-semibold text-ink-secondary">Optional high-signal additions: </span>
                        {activeForgedData.missingHighSignalSections.join(' · ')}
                      </p>
                    )}
                  </div>

                  {/* Target Job Description ATS Matcher & One-Click Grounded Tailoring */}
                  <div className="border border-line rounded-xl p-4 space-y-3.5 bg-canvas">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <Target className="w-4 h-4 text-accent-text shrink-0" />
                        <h3 className="text-xs font-semibold text-ink uppercase tracking-wider">
                          Job Description ATS Matcher
                        </h3>
                      </div>

                      {effectiveJdSource.length >= 30 && (
                        <button
                          type="button"
                          disabled={tailoringJd || forging}
                          onClick={() => void handleTailorToJd()}
                          className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-accent-ink bg-accent hover:bg-accent-hover disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {tailoringJd ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="w-3.5 h-3.5" />
                          )}
                          <span>{tailoringJd ? 'Tailoring to JD...' : 'Tailor Resume to JD'}</span>
                        </button>
                      )}
                    </div>

                    {effectiveJdSource.length < 30 ? (
                      <p className="text-xs text-ink-muted leading-relaxed">
                        Paste a target job description in the left form to see your instant ATS Keyword Match %, spot missing high-priority skills, and run one-click grounded tailoring without fabricating experience.
                      </p>
                    ) : (
                      <div className="space-y-3.5">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-line">
                          <div className="space-y-1">
                            <p className="text-[11px] font-medium text-ink-muted">
                              {isSavedJdCurrent
                                ? 'AI-Tailored ATS Keyword Match'
                                : 'Instant ATS Keyword Preview (click Tailor Resume to JD to rewrite)'}
                            </p>
                            <div className="flex items-baseline gap-2">
                              <span className="font-mono text-2xl font-bold text-ink tabular-nums">
                                {displayedJdScore}%
                              </span>
                              <span
                                className={`text-xs font-semibold ${getScoreProfile(displayedJdScore).accentTextClass}`}
                              >
                                {displayedJdScore >= 80
                                  ? 'Strong ATS Alignment'
                                  : displayedJdScore >= 60
                                  ? 'Moderate Overlap'
                                  : 'High Tailoring Opportunity'}
                              </span>
                            </div>
                          </div>

                          <div className="w-full sm:w-44 space-y-1">
                            <div className="h-2 w-full bg-subtle rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-300 ${getScoreProfile(displayedJdScore).barClass}`}
                                style={{ width: `${Math.max(4, Math.min(100, displayedJdScore))}%` }}
                              />
                            </div>
                            <p className="text-[11px] font-mono text-ink-muted sm:text-right tabular-nums">
                              {displayedJdMatched.length} matched · {displayedJdMissing.length} missing
                            </p>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div className="space-y-1.5">
                            <p className="text-xs font-semibold text-emerald-700 dark:text-teal-300">
                              Matched JD Keywords ({displayedJdMatched.length})
                            </p>
                            <p className="text-xs text-ink-secondary leading-relaxed">
                              {displayedJdMatched.length > 0
                                ? displayedJdMatched.join(' · ')
                                : 'No direct JD keyword overlap detected yet.'}
                            </p>
                          </div>

                          <div className="space-y-2">
                            <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                              Missing High-Priority Keywords ({displayedJdMissing.length})
                            </p>
                            {displayedJdMissing.length > 0 ? (
                              <div className="flex flex-wrap gap-1.5">
                                {displayedJdMissing.map((kw) => {
                                  const added = activeForgedData.coreCompetencies.some(
                                    (c) => c.toLowerCase() === kw.toLowerCase()
                                  );
                                  return (
                                    <button
                                      key={kw}
                                      type="button"
                                      disabled={added}
                                      onClick={() => handleAddMissingKeyword(kw)}
                                      title="Only add skills you genuinely possess"
                                      className={`px-2 py-1 text-xs rounded-md border transition-colors ${
                                        added
                                          ? 'bg-subtle text-ink-muted border-line cursor-default'
                                          : 'bg-surface text-ink-secondary border-line-strong hover:bg-accent-soft hover:text-accent-text cursor-pointer'
                                      }`}
                                    >
                                      {added ? `✓ ${kw}` : `+ ${kw}`}
                                    </button>
                                  );
                                })}
                              </div>
                            ) : (
                              <p className="text-xs text-ink-secondary">
                                All detected high-priority JD keywords are represented.
                              </p>
                            )}
                          </div>
                        </div>

                        {isSavedJdCurrent && savedJdMatch && savedJdMatch.tailoringNotes.length > 0 && (
                          <div className="pt-2.5 border-t border-line space-y-1">
                            <p className="text-[11px] font-semibold text-ink-muted">
                              Grounded Tailoring Summary (no experience or metrics invented):
                            </p>
                            <ul className="list-disc pl-4 text-xs text-ink-secondary space-y-0.5">
                              {savedJdMatch.tailoringNotes.map((note, idx) => (
                                <li key={idx}>{note}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Headline & Assessment */}
                  <div className="space-y-3">
                    {activeReview.positioningHeadline && (
                      <div>
                        <p className="text-xs font-semibold text-ink-muted mb-1">
                          Target Positioning Headline
                        </p>
                        <p className="text-sm font-semibold text-ink">
                          {activeReview.positioningHeadline}
                        </p>
                      </div>
                    )}
                    <div>
                      <p className="text-xs font-semibold text-ink-muted mb-1">
                        Recruiter Assessment
                      </p>
                      <p className="text-sm text-ink-secondary leading-relaxed">
                        {activeReview.summaryFeedback}
                      </p>
                    </div>
                  </div>

                  {/* Keywords Present & One-Click Add Missing */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-3 border-t border-line">
                    <div>
                      <h4 className="text-xs font-semibold text-emerald-700 dark:text-teal-300 mb-2">
                        Keywords Present ({activeReview.matchedKeywords.length})
                      </h4>
                      <p className="text-sm text-ink-secondary leading-relaxed">
                        {activeReview.matchedKeywords.length > 0
                          ? activeReview.matchedKeywords.join(' · ')
                          : 'No direct target keywords detected yet.'}
                      </p>
                    </div>
                    <div className="space-y-2">
                      <h4 className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                        Missing Role Signals ({activeReview.missingKeywords.length})
                      </h4>
                      {activeReview.missingKeywords.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {activeReview.missingKeywords.map((kw) => {
                            const added = activeForgedData.coreCompetencies.some(
                              (c) => c.toLowerCase() === kw.toLowerCase()
                            );
                            return (
                              <button
                                key={kw}
                                type="button"
                                disabled={added}
                                onClick={() => handleAddMissingKeyword(kw)}
                                className={`px-2 py-1 text-xs rounded-md border transition-colors ${
                                  added
                                    ? 'bg-subtle text-ink-muted border-line cursor-default'
                                    : 'bg-canvas text-ink-secondary border-line-strong hover:bg-accent-soft hover:text-accent-text cursor-pointer'
                                }`}
                              >
                                {added ? `✓ ${kw}` : `+ ${kw}`}
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="text-sm text-ink-secondary">Strong keyword coverage.</p>
                      )}
                    </div>
                  </div>

                  {/* XYZ / CAR Bullet Rewrites */}
                  {activeReview.bulletRewrites.length > 0 && (
                    <div className="pt-4 border-t border-line space-y-3">
                      <h3 className="font-display text-base font-semibold text-ink">
                        XYZ / CAR Bullet Rewrites
                      </h3>
                      <div className="divide-y divide-line border border-line rounded-lg">
                        {activeReview.bulletRewrites.map((item, idx) => (
                          <div key={idx} className="p-4 space-y-2.5">
                            <p className="text-xs text-ink-muted">{item.original}</p>
                            <div className="flex items-start justify-between gap-3">
                              <p className="text-sm font-medium text-ink leading-relaxed">
                                {item.improved}
                              </p>
                              <button
                                type="button"
                                onClick={() => handleCopy(item.improved, idx)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-ink-secondary bg-subtle hover:bg-subtle-hover border border-line rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                {copiedIdx === idx ? (
                                  <>
                                    <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-teal-300" />
                                    <span>Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5" />
                                    <span>Copy</span>
                                  </>
                                )}
                              </button>
                            </div>
                            <p className="text-xs text-ink-muted">
                              <span className="font-semibold text-ink-secondary">Rationale: </span>
                              {item.reason}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => setStudioTab('editor')}
                      className="px-3.5 py-2 text-xs font-semibold text-ink bg-subtle hover:bg-subtle-hover border border-line-strong rounded-lg cursor-pointer"
                    >
                      Edit Sections
                    </button>
                    <button
                      type="button"
                      onClick={() => setStudioTab('pdf')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-accent-ink bg-accent hover:bg-accent-hover rounded-lg cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Preview &amp; Export PDF</span>
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 2: Live Section Editor */}
              {studioTab === 'editor' && (
                <ResumeSectionEditor
                  data={activeForgedData}
                  matchedKeywords={activeReview.matchedKeywords}
                  missingKeywords={activeReview.missingKeywords}
                  isSignedIn={isSignedIn}
                  onSignIn={onSignIn}
                  onChange={handleForgedDataChange}
                  onSaveChanges={() => handleSaveForgedEdits()}
                  saving={savingEdits}
                  hasUnsavedEdits={hasUnsavedEdits}
                  onQuickFillPlaceholder={handleQuickFillMetric}
                />
              )}

              {/* TAB 3: Print-Accurate Templates & PDF Export */}
              {studioTab === 'pdf' && (
                <div className="space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-line">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <p className="text-xs font-semibold text-ink">
                          ATS-Safe PDF Template &amp; Export
                        </p>
                        {onePageFitPlan && (
                          <span
                            title={
                              onePageFitPlan.adjustmentSummary
                                ? `1-Page Auto-Fit adjustments: ${onePageFitPlan.adjustmentSummary}. Full unedited content stays safely saved in Section Editor.`
                                : `Fits comfortably on 1 ${onePageFitPlan.pageFormat} page at ${onePageFitPlan.preset.bodySize}pt.`
                            }
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono font-semibold text-emerald-800 dark:text-teal-200 bg-emerald-50 dark:bg-teal-950/60 border border-emerald-200 dark:border-teal-800 rounded whitespace-nowrap tabular-nums"
                          >
                            1 Page · Auto-Fitted
                          </span>
                        )}
                        {onePageFitPlan?.adjustmentSummary && (
                          <span
                            title="Applied automatically for crisp 1-page PDF export; your complete text remains intact in Section Editor."
                            className="text-[11px] font-mono text-ink-muted tabular-nums"
                          >
                            {onePageFitPlan.adjustmentSummary}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-ink-muted">
                        {onePageFitPlan
                          ? `Strict 1-page ${onePageFitPlan.pageFormat} selectable-text PDF · ${onePageFitPlan.preset.label} density (${onePageFitPlan.preset.bodySize}pt body).`
                          : `Client-side selectable-text PDF export (${activeForgedData.regionFormat}).`}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleDownloadPdf}
                        disabled={exportingPdf}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-accent-ink bg-accent hover:bg-accent-hover disabled:opacity-60 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{exportingPdf ? 'Exporting...' : 'Download PDF'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handlePrintPdf}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-ink bg-subtle hover:bg-subtle-hover border border-line-strong rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Print / Save PDF</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleCopyFullResume}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-ink-secondary bg-canvas hover:bg-subtle border border-line rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {copiedFull ? (
                          <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-teal-300" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedFull ? 'Copied' : 'Copy Text'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleDownloadTxt}
                        className="px-3 py-2 text-xs font-medium text-ink-secondary bg-canvas hover:bg-subtle border border-line rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        .txt
                      </button>
                    </div>
                  </div>

                  {/* Template Selector */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {TEMPLATES.map((tpl) => {
                      const active = activeForgedData.templateId === tpl.id;
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => void handleTemplateSwitch(tpl.id)}
                          className={`text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                            active
                              ? 'bg-accent-soft border-accent-line'
                              : 'bg-canvas border-line hover:bg-subtle'
                          }`}
                        >
                          <p className="text-xs font-semibold text-ink">{tpl.label}</p>
                          <p className="text-[11px] text-ink-muted mt-0.5">{tpl.note}</p>
                        </button>
                      );
                    })}
                  </div>

                  {unresolvedPlaceholders.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
                      <span>
                        {unresolvedPlaceholders.length} drafted metric highlight
                        {unresolvedPlaceholders.length === 1 ? '' : 's'} remaining — click any highlighted amber pill directly on the resume below to quick-fill in 1 click.
                      </span>
                      <button
                        type="button"
                        onClick={() => setStudioTab('editor')}
                        className="font-semibold underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Open Section Editor
                      </button>
                    </div>
                  )}

                  {!isSignedIn ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2 rounded-lg bg-subtle border border-line text-xs">
                      <span className="text-ink-secondary">
                        Guest mode — edits and template selection are preserved in this browser. Sign in to persist to your account.
                      </span>
                      <button
                        type="button"
                        onClick={onSignIn}
                        className="font-semibold text-accent-text hover:opacity-80 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Sign in to Save
                      </button>
                    </div>
                  ) : hasUnsavedEdits ? (
                    <div className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-lg bg-subtle border border-line text-xs">
                      <span className="text-ink-secondary">
                        You have edited sections or template layout in this session.
                      </span>
                      <button
                        type="button"
                        disabled={savingEdits}
                        onClick={() => void handleSaveForgedEdits()}
                        className="font-semibold text-accent-text hover:opacity-80 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {savingEdits ? 'Saving...' : 'Save to Account'}
                      </button>
                    </div>
                  ) : null}

                  {onePageFitPlan && (onePageFitPlan.hitHardClipFloor || onePageFitPlan.exceededNinePtFloor) ? (
                    <div
                      role="status"
                      className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 px-3.5 py-3 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200"
                    >
                      <div className="space-y-1 min-w-0">
                        <p className="font-semibold flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {onePageFitPlan.hitHardClipFloor
                              ? `Resume hit the 9pt single-page floor and still exceeded 1 ${onePageFitPlan.pageFormat} page`
                              : `Resume hit the 9pt single-page floor — overflow sections were trimmed to fit 1 ${onePageFitPlan.pageFormat} page`}
                          </span>
                        </p>
                        <p className="leading-relaxed">
                          {onePageFitPlan.hitHardClipFloor
                            ? 'To avoid clipped lines at the bottom of your PDF, consider trimming manually: '
                            : 'For full control over which details stay on the page, consider trimming manually: '}
                          {onePageFitPlan.manualTrimSuggestions.join(' · ')}.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setStudioTab('editor')}
                        className="self-start font-semibold underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Trim in Section Editor
                      </button>
                    </div>
                  ) : onePageFitPlan?.wasCondensed ? (
                    <p className="text-xs text-ink-muted px-3.5 py-2 rounded-lg bg-canvas border border-line leading-relaxed">
                      Sharp 1-Page Fit active ({onePageFitPlan.adjustmentSummary}). Verified metrics, titles, and dates are prioritized for your 1-page {onePageFitPlan.pageFormat} PDF, and your full edits remain safely stored in Section Editor.
                    </p>
                  ) : null}

                  {/* Forced white paper / crisp ink 1-page preview sheet mirroring exact PDF export */}
                  <div className="overflow-visible">
                    <ResumeSheetPreview
                      data={activeForgedData}
                      fitPlan={onePageFitPlan ?? undefined}
                      onQuickFillPlaceholder={handleQuickFillMetric}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Grounded Document Summary, Structured Extraction & Q&A */}
          {inspectFile && (
            <div className="bg-surface border border-line rounded-xl p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-line pb-4">
                <div className="space-y-1 min-w-0">
                  <p className="text-xs font-semibold text-accent-text">
                    Document Q&amp;A &amp; Structured Extraction
                  </p>
                  {readyFiles.length > 1 ? (
                    <select
                      aria-label="Choose uploaded file to inspect"
                      value={inspectFile.id}
                      onChange={(e) => {
                        setSelectedInspectFileId(e.target.value);
                        setDocAnalysis(null);
                      }}
                      className="text-sm font-semibold text-ink bg-canvas border border-line-strong rounded-md px-2.5 py-1 max-w-full"
                    >
                      {readyFiles.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.fileName}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <h3 className="font-display text-lg font-bold text-ink truncate">
                      Inspect {inspectFile.fileName}
                    </h3>
                  )}
                </div>

                <button
                  type="button"
                  disabled={analyzingDoc}
                  onClick={() => void handleAnalyzeUploadedDoc('')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-ink-secondary bg-subtle hover:bg-subtle-hover border border-line-strong disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {analyzingDoc ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileSearch className="w-3.5 h-3.5 text-accent-text" />
                  )}
                  <span>{analyzingDoc ? 'Analyzing File...' : 'Summarize & Extract Data'}</span>
                </button>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={docQuestion}
                  onChange={(e) => setDocQuestion(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleAnalyzeUploadedDoc(docQuestion);
                    }
                  }}
                  placeholder="Ask a question grounded in this uploaded document..."
                  className="flex-1 px-3.5 py-2 text-xs text-ink bg-canvas border border-line-strong rounded-lg placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-accent"
                />
                <button
                  type="button"
                  disabled={analyzingDoc || !docQuestion.trim()}
                  onClick={() => void handleAnalyzeUploadedDoc(docQuestion)}
                  className="px-4 py-2 text-xs font-semibold text-accent-ink bg-accent hover:bg-accent-hover disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Ask File
                </button>
              </div>

              {docAnalysis && (
                <div className="space-y-4 pt-2">
                  {docAnalysis.answer && (
                    <div className="bg-accent-soft/60 border border-accent-line rounded-lg p-4 space-y-1">
                      <p className="text-xs font-semibold text-accent-text">Grounded Answer</p>
                      <p className="text-sm text-ink leading-relaxed">{docAnalysis.answer}</p>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-ink-secondary">Document Summary</p>
                    <p className="text-sm text-ink-secondary leading-relaxed">{docAnalysis.summary}</p>
                  </div>

                  {docAnalysis.keyPoints?.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold text-ink-secondary">Key Takeaways</p>
                      <ul className="space-y-1 text-xs text-ink-secondary list-disc pl-4">
                        {docAnalysis.keyPoints.map((pt, i) => (
                          <li key={i}>{pt}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {docAnalysis.structuredData?.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      {docAnalysis.structuredData.map((item, i) => (
                        <div key={i} className="p-3 rounded-lg bg-canvas border border-line">
                          <p className="text-[11px] font-medium text-ink-muted">{item.label}</p>
                          <p className="text-xs font-semibold text-ink mt-0.5">{item.value}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Review History */}
          {reviews.length > 0 && (
            <div className="bg-surface border border-line rounded-xl divide-y divide-line">
              <div className="px-6 py-4 flex items-center justify-between">
                <h3 className="font-display text-base font-semibold text-ink">
                  Saved Forged Resumes ({reviews.length})
                </h3>
              </div>
              {reviews.map((rev) => (
                <div
                  key={rev.id}
                  className="px-6 py-3.5 flex items-center justify-between gap-4 hover:bg-subtle/60 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => selectReview(rev)}
                    className="text-left flex-1 min-w-0 cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-ink truncate">
                        {rev.targetRole}
                      </p>
                      <span className="text-xs font-mono text-ink-muted tabular-nums shrink-0">
                        · {rev.forgedData?.eliteStrengthScore ?? rev.projectedScore ?? rev.readinessScore}/100
                      </span>
                    </div>
                    <p className="text-xs text-ink-muted truncate mt-0.5">
                      {rev.positioningHeadline || rev.summaryFeedback}
                    </p>
                  </button>
                  {rev.id && (
                    <button
                      type="button"
                      onClick={() => rev.id && onDeleteReview(rev.id)}
                      aria-label={`Delete forged resume for ${rev.targetRole}`}
                      className="p-1.5 text-ink-muted hover:text-red-700 dark:hover:text-red-400 rounded transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {printPortalEl &&
        activeForgedData &&
        createPortal(
          <ResumeSheetPreview
            data={activeForgedData}
            fitPlan={onePageFitPlan ?? undefined}
            isPrintSheet
          />,
          printPortalEl
        )}
    </div>
  );
}
