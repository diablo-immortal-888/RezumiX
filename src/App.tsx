/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  getRedirectResult,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User,
} from 'firebase/auth';
import { ExternalLink, MessageSquarePlus, MessageSquareText, Moon, Share2, Sun } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { CoachDrawer } from './components/CoachDrawer';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FeedbackModal } from './components/FeedbackModal';
import { OverviewView } from './components/OverviewView';
import { ResumeLabView } from './components/ResumeLabView';
import { RoadmapView } from './components/RoadmapView';
import { SkillProfilerView } from './components/SkillProfilerView';
import { ToastContainer, ToastItem, ToastVariant } from './components/ToastContainer';
import { TopBar } from './components/TopBar';
import {
  auth,
  googleProvider,
  optionalAuthFetch,
  subscribeQuotaUpdates,
} from './lib/firebase';
import {
  createResumeReviewSql,
  createRoadmapSql,
  deleteAccountSql,
  deleteResumeReviewSql,
  deleteRoadmapSql,
  fetchQuotaStatus,
  fetchWorkspaceBundle,
  saveUserProfileSql,
  updateResumeReviewSql,
  updateRoadmapProgressSql,
} from './services/workspaceService';
import {
  CareerPathRecommendation,
  DiscoveryResult,
  ForgedResumeData,
  ModuleFeedback,
  QuotaStatus,
  ResumeReview,
  RoadmapModule,
  ThemeMode,
  TransitionRoadmap,
  UploadedResumeSource,
  UserProfile,
  WorkspaceTab,
} from './types/career';
import {
  buildForgedProjectFromRoadmapModule,
  buildStarterForgedResume,
  forgedResumeToPlainText,
} from './utils/resumeForge';

function getErrorCode(err: unknown): string {
  return typeof err === 'object' && err !== null && 'code' in err
    ? String((err as { code?: unknown }).code || '')
    : '';
}

function isPopupBlockedError(err: unknown): boolean {
  const code = getErrorCode(err);
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  return (
    code === 'auth/popup-blocked' ||
    code === 'auth/operation-not-supported-in-this-environment' ||
    msg.includes('popup') && msg.includes('block')
  );
}

function formatAuthErrorMessage(err: unknown): string {
  const code = getErrorCode(err);
  if (code === 'auth/popup-blocked') {
    return 'Google sign-in popup was blocked by your browser or embedded frame. Use Redirect Sign-In or open this page in a full browser tab—your unsaved drafts are preserved.';
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Sign-in window was closed before completing Google authentication. Your unsaved drafts are still safe.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This preview or deployment domain is not yet listed under Firebase Authorized Domains.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while contacting Google sign-in. Check your connection and try again.';
  }
  return err instanceof Error ? err.message : 'Unable to complete Google sign-in.';
}

const DEFAULT_LOCAL_PROFILE: UserProfile = {
  uid: 'local-guest',
  displayName: 'Guest Explorer',
  email: '',
  currentRole: '',
  educationBackground: '',
  yearsExperience: 2,
  existingSkills: [],
  interests: [],
  careerGoals: '',
  targetRole: '',
  weeklyHoursAvailable: 8,
};

function getInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem('cpc_theme');
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
  } catch {
    // Ignore storage access errors
  }
  return 'light';
}

const TAB_LABELS: Record<WorkspaceTab, string> = {
  overview: 'Overview',
  profiler: 'Skill Profiler',
  roadmap: 'Transition Roadmap',
  resume: 'Resume Upgrade Lab',
};

function clearLocalWorkspaceDrafts(): void {
  try {
    localStorage.removeItem('cpc_draft_profiler');
    localStorage.removeItem('cpc_draft_resume');
    localStorage.removeItem('cpc_draft_forged_resume');
  } catch {
    // Ignore storage access errors
  }
}

function formatResetLocalTime(isoString?: string): string {
  if (!isoString) return 'tomorrow (00:00 UTC)';
  try {
    return new Date(isoString).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '00:00 UTC';
  }
}

