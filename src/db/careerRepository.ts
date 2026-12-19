import { and, desc, eq, sql } from 'drizzle-orm';
import {
  LIMITS,
  type ForgedResumeData,
  type InterviewSession,
  type MentorSession,
  type QuotaStatus,
  type ResumeReview,
  type RoadmapModule,
  type TransitionRoadmap,
  type UserProfile,
} from '../types/career.ts';
import { db } from './index.ts';
import {
  aiUsageDaily,
  interviewSessions,
  mentorSessions,
  resumeReviews,
  roadmaps,
  users,
} from './schema.ts';

function clampString(val: string | undefined | null, max: number): string {
  return String(val ?? '').trim().slice(0, max);
}

function clampStringArray(
  arr: string[] | undefined | null,
  maxItems: number,
  maxLen = 80
): string[] {
  if (!Array.isArray(arr)) return [];
  return arr
    .map((item) => clampString(item, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

function makeRecordId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now()}_${rand}`;
}

function clampScore(v: unknown): number {
  return Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
}

function sanitizeForgedResumeData(raw: ForgedResumeData | undefined | null): ForgedResumeData | null {
  if (!raw || typeof raw !== 'object') return null;
  const header = raw.header && typeof raw.header === 'object' ? raw.header : ({} as ForgedResumeData['header']);
  const breakdown = raw.strengthBreakdown && typeof raw.strengthBreakdown === 'object'
    ? raw.strengthBreakdown
    : ({} as ForgedResumeData['strengthBreakdown']);

  return {
    header: {
      fullName: clampString(header.fullName, 120),
      headline: clampString(header.headline, 240),
      email: clampString(header.email, 160),
      phone: clampString(header.phone, 50),
      location: clampString(header.location, 120),
      links: clampStringArray(header.links, 8, 220),
    },
    seniorityTier: raw.seniorityTier || 'Mid-Level',
    domain: clampString(raw.domain, 100),
    regionFormat: raw.regionFormat || 'US / Global (Letter, 1-2 pages)',
    templateId:
      raw.templateId === 'modern-technical' || raw.templateId === 'compact-two-column'
        ? raw.templateId
        : 'executive-clean',
    summary: clampString(raw.summary, 2000),
    coreCompetencies: clampStringArray(raw.coreCompetencies, 36, 80),
    experience: Array.isArray(raw.experience)
      ? raw.experience.slice(0, 12).map((exp, idx) => ({
          id: clampString(exp.id || `exp_${idx + 1}`, 60),
          role: clampString(exp.role, 140),
          company: clampString(exp.company, 140),
          location: clampString(exp.location, 100),
          period: clampString(exp.period, 80),
          bullets: clampStringArray(exp.bullets, 10, 500),
        }))
      : [],
    projects: Array.isArray(raw.projects)
      ? raw.projects.slice(0, 8).map((proj, idx) => ({
          id: clampString(proj.id || `proj_${idx + 1}`, 60),
          title: clampString(proj.title, 140),
          subtitle: clampString(proj.subtitle, 140),
          link: clampString(proj.link, 240),
          bullets: clampStringArray(proj.bullets, 8, 500),
        }))
      : [],
    education: Array.isArray(raw.education)
      ? raw.education.slice(0, 6).map((edu, idx) => ({
          id: clampString(edu.id || `edu_${idx + 1}`, 60),
          degree: clampString(edu.degree, 180),
          institution: clampString(edu.institution, 180),
          year: clampString(edu.year, 50),
          details: clampString(edu.details, 300),
        }))
      : [],
    certifications: clampStringArray(raw.certifications, 15, 160),
    eliteStrengthScore: clampScore(raw.eliteStrengthScore),
    strengthBreakdown: {
      impactMetrics: clampScore(breakdown.impactMetrics),
      actionVerbs: clampScore(breakdown.actionVerbs),
      roleAlignment: clampScore(breakdown.roleAlignment),
      keywordCoverage: clampScore(breakdown.keywordCoverage),
      clarityBrevity: clampScore(breakdown.clarityBrevity),
      formattingHygiene: clampScore(breakdown.formattingHygiene),
    },
    missingHighSignalSections: clampStringArray(raw.missingHighSignalSections, 12, 180),
    groundingFlags: clampStringArray(raw.groundingFlags, 20, 260),
    sourceFileNames: clampStringArray(raw.sourceFileNames, 10, 180),
    jdMatch:
      raw.jdMatch && typeof raw.jdMatch === 'object'
        ? {
            jobDescriptionExcerpt: clampString(
              raw.jdMatch.jobDescriptionExcerpt,
              LIMITS.JD_MAX
            ),
            atsMatchScore: clampScore(raw.jdMatch.atsMatchScore),
            matchedKeywords: clampStringArray(raw.jdMatch.matchedKeywords, 30, 80),
            missingHighPriorityKeywords: clampStringArray(
              raw.jdMatch.missingHighPriorityKeywords,
              25,
              80
            ),
            tailoringNotes: clampStringArray(raw.jdMatch.tailoringNotes, 10, 260),
            tailoredAt: raw.jdMatch.tailoredAt
              ? clampString(raw.jdMatch.tailoredAt, 48)
              : undefined,
          }
        : undefined,
  };
}

export async function getOrCreateUserProfile(
  uid: string,
  email: string,
  displayName?: string
): Promise<UserProfile> {
  try {
    const cleanEmail = clampString(email, 160);
    const cleanName =
      clampString(displayName || 'Career Explorer', LIMITS.DISPLAY_NAME_MAX) || 'Career Explorer';

    const [row] = await db
      .insert(users)
      .values({
        uid,
        email: cleanEmail,
        displayName: cleanName,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: cleanEmail,
          updatedAt: new Date(),
        },
      })
      .returning();

    return {
      uid: row.uid,
      displayName: row.displayName,
      email: row.email,
      currentRole: row.currentRole,
      educationBackground: row.educationBackground,
      yearsExperience: row.yearsExperience,
      existingSkills: row.existingSkills ?? [],
      interests: row.interests ?? [],
      careerGoals: row.careerGoals,
      targetRole: row.targetRole,
      weeklyHoursAvailable: row.weeklyHoursAvailable,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function updateUserProfileRecord(
  uid: string,
  email: string,
  profile: Partial<UserProfile>
): Promise<UserProfile> {
  try {
    await getOrCreateUserProfile(uid, email, profile.displayName);

    const [updated] = await db
      .update(users)
      .set({
        displayName:
          clampString(profile.displayName || 'Career Explorer', LIMITS.DISPLAY_NAME_MAX) ||
          'Career Explorer',
        currentRole: clampString(profile.currentRole, LIMITS.ROLE_MAX),
        educationBackground: clampString(profile.educationBackground, LIMITS.EDUCATION_MAX),
        yearsExperience: Math.min(
          LIMITS.YEARS_MAX,
          Math.max(0, Number(profile.yearsExperience) || 0)
        ),
        existingSkills: clampStringArray(profile.existingSkills, LIMITS.SKILLS_MAX),
        interests: clampStringArray(profile.interests, LIMITS.INTERESTS_MAX),
        careerGoals: clampString(profile.careerGoals, LIMITS.GOALS_MAX),
        targetRole: clampString(profile.targetRole, LIMITS.ROLE_MAX),
        weeklyHoursAvailable: Math.min(
          LIMITS.WEEKLY_HOURS_MAX,
          Math.max(LIMITS.WEEKLY_HOURS_MIN, Number(profile.weeklyHoursAvailable) || 8)
        ),
        updatedAt: new Date(),
      })
      .where(eq(users.uid, uid))
      .returning();

    return {
      uid: updated.uid,
      displayName: updated.displayName,
      email: updated.email,
      currentRole: updated.currentRole,
      educationBackground: updated.educationBackground,
      yearsExperience: updated.yearsExperience,
      existingSkills: updated.existingSkills ?? [],
      interests: updated.interests ?? [],
      careerGoals: updated.careerGoals,
      targetRole: updated.targetRole,
      weeklyHoursAvailable: updated.weeklyHoursAvailable,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt,
    };
  } catch (error) {
    console.error('Database profile update failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

async function resolveUserId(uid: string, email: string): Promise<number> {
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.uid, uid));
  if (existing) return existing.id;
  await getOrCreateUserProfile(uid, email);
  const [created] = await db.select({ id: users.id }).from(users).where(eq(users.uid, uid));
  return created.id;
}

export async function listRoadmapsForUid(uid: string): Promise<TransitionRoadmap[]> {
  try {
    const rows = await db
      .select({
        id: roadmaps.id,
        ownerId: users.uid,
        targetRole: roadmaps.targetRole,
        rationale: roadmaps.rationale,
        salaryBand: roadmaps.salaryBand,
        demandOutlook: roadmaps.demandOutlook,
        estimatedWeeks: roadmaps.estimatedWeeks,
        transferableSkills: roadmaps.transferableSkills,
        skillGaps: roadmaps.skillGaps,
        modules: roadmaps.modules,
        status: roadmaps.status,
        createdAt: roadmaps.createdAt,
        updatedAt: roadmaps.updatedAt,
      })
      .from(roadmaps)
      .innerJoin(users, eq(roadmaps.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(roadmaps.createdAt))
      .limit(20);

    return rows;
  } catch (error) {
    console.error('Database roadmaps query failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

function sanitizeRoadmapModules(modules: RoadmapModule[]): RoadmapModule[] {
  return (Array.isArray(modules) ? modules : []).slice(0, LIMITS.MODULES_MAX).map((m, idx) => {
    const rawFeedback = m.drillFeedback;
    const cleanFeedback =
      rawFeedback && typeof rawFeedback === 'object'
        ? {
            strengths: clampStringArray(rawFeedback.strengths, 5, 300),
            refinements: clampStringArray(rawFeedback.refinements, 5, 300),
            nextAction: clampString(rawFeedback.nextAction, 300),
          }
        : undefined;

    const cleanDraft = typeof m.drillDraft === 'string' ? clampString(m.drillDraft, 2500) : undefined;

    return {
      id: clampString(m.id || `mod-${idx + 1}`, 40) || `mod-${idx + 1}`,
      phase: clampString(m.phase, 100),
      title: clampString(m.title, 160),
      description: clampString(m.description, 500),
      estimatedHours: Math.max(1, Math.min(100, Number(m.estimatedHours) || 4)),
      resourceTitle: clampString(m.resourceTitle, 160),
      resourceType: clampString(m.resourceType, 60),
      drillPrompt: clampString(m.drillPrompt, 500),
      completed: Boolean(m.completed),
      ...(cleanDraft ? { drillDraft: cleanDraft } : {}),
      ...(cleanFeedback ? { drillFeedback: cleanFeedback } : {}),
    };
  });
}

export async function createRoadmapForUid(
  uid: string,
  email: string,
  input: Omit<TransitionRoadmap, 'id' | 'ownerId' | 'status' | 'createdAt' | 'updatedAt'>
): Promise<TransitionRoadmap> {
  try {
    const userId = await resolveUserId(uid, email);
    const id = makeRecordId('rm');
    const cleanModules = sanitizeRoadmapModules(input.modules || []);

    const [inserted] = await db
      .insert(roadmaps)
      .values({
        id,
        userId,
        targetRole: clampString(input.targetRole, LIMITS.ROLE_MAX),
        rationale: clampString(input.rationale, 1000),
        salaryBand: clampString(input.salaryBand, 80),
        demandOutlook: clampString(input.demandOutlook, 120),
        estimatedWeeks: Math.max(1, Math.min(104, Number(input.estimatedWeeks) || 12)),
        transferableSkills: clampStringArray(input.transferableSkills, 20),
        skillGaps: clampStringArray(input.skillGaps, 20),
        modules: cleanModules,
        status: 'active',
      })
      .returning();

    return {
      id: inserted.id,
      ownerId: uid,
      targetRole: inserted.targetRole,
      rationale: inserted.rationale,
      salaryBand: inserted.salaryBand,
      demandOutlook: inserted.demandOutlook,
      estimatedWeeks: inserted.estimatedWeeks,
      transferableSkills: inserted.transferableSkills,
      skillGaps: inserted.skillGaps,
      modules: inserted.modules,
      status: inserted.status,
      createdAt: inserted.createdAt,
      updatedAt: inserted.updatedAt,
    };
  } catch (error) {
    console.error('Database create roadmap failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function updateRoadmapProgressForUid(
  uid: string,
  email: string,
  roadmapId: string,
  modules: RoadmapModule[],
  status: 'active' | 'archived' | 'completed'
): Promise<boolean> {
  try {
    const userId = await resolveUserId(uid, email);
    const cleanModules = sanitizeRoadmapModules(modules);
    const updated = await db
      .update(roadmaps)
      .set({
        modules: cleanModules,
        status,
        updatedAt: new Date(),
      })
      .where(and(eq(roadmaps.id, roadmapId), eq(roadmaps.userId, userId)))
      .returning({ id: roadmaps.id });
    return updated.length > 0;
  } catch (error) {
    console.error('Database roadmap update failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function deleteRoadmapForUid(
  uid: string,
  email: string,
  roadmapId: string
): Promise<boolean> {
  try {
    const userId = await resolveUserId(uid, email);
    const deleted = await db
      .delete(roadmaps)
      .where(and(eq(roadmaps.id, roadmapId), eq(roadmaps.userId, userId)))
      .returning({ id: roadmaps.id });
    return deleted.length > 0;
  } catch (error) {
    console.error('Database roadmap delete failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function listResumeReviewsForUid(uid: string): Promise<ResumeReview[]> {
  try {
    const rows = await db
      .select({
        id: resumeReviews.id,
        ownerId: users.uid,
        targetRole: resumeReviews.targetRole,
        resumeExcerpt: resumeReviews.resumeExcerpt,
        readinessScore: resumeReviews.readinessScore,
        projectedScore: resumeReviews.projectedScore,
        scoreBreakdown: resumeReviews.scoreBreakdown,
        positioningHeadline: resumeReviews.positioningHeadline,
        summaryFeedback: resumeReviews.summaryFeedback,
        matchedKeywords: resumeReviews.matchedKeywords,
        missingKeywords: resumeReviews.missingKeywords,
        bulletRewrites: resumeReviews.bulletRewrites,
        improvedResumeText: resumeReviews.improvedResumeText,
        forgedData: resumeReviews.forgedData,
        createdAt: resumeReviews.createdAt,
      })
      .from(resumeReviews)
      .innerJoin(users, eq(resumeReviews.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(resumeReviews.createdAt))
      .limit(20);

    return rows.map((r) => ({
      ...r,
      projectedScore: r.projectedScore ?? undefined,
      scoreBreakdown: r.scoreBreakdown ?? undefined,
      forgedData: r.forgedData ?? undefined,
    }));
  } catch (error) {
    console.error('Database resume reviews query failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createResumeReviewForUid(
  uid: string,
  email: string,
  review: Omit<ResumeReview, 'id' | 'ownerId' | 'createdAt'>
): Promise<ResumeReview> {
  try {
    const userId = await resolveUserId(uid, email);
    const id = makeRecordId('rev');
    const cleanForged = sanitizeForgedResumeData(review.forgedData);

    const [inserted] = await db
      .insert(resumeReviews)
      .values({
        id,
        userId,
        targetRole: clampString(review.targetRole, LIMITS.ROLE_MAX),
        resumeExcerpt: clampString(review.resumeExcerpt, LIMITS.RESUME_MAX),
        readinessScore: Math.max(0, Math.min(100, Math.round(Number(review.readinessScore) || 0))),
        projectedScore:
          typeof review.projectedScore === 'number'
            ? Math.max(0, Math.min(100, Math.round(review.projectedScore)))
            : null,
        scoreBreakdown: review.scoreBreakdown ?? null,
        positioningHeadline: clampString(review.positioningHeadline, LIMITS.HEADLINE_MAX),
        summaryFeedback: clampString(review.summaryFeedback, 1200),
        matchedKeywords: clampStringArray(review.matchedKeywords, 25),
        missingKeywords: clampStringArray(review.missingKeywords, 25),
        bulletRewrites: (review.bulletRewrites || []).slice(0, 8).map((b) => ({
          original: clampString(b.original, 400),
          improved: clampString(b.improved, 500),
          reason: clampString(b.reason, 300),
        })),
        improvedResumeText: clampString(review.improvedResumeText, LIMITS.IMPROVED_RESUME_MAX),
        forgedData: cleanForged,
      })
      .returning();

    return {
      id: inserted.id,
      ownerId: uid,
      targetRole: inserted.targetRole,
      resumeExcerpt: inserted.resumeExcerpt,
      readinessScore: inserted.readinessScore,
      projectedScore: inserted.projectedScore ?? undefined,
      scoreBreakdown: inserted.scoreBreakdown ?? undefined,
      positioningHeadline: inserted.positioningHeadline,
      summaryFeedback: inserted.summaryFeedback,
      matchedKeywords: inserted.matchedKeywords,
      missingKeywords: inserted.missingKeywords,
      bulletRewrites: inserted.bulletRewrites,
      improvedResumeText: inserted.improvedResumeText,
      forgedData: inserted.forgedData ?? undefined,
      createdAt: inserted.createdAt,
    };
  } catch (error) {
    console.error('Database create resume review failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function updateResumeReviewForUid(
  uid: string,
  email: string,
  reviewId: string,
  updates: {
    improvedResumeText?: string;
    projectedScore?: number;
    positioningHeadline?: string;
    forgedData?: ForgedResumeData;
  }
): Promise<boolean> {
  try {
    const userId = await resolveUserId(uid, email);
    const patch: Partial<typeof resumeReviews.$inferInsert> = {};
    if (updates.improvedResumeText !== undefined) {
      patch.improvedResumeText = clampString(updates.improvedResumeText, LIMITS.IMPROVED_RESUME_MAX);
    }
    if (typeof updates.projectedScore === 'number') {
      patch.projectedScore = clampScore(updates.projectedScore);
    }
    if (updates.positioningHeadline !== undefined) {
      patch.positioningHeadline = clampString(updates.positioningHeadline, LIMITS.HEADLINE_MAX);
    }
    if (updates.forgedData !== undefined) {
      patch.forgedData = sanitizeForgedResumeData(updates.forgedData);
    }
    if (Object.keys(patch).length === 0) return true;

    const updated = await db
      .update(resumeReviews)
      .set(patch)
      .where(and(eq(resumeReviews.id, reviewId), eq(resumeReviews.userId, userId)))
      .returning({ id: resumeReviews.id });
    return updated.length > 0;
  } catch (error) {
    console.error('Database resume review update failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function deleteResumeReviewForUid(
  uid: string,
  email: string,
  reviewId: string
): Promise<boolean> {
  try {
    const userId = await resolveUserId(uid, email);
    const deleted = await db
      .delete(resumeReviews)
      .where(and(eq(resumeReviews.id, reviewId), eq(resumeReviews.userId, userId)))
      .returning({ id: resumeReviews.id });
    return deleted.length > 0;
  } catch (error) {
    console.error('Database resume review delete failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function listMentorSessionsForUid(uid: string): Promise<MentorSession[]> {
  try {
    const rows = await db
      .select({
        id: mentorSessions.id,
        ownerId: users.uid,
        mentorId: mentorSessions.mentorId,
        mentorName: mentorSessions.mentorName,
        mentorRole: mentorSessions.mentorRole,
        scheduledDate: mentorSessions.scheduledDate,
        scheduledSlot: mentorSessions.scheduledSlot,
        topic: mentorSessions.topic,
        notes: mentorSessions.notes,
        status: mentorSessions.status,
        createdAt: mentorSessions.createdAt,
        updatedAt: mentorSessions.updatedAt,
      })
      .from(mentorSessions)
      .innerJoin(users, eq(mentorSessions.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(mentorSessions.createdAt))
      .limit(20);

    return rows;
  } catch (error) {
    console.error('Database mentor sessions query failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createMentorSessionForUid(
  uid: string,
  email: string,
  session: Omit<MentorSession, 'id' | 'ownerId' | 'status' | 'createdAt' | 'updatedAt'>
): Promise<MentorSession> {
  try {
    const userId = await resolveUserId(uid, email);
    const id = makeRecordId('ms');

    const [inserted] = await db
      .insert(mentorSessions)
      .values({
        id,
        userId,
        mentorId: clampString(session.mentorId, 64),
        mentorName: clampString(session.mentorName, 100),
        mentorRole: clampString(session.mentorRole, 120),
        scheduledDate: clampString(session.scheduledDate, 40),
        scheduledSlot: clampString(session.scheduledSlot, 40),
        topic: clampString(session.topic, LIMITS.TOPIC_MAX),
        notes: clampString(session.notes, LIMITS.NOTES_MAX),
        status: 'scheduled',
      })
      .returning();

    return {
      id: inserted.id,
      ownerId: uid,
      mentorId: inserted.mentorId,
      mentorName: inserted.mentorName,
      mentorRole: inserted.mentorRole,
      scheduledDate: inserted.scheduledDate,
      scheduledSlot: inserted.scheduledSlot,
      topic: inserted.topic,
      notes: inserted.notes,
      status: inserted.status,
      createdAt: inserted.createdAt,
      updatedAt: inserted.updatedAt,
    };
  } catch (error) {
    console.error('Database create mentor session failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function updateMentorSessionForUid(
  uid: string,
  email: string,
  sessionId: string,
  updates: { status?: 'completed' | 'cancelled'; topic?: string; notes?: string }
): Promise<boolean> {
  try {
    const userId = await resolveUserId(uid, email);
    const patch: Partial<typeof mentorSessions.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (updates.status === 'completed' || updates.status === 'cancelled') {
      patch.status = updates.status;
    }
    if (typeof updates.topic === 'string') {
      patch.topic = clampString(updates.topic, LIMITS.TOPIC_MAX);
    }
    if (typeof updates.notes === 'string') {
      patch.notes = clampString(updates.notes, LIMITS.NOTES_MAX);
    }

    const updated = await db
      .update(mentorSessions)
      .set(patch)
      .where(and(eq(mentorSessions.id, sessionId), eq(mentorSessions.userId, userId)))
      .returning({ id: mentorSessions.id });
    return updated.length > 0;
  } catch (error) {
    console.error('Database update mentor session failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function listInterviewSessionsForUid(uid: string): Promise<InterviewSession[]> {
  try {
    const rows = await db
      .select({
        id: interviewSessions.id,
        ownerId: users.uid,
        targetRole: interviewSessions.targetRole,
        roundType: interviewSessions.roundType,
        difficulty: interviewSessions.difficulty,
        averageScore: interviewSessions.averageScore,
        questionsCompleted: interviewSessions.questionsCompleted,
        entries: interviewSessions.entries,
        summaryTakeaway: interviewSessions.summaryTakeaway,
        createdAt: interviewSessions.createdAt,
      })
      .from(interviewSessions)
      .innerJoin(users, eq(interviewSessions.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(interviewSessions.createdAt))
      .limit(20);

    return rows.map((r) => ({
      ...r,
      roundType: r.roundType as InterviewSession['roundType'],
      difficulty: r.difficulty as InterviewSession['difficulty'],
    }));
  } catch (error) {
    console.error('Database interview sessions query failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createInterviewSessionForUid(
  uid: string,
  email: string,
  session: Omit<InterviewSession, 'id' | 'ownerId' | 'createdAt'>
): Promise<InterviewSession> {
  try {
    const userId = await resolveUserId(uid, email);
    const id = makeRecordId('int');

    const cleanEntries = (session.entries || []).slice(0, 10).map((e, idx) => ({
      questionId: clampString(e.questionId || `q-${idx + 1}`, 40),
      category: clampString(e.category, 80),
      question: clampString(e.question, 500),
      userAnswer: clampString(e.userAnswer, LIMITS.INTERVIEW_ANSWER_MAX),
      durationSeconds: Math.max(0, Math.min(3600, Math.round(Number(e.durationSeconds) || 0))),
      overallScore: Math.max(0, Math.min(100, Math.round(Number(e.overallScore) || 0))),
      dimensions: {
        clarity: Math.max(0, Math.min(100, Math.round(Number(e.dimensions?.clarity) || 0))),
        relevance: Math.max(0, Math.min(100, Math.round(Number(e.dimensions?.relevance) || 0))),
        impact: Math.max(0, Math.min(100, Math.round(Number(e.dimensions?.impact) || 0))),
        pivotNarrative: Math.max(
          0,
          Math.min(100, Math.round(Number(e.dimensions?.pivotNarrative) || 0))
        ),
      },
      liveSummary: clampString(e.liveSummary, 1500),
      strengths: clampStringArray(e.strengths, 5, 240),
      improvements: clampStringArray(e.improvements, 5, 240),
      sampleStrongAnswer: clampString(e.sampleStrongAnswer, 1800),
      followUpQuestion: clampString(e.followUpQuestion, 400),
      followUpAnswer: clampString(e.followUpAnswer, 1500),
      followUpFeedback: clampString(e.followUpFeedback, 1000),
    }));

    const [inserted] = await db
      .insert(interviewSessions)
      .values({
        id,
        userId,
        targetRole: clampString(session.targetRole, LIMITS.ROLE_MAX),
        roundType: clampString(session.roundType, 80),
        difficulty: clampString(session.difficulty, 40),
        averageScore: Math.max(0, Math.min(100, Math.round(Number(session.averageScore) || 0))),
        questionsCompleted: Math.max(1, Math.min(10, cleanEntries.length || 1)),
        entries: cleanEntries,
        summaryTakeaway: clampString(session.summaryTakeaway, 1200),
      })
      .returning();

    return {
      id: inserted.id,
      ownerId: uid,
      targetRole: inserted.targetRole,
      roundType: inserted.roundType as InterviewSession['roundType'],
      difficulty: inserted.difficulty as InterviewSession['difficulty'],
      averageScore: inserted.averageScore,
      questionsCompleted: inserted.questionsCompleted,
      entries: inserted.entries,
      summaryTakeaway: inserted.summaryTakeaway,
      createdAt: inserted.createdAt,
    };
  } catch (error) {
    console.error('Database create interview session failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function deleteInterviewSessionForUid(
  uid: string,
  email: string,
  sessionId: string
): Promise<boolean> {
  try {
    const userId = await resolveUserId(uid, email);
    const deleted = await db
      .delete(interviewSessions)
      .where(and(eq(interviewSessions.id, sessionId), eq(interviewSessions.userId, userId)))
      .returning({ id: interviewSessions.id });
    return deleted.length > 0;
  } catch (error) {
    console.error('Database delete interview session failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

function isTransientPoolError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message.toLowerCase() : '';
  return (
    msg.includes('connection terminated') ||
    msg.includes('econnreset') ||
    msg.includes('epipe') ||
    msg.includes('etimedout') ||
    msg.includes('client has encountered a connection error')
  );
}

async function withTransientRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (isTransientPoolError(error)) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      return await fn();
    }
    throw error;
  }
}

export async function checkDatabaseHealth(): Promise<boolean> {
  try {
    await withTransientRetry(() =>
      Promise.race([
        db.execute(sql`SELECT 1`),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('DB health timeout')), 3500)
        ),
      ])
    );
    return true;
  } catch (error) {
    console.error(
      'Database health check unavailable:',
      error instanceof Error ? error.message : 'unknown'
    );
    return false;
  }
}

function parseQuotaEnv(raw: string | undefined, fallback: number): number {
  if (!raw || !raw.trim()) return fallback;
  const parsed = Number(raw.trim());
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(10000, Math.floor(parsed));
}

export function getDailyQuotaConfig(): { signedIn: number; guest: number } {
  return {
    signedIn: parseQuotaEnv(process.env.DAILY_AI_QUOTA_SIGNED_IN, 40),
    guest: parseQuotaEnv(process.env.DAILY_AI_QUOTA_GUEST, 12),
  };
}

function getDailyQuotaLimit(isAuthenticated: boolean): number {
  const cfg = getDailyQuotaConfig();
  return isAuthenticated ? cfg.signedIn : cfg.guest;
}

function getUtcDayWindow(): { usageDate: string; resetAt: string } {
  const now = new Date();
  const usageDate = now.toISOString().slice(0, 10);
  const nextMidnight = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0)
  );
  return {
    usageDate,
    resetAt: nextMidnight.toISOString(),
  };
}

function buildQuotaIdentity(params: { uid?: string; clientIp?: string }): {
  quotaKey: string;
  scope: 'account' | 'guest';
  limit: number;
} {
  if (params.uid) {
    return {
      quotaKey: `uid:${clampString(params.uid, 128)}`,
      scope: 'account',
      limit: getDailyQuotaLimit(true),
    };
  }
  const ip = clampString(params.clientIp || 'unknown', 64) || 'unknown';
  return {
    quotaKey: `ip:${ip}`,
    scope: 'guest',
    limit: getDailyQuotaLimit(false),
  };
}

export async function getDailyQuotaStatus(params: {
  uid?: string;
  clientIp?: string;
}): Promise<QuotaStatus> {
  const { quotaKey, scope, limit } = buildQuotaIdentity(params);
  const { usageDate, resetAt } = getUtcDayWindow();

  try {
    const rows = await withTransientRetry(() =>
      db
        .select({
          totalUsed: aiUsageDaily.totalUsed,
          featureCounts: aiUsageDaily.featureCounts,
        })
        .from(aiUsageDaily)
        .where(and(eq(aiUsageDaily.quotaKey, quotaKey), eq(aiUsageDaily.usageDate, usageDate)))
        .limit(1)
    );

    const used = Math.max(0, rows[0]?.totalUsed ?? 0);
    return {
      used,
      limit,
      remaining: Math.max(0, limit - used),
      resetAt,
      scope,
      featureBreakdown: rows[0]?.featureCounts ?? {},
    };
  } catch (error) {
    console.error('Database quota lookup failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function consumeDailyQuota(params: {
  uid?: string;
  email?: string;
  displayName?: string;
  clientIp?: string;
  feature: string;
  cost?: number;
}): Promise<{ allowed: boolean; quota: QuotaStatus }> {
  const cost = Math.max(1, Math.min(10, Math.round(params.cost ?? 1)));
  const cleanFeature = clampString(params.feature, 48) || 'general';
  const { quotaKey, scope, limit } = buildQuotaIdentity(params);
  const { usageDate, resetAt } = getUtcDayWindow();

  try {
    let resolvedUserId: number | null = null;
    if (params.uid) {
      const [existingUser] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.uid, params.uid));
      if (existingUser) {
        resolvedUserId = existingUser.id;
      } else {
        await getOrCreateUserProfile(
          params.uid,
          params.email ?? '',
          params.displayName ?? 'Career Explorer'
        );
        const [createdUser] = await db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.uid, params.uid));
        resolvedUserId = createdUser?.id ?? null;
      }
    }

    return await withTransientRetry(() =>
      db.transaction(async (tx) => {
        await tx
          .insert(aiUsageDaily)
          .values({
            quotaKey,
            userId: resolvedUserId,
            usageDate,
            totalUsed: 0,
            featureCounts: {},
          })
          .onConflictDoNothing({
            target: [aiUsageDaily.quotaKey, aiUsageDaily.usageDate],
          });

        const [locked] = await tx
          .select({
            id: aiUsageDaily.id,
            totalUsed: aiUsageDaily.totalUsed,
            featureCounts: aiUsageDaily.featureCounts,
          })
          .from(aiUsageDaily)
          .where(and(eq(aiUsageDaily.quotaKey, quotaKey), eq(aiUsageDaily.usageDate, usageDate)))
          .for('update');

        const currentUsed = Math.max(0, locked?.totalUsed ?? 0);
        const currentCounts = { ...(locked?.featureCounts ?? {}) };

        if (currentUsed + cost > limit) {
          return {
            allowed: false,
            quota: {
              used: currentUsed,
              limit,
              remaining: Math.max(0, limit - currentUsed),
              resetAt,
              scope,
              featureBreakdown: currentCounts,
            },
          };
        }

        const nextUsed = currentUsed + cost;
        currentCounts[cleanFeature] = (currentCounts[cleanFeature] ?? 0) + cost;

        await tx
          .update(aiUsageDaily)
          .set({
            totalUsed: nextUsed,
            featureCounts: currentCounts,
            ...(resolvedUserId ? { userId: resolvedUserId } : {}),
            updatedAt: new Date(),
          })
          .where(eq(aiUsageDaily.id, locked.id));

        return {
          allowed: true,
          quota: {
            used: nextUsed,
            limit,
            remaining: Math.max(0, limit - nextUsed),
            resetAt,
            scope,
            featureBreakdown: currentCounts,
          },
        };
      })
    );
  } catch (error) {
    console.error('Database quota consumption failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function refundDailyQuota(params: {
  uid?: string;
  clientIp?: string;
  feature: string;
  cost?: number;
}): Promise<QuotaStatus | null> {
  const cost = Math.max(1, Math.min(10, Math.round(params.cost ?? 1)));
  const cleanFeature = clampString(params.feature, 48) || 'general';
  const { quotaKey, scope, limit } = buildQuotaIdentity(params);
  const { usageDate, resetAt } = getUtcDayWindow();

  try {
    return await db.transaction(async (tx) => {
      const [locked] = await tx
        .select({
          id: aiUsageDaily.id,
          totalUsed: aiUsageDaily.totalUsed,
          featureCounts: aiUsageDaily.featureCounts,
        })
        .from(aiUsageDaily)
        .where(and(eq(aiUsageDaily.quotaKey, quotaKey), eq(aiUsageDaily.usageDate, usageDate)))
        .for('update');

      if (!locked) return null;
      const nextUsed = Math.max(0, locked.totalUsed - cost);
      const nextCounts = { ...(locked.featureCounts ?? {}) };
      if (typeof nextCounts[cleanFeature] === 'number') {
        nextCounts[cleanFeature] = Math.max(0, nextCounts[cleanFeature] - cost);
      }
      await tx
        .update(aiUsageDaily)
        .set({
          totalUsed: nextUsed,
          featureCounts: nextCounts,
          updatedAt: new Date(),
        })
        .where(eq(aiUsageDaily.id, locked.id));

      return {
        used: nextUsed,
        limit,
        remaining: Math.max(0, limit - nextUsed),
        resetAt,
        scope,
        featureBreakdown: nextCounts,
      };
    });
  } catch (error) {
    console.error('Database quota refund warning:', error);
    return null;
  }
}

export async function deleteUserAccountData(uid: string): Promise<boolean> {
  try {
    const cleanUid = clampString(uid, 128);
    if (!cleanUid) return false;
    await db.transaction(async (tx) => {
      await tx.delete(aiUsageDaily).where(eq(aiUsageDaily.quotaKey, `uid:${cleanUid}`));
      await tx.delete(users).where(eq(users.uid, cleanUid));
    });
    return true;
  } catch (error) {
    console.error('Database account deletion failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

