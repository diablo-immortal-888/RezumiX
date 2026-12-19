export const LIMITS = {
  DISPLAY_NAME_MAX: 100,
  ROLE_MAX: 120,
  EDUCATION_MAX: 200,
  YEARS_MAX: 60,
  SKILLS_MAX: 25,
  INTERESTS_MAX: 15,
  GOALS_MAX: 600,
  WEEKLY_HOURS_MIN: 1,
  WEEKLY_HOURS_MAX: 60,
  RESUME_MIN: 20,
  RESUME_MAX: 12000,
  JD_MAX: 8000,
  IMPROVED_RESUME_MAX: 16000,
  HEADLINE_MAX: 240,
  TOPIC_MAX: 240,
  NOTES_MAX: 1000,
  MODULES_MAX: 12,
  INTERVIEW_ANSWER_MAX: 3500,
} as const;

export type ThemeMode = 'light' | 'dark';
export type WorkspaceTab = 'overview' | 'profiler' | 'roadmap' | 'resume';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  currentRole: string;
  educationBackground: string;
  yearsExperience: number;
  existingSkills: string[];
  interests: string[];
  careerGoals: string;
  targetRole: string;
  weeklyHoursAvailable: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CareerPathRecommendation {
  targetRole: string;
  rationale: string;
  salaryBand: string;
  demandOutlook: string;
  estimatedWeeks: number;
  transferableSkills: string[];
  skillGaps: string[];
  sampleJobTitles: string[];
}

export interface DiscoveryResult {
  skillInventoryInsight: string;
  recommendedPaths: CareerPathRecommendation[];
}

export interface RoadmapCapstoneMeta {
  projectTitle: string;
  problemSolved: string;
  deliverables: string[];
  techStack: string[];
  showcaseFormat: string;
  targetRole: string;
}

export interface RoadmapModule {
  id: string;
  phase: string;
  title: string;
  description: string;
  estimatedHours: number;
  resourceTitle: string;
  resourceType: string;
  drillPrompt: string;
  completed: boolean;
  drillDraft?: string;
  drillFeedback?: ModuleFeedback;
  capstoneMeta?: RoadmapCapstoneMeta;
  addedToResume?: boolean;
}

export interface UploadedResumeSource {
  rawText: string;
  fileName: string;
  detectedFormat: string;
  extractedSkillCount: number;
  uploadedAt: string;
}

export interface ResumeAutoFillResult {
  fileName: string;
  detectedFormat: string;
  rawResumeText: string;
  charCount: number;
  extractedProfile: {
    currentRole: string;
    educationBackground: string;
    yearsExperience: number;
    existingSkills: string[];
    interests: string[];
    careerGoals: string;
    targetRole: string;
  };
}