function WorkspaceApp() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [authPopupBlocked, setAuthPopupBlocked] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  const [quota, setQuota] = useState<QuotaStatus | null>(null);
  const [profile, setProfile] = useState<UserProfile>(DEFAULT_LOCAL_PROFILE);
  const [discovery, setDiscovery] = useState<DiscoveryResult | null>(null);
  const [roadmaps, setRoadmaps] = useState<TransitionRoadmap[]>([]);
  const [activeRoadmapId, setActiveRoadmapId] = useState<string | null>(null);
  const [resumeReviews, setResumeReviews] = useState<ResumeReview[]>([]);
  const [uploadedResumeSource, setUploadedResumeSource] = useState<UploadedResumeSource | null>(
    null
  );
  const [generatingRoadmapRole, setGeneratingRoadmapRole] = useState<string | null>(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [coachOpen, setCoachOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [coachInitialMode, setCoachInitialMode] = useState<'chat' | 'voice'>('chat');
  const [coachLiveContext, setCoachLiveContext] = useState<{
    targetRole?: string;
  } | null>(null);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback(
    (
      message: string,
      variant: ToastVariant = 'info',
      action?: { label: string; onClick: () => void }
    ) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [
        ...prev.slice(-3),
        {
          id,
          message,
          variant,
          actionLabel: action?.label,
          onAction: action?.onClick,
        },
      ]);
      window.setTimeout(
        () => {
          setToasts((prev) => prev.filter((t) => t.id !== id));
        },
        action ? 6500 : 4500
      );
    },
    []
  );

  const handleShareRezumix = useCallback(async () => {
    const shareUrl =
      typeof window !== 'undefined' ? window.location.origin : 'https://rezumix.app';
    try {
      await navigator.clipboard.writeText(shareUrl);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = shareUrl;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    addToast('Copied REZUMIX link to clipboard.', 'success');
  }, [addToast]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('cpc_theme', theme);
    } catch {
      // Ignore storage access errors
    }
  }, [theme]);

  useEffect(() => {
    const unsubscribeQuota = subscribeQuotaUpdates((nextQuota) => {
      setQuota(nextQuota);
    });

    getRedirectResult(auth)
      .then((res) => {
        if (res?.user) {
          setAuthNotice(null);
          setAuthPopupBlocked(false);
          addToast('Signed in with Google. Your workspace is synced.', 'success');
        }
      })
      .catch((err) => {
        const msg = formatAuthErrorMessage(err);
        setAuthNotice(msg);
      });

    return unsubscribeQuota;
  }, [addToast]);

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      if (!active) return;
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        fetchQuotaStatus()
          .then((q) => {
            if (active) setQuota(q);
          })
          .catch(() => undefined);
        return;
      }
      setAuthPopupBlocked(false);
      setLoadingWorkspace(true);
      try {
        const bundle = await fetchWorkspaceBundle(nextUser);
        if (!active) return;
        setProfile(bundle.profile);
        setRoadmaps(bundle.roadmaps);
        if (bundle.roadmaps[0]?.id) {
          setActiveRoadmapId(bundle.roadmaps[0].id);
        }
        setResumeReviews(bundle.resumeReviews);
        if (bundle.quota) {
          setQuota(bundle.quota);
        } else {
          fetchQuotaStatus()
            .then((q) => {
              if (active) setQuota(q);
            })
            .catch(() => undefined);
        }
      } catch (err) {
        if (!active) return;
        console.error('Error loading user workspace:', err);
        setAuthNotice(
          err instanceof Error
            ? `Workspace sync warning: ${err.message}`
            : 'Unable to load saved workspace records.'
        );
        fetchQuotaStatus()
          .then((q) => {
            if (active) setQuota(q);
          })
          .catch(() => undefined);
      } finally {
        if (active) setLoadingWorkspace(false);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const handleSignIn = async () => {
    setAuthNotice(null);
    setAuthPopupBlocked(false);
    try {
      await signInWithPopup(auth, googleProvider);
      addToast('Signed in with Google. Your workspace is synced.', 'success');
    } catch (err) {
      const blocked = isPopupBlockedError(err);
      setAuthPopupBlocked(blocked);
      const msg = formatAuthErrorMessage(err);
      setAuthNotice(msg);
      addToast(msg, 'error');
    }
  };

  const handleSignInRedirect = async () => {
    setAuthNotice(null);
    try {
      await signInWithRedirect(auth, googleProvider);
    } catch (err) {
      const msg = formatAuthErrorMessage(err);
      setAuthNotice(msg);
      addToast(msg, 'error');
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut(auth);
      clearLocalWorkspaceDrafts();
      setProfile(DEFAULT_LOCAL_PROFILE);
      setDiscovery(null);
      setRoadmaps([]);
      setActiveRoadmapId(null);
      setResumeReviews([]);
      setAuthNotice(null);
      setAuthPopupBlocked(false);
      addToast('Signed out.', 'info');
    } catch (err) {
      const msg = formatAuthErrorMessage(err);
      setAuthNotice(msg);
      addToast(msg, 'error');
    }
  };

  const handleDeleteAccount = async () => {
    const currentUser = auth.currentUser;
    if (!currentUser) return;

    setDeletingAccount(true);
    setAuthNotice(null);
    try {
      // Erase Cloud SQL records first while the Firebase ID token is valid
      await deleteAccountSql();

      try {
        await currentUser.delete();
      } catch (firebaseErr) {
        if (getErrorCode(firebaseErr) === 'auth/requires-recent-login') {
          try {
            await reauthenticateWithPopup(currentUser, googleProvider);
            await currentUser.delete();
          } catch {
            await signOut(auth);
          }
        } else {
          await signOut(auth);
        }
      }

      clearLocalWorkspaceDrafts();
      setProfile(DEFAULT_LOCAL_PROFILE);
      setDiscovery(null);
      setRoadmaps([]);
      setActiveRoadmapId(null);
      setResumeReviews([]);
      setActiveTab('overview');
      addToast('Your account and all saved workspace data have been permanently deleted.', 'info');
      fetchQuotaStatus()
        .then((q) => setQuota(q))
        .catch(() => undefined);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to delete account data.';
      setAuthNotice(msg);
      addToast(msg, 'error');
      throw err;
    } finally {
      setDeletingAccount(false);
    }
  };

  const handleUpdateProfile = async (next: UserProfile) => {
    setProfile(next);
    if (user) {
      const saved = await saveUserProfileSql(next);
      setProfile(saved);
      addToast('Profile saved to your account.', 'success');
    } else {
      addToast('Profile updated for this session.', 'info');
    }
  };

  const handleResumeAutoFilled = useCallback((source: UploadedResumeSource) => {
    setUploadedResumeSource(source);

    try {
      const existingRaw = localStorage.getItem('cpc_draft_resume');
      const existingDraft = existingRaw ? (JSON.parse(existingRaw) as Record<string, unknown>) : {};
      localStorage.setItem(
        'cpc_draft_resume',
        JSON.stringify({
          ...existingDraft,
          resumeText: source.rawText,
        })
      );
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const handleClearUploadedResume = useCallback(() => {
    setUploadedResumeSource(null);
  }, []);

  const buildAndPersistRoadmap = async (
    targetRole: string,
    recommendedContext?: CareerPathRecommendation
  ) => {
    setGeneratingRoadmapRole(targetRole);
    try {
      const res = await optionalAuthFetch('/api/coach/roadmap', {
        method: 'POST',
        body: JSON.stringify({
          targetRole,
          currentRole: profile.currentRole,
          educationBackground: profile.educationBackground,
          yearsExperience: profile.yearsExperience,
          existingSkills: profile.existingSkills,
          careerGoals: profile.careerGoals,
          weeklyHoursAvailable: profile.weeklyHoursAvailable,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to generate transition roadmap.');
      }

      const roadmapPayload = {
        targetRole: data.targetRole || targetRole,
        rationale: data.rationale || recommendedContext?.rationale || '',
        salaryBand: data.salaryBand || recommendedContext?.salaryBand || 'Market competitive',
        demandOutlook: data.demandOutlook || recommendedContext?.demandOutlook || 'Active hiring',
        estimatedWeeks: Number(data.estimatedWeeks) || recommendedContext?.estimatedWeeks || 12,
        transferableSkills: data.transferableSkills || recommendedContext?.transferableSkills || [],
        skillGaps: data.skillGaps || recommendedContext?.skillGaps || [],
        modules: data.modules || [],
      };

      const nextProfile = { ...profile, targetRole: roadmapPayload.targetRole };
      setProfile(nextProfile);

      if (user) {
        await saveUserProfileSql(nextProfile);
        const created = await createRoadmapSql(roadmapPayload);
        setRoadmaps((prev) => [created, ...prev]);
        if (created.id) setActiveRoadmapId(created.id);
        addToast(`Saved "${roadmapPayload.targetRole}" transition roadmap.`, 'success');
      } else {
        const localRm: TransitionRoadmap = {
          id: `local_rm_${Date.now()}`,
          ownerId: 'local-guest',
          status: 'active',
          ...roadmapPayload,
        };
        setRoadmaps((prev) => [localRm, ...prev]);
        setActiveRoadmapId(localRm.id || null);
        addToast(`Generated "${roadmapPayload.targetRole}" transition roadmap.`, 'success');
      }

      setActiveTab('roadmap');
    } finally {
      setGeneratingRoadmapRole(null);
    }
  };

  const handleToggleModule = async (roadmapId: string, moduleId: string) => {
    const target = roadmaps.find((r) => r.id === roadmapId);
    if (!target) return;

    const updatedModules = target.modules.map((m) =>
      m.id === moduleId ? { ...m, completed: !m.completed } : m
    );
    const allComplete = updatedModules.length > 0 && updatedModules.every((m) => m.completed);
    const nextStatus = allComplete ? 'completed' : 'active';

    setRoadmaps((prev) =>
      prev.map((r) =>
        r.id === roadmapId ? { ...r, modules: updatedModules, status: nextStatus } : r
      )
    );

    if (user && !roadmapId.startsWith('local_')) {
      try {
        await updateRoadmapProgressSql(roadmapId, updatedModules, nextStatus);
        addToast(allComplete ? 'Roadmap marked completed.' : 'Module progress saved.', 'success');
      } catch (err) {
        setRoadmaps((prev) => prev.map((r) => (r.id === roadmapId ? target : r)));
        addToast(err instanceof Error ? err.message : 'Unable to save module progress.', 'error');
      }
    }
  };

  const handleSaveModuleDrill = async (
    roadmapId: string,
    moduleId: string,
    drillDraft: string,
    drillFeedback?: ModuleFeedback
  ) => {
    const target = roadmaps.find((r) => r.id === roadmapId);
    if (!target) return;

    const updatedModules = target.modules.map((m) =>
      m.id === moduleId
        ? {
            ...m,
            drillDraft,
            drillFeedback: drillFeedback ?? m.drillFeedback,
          }
        : m
    );

    setRoadmaps((prev) =>
      prev.map((r) => (r.id === roadmapId ? { ...r, modules: updatedModules } : r))
    );

    if (user && !roadmapId.startsWith('local_')) {
      await updateRoadmapProgressSql(roadmapId, updatedModules, target.status);
    }
  };

  const handleAddModuleToRoadmap = async (roadmapId: string, newModule: RoadmapModule) => {
    const target = roadmaps.find((r) => r.id === roadmapId);
    if (!target) return;

    const updatedModules = [...target.modules, newModule];
    const nextStatus = 'active' as const;

    setRoadmaps((prev) =>
      prev.map((r) =>
        r.id === roadmapId ? { ...r, modules: updatedModules, status: nextStatus } : r
      )
    );

    if (user && !roadmapId.startsWith('local_')) {
      try {
        await updateRoadmapProgressSql(roadmapId, updatedModules, nextStatus);
      } catch (err) {
        setRoadmaps((prev) => prev.map((r) => (r.id === roadmapId ? target : r)));
        addToast(
          err instanceof Error ? err.message : 'Unable to save added stage to your roadmap.',
          'error'
        );
        throw err;
      }
    }
  };

  const handleCompleteAndAddCapstoneToResume = async (roadmapId: string, moduleId: string) => {
    const target = roadmaps.find((r) => r.id === roadmapId);
    if (!target) return;
    const targetMod = target.modules.find((m) => m.id === moduleId);
    if (!targetMod) return;

    // 1. Mark capstone completed + addedToResume in active roadmap
    const updatedModules = target.modules.map((m) =>
      m.id === moduleId ? { ...m, completed: true, addedToResume: true } : m
    );
    const allComplete = updatedModules.length > 0 && updatedModules.every((m) => m.completed);
    const nextStatus = allComplete ? ('completed' as const) : ('active' as const);

    setRoadmaps((prev) =>
      prev.map((r) =>
        r.id === roadmapId ? { ...r, modules: updatedModules, status: nextStatus } : r
      )
    );

    if (user && !roadmapId.startsWith('local_')) {
      try {
        await updateRoadmapProgressSql(roadmapId, updatedModules, nextStatus);
      } catch (err) {
        setRoadmaps((prev) => prev.map((r) => (r.id === roadmapId ? target : r)));
        addToast(err instanceof Error ? err.message : 'Unable to save roadmap completion.', 'error');
        throw err;
      }
    }

    // 2. Build 100/100-ready ForgedProjectItem and push into Resume Lab
    const forgedProject = buildForgedProjectFromRoadmapModule(targetMod, target.targetRole);
    const latestReview = resumeReviews[0] || null;

    if (latestReview) {
      const baseForged = buildStarterForgedResume(latestReview, profile);
      const alreadyExists = baseForged.projects.some(
        (p) =>
          p.id === forgedProject.id ||
          p.title.trim().toLowerCase() === forgedProject.title.trim().toLowerCase()
      );
      const nextProjects = alreadyExists
        ? baseForged.projects.map((p) =>
            p.id === forgedProject.id ||
            p.title.trim().toLowerCase() === forgedProject.title.trim().toLowerCase()
              ? forgedProject
              : p
          )
        : [forgedProject, ...baseForged.projects];

      const mergedCompetencies = Array.from(
        new Set([
          ...baseForged.coreCompetencies,
          ...(targetMod.capstoneMeta?.techStack || []),
        ])
      ).slice(0, 14);

      const updatedForged: ForgedResumeData = {
        ...baseForged,
        coreCompetencies: mergedCompetencies,
        projects: nextProjects,
      };
      const updatedPlain = forgedResumeToPlainText(updatedForged);

      setResumeReviews((prev) =>
        prev.map((r) =>
          r.id === latestReview.id
            ? {
                ...r,
                forgedData: updatedForged,
                improvedResumeText: updatedPlain,
                projectedScore: updatedForged.eliteStrengthScore,
              }
            : r
        )
      );

      if (user && latestReview.id && !latestReview.id.startsWith('local_')) {
        await updateResumeReviewSql(latestReview.id, {
          forgedData: updatedForged,
          improvedResumeText: updatedPlain,
          projectedScore: updatedForged.eliteStrengthScore,
        });
      }
    } else {
      const newForged: ForgedResumeData = {
        header: {
          fullName: profile.displayName || 'Candidate Name',
          headline: `${target.targetRole} · Portfolio-Backed Transition`,
          email: profile.email || '',
          phone: '',
          location: '',
          links: [],
        },
        seniorityTier: 'Mid-Level',
        domain: '',
        regionFormat: 'US / Global (Letter, 1-2 pages)',
        templateId: 'executive-clean',
        summary: `Transitioning ${profile.currentRole || 'professional'} focused on ${target.targetRole}, combining verified domain skills with production-ready portfolio deliverables.`,
        coreCompetencies: Array.from(
          new Set([
            ...profile.existingSkills,
            ...(targetMod.capstoneMeta?.techStack || []),
          ])
        ).slice(0, 12),
        experience: [],
        projects: [forgedProject],
        education: profile.educationBackground
          ? [
              {
                id: 'edu_capstone_1',
                degree: profile.educationBackground,
                institution: '',
                year: '',
                details: '',
              },
            ]
          : [],
        certifications: [],
        eliteStrengthScore: 100,
        strengthBreakdown: {
          impactMetrics: 100,
          actionVerbs: 100,
          roleAlignment: 100,
          keywordCoverage: 100,
          clarityBrevity: 100,
          formattingHygiene: 100,
        },
        missingHighSignalSections: [],
        groundingFlags: [],
      };
      const newPlain = forgedResumeToPlainText(newForged);
      const reviewPayload: Omit<ResumeReview, 'id' | 'ownerId' | 'createdAt'> = {
        targetRole: target.targetRole,
        resumeExcerpt: uploadedResumeSource?.rawText || newPlain,
        readinessScore: 72,
        projectedScore: 100,
        positioningHeadline: newForged.header.headline,
        summaryFeedback: `Started with your completed "${forgedProject.title}" portfolio project from your ${target.targetRole} roadmap. Forge your full resume in Resume Lab to integrate prior work history.`,
        matchedKeywords: newForged.coreCompetencies.slice(0, 8),
        missingKeywords: [],
        bulletRewrites: [],
        improvedResumeText: newPlain,
        forgedData: newForged,
      };

      if (user) {
        const created = await createResumeReviewSql(reviewPayload);
        setResumeReviews((prev) => [created, ...prev]);
      } else {
        const localRev: ResumeReview = {
          id: `local_rev_${Date.now()}`,
          ownerId: 'local-guest',
          ...reviewPayload,
        };
        setResumeReviews((prev) => [localRev, ...prev]);
        try {
          localStorage.setItem('cpc_draft_forged_resume', JSON.stringify(localRev));
        } catch {
          // Ignore storage quota errors
        }
      }
    }

    addToast(
      `Completed & added "${forgedProject.title}" to your Resume Lab projects.`,
      'success',
      {
        label: 'View in Resume Lab →',
        onClick: () => setActiveTab('resume'),
      }
    );
  };

  const handleDeleteRoadmap = async (roadmapId: string) => {
    const prevList = roadmaps;
    setRoadmaps((prev) => prev.filter((r) => r.id !== roadmapId));
    if (activeRoadmapId === roadmapId) {
      setActiveRoadmapId(null);
    }
    if (user && !roadmapId.startsWith('local_')) {
      try {
        await deleteRoadmapSql(roadmapId);
        addToast('Roadmap deleted.', 'info');
      } catch (err) {
        setRoadmaps(prevList);
        addToast(err instanceof Error ? err.message : 'Unable to delete roadmap.', 'error');
      }
    } else {
      addToast('Roadmap removed.', 'info');
    }
  };

  const handleSaveResumeReview = async (
    review: Omit<ResumeReview, 'id' | 'ownerId' | 'createdAt'>
  ): Promise<ResumeReview> => {
    if (user) {
      const saved = await createResumeReviewSql(review);
      setResumeReviews((prev) => [saved, ...prev]);
      addToast('Resume score and upgrade saved.', 'success');
      return saved;
    }
    const localReview: ResumeReview = {
      id: `local_rev_${Date.now()}`,
      ownerId: 'local-guest',
      ...review,
    };
    setResumeReviews((prev) => [localReview, ...prev]);
    addToast('Resume scored and upgraded.', 'success');
    return localReview;
  };

  const handleUpdateResumeReview = async (
    reviewId: string,
    updates: {
      improvedResumeText?: string;
      projectedScore?: number;
      positioningHeadline?: string;
      forgedData?: ForgedResumeData;
    }
  ) => {
    const prevList = resumeReviews;
    setResumeReviews((prev) =>
      prev.map((r) => (r.id === reviewId ? { ...r, ...updates } : r))
    );
    if (user && !reviewId.startsWith('local_')) {
      try {
        await updateResumeReviewSql(reviewId, updates);
        addToast('Resume updates saved to your account.', 'success');
      } catch (err) {
        setResumeReviews(prevList);
        addToast(err instanceof Error ? err.message : 'Unable to save resume updates.', 'error');
        throw err;
      }
    } else {
      addToast('Resume updates saved for this session.', 'info');
    }
  };

  const handleDeleteResumeReview = async (reviewId: string) => {
    const prevList = resumeReviews;
    setResumeReviews((prev) => prev.filter((r) => r.id !== reviewId));
    if (user && !reviewId.startsWith('local_')) {
      try {
        await deleteResumeReviewSql(reviewId);
        addToast('Resume evaluation deleted.', 'info');
      } catch (err) {
        setResumeReviews(prevList);
        addToast(err instanceof Error ? err.message : 'Unable to delete evaluation.', 'error');
      }
    } else {
      addToast('Resume evaluation removed.', 'info');
    }
  };

  const activeRoadmap =
    roadmaps.find((r) => r.id === activeRoadmapId) || roadmaps[0] || null;
  const fullTabHref = typeof window !== 'undefined' ? window.location.href : '#';

  return (
    <>
      <div className="min-h-screen flex flex-col bg-canvas text-ink transition-colors duration-200 print:hidden overflow-x-clip">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        user={user}
        authReady={authReady}
        quota={quota}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        onDeleteAccount={handleDeleteAccount}
        deletingAccount={deletingAccount}
        onShare={handleShareRezumix}
        onOpenFeedback={() => setFeedbackOpen(true)}
      />

      {/* Workspace Utility Toolbar (below header, preserving 3-zone Top Bar Contract) */}
      <div className="border-b border-line bg-surface/85">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-1.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 sm:gap-2 text-xs text-ink-muted min-w-0">
            {activeTab === 'overview' ? (
              <span className="font-semibold text-ink shrink-0">Overview</span>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setActiveTab('overview')}
                  className="hover:text-ink transition-colors cursor-pointer shrink-0"
                >
                  Overview
                </button>
                <span aria-hidden="true">/</span>
                <span className="font-semibold text-ink truncate">
                  {TAB_LABELS[activeTab]}
                </span>
              </>
            )}
            {(activeRoadmap?.targetRole || profile.targetRole) && (
              <>
                <span aria-hidden="true" className="hidden sm:inline">·</span>
                <span className="hidden sm:inline truncate max-w-[220px]">
                  Target: {activeRoadmap?.targetRole || profile.targetRole}
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {quota && (
              <span
                title={`Resets daily at ${formatResetLocalTime(quota.resetAt)}${
                  quota.scope === 'guest' ? ' (Sign in for higher daily allowance)' : ''
                }`}
                className={`px-2 py-1 text-[11px] font-mono tabular-nums border rounded-md whitespace-nowrap ${
                  quota.remaining === 0
                    ? 'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-800 font-semibold'
                    : quota.remaining <= 3
                    ? 'text-amber-700 dark:text-amber-400 bg-surface border-line-strong'
                    : 'text-ink-muted bg-canvas border-line'
                }`}
              >
                AI Credits: {quota.remaining}/{quota.limit}
              </span>
            )}

            <button
              type="button"
              onClick={() => {
                setCoachInitialMode('chat');
                setCoachLiveContext(null);
                setCoachOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-accent-ink bg-accent hover:bg-accent-hover rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <MessageSquareText className="w-3.5 h-3.5" />
              <span>AI Coach &amp; Voice</span>
            </button>

            {/* Compact Sun / Moon Theme Pill Toggle */}
            <button
              type="button"
              role="switch"
              aria-checked={theme === 'dark'}
              aria-label={theme === 'dark' ? 'Switch to Light theme' : 'Switch to Dark theme'}
              title={theme === 'dark' ? 'Dark theme active — click for Light' : 'Light theme active — click for Dark'}
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              className="relative inline-flex items-center justify-between w-[52px] h-7 p-1 rounded-full bg-subtle border border-line-strong hover:border-accent-line transition-colors shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2"
            >
              <span
                aria-hidden="true"
                className={`absolute top-0.5 left-0.5 w-[22px] h-[22px] rounded-full bg-accent shadow-sm transition-transform duration-200 ${
                  theme === 'dark' ? 'translate-x-[24px]' : 'translate-x-0'
                }`}
              />
              <Sun
                className={`relative z-10 w-3.5 h-3.5 ml-0.5 transition-colors ${
                  theme === 'light' ? 'text-accent-ink' : 'text-ink-muted'
                }`}
              />
              <Moon
                className={`relative z-10 w-3.5 h-3.5 mr-0.5 transition-colors ${
                  theme === 'dark' ? 'text-accent-ink' : 'text-ink-muted'
                }`}
              />
            </button>
          </div>
        </div>
      </div>

      {authNotice && (
        <div className="max-w-[1200px] w-full mx-auto px-4 sm:px-6 pt-4">
          <div className="bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-900 rounded-lg px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-2">
              <p className="leading-relaxed">{authNotice}</p>
              {authPopupBlocked && (
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={handleSignIn}
                    className="px-2.5 py-1 font-semibold bg-amber-200/80 dark:bg-amber-900/80 hover:opacity-90 rounded cursor-pointer"
                  >
                    Retry Popup
                  </button>
                  <button
                    type="button"
                    onClick={handleSignInRedirect}
                    className="px-2.5 py-1 font-semibold bg-surface border border-amber-300 dark:border-amber-700 text-ink rounded cursor-pointer"
                  >
                    Use Redirect Sign-In
                  </button>
                  <a
                    href={fullTabHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 font-semibold text-accent-text bg-surface border border-line-strong rounded hover:bg-subtle"
                  >
                    <span>Open in Full Tab</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setAuthNotice(null);
                setAuthPopupBlocked(false);
              }}
              className="self-start sm:self-center font-semibold underline shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {quota && quota.remaining <= 0 && (
        <div className="max-w-[1200px] w-full mx-auto px-4 sm:px-6 pt-4">
          <div className="bg-surface border border-amber-300 dark:border-amber-800 rounded-lg px-4 py-2.5 text-xs text-ink-secondary flex flex-wrap items-center justify-between gap-2">
            <span>
              Daily AI limit reached ({quota.used}/{quota.limit} credits used; resets at{' '}
              {formatResetLocalTime(quota.resetAt)}). Your saved roadmaps, PDF/HTML/Markdown exports, draft editing, and salary benchmark calculator remain 100% available.
            </span>
            {!user && (
              <button
                type="button"
                onClick={handleSignIn}
                className="font-semibold text-accent-text hover:opacity-80 whitespace-nowrap cursor-pointer"
              >
                Sign in for higher limit
              </button>
            )}
          </div>
        </div>
      )}

      {!user && authReady && activeTab !== 'overview' && (
        <div className="max-w-[1200px] w-full mx-auto px-4 sm:px-6 pt-5">
          <div className="bg-surface border border-line rounded-lg px-4 py-2.5 text-xs text-ink-secondary flex flex-wrap items-center justify-between gap-3">
            <span>
              Preview mode active — sign in with Google to persist your skill profile, roadmaps, and resume reviews across sessions.
            </span>
            <button
              type="button"
              onClick={handleSignIn}
              className="font-semibold text-accent-text hover:opacity-80 whitespace-nowrap cursor-pointer"
            >
              Sign in with Google
            </button>
          </div>
        </div>
      )}

      <main className="flex-1 max-w-[1200px] w-full mx-auto px-4 sm:px-6 py-5 sm:py-7">
        {loadingWorkspace ? (
          <div className="bg-surface border border-line rounded-xl p-10 space-y-4">
            <div className="h-5 bg-subtle rounded w-1/3" />
            <div className="h-4 bg-subtle rounded w-2/3" />
            <div className="h-40 bg-subtle rounded w-full" />
          </div>
        ) : (
          <>
            {activeTab === 'overview' && (
              <OverviewView
                profile={profile}
                roadmaps={roadmaps}
                resumeReviews={resumeReviews}
                onNavigate={setActiveTab}
              />
            )}

            {activeTab === 'profiler' && (
              <SkillProfilerView
                profile={profile}
                onUpdateProfile={handleUpdateProfile}
                discovery={discovery}
                onDiscoveryResult={setDiscovery}
                onSelectPathForRoadmap={(path) => buildAndPersistRoadmap(path.targetRole, path)}
                generatingRoadmapRole={generatingRoadmapRole}
                uploadedResumeSource={uploadedResumeSource}
                onResumeAutoFilled={handleResumeAutoFilled}
                onClearUploadedResume={handleClearUploadedResume}
                onOpenResumeLab={() => setActiveTab('resume')}
                onNotify={addToast}
              />
            )}

            {activeTab === 'roadmap' && (
              <RoadmapView
                profile={profile}
                roadmaps={roadmaps}
                activeRoadmapId={activeRoadmapId}
                onSelectRoadmap={setActiveRoadmapId}
                onGenerateCustomRoadmap={(role) => buildAndPersistRoadmap(role)}
                onAddModuleToRoadmap={handleAddModuleToRoadmap}
                onToggleModule={handleToggleModule}
                onCompleteAndAddCapstoneToResume={handleCompleteAndAddCapstoneToResume}
                onOpenResumeLab={() => setActiveTab('resume')}
                onSaveModuleDrill={handleSaveModuleDrill}
                onDeleteRoadmap={handleDeleteRoadmap}
                generating={Boolean(generatingRoadmapRole)}
                onNotify={addToast}
              />
            )}

            {activeTab === 'resume' && (
              <ResumeLabView
                profile={profile}
                reviews={resumeReviews}
                isSignedIn={Boolean(user)}
                onSignIn={handleSignIn}
                onSaveReview={handleSaveResumeReview}
                onUpdateReview={handleUpdateResumeReview}
                onDeleteReview={handleDeleteResumeReview}
                sharedResumeSource={uploadedResumeSource}
                onClearSharedResume={handleClearUploadedResume}
                onNotify={addToast}
              />
            )}
          </>
        )}
      </main>

      <footer className="border-t border-line bg-surface mt-12">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-5 space-y-3">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-ink-muted">
            <span>REZUMIX · Personalized Career Transition Studio</span>
            <div className="flex flex-wrap items-center justify-center gap-4 sm:gap-5">
              <button
                type="button"
                onClick={() => setActiveTab('profiler')}
                className="hover:text-ink cursor-pointer"
              >
                Skill Profiler
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('roadmap')}
                className="hover:text-ink cursor-pointer"
              >
                Roadmap
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('resume')}
                className="hover:text-ink cursor-pointer"
              >
                Resume Lab
              </button>
              <span aria-hidden="true" className="hidden sm:inline text-line-strong">|</span>
              <button
                type="button"
                onClick={() => void handleShareRezumix()}
                className="inline-flex items-center gap-1 hover:text-ink cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Share REZUMIX</span>
              </button>
              <button
                type="button"
                onClick={() => setFeedbackOpen(true)}
                className="inline-flex items-center gap-1 hover:text-ink cursor-pointer"
              >
                <MessageSquarePlus className="w-3.5 h-3.5" />
                <span>Send Feedback / Report Bug</span>
              </button>
            </div>
          </div>

          <p className="text-[11px] text-ink-muted leading-relaxed border-t border-line pt-3">
            Advisory note: AI-generated career paths, resume scores, and regional salary benchmarks are informational planning estimates based on generalized industry patterns and your inputs—always verify offers and claims independently. Saved records remain strictly isolated to your signed-in account and can be erased anytime from your Account menu.
          </p>
        </div>
      </footer>
      <CoachDrawer
        open={coachOpen}
        onClose={() => setCoachOpen(false)}
        profile={profile}
        activeTargetRole={activeRoadmap?.targetRole || profile.targetRole}
        initialMode={coachInitialMode}
        liveContext={coachLiveContext}
        onNotify={addToast}
      />
      <FeedbackModal
        open={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
        activeTab={activeTab}
        defaultEmail={user?.email || profile.email || ''}
        onNotify={addToast}
      />
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </div>
      <div id="roadmap-print-portal" className="hidden print:block" />
      <div id="resume-print-portal" className="hidden print:block" />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <WorkspaceApp />
    </ErrorBoundary>
  );
}
