import { relations } from 'drizzle-orm';
import {
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import type {
  BulletRewrite,
  ForgedResumeData,
  InterviewEntry,
  RoadmapModule,
  ScoreBreakdown,
} from '../types/career.ts';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default('Career Explorer'),
  currentRole: text('current_role').notNull().default(''),
  educationBackground: text('education_background').notNull().default(''),
  yearsExperience: integer('years_experience').notNull().default(0),
  existingSkills: jsonb('existing_skills').$type<string[]>().notNull().default([]),
  interests: jsonb('interests').$type<string[]>().notNull().default([]),
  careerGoals: text('career_goals').notNull().default(''),
  targetRole: text('target_role').notNull().default(''),
  weeklyHoursAvailable: integer('weekly_hours_available').notNull().default(8),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const roadmaps = pgTable('roadmaps', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  targetRole: text('target_role').notNull(),
  rationale: text('rationale').notNull(),
  salaryBand: text('salary_band').notNull(),
  demandOutlook: text('demand_outlook').notNull(),
  estimatedWeeks: integer('estimated_weeks').notNull(),
  transferableSkills: jsonb('transferable_skills').$type<string[]>().notNull().default([]),
  skillGaps: jsonb('skill_gaps').$type<string[]>().notNull().default([]),
  modules: jsonb('modules').$type<RoadmapModule[]>().notNull().default([]),
  status: text('status').$type<'active' | 'archived' | 'completed'>().notNull().default('active'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const resumeReviews = pgTable('resume_reviews', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  targetRole: text('target_role').notNull(),
  resumeExcerpt: text('resume_excerpt').notNull(),
  readinessScore: integer('readiness_score').notNull(),
  projectedScore: integer('projected_score'),
  scoreBreakdown: jsonb('score_breakdown').$type<ScoreBreakdown>(),
  positioningHeadline: text('positioning_headline').notNull().default(''),
  summaryFeedback: text('summary_feedback').notNull(),
  matchedKeywords: jsonb('matched_keywords').$type<string[]>().notNull().default([]),
  missingKeywords: jsonb('missing_keywords').$type<string[]>().notNull().default([]),
  bulletRewrites: jsonb('bullet_rewrites').$type<BulletRewrite[]>().notNull().default([]),
  improvedResumeText: text('improved_resume_text').notNull().default(''),
  forgedData: jsonb('forged_data').$type<ForgedResumeData>(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const mentorSessions = pgTable('mentor_sessions', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  mentorId: text('mentor_id').notNull(),
  mentorName: text('mentor_name').notNull(),
  mentorRole: text('mentor_role').notNull(),
  scheduledDate: text('scheduled_date').notNull(),
  scheduledSlot: text('scheduled_slot').notNull(),
  topic: text('topic').notNull(),
  notes: text('notes').notNull().default(''),
  status: text('status').$type<'scheduled' | 'completed' | 'cancelled'>().notNull().default('scheduled'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const interviewSessions = pgTable('interview_sessions', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  targetRole: text('target_role').notNull(),
  roundType: text('round_type').notNull(),
  difficulty: text('difficulty').notNull(),
  averageScore: integer('average_score').notNull(),
  questionsCompleted: integer('questions_completed').notNull(),
  entries: jsonb('entries').$type<InterviewEntry[]>().notNull().default([]),
  summaryTakeaway: text('summary_takeaway').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const aiUsageDaily = pgTable(
  'ai_usage_daily',
  {
    id: serial('id').primaryKey(),
    quotaKey: text('quota_key').notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    usageDate: text('usage_date').notNull(),
    totalUsed: integer('total_used').notNull().default(0),
    featureCounts: jsonb('feature_counts').$type<Record<string, number>>().notNull().default({}),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('ai_usage_quota_day_idx').on(table.quotaKey, table.usageDate)]
);

export const usersRelations = relations(users, ({ many }) => ({
  roadmaps: many(roadmaps),
  resumeReviews: many(resumeReviews),
  mentorSessions: many(mentorSessions),
  interviewSessions: many(interviewSessions),
  aiUsageDaily: many(aiUsageDaily),
}));

export const roadmapsRelations = relations(roadmaps, ({ one }) => ({
  owner: one(users, {
    fields: [roadmaps.userId],
    references: [users.id],
  }),
}));

export const resumeReviewsRelations = relations(resumeReviews, ({ one }) => ({
  owner: one(users, {
    fields: [resumeReviews.userId],
    references: [users.id],
  }),
}));

export const mentorSessionsRelations = relations(mentorSessions, ({ one }) => ({
  owner: one(users, {
    fields: [mentorSessions.userId],
    references: [users.id],
  }),
}));

export const interviewSessionsRelations = relations(interviewSessions, ({ one }) => ({
  owner: one(users, {
    fields: [interviewSessions.userId],
    references: [users.id],
  }),
}));

export const aiUsageDailyRelations = relations(aiUsageDaily, ({ one }) => ({
  owner: one(users, {
    fields: [aiUsageDaily.userId],
    references: [users.id],
  }),
}));