export interface TransitionRoadmap {
  id?: string;
  ownerId: string;
  targetRole: string;
  rationale: string;
  salaryBand: string;
  demandOutlook: string;
  estimatedWeeks: number;
  transferableSkills: string[];
  skillGaps: string[];
  modules: RoadmapModule[];
  status: 'active' | 'archived' | 'completed';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BulletRewrite {
  original: string;
  improved: string;
  reason: string;
}

export interface ScoreBreakdown {
  keywordAlignment: number;
  impactFraming: number;
  roleRelevance: number;
}

export type ResumeSeniorityTier =
  | 'Entry / New Grad'
  | 'Mid-Level'
  | 'Senior'
  | 'Staff / Principal'
  | 'Executive / Director';

export type ResumeRegionFormat =
  | 'US / Global (Letter, 1-2 pages)'
  | 'India (A4, Concise Impact)'
  | 'Europe / UK (A4 CV Standard)';

export type ResumeTemplateId =
  | 'executive-clean'
  | 'modern-technical'
  | 'compact-two-column';

export interface EliteStrengthBreakdown {
  impactMetrics: number;
  actionVerbs: number;
  roleAlignment: number;
  keywordCoverage: number;
  clarityBrevity: number;
  formattingHygiene: number;
}

export interface ForgedExperienceItem {
  id: string;
  role: string;
  company: string;
  location: string;
  period: string;
  bullets: string[];
}

export interface ForgedProjectItem {
  id: string;
  title: string;
  subtitle: string;
  link: string;
  bullets: string[];
}

export interface ForgedEducationItem {
  id: string;
  degree: string;
  institution: string;
  year: string;
  details: string;
}

export interface JobDescriptionMatchData {
  jobDescriptionExcerpt: string;
  atsMatchScore: number;
  matchedKeywords: string[];
  missingHighPriorityKeywords: string[];
  tailoringNotes: string[];
  tailoredAt?: string;
}

export interface CompanyPovBreakdown {
  atsKeywordMatch: number;
  quantifiedImpact: number;
  roleAlignment: number;
  technicalDomainSignal: number;
  clarityFormatting: number;
}

export interface CompanyPovAudit {
  overallScore: number;
  verdict: 'Shortlist' | 'Borderline' | 'Pass';
  breakdown: CompanyPovBreakdown;
  recruiterSummary: string;
  shortlistDrivers: string[];
  passRisks: string[];
}

export interface SkillFieldCapstoneProject {
  id: string;
  title: string;
  problemSolved: string;
  deliverables: string[];
  techStack: string[];
  showcaseFormat: string;
  estimatedHours: number;
}

export interface SkillFieldOpportunity {
  id: string;
  fieldName: string;
  targetRole: string;
  industryNiche: string;
  leverageTier: 'Primary' | 'Adjacent' | 'Emerging';
  whyItMatters: string;
  complementarySkills: string[];
  capstoneProject: SkillFieldCapstoneProject;
}

export interface SkillFieldExplorerResult {
  query: string;
  overview: string;
  fields: SkillFieldOpportunity[];
}

export interface ForgedResumeData {
  header: {
    fullName: string;
    headline: string;
    email: string;
    phone: string;
    location: string;
    links: string[];
  };
  seniorityTier: ResumeSeniorityTier;
  domain: string;
  regionFormat: ResumeRegionFormat;
  templateId: ResumeTemplateId;
  summary: string;
  coreCompetencies: string[];
  experience: ForgedExperienceItem[];
  projects: ForgedProjectItem[];
  education: ForgedEducationItem[];
  certifications: string[];
  eliteStrengthScore: number;
  strengthBreakdown: EliteStrengthBreakdown;
  missingHighSignalSections: string[];
  groundingFlags: string[];
  sourceFileNames?: string[];
  jdMatch?: JobDescriptionMatchData;
  companyPovAudit?: CompanyPovAudit;
}

export interface MergedProfileResult {
  mergedText: string;
  conflictsResolved: string[];
  linksDetected: string[];
  certificationsDetected: string[];
  metricsCount: number;
}

export interface ResumeReview {
  id?: string;
  ownerId: string;
  targetRole: string;
  resumeExcerpt: string;
  readinessScore: number;
  projectedScore?: number;
  scoreBreakdown?: ScoreBreakdown;
  positioningHeadline: string;
  summaryFeedback: string;
  matchedKeywords: string[];
  missingKeywords: string[];
  bulletRewrites: BulletRewrite[];
  improvedResumeText: string;
  forgedData?: ForgedResumeData;
  createdAt?: unknown;
}

export interface ModuleFeedback {
  strengths: string[];
  refinements: string[];
  nextAction: string;
}

export interface MentorProfile {
  id: string;
  name: string;
  role: string;
  companyContext: string;
  domain: 'Engineering' | 'Product' | 'Data & AI' | 'Design & UX';
  yearsExperience: number;
  pivotStory: string;
  specialties: string[];
  availableSlots: string[];
  avatarUrl?: string;
  initials: string;
}

export interface MentorMatchResult {
  recommendedMentorId: string;
  matchReason: string;
  suggestedAgendaTopics: string[];
}

export interface MentorSession {
  id?: string;
  ownerId: string;
  mentorId: string;
  mentorName: string;
  mentorRole: string;
  scheduledDate: string;
  scheduledSlot: string;
  topic: string;
  notes: string;
  status: 'scheduled' | 'completed' | 'cancelled';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DecisionFitResult {
  interviewReadyProbability: number;
  interviewReadyConfidence: number;
  recommendedTrack: string;
  trackConfidence: number;
  trackProbabilities: Record<string, number>;
  rubricScore: number;
  rubricMax: number;
  rubricLabel: string;
  rubricConfidence: number;
}

export interface SemanticMentorMatch {
  id: string;
  similarity: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  modelUsed?: string;
}

export type InterviewRoundType =
  | 'Behavioral & Pivot Story'
  | 'Role & Case Execution'
  | 'Technical & Systems';

export type InterviewDifficulty = 'Transition / Entry' | 'Mid-Level' | 'Senior / Lead';

export interface InterviewQuestion {
  id: string;
  category: string;
  question: string;
  interviewerIntent: string;
  targetSignals: string[];
}

export interface InterviewDimensionScores {
  clarity: number;
  relevance: number;
  impact: number;
  pivotNarrative: number;
}

export interface InterviewFeedback {
  overallScore: number;
  dimensions: InterviewDimensionScores;
  liveSummary: string;
  strengths: string[];
  improvements: string[];
  sampleStrongAnswer: string;
  followUpQuestion: string;
}

export interface InterviewFollowUpResult {
  followUpFeedback: string;
  scoreAdjustment: number;
  passedFollowUp: boolean;
}

export interface InterviewEntry {
  questionId: string;
  category: string;
  question: string;
  userAnswer: string;
  durationSeconds: number;
  overallScore: number;
  dimensions: InterviewDimensionScores;
  liveSummary: string;
  strengths: string[];
  improvements: string[];
  sampleStrongAnswer: string;
  followUpQuestion: string;
  followUpAnswer?: string;
  followUpFeedback?: string;
}

export interface InterviewSession {
  id?: string;
  ownerId: string;
  targetRole: string;
  roundType: InterviewRoundType;
  difficulty: InterviewDifficulty;
  averageScore: number;
  questionsCompleted: number;
  entries: InterviewEntry[];
  summaryTakeaway: string;
  createdAt?: unknown;
}

export interface NegotiationObjectionResponse {
  objection: string;
  response: string;
}

export interface NegotiationPlaybookResult {
  strategySummary: string;
  counterEmailDraft: string;
  liveCallTalkTrack: string[];
  ifBaseIsCappedFallback: string;
  objectionResponses: NegotiationObjectionResponse[];
}

export interface DocumentStructuredItem {
  label: string;
  value: string;
}

export interface DocumentAnalysisResult {
  summary: string;
  keyPoints: string[];
  structuredData: DocumentStructuredItem[];
  answer?: string;
}

export interface GroundedSource {
  title: string;
  uri: string;
}

export interface GroundedSearchResult {
  answer: string;
  sources: GroundedSource[];
}

export interface QuotaStatus {
  used: number;
  limit: number;
  remaining: number;
  resetAt: string;
  scope: 'account' | 'guest';
  featureBreakdown?: Record<string, number>;
}
