import 'dotenv/config';
import { createServer } from 'http';
import express from 'express';
import type { Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Modality, ThinkingLevel, Type } from '@google/genai';
import type { LiveServerMessage } from '@google/genai';
import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';
import { parseResumeDocument } from './server/resumeParser';
import { optionalAuth, requireAuth, verifyOptionalIdToken, type AuthRequest } from './src/middleware/auth.ts';
import {
  checkDatabaseHealth,
  consumeDailyQuota,
  createMentorSessionForUid,
  createResumeReviewForUid,
  createRoadmapForUid,
  deleteResumeReviewForUid,
  deleteRoadmapForUid,
  deleteUserAccountData,
  getDailyQuotaConfig,
  getDailyQuotaStatus,
  getOrCreateUserProfile,
  listMentorSessionsForUid,
  listResumeReviewsForUid,
  listRoadmapsForUid,
  refundDailyQuota,
  updateMentorSessionForUid,
  updateResumeReviewForUid,
  updateRoadmapProgressForUid,
  updateUserProfileRecord,
} from './src/db/careerRepository.ts';
import type { QuotaStatus } from './src/types/career.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MODEL_NAME = 'gemini-helium';
const FAST_MODEL_NAME = 'gemini-3.5-flash-lite';

function requireApiKey(): string {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }
  return apiKey;
}

let cachedAi: GoogleGenAI | null = null;
let cachedBetaAi: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const key = requireApiKey();
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAi;
}

function getBetaAiClient(): GoogleGenAI {
  const key = requireApiKey();
  if (!cachedBetaAi) {
    cachedBetaAi = new GoogleGenAI({
      apiKey: key,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedBetaAi;
}

function logStartupEnvironmentCheck(): void {
  const missing: string[] = [];
  if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY === 'MY_GEMINI_API_KEY') {
    missing.push('GEMINI_API_KEY');
  }
  const sqlKeys = ['SQL_HOST', 'SQL_USER', 'SQL_PASSWORD', 'SQL_DB_NAME'] as const;
  const missingSql = sqlKeys.filter((k) => !process.env[k]);
  if (missingSql.length > 0) {
    missing.push(...missingSql);
  }
  const quotaCfg = getDailyQuotaConfig();
  if (missing.length > 0) {
    console.warn(`[Startup Env Check] Missing or placeholder configuration: ${missing.join(', ')}`);
  } else {
    console.log(
      `[Startup Env Check] All required AI and Cloud SQL environment variables are configured. Daily AI quotas: signed-in=${quotaCfg.signedIn}, guest=${quotaCfg.guest}.`
    );
  }
}

function parseUpstreamError(err: unknown): {
  status: number;
  message: string;
  userMessage: string;
  retryable: boolean;
} {
  const raw = err instanceof Error ? err.message : String(err || 'Unexpected server error');
  let cleanMessage = raw;
  let status = raw.includes('GEMINI_API_KEY') ? 503 : 500;

  try {
    const trimmed = raw.trim();
    if (trimmed.startsWith('{')) {
      const parsed = JSON.parse(trimmed) as {
        error?: { code?: number; message?: string; status?: string };
      };
      if (parsed?.error?.message) {
        cleanMessage = parsed.error.message;
      }
      if (typeof parsed?.error?.code === 'number') {
        status = parsed.error.code;
      }
    }
  } catch {
    // Keep raw message if not JSON
  }

  const lower = cleanMessage.toLowerCase();
  const isQuotaOrRate =
    status === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit') ||
    lower.includes('quota') ||
    lower.includes('too many requests');
  const isTransient =
    isQuotaOrRate ||
    status === 503 ||
    status === 504 ||
    lower.includes('high demand') ||
    lower.includes('unavailable') ||
    lower.includes('overloaded') ||
    lower.includes('fetch failed') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout') ||
    lower.includes('eai_again') ||
    lower.includes('socket hang up');

  if (isQuotaOrRate) {
    status = 429;
  } else if (isTransient && status === 500) {
    status = 503;
  }

  let userMessage = 'An unexpected server error occurred. Please try again.';
  if (raw.includes('GEMINI_API_KEY')) {
    userMessage = 'AI coaching service is not configured yet. Please configure GEMINI_API_KEY on the server.';
  } else if (isQuotaOrRate) {
    userMessage = 'AI rate limit or usage quota is temporarily reached. Please wait a few seconds and try again.';
  } else if (isTransient) {
    userMessage = 'The AI service is temporarily busy or unreachable. Please try again in a few seconds.';
  } else if (status >= 400 && status < 500) {
    userMessage = cleanMessage.slice(0, 260);
  }

  return { status, message: cleanMessage, userMessage, retryable: isTransient };
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  const baseDelays = [650, 1600];
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const info = parseUpstreamError(err);
      if (!info.retryable || attempt === maxRetries) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 350);
      await new Promise((resolve) => setTimeout(resolve, (baseDelays[attempt] ?? 1800) + jitter));
    }
  }
  throw lastError;
}

function firstHeaderValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0]?.split(',')[0]?.trim();
  if (typeof value === 'string') return value.split(',')[0]?.trim();
  return undefined;
}

function isAllowedOrigin(
  origin: string | undefined,
  hostHeader: string | undefined,
  forwardedHostHeader?: string | string[]
): boolean {
  if (!origin) return true; // Same-origin or non-browser client
  try {
    const parsedOrigin = new URL(origin);
    if (hostHeader && parsedOrigin.host === hostHeader) return true;
    const forwardedHost = firstHeaderValue(forwardedHostHeader);
    if (forwardedHost && parsedOrigin.host === forwardedHost) return true;

    const appUrl = process.env.APP_URL;
    if (appUrl && appUrl !== 'MY_APP_URL') {
      try {
        if (new URL(appUrl).origin === parsedOrigin.origin) return true;
      } catch {
        // Ignore malformed APP_URL
      }
    }

    if (
      process.env.NODE_ENV !== 'production' &&
      (parsedOrigin.hostname === 'localhost' || parsedOrigin.hostname === '127.0.0.1')
    ) {
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

function createRateLimiter(options: { windowMs: number; max: number; label: string }) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits.entries()) {
      if (entry.resetAt <= now) {
        hits.delete(key);
      }
    }
  }, 5 * 60 * 1000);
  timer.unref();

  return (req: express.Request, res: Response, next: express.NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const current = hits.get(ip);

    if (!current || current.resetAt <= now) {
      hits.set(ip, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    if (current.count >= options.max) {
      const retryAfterSec = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: `Too many ${options.label} requests. Please wait ${retryAfterSec}s and try again.`,
      });
      return;
    }

    current.count += 1;
    next();
  };
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || !b.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

function extractClientIp(req: express.Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim().slice(0, 64);
  }
  return (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
}

function setQuotaHeaders(res: Response, quota: QuotaStatus): void {
  res.setHeader('X-Quota-Limit', String(quota.limit));
  res.setHeader('X-Quota-Used', String(quota.used));
  res.setHeader('X-Quota-Remaining', String(quota.remaining));
  res.setHeader('X-Quota-Reset', quota.resetAt);
  res.setHeader('X-Quota-Scope', quota.scope);
}

async function enforceAiQuota(
  req: AuthRequest,
  res: Response,
  feature: string,
  cost = 1
): Promise<QuotaStatus | null> {
  const result = await consumeDailyQuota({
    uid: req.user?.uid,
    email: req.user?.email,
    displayName: typeof req.user?.name === 'string' ? req.user.name : undefined,
    clientIp: extractClientIp(req),
    feature,
    cost,
  });

  setQuotaHeaders(res, result.quota);

  if (!result.allowed) {
    const resetTime = new Date(result.quota.resetAt).toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'UTC',
      timeZoneName: 'short',
    });
    res.status(429).json({
      error: `Daily AI limit reached (${result.quota.used}/${result.quota.limit} credits used). Saved roadmaps, drafts, PDF/Markdown exports, and salary calculator math remain 100% usable. Credits reset at ${resetTime}.`,
      code: 'DAILY_QUOTA_EXCEEDED',
      quota: result.quota,
    });
    return null;
  }

  return result.quota;
}

async function refundAiQuota(
  req: AuthRequest,
  res: Response,
  feature: string,
  cost = 1
): Promise<void> {
  try {
    const refunded = await refundDailyQuota({
      uid: req.user?.uid,
      clientIp: extractClientIp(req),
      feature,
      cost,
    });
    if (refunded && !res.headersSent) {
      setQuotaHeaders(res, refunded);
    }
  } catch (err) {
    console.warn('Quota refund warning:', err instanceof Error ? err.message : String(err));
  }
}

function handleApiError(res: Response, err: unknown) {
  const { status, message, userMessage } = parseUpstreamError(err);
  console.error('Coach API Error:', message);
  res.status(status).json({ error: userMessage });
}

async function startServer() {
  logStartupEnvironmentCheck();

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'microphone=(self), camera=(), geolocation=()');

    const origin = req.headers.origin;
    if (req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store');
      const isHealthRoute = req.path === '/api/health';
      const allowed = isAllowedOrigin(
        origin,
        req.headers.host,
        req.headers['x-forwarded-host']
      );
      if (!isHealthRoute && !allowed) {
        res.status(403).json({ error: 'Forbidden cross-origin request.' });
        return;
      }
      if (origin && allowed) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        res.setHeader(
          'Access-Control-Expose-Headers',
          'X-Quota-Limit, X-Quota-Used, X-Quota-Remaining, X-Quota-Reset, X-Quota-Scope'
        );
      }
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  app.use(express.json({ limit: '20mb' }));
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: Response,
      next: express.NextFunction
    ) => {
      if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.too.large') {
        res.status(413).json({ error: 'Uploaded payload exceeds the 20 MB request limit.' });
        return;
      }
      if (err instanceof SyntaxError && 'body' in err) {
        res.status(400).json({ error: 'Invalid JSON request body.' });
        return;
      }
      next(err);
    }
  );

  const coachRateLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 45,
    label: 'AI coach',
  });
  const workspaceRateLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 120,
    label: 'workspace',
  });

  app.use('/api/coach', optionalAuth, coachRateLimiter);
  app.use('/api/workspace', workspaceRateLimiter);

  app.get('/api/health', async (_req, res) => {
    const dbConnected = await checkDatabaseHealth();
    res.status(dbConnected ? 200 : 503).json({
      status: dbConnected ? 'ok' : 'degraded',
      database: dbConnected ? 'connected' : 'unavailable',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/quota', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const quota = await getDailyQuotaStatus({
        uid: req.user?.uid,
        clientIp: extractClientIp(req),
      });
      setQuotaHeaders(res, quota);
      res.json({ quota });
    } catch (err) {
      handleApiError(res, err);
    }
  });

  // 1. Career Path Discovery & Skill Gap Analysis
  app.post('/api/coach/discover', async (req: AuthRequest, res) => {
    let billed = false;
    try {
      const {
        currentRole = '',
        educationBackground = '',
        yearsExperience = 0,
        existingSkills = [],
        interests = [],
        careerGoals = '',
        weeklyHoursAvailable = 8,
      } = req.body ?? {};

      if (!Array.isArray(existingSkills) || existingSkills.length === 0) {
        res.status(400).json({ error: 'Please provide at least one existing skill.' });
        return;
      }

      if (!(await enforceAiQuota(req, res, 'discover'))) return;
      billed = true;

      const ai = getAiClient();
      const prompt = `Analyze this candidate's profile and recommend 3 distinct, realistic career transition paths:
- Current Role / Status: ${String(currentRole).slice(0, 120) || 'Student / Early Career'}
- Education Background: ${String(educationBackground).slice(0, 200) || 'Not specified'}
- Years of Experience: ${Number(yearsExperience) || 0}
- Existing Skills: ${existingSkills.slice(0, 25).join(', ')}
- Interests: ${Array.isArray(interests) ? interests.slice(0, 15).join(', ') : ''}
- Career Goals: ${String(careerGoals).slice(0, 600)}
- Weekly Learning Capacity: ${Number(weeklyHoursAvailable) || 8} hours/week

Provide grounded, practical transition targets with realistic salary bands (USD), hiring demand context, estimated transition weeks based on their weekly learning capacity, which of their existing skills transfer directly, which skill gaps they need to close, and real job titles to target.`;

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: prompt,
        config: {
          systemInstruction:
            'You are a pragmatic executive career transition coach. Give candid, specific, market-grounded career pivot recommendations without fluff or buzzwords.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              skillInventoryInsight: {
                type: Type.STRING,
                description: '2-3 sentence synthesis of how their current background transfers to new domains.',
              },
              recommendedPaths: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    targetRole: { type: Type.STRING },
                    rationale: { type: Type.STRING },
                    salaryBand: { type: Type.STRING },
                    demandOutlook: { type: Type.STRING },
                    estimatedWeeks: { type: Type.INTEGER },
                    transferableSkills: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                    skillGaps: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                    sampleJobTitles: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                  },
                  required: [
                    'targetRole',
                    'rationale',
                    'salaryBand',
                    'demandOutlook',
                    'estimatedWeeks',
                    'transferableSkills',
                    'skillGaps',
                    'sampleJobTitles',
                  ],
                },
              },
            },
            required: ['skillInventoryInsight', 'recommendedPaths'],
          },
        },
        })
      );

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json(parsed);
    } catch (err) {
      if (billed) {
        await refundAiQuota(req, res, 'discover');
      }
      handleApiError(res, err);
    }
  });

  // 2. Personalized Interactive Transition Roadmap Generator
  app.post('/api/coach/roadmap', async (req: AuthRequest, res) => {
    let billed = false;
    try {
      const {
        targetRole = '',
        currentRole = '',
        educationBackground = '',
        yearsExperience = 0,
        existingSkills = [],
        careerGoals = '',
        weeklyHoursAvailable = 8,
      } = req.body ?? {};

      if (!String(targetRole).trim()) {
        res.status(400).json({ error: 'Target role is required.' });
        return;
      }

      if (!(await enforceAiQuota(req, res, 'roadmap'))) return;
      billed = true;

      const ai = getAiClient();
      const prompt = `Create a structured, step-by-step career transition roadmap for a candidate pivoting into "${String(targetRole).slice(0, 120)}".

Candidate context:
- Current Role: ${String(currentRole).slice(0, 120) || 'Not specified'}
- Education: ${String(educationBackground).slice(0, 200) || 'Not specified'}
- Years Experience: ${Number(yearsExperience) || 0}
- Existing Skills: ${Array.isArray(existingSkills) ? existingSkills.slice(0, 25).join(', ') : ''}
- Goals: ${String(careerGoals).slice(0, 600)}
- Weekly Availability: ${Number(weeklyHoursAvailable) || 8} hours/week

Produce 6 ordered interactive modules spanning 3 phases:
1. "Phase 1: Foundation & Reframing"
2. "Phase 2: Core Skill Acquisition"
3. "Phase 3: Portfolio & Market Launch"
Each module must include a concrete interactive drillPrompt (a practical exercise or deliverable prompt the learner can draft directly inside the workspace).`;

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: prompt,
        config: {
          systemInstruction:
            'You are a senior curriculum designer and career transition strategist. Design concrete, high-leverage learning modules with realistic study hours and actionable practice drills.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              targetRole: { type: Type.STRING },
              rationale: { type: Type.STRING },
              salaryBand: { type: Type.STRING },
              demandOutlook: { type: Type.STRING },
              estimatedWeeks: { type: Type.INTEGER },
              transferableSkills: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              skillGaps: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              modules: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    phase: { type: Type.STRING },
                    title: { type: Type.STRING },
                    description: { type: Type.STRING },
                    estimatedHours: { type: Type.INTEGER },
                    resourceTitle: { type: Type.STRING },
                    resourceType: { type: Type.STRING },
                    drillPrompt: { type: Type.STRING },
                  },
                  required: [
                    'id',
                    'phase',
                    'title',
                    'description',
                    'estimatedHours',
                    'resourceTitle',
                    'resourceType',
                    'drillPrompt',
                  ],
                },
              },
            },
            required: [
              'targetRole',
              'rationale',
              'salaryBand',
              'demandOutlook',
              'estimatedWeeks',
              'transferableSkills',
              'skillGaps',
              'modules',
            ],
          },
        },
        })
      );

      const parsed = JSON.parse((response.text ?? '{}').trim());
      if (Array.isArray(parsed.modules)) {
        parsed.modules = parsed.modules.slice(0, 12).map((m: Record<string, unknown>, idx: number) => ({
          ...m,
          id: typeof m.id === 'string' && m.id ? m.id : `mod-${idx + 1}`,
          completed: false,
        }));
      }
      res.json(parsed);
    } catch (err) {
      if (billed) {
        await refundAiQuota(req, res, 'roadmap');
      }
      handleApiError(res, err);
    }
  });

  // 2b. Smart Skill / Course-to-Field Explorer & Front-Face Capstone Generator
  app.post('/api/coach/skill-field-explorer', async (req: AuthRequest, res) => {
    let billed = false;
    try {
      const {
        query = '',
        currentRole = '',
        existingSkills = [],
        careerGoals = '',
      } = req.body ?? {};

      const cleanQuery = String(query).trim().slice(0, 140);
      if (cleanQuery.length < 2) {
        res.status(400).json({
          error: 'Enter a skill, course, certification, or technology (at least 2 characters).',
        });
        return;
      }

      if (!(await enforceAiQuota(req, res, 'skill_field_explorer'))) return;
      billed = true;

      const ai = getAiClient();
      const prompt = `A candidate wants to explore EVERY career field, role, and niche where the skill/course/technology "${cleanQuery}" provides genuine hiring leverage — including obvious primary paths, non-obvious adjacent paths, and high-growth emerging niches.

Candidate context:
- Current Role: ${String(currentRole).slice(0, 120) || 'Not specified'}
- Existing Skills: ${Array.isArray(existingSkills) ? existingSkills.slice(0, 20).join(', ') : 'None listed'}
- Career Goals: ${String(careerGoals).slice(0, 500) || 'Open to high-leverage transitions'}

Requirements:
1. Return 6 to 8 distinct, real-world career fields/roles spanning all three tiers:
   - "Primary" (2-3 core roles where "${cleanQuery}" is directly central)
   - "Adjacent" (2-3 cross-functional or business/domain roles where "${cleanQuery}" creates an unfair edge beyond the obvious job title)
   - "Emerging" (1-2 fast-growing specialized or AI-era niches)
2. For each field/role, explain concisely WHY "${cleanQuery}" matters in that exact field, provide targetRole (specific job title), industryNiche (concise industry/sector label e.g. "FinTech / Analytics", "B2B SaaS", "Industrial IoT"), leverageTier ("Primary" | "Adjacent" | "Emerging"), list 3-5 complementary skills that pair with it, and provide a concrete "Front-Face" Capstone Project:
   - id: unique short slug id
   - title: specific, portfolio-worthy project title
   - problemSolved: concrete real-world problem the project solves (1-2 sentences)
   - deliverables: 3-4 tangible artifacts/features to ship
   - techStack: 3-6 specific tools/technologies (including "${cleanQuery}")
   - showcaseFormat: exact way to present it publicly so hiring managers notice (e.g. "Live deployed web demo + GitHub README with architecture diagram & latency benchmarks")
   - estimatedHours: realistic build time (8 to 40 hours)
3. Provide a 1-2 sentence overview summary of how "${cleanQuery}" unlocks cross-field career mobility.`;

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: prompt,
          config: {
            systemInstruction:
              'You are a strategic career architect and technical portfolio advisor. Map any skill, course, or certification to diverse, realistic career fields (Primary, Adjacent, and Emerging) and design concrete, public-facing "front-face" capstone projects that prove immediate hiring readiness.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                query: { type: Type.STRING },
                overview: { type: Type.STRING },
                fields: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      fieldName: { type: Type.STRING },
                      targetRole: { type: Type.STRING },
                      industryNiche: { type: Type.STRING },
                      leverageTier: {
                        type: Type.STRING,
                        enum: ['Primary', 'Adjacent', 'Emerging'],
                      },
                      whyItMatters: { type: Type.STRING },
                      complementarySkills: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                      capstoneProject: {
                        type: Type.OBJECT,
                        properties: {
                          id: { type: Type.STRING },
                          title: { type: Type.STRING },
                          problemSolved: { type: Type.STRING },
                          deliverables: {
                            type: Type.ARRAY,
                            items: { type: Type.STRING },
                          },
                          techStack: {
                            type: Type.ARRAY,
                            items: { type: Type.STRING },
                          },
                          showcaseFormat: { type: Type.STRING },
                          estimatedHours: { type: Type.INTEGER },
                        },
                        required: [
                          'id',
                          'title',
                          'problemSolved',
                          'deliverables',
                          'techStack',
                          'showcaseFormat',
                          'estimatedHours',
                        ],
                      },
                    },
                    required: [
                      'id',
                      'fieldName',
                      'targetRole',
                      'industryNiche',
                      'leverageTier',
                      'whyItMatters',
                      'complementarySkills',
                      'capstoneProject',
                    ],
                  },
                },
              },
              required: ['query', 'overview', 'fields'],
            },
          },
        })
      );

      const parsed = JSON.parse((response.text ?? '{}').trim());
      const fields = Array.isArray(parsed.fields)
        ? parsed.fields.slice(0, 10).map((f: Record<string, unknown>, idx: number) => {
            const rawTier = String(f.leverageTier || f.tier || 'Primary');
            const leverageTier =
              rawTier === 'Adjacent' || rawTier === 'Emerging' ? rawTier : 'Primary';
            const rawCap =
              f.capstoneProject && typeof f.capstoneProject === 'object'
                ? (f.capstoneProject as Record<string, unknown>)
                : {};
            const fieldId =
              typeof f.id === 'string' && f.id.trim() ? f.id.trim() : `field_${idx + 1}`;
            return {
              id: fieldId,
              fieldName: String(f.fieldName || 'Target Field').trim(),
              targetRole: String(f.targetRole || f.roleTitle || 'Specialist').trim(),
              industryNiche: String(f.industryNiche || f.demandSignal || 'High-Demand Sector').trim(),
              leverageTier,
              whyItMatters: String(f.whyItMatters || '').trim(),
              complementarySkills: Array.isArray(f.complementarySkills)
                ? f.complementarySkills.map((s) => String(s).trim()).filter(Boolean).slice(0, 8)
                : [],
              capstoneProject: {
                id:
                  typeof rawCap.id === 'string' && rawCap.id.trim()
                    ? rawCap.id.trim()
                    : `cap_${fieldId}`,
                title: String(rawCap.title || `${cleanQuery} Portfolio Capstone`).trim(),
                problemSolved: String(rawCap.problemSolved || '').trim(),
                deliverables: Array.isArray(rawCap.deliverables)
                  ? rawCap.deliverables.map((d) => String(d).trim()).filter(Boolean).slice(0, 6)
                  : [],
                techStack: Array.isArray(rawCap.techStack)
                  ? rawCap.techStack.map((t) => String(t).trim()).filter(Boolean).slice(0, 8)
                  : [cleanQuery],
                showcaseFormat: String(
                  rawCap.showcaseFormat || 'Live demo + GitHub README case study'
                ).trim(),
                estimatedHours: Math.max(
                  4,
                  Math.min(60, Math.round(Number(rawCap.estimatedHours) || 14))
                ),
              },
            };
          })
        : [];

      res.json({
        query: String(parsed.query || cleanQuery).trim(),
        overview: String(parsed.overview || '').trim(),
        fields,
      });
    } catch (err) {
      if (billed) {
        await refundAiQuota(req, res, 'skill_field_explorer');
      }
      handleApiError(res, err);
    }
  });

  // 2c. Skill Profiler — One-Upload Resume Auto-Fill (PDF, DOCX, TXT -> Profile + Raw Text)
  app.post('/api/coach/resume-autofill-profile', async (req: AuthRequest, res) => {
    let billed = false;
    try {
      const { fileName = 'resume', mimeType = '', fileBase64 = '' } = req.body ?? {};
      const cleanBase64 = String(fileBase64).trim();
      if (!cleanBase64) {
        res.status(400).json({ error: 'Uploaded file content is empty.' });
        return;
      }

      const estimatedBytes = Math.ceil((cleanBase64.length * 3) / 4);
      if (estimatedBytes > 12 * 1024 * 1024) {
        res.status(400).json({ error: 'Please select a file smaller than 12 MB.' });
        return;
      }

      if (!(await enforceAiQuota(req, res, 'resume_autofill'))) return;
      billed = true;

      const ai = getAiClient();
      const extracted = await parseResumeDocument({
        fileName: String(fileName).slice(0, 200),
        mimeType: String(mimeType).slice(0, 160),
        base64Data: cleanBase64,
        ai,
        modelName: MODEL_NAME,
        withRetry,
        maxChars: 12000,
      });

      const rawText = String(extracted.extractedText || '').trim();
      if (rawText.length < 20) {
        throw new Error('Very little readable text was found in this file. Try a text-based PDF, DOCX, or TXT resume.');
      }

      const prompt = `Extract a structured career profile from the candidate's uploaded resume below.

Resume Text:
"""
${rawText.slice(0, 10000)}
"""

Extraction Rules:
1. currentRole: Most recent job title (e.g. "Operations Analyst", "Software Engineer") or current student status (e.g. "Final-Year B.Tech CS Student").
2. educationBackground: Highest degree / institution / notable bootcamp (concise, <= 180 chars).
3. yearsExperience: Realistic integer years of relevant work experience (0 for students/new grads, max 60).
4. existingSkills: Array of up to 22 clean, concise, distinct hard & transferable skills evidenced in the resume (e.g. "Python", "SQL", "React", "Stakeholder Management", "Tableau"). Deduplicate and avoid overly verbose phrases.
5. interests: Array of up to 8 target industries, domains, or focus areas clearly implied by their experience, projects, or objective (e.g. "FinTech", "SaaS", "Data Analytics", "Applied AI"). Leave empty if none are clearly present.
6. careerGoals: Concise 1-2 sentence inferred career direction or objective if clearly present in the resume summary/objective; otherwise a brief neutral trajectory summary based on their experience (<= 400 chars).
7. targetRole: Target role if explicitly stated in their headline/objective, or empty string if not explicitly stated.`;

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: prompt,
          config: {
            systemInstruction:
              'You are a precision resume parser for a career transition platform. Extract clean, factual structured profile fields from candidate resumes without fabricating unstated credentials.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                currentRole: { type: Type.STRING },
                educationBackground: { type: Type.STRING },
                yearsExperience: { type: Type.INTEGER },
                existingSkills: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                interests: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                careerGoals: { type: Type.STRING },
                targetRole: { type: Type.STRING },
              },
              required: [
                'currentRole',
                'educationBackground',
                'yearsExperience',
                'existingSkills',
                'interests',
                'careerGoals',
                'targetRole',
              ],
            },
          },
        })
      );

      const parsed = JSON.parse((response.text ?? '{}').trim());
      const dedupeList = (arr: unknown, max: number) => {
        if (!Array.isArray(arr)) return [];
        const seen = new Set<string>();
        const out: string[] = [];
        for (const item of arr) {
          const clean = String(item || '').trim().slice(0, 60);
          if (!clean) continue;
          const lower = clean.toLowerCase();
          if (seen.has(lower)) continue;
          seen.add(lower);
          out.push(clean);
          if (out.length >= max) break;
        }
        return out;
      };

      res.json({
        fileName: extracted.fileName,
        detectedFormat: extracted.detectedFormat,
        rawResumeText: rawText.slice(0, 12000),
        charCount: rawText.length,
        extractedProfile: {
          currentRole: String(parsed.currentRole || '').trim().slice(0, 120),
          educationBackground: String(parsed.educationBackground || '').trim().slice(0, 200),
          yearsExperience: Math.max(0, Math.min(60, Math.round(Number(parsed.yearsExperience) || 0))),
          existingSkills: dedupeList(parsed.existingSkills, 25),
          interests: dedupeList(parsed.interests, 15),
          careerGoals: String(parsed.careerGoals || '').trim().slice(0, 600),
          targetRole: String(parsed.targetRole || '').trim().slice(0, 120),
        },
      });
    } catch (err) {
      if (billed) {
        await refundAiQuota(req, res, 'resume_autofill');
      }
      const { status, message, userMessage } = parseUpstreamError(err);
      const isClientError =
        message.includes('Unsupported file format') ||
        message.includes('Could not extract readable') ||
        message.includes('Very little readable text') ||
        message.includes('Scanned or image-only PDF') ||
        message.includes('password-protected') ||
        message.includes('appears to be empty') ||
        message.includes('appears corrupted') ||
        message.includes('does not appear to be a valid PDF') ||
        message.includes('Invalid file encoding') ||
        message.includes('too many internal') ||
        message.includes('archive is empty');
      console.error('Resume Auto-Fill Error:', message);
      res.status(isClientError ? 400 : status).json({
        error: isClientError ? message : userMessage,
      });
    }
  });

  // 3a. Multi-Format Resume Document Intake & Scanner (PDF, Word, Excel, PowerPoint, Text, Images)
  app.post('/api/coach/resume-extract', async (req: AuthRequest, res) => {
    let billedOcr = false;
    try {
      const { fileName = 'resume', mimeType = '', fileBase64 = '' } = req.body ?? {};
      const cleanBase64 = String(fileBase64).trim();
      if (!cleanBase64) {
        res.status(400).json({ error: 'Uploaded file content is empty.' });
        return;
      }

      const estimatedBytes = Math.ceil((cleanBase64.length * 3) / 4);
      if (estimatedBytes > 12 * 1024 * 1024) {
        res.status(400).json({ error: 'Please select a file smaller than 12 MB.' });
        return;
      }

      const cleanFileName = String(fileName).slice(0, 200);
      const cleanMime = String(mimeType).slice(0, 160).toLowerCase();
      const ext = path.extname(cleanFileName).toLowerCase();
      const needsOcr =
        ext === '.pdf' ||
        cleanMime === 'application/pdf' ||
        cleanBase64.startsWith('JVBERi') ||
        ['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext) ||
        cleanMime.startsWith('image/');

      if (needsOcr) {
        if (!(await enforceAiQuota(req, res, 'resume_ocr'))) return;
        billedOcr = true;
      }

      const ai = getAiClient();
      const parsed = await parseResumeDocument({
        fileName: cleanFileName,
        mimeType: String(mimeType).slice(0, 160),
        base64Data: cleanBase64,
        ai,
        modelName: MODEL_NAME,
        withRetry,
        maxChars: 10000,
      });

      if (!needsOcr) {
        const currentQuota = await getDailyQuotaStatus({
          uid: req.user?.uid,
          clientIp: extractClientIp(req),
        });
        setQuotaHeaders(res, currentQuota);
      }

      res.json(parsed);
    } catch (err) {
      if (billedOcr) {
        await refundAiQuota(req, res, 'resume_ocr');
      }
      const { status, message, userMessage } = parseUpstreamError(err);
      const isClientError =
        message.includes('Unsupported file format') ||
        message.includes('Could not extract readable') ||
        message.includes('Very little readable text') ||
        message.includes('Scanned or image-only PDF') ||
        message.includes('password-protected') ||
        message.includes('appears to be empty') ||
        message.includes('appears corrupted') ||
        message.includes('does not appear to be a valid PDF') ||
        message.includes('Invalid file encoding') ||
        message.includes('too many internal') ||
        message.includes('could not be matched') ||
        message.includes('archive is empty');
      console.error('Resume Extract Error:', message);
      res.status(isClientError ? 400 : status).json({
        error: isClientError ? message : userMessage,
      });
    }
  });

  // 3. Real-Time Resume Feedback, Score & Professional Upgrade Engine
  app.post('/api/coach/resume-feedback', async (req: AuthRequest, res) => {
    let billed = false;
    try {
      const {
        targetRole = '',
        resumeText = '',
        existingSkills = [],
        tone = 'Executive & Impact',
      } = req.body ?? {};
      const cleanResume = String(resumeText).trim().slice(0, 12000);
      const cleanRole = String(targetRole).trim().slice(0, 120);
      const cleanTone = String(tone).trim().slice(0, 60) || 'Executive & Impact';

      if (cleanRole.length < 2) {
        res.status(400).json({ error: 'Please specify a target role.' });
        return;
      }
      if (cleanResume.length < 20) {
        res.status(400).json({ error: 'Please provide at least 20 characters of resume text.' });
        return;
      }

      if (!(await enforceAiQuota(req, res, 'resume_feedback'))) return;
      billed = true;

      const ai = getAiClient();
      const prompt = `Evaluate this resume excerpt for a candidate pivoting into "${cleanRole}".
Candidate's self-listed skills: ${Array.isArray(existingSkills) ? existingSkills.slice(0, 25).join(', ') : ''}
Desired upgraded resume tone: ${cleanTone}

Resume Content:
"""
${cleanResume}
"""

Provide:
1. readinessScore: An honest integer score from 0 to 100 evaluating how competitive the CURRENT resume text is for "${cleanRole}".
2. projectedScore: An integer score from 0 to 100 representing the expected score after applying your full professional rewrite (strictly >= readinessScore, max 98).
3. scoreBreakdown: Three 0-100 sub-scores: keywordAlignment, impactFraming, and roleRelevance.
4. summaryFeedback: Candid assessment of strengths and gaps for "${cleanRole}".
5. positioningHeadline: A sharp 1-line headline for their resume/LinkedIn.
6. matchedKeywords: Target role terms already present in the resume.
7. missingKeywords: Key target role terms missing from the resume.
8. bulletRewrites: Up to 5 concrete before/after bullet rewrites with strong action verbs and clear impact framing (without inventing fake metrics).
9. improvedResumeText: A complete, publication-ready, ATS-friendly professional resume rewrite designed to grab the attention of hiring managers at top companies. Format cleanly with clear sections:
   - TARGET HEADLINE
   - PROFESSIONAL SUMMARY (3 crisp, high-impact sentences)
   - CORE COMPETENCIES (grouped cleanly with middle dots)
   - PROFESSIONAL EXPERIENCE (elevated, impact-driven bullets bridging their background to ${cleanRole})
   - KEY TRANSFERABLE ACHIEVEMENTS`;

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: prompt,
        config: {
          systemInstruction:
            'You are a senior executive recruiter and career transition resume writer. Score resumes candidly, highlight transferable leverage, and produce standout, recruiter-ready professional resumes without fabricating metrics or employers.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              readinessScore: { type: Type.INTEGER },
              projectedScore: { type: Type.INTEGER },
              scoreBreakdown: {
                type: Type.OBJECT,
                properties: {
                  keywordAlignment: { type: Type.INTEGER },
                  impactFraming: { type: Type.INTEGER },
                  roleRelevance: { type: Type.INTEGER },
                },
                required: ['keywordAlignment', 'impactFraming', 'roleRelevance'],
              },
              summaryFeedback: { type: Type.STRING },
              positioningHeadline: { type: Type.STRING },
              matchedKeywords: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              missingKeywords: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              bulletRewrites: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    original: { type: Type.STRING },
                    improved: { type: Type.STRING },
                    reason: { type: Type.STRING },
                  },
                  required: ['original', 'improved', 'reason'],
                },
              },
              improvedResumeText: { type: Type.STRING },
            },
            required: [
              'readinessScore',
              'projectedScore',
              'scoreBreakdown',
              'summaryFeedback',
              'positioningHeadline',
              'matchedKeywords',
              'missingKeywords',
              'bulletRewrites',
              'improvedResumeText',
            ],
          },
        },
        })
      );

      const parsed = JSON.parse((response.text ?? '{}').trim());
      parsed.readinessScore = Math.max(0, Math.min(100, Number(parsed.readinessScore) || 0));
      parsed.projectedScore = Math.max(
        parsed.readinessScore,
        Math.min(98, Number(parsed.projectedScore) || parsed.readinessScore)
      );
      res.json(parsed);
    } catch (err) {
      if (billed) {
        await refundAiQuota(req, res, 'resume_feedback');
      }
      handleApiError(res, err);
    }
  });

  // 3b. Custom-Tone Professional Resume Polisher
  app.post('/api/coach/resume-upgrade', async (req: AuthRequest, res) => {
    let billed = false;
    try {
      const {
        targetRole = '',
        resumeText = '',
        existingSkills = [],
        tone = 'Executive & Impact',
      } = req.body ?? {};
      const cleanResume = String(resumeText).trim().slice(0, 12000);
      const cleanRole = String(targetRole).trim().slice(0, 120);
      const cleanTone = String(tone).trim().slice(0, 60) || 'Executive & Impact';

      if (cleanRole.length < 2 || cleanResume.length < 20) {
        res.status(400).json({ error: 'Target role and resume text are required.' });
        return;
      }

      if (!(await enforceAiQuota(req, res, 'resume_upgrade'))) return;
      billed = true;

      const ai = getAiClient();
      const prompt = `Transform this candidate's resume excerpt into a standout, recruiter-ready professional resume targeting "${cleanRole}" in a "${cleanTone}" style.

Self-listed skills: ${Array.isArray(existingSkills) ? existingSkills.slice(0, 25).join(', ') : ''}

Source Resume:
"""
${cleanResume}
"""

Write a crisp, ATS-optimized, eye-catching professional resume with sections:
- TARGET HEADLINE
- PROFESSIONAL SUMMARY
- CORE COMPETENCIES
- PROFESSIONAL EXPERIENCE
- KEY TRANSFERABLE ACHIEVEMENTS
Keep all facts grounded in the source resume (use [X%] placeholders only where the user can fill in missing numbers) and return the improvedResumeText, positioningHeadline, and estimated projectedScore (0-100).`;

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: prompt,
        config: {
          systemInstruction:
            'You are an elite executive resume strategist helping career switchers stand out to top hiring teams.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              positioningHeadline: { type: Type.STRING },
              improvedResumeText: { type: Type.STRING },
              projectedScore: { type: Type.INTEGER },
            },
            required: ['positioningHeadline', 'improvedResumeText', 'projectedScore'],
          },
        },
        })
      );

      const parsed = JSON.parse((response.text ?? '{}').trim());
      parsed.projectedScore = Math.max(0, Math.min(99, Number(parsed.projectedScore) || 85));
      res.json(parsed);
    } catch (err) {
      if (billed) {
        await refundAiQuota(req, res, 'resume_upgrade');
      }
      handleApiError(res, err);
    }
  });

  // 3c. Multi-Document Candidate Profile Merge & Deduplication
  app.post('/api/coach/resume-merge', async (req: AuthRequest, res) => {
    let billed = false;
    try {
      const { sources = [], pastedNotes = '', targetRole = '' } = req.body ?? {};
      const cleanSources = Array.isArray(sources)
        ? sources
            .slice(0, 8)
            .map((s: { fileName?: unknown; detectedFormat?: unknown; text?: unknown }) => ({
              fileName: String(s?.fileName || 'Document').slice(0, 140),
              detectedFormat: String(s?.detectedFormat || 'File').slice(0, 80),
              text: String(s?.text || '').trim().slice(0, 7000),
            }))
            .filter((s) => s.text.length > 0)
        : [];
      const cleanNotes = String(pastedNotes || '').trim().slice(0, 6000);
      const cleanRole = String(targetRole || '').trim().slice(0, 120);

      if (cleanSources.length === 0 && cleanNotes.length < 20) {
        res.status(400).json({ error: 'Upload at least one document or paste notes (>= 20 chars) to merge.' });
        return;
      }

      if (!(await enforceAiQuota(req, res, 'resume_merge'))) return;
      billed = true;

      const blocks = cleanSources
        .map((s, idx) => `--- SOURCE ${idx + 1}: ${s.fileName} (${s.detectedFormat}) ---\n${s.text}`)
        .join('\n\n');
      const notesBlock = cleanNotes ? `--- PASTED NOTES / PROFILE ---\n${cleanNotes}` : '';

      const prompt = `Merge and deduplicate the candidate sources below into one clean, unified candidate dossier${cleanRole ? ` (in preparation for targeting "${cleanRole}")` : ''}.

${blocks}
${notesBlock}

Rules:
1. Keep the strongest, most specific metrics, dates, job titles, links, publications, education, and certifications present across the files.
2. Deduplicate overlapping bullets or repeated roles across documents cleanly; note any overlapping/merged items in conflictsResolved (max 6 items).
3. STRICT GROUNDING: Never invent employers, dates, links, certifications, or numeric metrics that do not appear in the sources.
4. Return:
   - mergedText: Clean, structured plain-text dossier combining all verified facts (max 11000 chars).
   - conflictsResolved: Short list of how duplicates/overlaps were unified.
   - linksDetected: Portfolio, GitHub, LinkedIn, or personal URLs found verbatim.
   - certificationsDetected: Verified certifications or credentials found.
   - metricsCount: Integer count of concrete quantified metrics preserved.`;

      const ai = getAiClient();
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: prompt,
          config: {
            systemInstruction:
              'You are a meticulous career data synthesizer. Deduplicate and merge multi-file candidate records with 100% factual fidelity and zero fabrication.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                mergedText: { type: Type.STRING },
                conflictsResolved: { type: Type.ARRAY, items: { type: Type.STRING } },
                linksDetected: { type: Type.ARRAY, items: { type: Type.STRING } },
                certificationsDetected: { type: Type.ARRAY, items: { type: Type.STRING } },
                metricsCount: { type: Type.INTEGER },
              },
              required: [
                'mergedText',
                'conflictsResolved',
                'linksDetected',
                'certificationsDetected',
                'metricsCount',
              ],
            },
          },
        })
      );

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json({
        mergedText: String(parsed.mergedText || '').slice(0, 12000),
        conflictsResolved: Array.isArray(parsed.conflictsResolved) ? parsed.conflictsResolved.slice(0, 8) : [],
        linksDetected: Array.isArray(parsed.linksDetected) ? parsed.linksDetected.slice(0, 10) : [],
        certificationsDetected: Array.isArray(parsed.certificationsDetected)
          ? parsed.certificationsDetected.slice(0, 12)
          : [],
        metricsCount: Math.max(0, Math.round(Number(parsed.metricsCount) || 0)),
      });
    } catch (err) {
      if (billed) {
        const refunded = await refundDailyQuota({
          uid: req.user?.uid,
          clientIp: extractClientIp(req),
          feature: 'resume_merge',
        });
        if (refunded) setQuotaHeaders(res, refunded);
      }
      handleApiError(res, err);
    }
  });

  // 3d. Elite Resume Forger Engine (Structured XYZ/CAR Synthesis + Grounding Guard)
  app.post('/api/coach/resume-forge', async (req: AuthRequest, res) => {
    let billed = false;
    try {
      const {
        targetRole = '',
        seniorityTier = 'Mid-Level',
        domain = '',
        regionFormat = 'US / Global (Letter, 1-2 pages)',
        templateId = 'executive-clean',
        resumeText = '',
        existingSkills = [],
        tone = 'Executive & Impact',
        sourceFileNames = [],
        userProfileHint = {},
        jobDescription = '',
      } = req.body ?? {};

      const cleanRole = String(targetRole).trim().slice(0, 120);
      const cleanSeniority = String(seniorityTier).trim().slice(0, 60) || 'Mid-Level';
      const cleanDomain = String(domain).trim().slice(0, 100);
      const cleanRegion = String(regionFormat).trim().slice(0, 80) || 'US / Global (Letter, 1-2 pages)';
      const cleanTemplate =
        templateId === 'modern-technical' || templateId === 'compact-two-column'
          ? templateId
          : 'executive-clean';
      const cleanTone = String(tone).trim().slice(0, 60) || 'Executive & Impact';
      const cleanResume = String(resumeText).trim().slice(0, 12000);
      const cleanJd = String(jobDescription).trim().slice(0, 8000);
      const hasJd = cleanJd.length >= 30;
      const cleanHint =
        userProfileHint && typeof userProfileHint === 'object' ? userProfileHint : {};

      if (cleanRole.length < 2) {
        res.status(400).json({ error: 'Please specify a target role before forging your resume.' });
        return;
      }
      if (cleanResume.length < 20) {
        res.status(400).json({ error: 'Provide at least 20 characters of source resume or notes.' });
        return;
      }

      if (!(await enforceAiQuota(req, res, 'resume_forge'))) return;
      billed = true;

      const ai = getAiClient();
      const jdSection = hasJd
        ? `

Target Job Description (Align & compute ATS Match):
"""
${cleanJd}
"""
7. Because a Target Job Description is supplied, also populate forgedData.jdMatch with:
   - atsMatchScore (0-100 realistic ATS keyword & requirement coverage AFTER forging)
   - matchedKeywords (array of up to 16 JD keywords integrated into the forged resume)
   - missingHighPriorityKeywords (array of up to 12 critical JD skills/keywords NOT evidenced in the candidate's source—surface them clearly for review)
   - tailoringNotes (array of 2-4 crisp bullet notes summarizing how phrasing and keywords were elevated for the JD)`
        : '';

      const prompt = `Perform TWO distinct tasks for this candidate targeting "${cleanRole}":

PART A — HONEST COMPANY / RECRUITER POV AUDIT OF THE RAW UPLOADED RESUME:
Evaluate the raw source resume strictly from the perspective of a selective hiring company, ATS parser, and hiring manager screening candidates for "${cleanRole}" (${cleanSeniority}):
- companyPovAudit.overallScore (0-100 honest baseline score of the RAW uploaded resume; do NOT inflate a weak/generic raw resume)
- companyPovAudit.verdict: "Shortlist" (typically >= 78), "Borderline" (55-77), or "Pass" (< 55)
- companyPovAudit.breakdown (each 0-100 on the RAW uploaded resume):
  * atsKeywordMatch
  * quantifiedImpact
  * roleAlignment
  * technicalDomainSignal
  * clarityFormatting
- companyPovAudit.recruiterSummary: candid 2-sentence hiring manager first-impression critique of the raw uploaded resume.
- companyPovAudit.shortlistDrivers: 2-4 concrete strengths in the raw resume that help get shortlisted.
- companyPovAudit.passRisks: 2-4 concrete gaps or red flags in the raw resume that could cause a recruiter or ATS to pass.
Set top-level readinessScore equal to companyPovAudit.overallScore.

PART B — UNRESTRICTED 100/100 EXECUTIVE RESUME FORGE:
Forge an elite, 100/100 ATS-safe single-page structured resume tailored for:
- Target Role: "${cleanRole}"
- Seniority Tier: "${cleanSeniority}"
- Domain / Industry: "${cleanDomain || 'General / Cross-Industry'}"
- Region Standard: "${cleanRegion}"
- Preferred Tone: "${cleanTone}"
- Candidate Self-Listed Skills: ${Array.isArray(existingSkills) ? existingSkills.slice(0, 25).join(', ') : ''}
- Profile Hint: Name="${String(cleanHint.displayName || '').slice(0, 100)}", Email="${String(cleanHint.email || '').slice(0, 120)}"

Source Candidate Materials:
"""
${cleanResume}
"""

ELITE 100/100 RESUME FORGING RULES (MAX IMPACT & 1-PAGE SHARP FIT):
1. Do NOT hold back or cap output quality mid-range. Push EVERY dimension (impactMetrics, actionVerbs, roleAlignment, keywordCoverage, clarityBrevity, formattingHygiene) to a true 100/100 recruiter-ready finish.
2. Keep the candidate's real companies, titles, education, and timeline intact while elevating their positioning headline, executive summary, core competencies (10-14 high-signal target keywords), and EVERY experience/project bullet into sharp, senior-caliber XYZ/CAR statements ("Accomplished [X] as measured by [Y], by doing [Z]") led by high-impact active verbs.
3. Keep EVERY bullet tight and scannable at 1-2 lines max (95-165 chars) — eliminate passive filler ("Responsible for", "Helped with", "Worked on") and deduplicate overlapping points so the resume fits crisply on 1 A4/Letter page (summary <= 260 chars, top 3-4 roles with 3-4 sharp bullets each, top 1-2 projects with 2 sharp bullets each).
4. Wherever the raw resume omitted a numeric outcome, seamlessly draft realistic, role-appropriate impact framing with a crisp inline editable highlight (e.g., "[~25% — adjust to your metric]" or "[~3x throughput — verify]") so every bullet reads at 100% executive impact out-of-the-box and the candidate can quickly customize their exact figure before exporting. List brief customization tips in groundingFlags.
5. Set forgedData.eliteStrengthScore to 100, projectedScore to 100, and all six forgedData.strengthBreakdown scores to 100 so the forged output reflects full 100/100 optimization.
6. Surface any optional high-signal additions (e.g., portfolio URL, GitHub, certifications) in missingHighSignalSections.${jdSection}`;

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: prompt,
          config: {
            systemInstruction:
              'You are a dual-mode Hiring Committee Bar-Raiser and Elite Executive Resume Architect. First, score the candidate raw resume candidly from a hiring company and ATS perspective (companyPovAudit). Second, forge an unrestricted 100/100 single-page executive resume using tight 1-2 line XYZ/CAR bullets, strong active verbs, dense role-aligned keywords, and clean editable impact highlights where raw metrics were missing.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                readinessScore: { type: Type.INTEGER },
                projectedScore: { type: Type.INTEGER },
                companyPovAudit: {
                  type: Type.OBJECT,
                  properties: {
                    overallScore: { type: Type.INTEGER },
                    verdict: {
                      type: Type.STRING,
                      enum: ['Shortlist', 'Borderline', 'Pass'],
                    },
                    breakdown: {
                      type: Type.OBJECT,
                      properties: {
                        atsKeywordMatch: { type: Type.INTEGER },
                        quantifiedImpact: { type: Type.INTEGER },
                        roleAlignment: { type: Type.INTEGER },
                        technicalDomainSignal: { type: Type.INTEGER },
                        clarityFormatting: { type: Type.INTEGER },
                      },
                      required: [
                        'atsKeywordMatch',
                        'quantifiedImpact',
                        'roleAlignment',
                        'technicalDomainSignal',
                        'clarityFormatting',
                      ],
                    },
                    recruiterSummary: { type: Type.STRING },
                    shortlistDrivers: { type: Type.ARRAY, items: { type: Type.STRING } },
                    passRisks: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                  required: [
                    'overallScore',
                    'verdict',
                    'breakdown',
                    'recruiterSummary',
                    'shortlistDrivers',
                    'passRisks',
                  ],
                },
                scoreBreakdown: {
                  type: Type.OBJECT,
                  properties: {
                    keywordAlignment: { type: Type.INTEGER },
                    impactFraming: { type: Type.INTEGER },
                    roleRelevance: { type: Type.INTEGER },
                  },
                  required: ['keywordAlignment', 'impactFraming', 'roleRelevance'],
                },
                positioningHeadline: { type: Type.STRING },
                summaryFeedback: { type: Type.STRING },
                matchedKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
                missingKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
                bulletRewrites: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      original: { type: Type.STRING },
                      improved: { type: Type.STRING },
                      reason: { type: Type.STRING },
                    },
                    required: ['original', 'improved', 'reason'],
                  },
                },
                forgedData: {
                  type: Type.OBJECT,
                  properties: {
                    header: {
                      type: Type.OBJECT,
                      properties: {
                        fullName: { type: Type.STRING },
                        headline: { type: Type.STRING },
                        email: { type: Type.STRING },
                        phone: { type: Type.STRING },
                        location: { type: Type.STRING },
                        links: { type: Type.ARRAY, items: { type: Type.STRING } },
                      },
                      required: ['fullName', 'headline', 'email', 'phone', 'location', 'links'],
                    },
                    summary: { type: Type.STRING },
                    coreCompetencies: { type: Type.ARRAY, items: { type: Type.STRING } },
                    experience: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          role: { type: Type.STRING },
                          company: { type: Type.STRING },
                          location: { type: Type.STRING },
                          period: { type: Type.STRING },
                          bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
                        },
                        required: ['role', 'company', 'location', 'period', 'bullets'],
                      },
                    },
                    projects: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          title: { type: Type.STRING },
                          subtitle: { type: Type.STRING },
                          link: { type: Type.STRING },
                          bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
                        },
                        required: ['title', 'subtitle', 'link', 'bullets'],
                      },
                    },
                    education: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          degree: { type: Type.STRING },
                          institution: { type: Type.STRING },
                          year: { type: Type.STRING },
                          details: { type: Type.STRING },
                        },
                        required: ['degree', 'institution', 'year', 'details'],
                      },
                    },
                    certifications: { type: Type.ARRAY, items: { type: Type.STRING } },
                    eliteStrengthScore: { type: Type.INTEGER },
                    strengthBreakdown: {
                      type: Type.OBJECT,
                      properties: {
                        impactMetrics: { type: Type.INTEGER },
                        actionVerbs: { type: Type.INTEGER },
                        roleAlignment: { type: Type.INTEGER },
                        keywordCoverage: { type: Type.INTEGER },
                        clarityBrevity: { type: Type.INTEGER },
                        formattingHygiene: { type: Type.INTEGER },
                      },
                      required: [
                        'impactMetrics',
                        'actionVerbs',
                        'roleAlignment',
                        'keywordCoverage',
                        'clarityBrevity',
                        'formattingHygiene',
                      ],
                    },
                    missingHighSignalSections: { type: Type.ARRAY, items: { type: Type.STRING } },
                    groundingFlags: { type: Type.ARRAY, items: { type: Type.STRING } },
                    jdMatch: {
                      type: Type.OBJECT,
                      properties: {
                        atsMatchScore: { type: Type.INTEGER },
                        matchedKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
                        missingHighPriorityKeywords: {
                          type: Type.ARRAY,
                          items: { type: Type.STRING },
                        },
                        tailoringNotes: { type: Type.ARRAY, items: { type: Type.STRING } },
                      },
                      required: [
                        'atsMatchScore',
                        'matchedKeywords',
                        'missingHighPriorityKeywords',
                        'tailoringNotes',
                      ],
                    },
                  },
                  required: [
                    'header',
                    'summary',
                    'coreCompetencies',
                    'experience',
                    'projects',
                    'education',
                    'certifications',
                    'eliteStrengthScore',
                    'strengthBreakdown',
                    'missingHighSignalSections',
                    'groundingFlags',
                  ],
                },
              },
              required: [
                'readinessScore',
                'projectedScore',
                'companyPovAudit',
                'scoreBreakdown',
                'positioningHeadline',
                'summaryFeedback',
                'matchedKeywords',
                'missingKeywords',
                'bulletRewrites',
                'forgedData',
              ],
            },
          },
        })
      );

      const parsed = JSON.parse((response.text ?? '{}').trim());
      const rawForged = parsed.forgedData ?? {};
      const clamp100 = (n: unknown) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));

      const experience = Array.isArray(rawForged.experience)
        ? rawForged.experience.slice(0, 10).map((item: Record<string, unknown>, idx: number) => ({
            id: `exp_${Date.now()}_${idx}`,
            role: String(item.role || '').trim(),
            company: String(item.company || '').trim(),
            location: String(item.location || '').trim(),
            period: String(item.period || '').trim(),
            bullets: Array.isArray(item.bullets)
              ? item.bullets.map((b) => String(b).trim()).filter(Boolean)
              : [],
          }))
        : [];

      const projects = Array.isArray(rawForged.projects)
        ? rawForged.projects.slice(0, 6).map((item: Record<string, unknown>, idx: number) => ({
            id: `proj_${Date.now()}_${idx}`,
            title: String(item.title || '').trim(),
            subtitle: String(item.subtitle || '').trim(),
            link: String(item.link || '').trim(),
            bullets: Array.isArray(item.bullets)
              ? item.bullets.map((b) => String(b).trim()).filter(Boolean)
              : [],
          }))
        : [];

      const education = Array.isArray(rawForged.education)
        ? rawForged.education.slice(0, 5).map((item: Record<string, unknown>, idx: number) => ({
            id: `edu_${Date.now()}_${idx}`,
            degree: String(item.degree || '').trim(),
            institution: String(item.institution || '').trim(),
            year: String(item.year || '').trim(),
            details: String(item.details || '').trim(),
          }))
        : [];

      // Normalize honest Company / Recruiter POV audit of the raw uploaded resume
      const rawAudit =
        parsed.companyPovAudit && typeof parsed.companyPovAudit === 'object'
          ? (parsed.companyPovAudit as Record<string, unknown>)
          : {};
      const rawAuditBreakdown =
        rawAudit.breakdown && typeof rawAudit.breakdown === 'object'
          ? (rawAudit.breakdown as Record<string, unknown>)
          : {};
      const auditBreakdown = {
        atsKeywordMatch: clamp100(
          rawAuditBreakdown.atsKeywordMatch ?? parsed.scoreBreakdown?.keywordAlignment
        ),
        quantifiedImpact: clamp100(
          rawAuditBreakdown.quantifiedImpact ?? parsed.scoreBreakdown?.impactFraming
        ),
        roleAlignment: clamp100(
          rawAuditBreakdown.roleAlignment ?? parsed.scoreBreakdown?.roleRelevance
        ),
        technicalDomainSignal: clamp100(
          rawAuditBreakdown.technicalDomainSignal ?? parsed.scoreBreakdown?.keywordAlignment
        ),
        clarityFormatting: clamp100(
          rawAuditBreakdown.clarityFormatting ?? parsed.readinessScore
        ),
      };
      const computedAuditAvg = Math.round(
        (auditBreakdown.atsKeywordMatch +
          auditBreakdown.quantifiedImpact +
          auditBreakdown.roleAlignment +
          auditBreakdown.technicalDomainSignal +
          auditBreakdown.clarityFormatting) /
          5
      );
      const auditOverallScore = clamp100(
        rawAudit.overallScore ?? parsed.readinessScore ?? computedAuditAvg
      );
      const rawVerdict = String(rawAudit.verdict || '');
      const auditVerdict: 'Shortlist' | 'Borderline' | 'Pass' =
        rawVerdict === 'Shortlist' || rawVerdict === 'Borderline' || rawVerdict === 'Pass'
          ? rawVerdict
          : auditOverallScore >= 78
          ? 'Shortlist'
          : auditOverallScore >= 55
          ? 'Borderline'
          : 'Pass';

      const companyPovAudit = {
        overallScore: auditOverallScore,
        verdict: auditVerdict,
        breakdown: auditBreakdown,
        recruiterSummary: String(
          rawAudit.recruiterSummary || parsed.summaryFeedback || ''
        ).trim(),
        shortlistDrivers: Array.isArray(rawAudit.shortlistDrivers)
          ? rawAudit.shortlistDrivers.map((s: unknown) => String(s).trim()).filter(Boolean).slice(0, 5)
          : [],
        passRisks: Array.isArray(rawAudit.passRisks)
          ? rawAudit.passRisks.map((s: unknown) => String(s).trim()).filter(Boolean).slice(0, 5)
          : [],
      };

      const forgedHeader = rawForged.header ?? {};
      const forgedData = {
        header: {
          fullName:
            String(forgedHeader.fullName || cleanHint.displayName || 'Candidate Name').trim(),
          headline:
            String(forgedHeader.headline || parsed.positioningHeadline || cleanRole).trim(),
          email: String(forgedHeader.email || cleanHint.email || '').trim(),
          phone: String(forgedHeader.phone || '').trim(),
          location: String(forgedHeader.location || '').trim(),
          links: Array.isArray(forgedHeader.links)
            ? forgedHeader.links.map((l: unknown) => String(l).trim()).filter(Boolean)
            : [],
        },
        seniorityTier: cleanSeniority,
        domain: cleanDomain,
        regionFormat: cleanRegion,
        templateId: cleanTemplate,
        summary: String(rawForged.summary || '').trim(),
        coreCompetencies: Array.isArray(rawForged.coreCompetencies)
          ? rawForged.coreCompetencies.map((c: unknown) => String(c).trim()).filter(Boolean)
          : [],
        experience,
        projects,
        education,
        certifications: Array.isArray(rawForged.certifications)
          ? rawForged.certifications.map((c: unknown) => String(c).trim()).filter(Boolean)
          : [],
        eliteStrengthScore: 100,
        strengthBreakdown: {
          impactMetrics: 100,
          actionVerbs: 100,
          roleAlignment: 100,
          keywordCoverage: 100,
          clarityBrevity: 100,
          formattingHygiene: 100,
        },
        companyPovAudit,
        missingHighSignalSections: Array.isArray(rawForged.missingHighSignalSections)
          ? rawForged.missingHighSignalSections.map((s: unknown) => String(s).trim()).filter(Boolean)
          : [],
        groundingFlags: Array.isArray(rawForged.groundingFlags)
          ? rawForged.groundingFlags.map((s: unknown) => String(s).trim()).filter(Boolean)
          : [],
        sourceFileNames: Array.isArray(sourceFileNames)
          ? sourceFileNames.map((n: unknown) => String(n).trim()).filter(Boolean).slice(0, 10)
          : [],
        ...(hasJd
          ? {
              jdMatch: {
                jobDescriptionExcerpt: cleanJd.slice(0, 4000),
                atsMatchScore: clamp100(rawForged.jdMatch?.atsMatchScore),
                matchedKeywords: Array.isArray(rawForged.jdMatch?.matchedKeywords)
                  ? rawForged.jdMatch.matchedKeywords
                      .map((k: unknown) => String(k).trim())
                      .filter(Boolean)
                      .slice(0, 20)
                  : [],
                missingHighPriorityKeywords: Array.isArray(
                  rawForged.jdMatch?.missingHighPriorityKeywords
                )
                  ? rawForged.jdMatch.missingHighPriorityKeywords
                      .map((k: unknown) => String(k).trim())
                      .filter(Boolean)
                      .slice(0, 16)
                  : [],
                tailoringNotes: Array.isArray(rawForged.jdMatch?.tailoringNotes)
                  ? rawForged.jdMatch.tailoringNotes
                      .map((n: unknown) => String(n).trim())
                      .filter(Boolean)
                      .slice(0, 8)
                  : [],
                tailoredAt: new Date().toISOString(),
              },
            }
          : {}),
      };

      const plainLines: string[] = [
        forgedData.header.fullName,
        forgedData.header.headline,
        [
          forgedData.header.email,
          forgedData.header.phone,
          forgedData.header.location,
          ...forgedData.header.links,
        ]
          .filter(Boolean)
          .join(' · '),
        '',
        'PROFESSIONAL SUMMARY',
        forgedData.summary,
        '',
        'CORE COMPETENCIES',
        forgedData.coreCompetencies.join(' · '),
      ];
      if (forgedData.experience.length > 0) {
        plainLines.push('', 'EXPERIENCE');
        for (const exp of forgedData.experience) {
          plainLines.push(
            `${exp.role}${exp.company ? ` — ${exp.company}` : ''}${exp.period ? ` (${exp.period})` : ''}`
          );
          for (const b of exp.bullets) plainLines.push(`- ${b}`);
        }
      }
      if (forgedData.projects.length > 0) {
        plainLines.push('', 'KEY PROJECTS');
        for (const proj of forgedData.projects) {
          plainLines.push(
            `${proj.title}${proj.subtitle ? ` — ${proj.subtitle}` : ''}${proj.link ? ` (${proj.link})` : ''}`
          );
          for (const b of proj.bullets) plainLines.push(`- ${b}`);
        }
      }
      if (forgedData.education.length > 0) {
        plainLines.push('', 'EDUCATION');
        for (const edu of forgedData.education) {
          plainLines.push(
            `${edu.degree}${edu.institution ? `, ${edu.institution}` : ''}${edu.year ? ` (${edu.year})` : ''}`
          );
        }
      }
      if (forgedData.certifications.length > 0) {
        plainLines.push('', 'CERTIFICATIONS', forgedData.certifications.join(' · '));
      }

      const readinessScore = companyPovAudit.overallScore;
      const projectedScore = 100;

      res.json({
        readinessScore,
        projectedScore,
        companyPovAudit,
        scoreBreakdown: {
          keywordAlignment: auditBreakdown.atsKeywordMatch,
          impactFraming: auditBreakdown.quantifiedImpact,
          roleRelevance: auditBreakdown.roleAlignment,
        },
        positioningHeadline: String(parsed.positioningHeadline || forgedData.header.headline).trim(),
        summaryFeedback: String(parsed.summaryFeedback || companyPovAudit.recruiterSummary).trim(),
        matchedKeywords: Array.isArray(parsed.matchedKeywords) ? parsed.matchedKeywords : [],
        missingKeywords: Array.isArray(parsed.missingKeywords) ? parsed.missingKeywords : [],
        bulletRewrites: Array.isArray(parsed.bulletRewrites) ? parsed.bulletRewrites : [],
        improvedResumeText: plainLines.join('\n').trim().slice(0, 16000),
        forgedData,
      });
    } catch (err) {
      if (billed) {
        await refundAiQuota(req, res, 'resume_forge');
      }
      handleApiError(res, err);
    }
  });

  // 3e. One-Click Job Description ATS Matcher & Grounded Resume Tailoring
  app.post('/api/coach/resume-jd-tailor', async (req: AuthRequest, res) => {
    let billed = false;
    try {
      const { targetRole = '', jobDescription = '', forgedData: incomingForged } = req.body ?? {};
      const cleanRole = String(targetRole).trim().slice(0, 120);
      const cleanJd = String(jobDescription).trim().slice(0, 8000);

      if (cleanJd.length < 30) {
        res.status(400).json({
          error: 'Paste at least 30 characters of a target job description to tailor your resume.',
        });
        return;
      }

      if (!incomingForged || typeof incomingForged !== 'object') {
        res.status(400).json({ error: 'Forge or open a resume before tailoring it to a job description.' });
        return;
      }

      const rawExp = Array.isArray(incomingForged.experience) ? incomingForged.experience : [];
      const rawProj = Array.isArray(incomingForged.projects) ? incomingForged.projects : [];
      const rawSummary = String(incomingForged.summary || '').trim();
      if (!rawSummary && rawExp.length === 0 && rawProj.length === 0) {
        res.status(400).json({ error: 'Active resume must include a summary, experience, or project entries.' });
        return;
      }

      if (!(await enforceAiQuota(req, res, 'resume_jd_tailor'))) return;
      billed = true;

      const ai = getAiClient();
      const snapshot = {
        headline: String(incomingForged.header?.headline || cleanRole).slice(0, 160),
        summary: rawSummary.slice(0, 1500),
        coreCompetencies: Array.isArray(incomingForged.coreCompetencies)
          ? incomingForged.coreCompetencies.slice(0, 24).map((c: unknown) => String(c).slice(0, 60))
          : [],
        experience: rawExp.slice(0, 8).map((item: Record<string, unknown>) => ({
          role: String(item.role || '').slice(0, 120),
          company: String(item.company || '').slice(0, 120),
          location: String(item.location || '').slice(0, 80),
          period: String(item.period || '').slice(0, 60),
          bullets: Array.isArray(item.bullets)
            ? item.bullets.slice(0, 8).map((b: unknown) => String(b).slice(0, 400))
            : [],
        })),
        projects: rawProj.slice(0, 5).map((item: Record<string, unknown>) => ({
          title: String(item.title || '').slice(0, 120),
          subtitle: String(item.subtitle || '').slice(0, 140),
          link: String(item.link || '').slice(0, 200),
          bullets: Array.isArray(item.bullets)
            ? item.bullets.slice(0, 6).map((b: unknown) => String(b).slice(0, 400))
            : [],
        })),
      };

      const prompt = `Tailor this candidate's existing forged resume to the target Job Description while strictly obeying the Grounding Guard.

Target Role: "${cleanRole || snapshot.headline}"

Target Job Description:
"""
${cleanJd}
"""

Current Verified Candidate Resume (JSON):
${JSON.stringify(snapshot, null, 2)}

STRICT GROUNDING GUARD & 1-PAGE SHARP FIT RULES:
1. NEVER invent fake employers, job titles, dates, degrees, certifications, projects, tools the candidate has not used, or numeric metrics.
2. Keep the exact same employers, roles, periods, and project titles—only sharpen the headline, summary (2-3 crisp lines max, <= 240 chars), core competencies ordering/wording (8-14 concise skills), and XYZ/CAR bullet phrasing (1-2 lines max per bullet, <= 160 chars, top 3-4 bullets per role) to highlight genuinely transferable experience matching the JD while fitting cleanly on 1 page.
3. Deduplicate overlapping bullets and remove wordy filler phrases while preserving all verified metrics and any existing bracketed placeholders like "[Add metric: ...]" untouched.
4. Put critical JD keywords/tools NOT evidenced anywhere in the candidate's resume into jdMatch.missingHighPriorityKeywords instead of fabricating them into bullets.
5. Score jdMatch.atsMatchScore honestly (0-100) reflecting real ATS coverage after tailoring, and explain 2-4 grounded adjustments in jdMatch.tailoringNotes.`;

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: prompt,
          config: {
            systemInstruction:
              'You are a precision 1-page ATS resume tailoring editor. You align truthful, concise 1-2 line XYZ/CAR phrasing and keyword placement to a target job description without ever fabricating experience, companies, tools, or metrics.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                headline: { type: Type.STRING },
                summary: { type: Type.STRING },
                coreCompetencies: { type: Type.ARRAY, items: { type: Type.STRING } },
                experience: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      role: { type: Type.STRING },
                      company: { type: Type.STRING },
                      location: { type: Type.STRING },
                      period: { type: Type.STRING },
                      bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
                    },
                    required: ['role', 'company', 'location', 'period', 'bullets'],
                  },
                },
                projects: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      subtitle: { type: Type.STRING },
                      link: { type: Type.STRING },
                      bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
                    },
                    required: ['title', 'subtitle', 'link', 'bullets'],
                  },
                },
                jdMatch: {
                  type: Type.OBJECT,
                  properties: {
                    atsMatchScore: { type: Type.INTEGER },
                    matchedKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
                    missingHighPriorityKeywords: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                    tailoringNotes: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                  required: [
                    'atsMatchScore',
                    'matchedKeywords',
                    'missingHighPriorityKeywords',
                    'tailoringNotes',
                  ],
                },
                eliteStrengthScore: { type: Type.INTEGER },
              },
              required: [
                'headline',
                'summary',
                'coreCompetencies',
                'experience',
                'projects',
                'jdMatch',
                'eliteStrengthScore',
              ],
            },
          },
        })
      );

      const parsed = JSON.parse((response.text ?? '{}').trim());
      const clamp100 = (n: unknown) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));

      const tailoredExperience = Array.isArray(parsed.experience)
        ? parsed.experience.slice(0, 10).map((item: Record<string, unknown>, idx: number) => {
            const orig = rawExp[idx] as Record<string, unknown> | undefined;
            return {
              id: typeof orig?.id === 'string' && orig.id ? orig.id : `exp_${Date.now()}_${idx}`,
              role: String(orig?.role || item.role || '').trim(),
              company: String(orig?.company || item.company || '').trim(),
              location: String(orig?.location || item.location || '').trim(),
              period: String(orig?.period || item.period || '').trim(),
              bullets: Array.isArray(item.bullets)
                ? item.bullets.map((b) => String(b).trim()).filter(Boolean).slice(0, 10)
                : [],
            };
          })
        : rawExp;

      const tailoredProjects = Array.isArray(parsed.projects)
        ? parsed.projects.slice(0, 6).map((item: Record<string, unknown>, idx: number) => {
            const orig = rawProj[idx] as Record<string, unknown> | undefined;
            return {
              id: typeof orig?.id === 'string' && orig.id ? orig.id : `proj_${Date.now()}_${idx}`,
              title: String(orig?.title || item.title || '').trim(),
              subtitle: String(item.subtitle || orig?.subtitle || '').trim(),
              link: String(orig?.link || item.link || '').trim(),
              bullets: Array.isArray(item.bullets)
                ? item.bullets.map((b) => String(b).trim()).filter(Boolean).slice(0, 8)
                : [],
            };
          })
        : rawProj;

      const jdMatch = {
        jobDescriptionExcerpt: cleanJd.slice(0, 4000),
        atsMatchScore: clamp100(parsed.jdMatch?.atsMatchScore),
        matchedKeywords: Array.isArray(parsed.jdMatch?.matchedKeywords)
          ? parsed.jdMatch.matchedKeywords
              .map((k: unknown) => String(k).trim())
              .filter(Boolean)
              .slice(0, 20)
          : [],
        missingHighPriorityKeywords: Array.isArray(parsed.jdMatch?.missingHighPriorityKeywords)
          ? parsed.jdMatch.missingHighPriorityKeywords
              .map((k: unknown) => String(k).trim())
              .filter(Boolean)
              .slice(0, 16)
          : [],
        tailoringNotes: Array.isArray(parsed.jdMatch?.tailoringNotes)
          ? parsed.jdMatch.tailoringNotes
              .map((n: unknown) => String(n).trim())
              .filter(Boolean)
              .slice(0, 8)
          : [],
        tailoredAt: new Date().toISOString(),
      };

      const updatedForgedData = {
        ...incomingForged,
        header: {
          ...incomingForged.header,
          headline: String(parsed.headline || incomingForged.header?.headline || cleanRole).trim(),
        },
        summary: String(parsed.summary || incomingForged.summary || '').trim(),
        coreCompetencies: Array.isArray(parsed.coreCompetencies)
          ? parsed.coreCompetencies
              .map((c: unknown) => String(c).trim())
              .filter(Boolean)
              .slice(0, 24)
          : incomingForged.coreCompetencies || [],
        experience: tailoredExperience,
        projects: tailoredProjects,
        eliteStrengthScore: 100,
        strengthBreakdown: {
          impactMetrics: 100,
          actionVerbs: 100,
          roleAlignment: 100,
          keywordCoverage: 100,
          clarityBrevity: 100,
          formattingHygiene: 100,
        },
        companyPovAudit: incomingForged.companyPovAudit,
        jdMatch,
      };

      const plainLines: string[] = [
        String(updatedForgedData.header?.fullName || '').trim(),
        String(updatedForgedData.header?.headline || '').trim(),
        [
          updatedForgedData.header?.email,
          updatedForgedData.header?.phone,
          updatedForgedData.header?.location,
          ...(Array.isArray(updatedForgedData.header?.links) ? updatedForgedData.header.links : []),
        ]
          .filter(Boolean)
          .join(' · '),
        '',
        'PROFESSIONAL SUMMARY',
        updatedForgedData.summary,
        '',
        'CORE COMPETENCIES',
        updatedForgedData.coreCompetencies.join(' · '),
      ];

      if (tailoredExperience.length > 0) {
        plainLines.push('', 'EXPERIENCE');
        for (const exp of tailoredExperience) {
          plainLines.push(
            `${exp.role}${exp.company ? ` — ${exp.company}` : ''}${exp.period ? ` (${exp.period})` : ''}`
          );
          for (const b of exp.bullets) plainLines.push(`- ${b}`);
        }
      }
      if (tailoredProjects.length > 0) {
        plainLines.push('', 'KEY PROJECTS');
        for (const proj of tailoredProjects) {
          plainLines.push(
            `${proj.title}${proj.subtitle ? ` — ${proj.subtitle}` : ''}${proj.link ? ` (${proj.link})` : ''}`
          );
          for (const b of proj.bullets) plainLines.push(`- ${b}`);
        }
      }

      res.json({
        jdMatch,
        forgedData: updatedForgedData,
        improvedResumeText: plainLines.join('\n').trim().slice(0, 16000),
      });
    } catch (err) {
      if (billed) {
        await refundAiQuota(req, res, 'resume_jd_tailor');
      }
      handleApiError(res, err);
    }
  });

  // 4. Interactive Module Drill Coaching
  app.post('/api/coach/module-feedback', async (req: AuthRequest, res) => {
    let billed = false;
    try {
      const { targetRole = '', moduleTitle = '', drillPrompt = '', userResponse = '' } = req.body ?? {};
      if (!String(userResponse).trim()) {
        res.status(400).json({ error: 'Please enter your response to the practice drill.' });
        return;
      }

      if (!(await enforceAiQuota(req, res, 'module_feedback'))) return;
      billed = true;

      const ai = getAiClient();
      const prompt = `Target Role: ${String(targetRole).slice(0, 120)}
Module: ${String(moduleTitle).slice(0, 160)}
Exercise Prompt: ${String(drillPrompt).slice(0, 500)}

Learner's Draft Submission:
"""
${String(userResponse).slice(0, 2500)}
"""

Evaluate their draft constructively with 2-3 specific strengths, 2-3 concrete refinements to elevate it to hiring-bar quality, and 1 immediate next action.`;

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: prompt,
        config: {
          systemInstruction:
            'You are a hands-on career transition coach giving concise, actionable critique on a learner exercise.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
              refinements: { type: Type.ARRAY, items: { type: Type.STRING } },
              nextAction: { type: Type.STRING },
            },
            required: ['strengths', 'refinements', 'nextAction'],
          },
        },
        })
      );

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json(parsed);
    } catch (err) {
      if (billed) {
        await refundAiQuota(req, res, 'module_feedback');
      }
      handleApiError(res, err);
    }
  });

  // 5. AI Mentor Match & Session Prep
  app.post('/api/coach/mentor-match', async (req: AuthRequest, res) => {
    let billed = false;
    try {
      const { targetRole = '', careerGoals = '', skillGaps = [], mentors = [] } = req.body ?? {};
      if (!Array.isArray(mentors) || mentors.length === 0) {
        res.status(400).json({ error: 'Mentor roster is required.' });
        return;
      }

      if (!(await enforceAiQuota(req, res, 'mentor_match'))) return;
      billed = true;

      const ai = getAiClient();
      const prompt = `Match this candidate with the single best mentor from the list below:
Candidate Target Role: ${String(targetRole).slice(0, 120) || 'Exploring options'}
Career Goals: ${String(careerGoals).slice(0, 600)}
Skill Gaps: ${Array.isArray(skillGaps) ? skillGaps.slice(0, 15).join(', ') : ''}

Available Mentors:
${mentors
  .map(
    (m: Record<string, unknown>) =>
      `- ID: ${m.id} | Name: ${m.name} | Role: ${m.role} | Specialties: ${Array.isArray(m.specialties) ? m.specialties.join(', ') : ''}`
  )
  .join('\n')}

Return the recommendedMentorId, a specific 2-sentence matchReason, and 3 concrete agenda topics for their first 1:1 session.`;

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: prompt,
        config: {
          systemInstruction: 'You are a mentorship program advisor matching candidates with industry practitioners.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              recommendedMentorId: { type: Type.STRING },
              matchReason: { type: Type.STRING },
              suggestedAgendaTopics: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['recommendedMentorId', 'matchReason', 'suggestedAgendaTopics'],
          },
        },
        })
      );

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json(parsed);
    } catch (err) {
      if (billed) {
        await refundAiQuota(req, res, 'mentor_match');
      }
      handleApiError(res, err);
    }
  });

  // 6. Decisions API: Calibrated Pivot Readiness & Track Triage (gemini-decision-1)
  app.post('/api/coach/decide-fit', async (req: AuthRequest, res) => {
    let billed = false;
    try {
      const {
        targetRole = '',
        currentRole = '',
        educationBackground = '',
        yearsExperience = 0,
        existingSkills = [],
        careerGoals = '',
        resumeExcerpt = '',
      } = req.body ?? {};

      const cleanTarget = String(targetRole).trim().slice(0, 120);
      if (!cleanTarget) {
        res.status(400).json({ error: 'Target role is required for readiness triage.' });
        return;
      }

      if (!(await enforceAiQuota(req, res, 'decide_fit'))) return;
      billed = true;

      const decisionsAi = getBetaAiClient();
      const candidatePayload = {
        targetRole: cleanTarget,
        currentRole: String(currentRole).slice(0, 120),
        educationBackground: String(educationBackground).slice(0, 200),
        yearsExperience: Number(yearsExperience) || 0,
        existingSkills: Array.isArray(existingSkills) ? existingSkills.slice(0, 25) : [],
        careerGoals: String(careerGoals).slice(0, 600),
        resumeExcerpt: String(resumeExcerpt).slice(0, 2500),
      };

      const rubricCriteria = [
        'Early exploration: minimal overlap with target domain requirements.',
        'Foundational pivot: transferable habits exist, but core domain artifacts are missing.',
        'Strong bridge candidate: multiple direct skills align and targeted prep closes gaps.',
        'Direct competitive match: background and evidence already meet target interview bar.',
      ];

      const result = await withRetry(() =>
        decisionsAi.decisions.create({
          model: 'gemini-decision-2',
          input: [{ type: 'text', text: JSON.stringify(candidatePayload) }],
          questions: {
            is_interview_ready: {
              type: 'noul',
              instructions:
                'Based on the candidate profile and resume excerpt, is this candidate ready to pass initial recruiter screens for targetRole right now?',
              criteria: {
                true_description: 'Demonstrates relevant core skills, domain terminology, and direct or adjacent experience for targetRole.',
                false_description: 'Needs foundational skill building, portfolio evidence, or resume reframing before applying broadly.',
              },
            },
            transition_track: {
              type: 'choice',
              instructions:
                'Which transition strategy best fits this candidate profile for reaching targetRole?',
              criteria: {
                bridge_role: 'Use an adjacent stepping-stone role to enter the target domain.',
                direct_application: 'Background is already aligned; refine positioning and apply directly.',
                portfolio_sprint: 'Skills transfer well, but needs 1-2 focused portfolio artifacts first.',
                upskill_first: 'Needs structured technical or domain upskilling before interviewing.',
              },
            },
            alignment_rubric: {
              type: 'score',
              instructions: 'Rate how strongly this candidate profile aligns with targetRole.',
              criteria: rubricCriteria,
            },
          },
        })
      );

      if (!result.answers) {
        res.status(400).json({
          error: 'Decision evaluation was blocked or returned no answers.',
          feedback: result.prompt_feedback,
        });
        return;
      }

      const readyAns = result.answers.is_interview_ready;
      const trackAns = result.answers.transition_track;
      const rubricAns = result.answers.alignment_rubric;

      const rubricScore = rubricAns?.type === 'score' ? rubricAns.score : 0;
      const topLevelIdx =
        rubricAns?.type === 'score'
          ? Object.entries(rubricAns.probabilities).sort(([, a], [, b]) => b - a)[0]?.[0]
          : undefined;

      res.json({
        interviewReadyProbability: readyAns?.type === 'noul' ? readyAns.noul : 0.5,
        interviewReadyConfidence: readyAns?.type === 'noul' ? readyAns.confidence : 0.5,
        recommendedTrack: trackAns?.type === 'choice' ? trackAns.choice : 'portfolio_sprint',
        trackConfidence: trackAns?.type === 'choice' ? trackAns.confidence : 0.5,
        trackProbabilities: trackAns?.type === 'choice' ? trackAns.probabilities : {},
        rubricScore,
        rubricMax: rubricCriteria.length - 1,
        rubricLabel:
          rubricAns?.type === 'score' && topLevelIdx
            ? rubricAns.legend[topLevelIdx] || rubricCriteria[0]
            : rubricCriteria[0],
        rubricConfidence: rubricAns?.type === 'score' ? rubricAns.confidence : 0.5,
      });
    } catch (err) {
      if (billed) {
        await refundAiQuota(req, res, 'decide_fit');
      }
      handleApiError(res, err);
    }
  });

  // 7. Semantic Search & Matching (gemini-embedding-2 + cosine similarity)
  app.post('/api/coach/semantic-match', async (req: AuthRequest, res) => {
    let billed = false;
    try {
      const { queryText = '', items = [] } = req.body ?? {};
      const cleanQuery = String(queryText).trim().slice(0, 1000);
      if (!cleanQuery) {
        res.status(400).json({ error: 'Search query text is required.' });
        return;
      }
      if (!Array.isArray(items) || items.length === 0) {
        res.status(400).json({ error: 'Items list is required.' });
        return;
      }

      if (!(await enforceAiQuota(req, res, 'semantic_match'))) return;
      billed = true;

      const limitedItems = items.slice(0, 20).map((item: Record<string, unknown>) => ({
        id: String(item.id ?? ''),
        text: String(item.text ?? '').slice(0, 800),
      }));

      const ai = getAiClient();
      const textsToEmbed = [cleanQuery, ...limitedItems.map((it) => it.text)];
      const embeddingResults = await Promise.all(
        textsToEmbed.map((text) =>
          withRetry(() =>
            ai.models.embedContent({
              model: 'gemini-embedding-2',
              contents: text,
            })
          )
        )
      );

      const queryVec = embeddingResults[0]?.embeddings?.[0]?.values ?? [];
      if (!queryVec.length) {
        throw new Error('Failed to compute query embedding.');
      }

      const ranked = limitedItems
        .map((item, idx) => {
          const itemVec = embeddingResults[idx + 1]?.embeddings?.[0]?.values ?? [];
          const sim = cosineSimilarity(queryVec, itemVec);
          return {
            id: item.id,
            similarity: Math.max(0, Math.min(1, sim)),
          };
        })
        .sort((a, b) => b.similarity - a.similarity);

      res.json({ matches: ranked });
    } catch (err) {
      if (billed) {
        await refundAiQuota(req, res, 'semantic_match');
      }
      handleApiError(res, err);
    }
  });

  // 8. Multi-Turn AI Career Coach Chatbot
  app.post('/api/coach/chat', async (req: AuthRequest, res) => {
    let billed = false;
    try {
      const {
        message = '',
        history = [],
        persona = 'Career Transition Strategist',
        modelMode = 'balanced',
        userContext = {},
      } = req.body ?? {};

      const cleanMsg = String(message).trim().slice(0, 2000);
      if (!cleanMsg) {
        res.status(400).json({ error: 'Message cannot be empty.' });
        return;
      }

      if (!(await enforceAiQuota(req, res, 'chat'))) return;
      billed = true;

      const ai = getAiClient();
      const selectedModel = modelMode === 'fast' ? FAST_MODEL_NAME : MODEL_NAME;

      const personaMap: Record<string, string> = {
        'Career Transition Strategist':
          'You are an analytical Career Transition Strategist helping students, graduates, and working professionals map transferable skills, design 90-day learning plans, and choose realistic pivot targets.',
        'Resume & Positioning Editor':
          'You are an executive Recruiter & Positioning Editor. Help reframe past bullets into target-role impact without inventing metrics.',
      };

      const roleInstruction = personaMap[String(persona)] || personaMap['Career Transition Strategist'];
      const ctx = userContext as Record<string, unknown>;
      const contextBlock = [
        ctx.currentRole ? `Current Role: ${String(ctx.currentRole).slice(0, 120)}` : '',
        ctx.targetRole ? `Target Role: ${String(ctx.targetRole).slice(0, 120)}` : '',
        Array.isArray(ctx.existingSkills) && ctx.existingSkills.length > 0
          ? `Skills: ${ctx.existingSkills.slice(0, 15).join(', ')}`
          : '',
      ]
        .filter(Boolean)
        .join(' | ');

      const formattedHistory = Array.isArray(history)
        ? history
            .slice(-16)
            .filter(
              (m: Record<string, unknown>) =>
                (m.role === 'user' || m.role === 'model') && typeof m.text === 'string'
            )
            .map((m: Record<string, unknown>) => ({
              role: m.role as 'user' | 'model',
              parts: [{ text: String(m.text).slice(0, 2000) }],
            }))
        : [];

      const chat = ai.chats.create({
        model: selectedModel,
        history: formattedHistory,
        config: {
          systemInstruction: `${roleInstruction}${contextBlock ? `\nCandidate Context: ${contextBlock}` : ''}\nKeep responses clear, actionable, and concise.`,
        },
      });

      const response = await withRetry(() => chat.sendMessage({ message: cleanMsg }));
      res.json({
        reply: response.text ?? '',
        modelUsed: selectedModel,
      });
    } catch (err) {
      if (billed) {
        await refundAiQuota(req, res, 'chat');
      }
      handleApiError(res, err);
    }
  });

  // 15. Salary Negotiation Strategy & Counter-Offer Playbook
  app.post('/api/coach/negotiation-playbook', async (req: AuthRequest, res) => {
    let billed = false;
    try {
      const {
        targetRole = '',
        currentRole = '',
        regionLabel = '',
        levelLabel = '',
        companyStageLabel = '',
        transferableSkills = [],
        roadmapProgressPercent = 0,
        offerBaseFormatted = '',
        offerTotalFormatted = '',
        medianTotalFormatted = '',
        counterBaseFormatted = '',
        signOnBridgeFormatted = '',
        leverageStatus = '',
        customNotes = '',
      } = req.body ?? {};

      const cleanTarget = String(targetRole).trim().slice(0, 120);
      if (cleanTarget.length < 2) {
        res.status(400).json({ error: 'Target transition role is required.' });
        return;
      }

      if (!(await enforceAiQuota(req, res, 'negotiation_playbook'))) return;
      billed = true;

      const ai = getAiClient();
      const prompt = `Build a practical, high-confidence salary negotiation playbook for a career transition candidate.

Context:
- Target Role: ${cleanTarget}
- Prior Role / Background: ${String(currentRole).slice(0, 120) || 'Career Switcher'}
- Region & Market Benchmark: ${String(regionLabel).slice(0, 120)}
- Target Level & Company Stage: ${String(levelLabel).slice(0, 80)} · ${String(companyStageLabel).slice(0, 80)}
- Transferable Strengths: ${Array.isArray(transferableSkills) ? transferableSkills.slice(0, 12).join(', ') : ''}
- Roadmap Completion Progress: ${Math.max(0, Math.min(100, Number(roadmapProgressPercent) || 0))}%
- Current / Initial Offer: Base ${String(offerBaseFormatted).slice(0, 40)} (Total Comp ${String(offerTotalFormatted).slice(0, 40)})
- Regional Market Median Total Comp: ${String(medianTotalFormatted).slice(0, 40)}
- Recommended Counter Base Anchor: ${String(counterBaseFormatted).slice(0, 40)}
- Year-1 Sign-On Bridge Equivalent: ${String(signOnBridgeFormatted).slice(0, 40)}
- Leverage Position: ${String(leverageStatus).slice(0, 100)}
- Candidate Notes / Specific Offer Details: ${String(customNotes).slice(0, 600) || 'None provided'}

Return:
1. strategySummary: 2 crisp sentences explaining the core positioning angle for a career switcher negotiating this package.
2. counterEmailDraft: A ready-to-send, polite, collaborative counter-offer email referencing their transferable leverage and the regional market anchor (${String(counterBaseFormatted).slice(0, 40)}) without sounding adversarial.
3. liveCallTalkTrack: 3-4 concise spoken bullet points for a recruiter compensation call.
4. ifBaseIsCappedFallback: A tight 2-3 sentence fallback script pivoting cleanly to a ${String(signOnBridgeFormatted).slice(0, 40)} sign-on bonus, 6-month comp review, or equity/L&D stipend if base salary bands are frozen.
5. objectionResponses: 2 likely recruiter objections (e.g., pivot background discount, band ceiling) paired with calibrated responses.`;

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: MODEL_NAME,
          contents: prompt,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            systemInstruction:
              'You are an executive compensation strategist advising career switchers. Produce realistic, collaborative, numbers-grounded scripts without fluff or aggressive ultimatums.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                strategySummary: { type: Type.STRING },
                counterEmailDraft: { type: Type.STRING },
                liveCallTalkTrack: { type: Type.ARRAY, items: { type: Type.STRING } },
                ifBaseIsCappedFallback: { type: Type.STRING },
                objectionResponses: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      objection: { type: Type.STRING },
                      response: { type: Type.STRING },
                    },
                    required: ['objection', 'response'],
                  },
                },
              },
              required: [
                'strategySummary',
                'counterEmailDraft',
                'liveCallTalkTrack',
                'ifBaseIsCappedFallback',
                'objectionResponses',
              ],
            },
          },
        })
      );

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json(parsed);
    } catch (err) {
      if (billed) {
        await refundAiQuota(req, res, 'negotiation_playbook');
      }
      handleApiError(res, err);
    }
  });

  // 16. Document Analysis, Structured Extraction & Grounded Q&A (PDF, Word, Excel, PowerPoint via inlineData)
  app.post('/api/coach/document-analyze', async (req: AuthRequest, res) => {
    let billed = false;
    try {
      const {
        fileName = 'document',
        mimeType = '',
        fileBase64 = '',
        question = '',
      } = req.body ?? {};

      const cleanBase64 = String(fileBase64).trim();
      const cleanName = path.basename(String(fileName || 'document')).slice(0, 200);
      const cleanQuestion = String(question).trim().slice(0, 800);

      if (!cleanBase64) {
        res.status(400).json({ error: 'Uploaded file content is required for document analysis.' });
        return;
      }

      const estimatedBytes = Math.ceil((cleanBase64.length * 3) / 4);
      if (estimatedBytes > 12 * 1024 * 1024) {
        res.status(400).json({ error: 'Please select a file smaller than 12 MB.' });
        return;
      }

      if (!(await enforceAiQuota(req, res, 'document_analyze'))) return;
      billed = true;

      const ext = path.extname(cleanName).toLowerCase();
      const MIME_BY_EXT: Record<string, string> = {
        '.pdf': 'application/pdf',
        '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        '.csv': 'text/csv',
        '.txt': 'text/plain',
        '.md': 'text/markdown',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.webp': 'image/webp',
      };
      const cleanMime = String(mimeType).split(';')[0].trim().toLowerCase();
      const resolvedMime = MIME_BY_EXT[ext] || (cleanMime && cleanMime !== 'application/octet-stream' ? cleanMime : '');

      const ai = getAiClient();
      const taskInstruction = cleanQuestion
        ? `Analyze the attached document "${cleanName}". Summarize its key points, extract up to 8 structured fields (label/value pairs like Candidate, Current Role, Years Experience, Core Skills, Metrics, Education, Target Domain), and directly answer this question grounded strictly in the file:\nQuestion: "${cleanQuestion}"`
        : `Analyze the attached document "${cleanName}". Provide a crisp 2-3 sentence summary, 4-6 key bullet takeaways, and up to 8 structured data fields (label/value pairs covering skills, roles, credentials, metrics, or tables found in the file).`;

      const schemaConfig = {
        systemInstruction:
          'You are an accurate career document analyst. Extract structured facts strictly from the provided file without inventing information.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            keyPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
            structuredData: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  label: { type: Type.STRING },
                  value: { type: Type.STRING },
                },
                required: ['label', 'value'],
              },
            },
            answer: { type: Type.STRING },
          },
          required: ['summary', 'keyPoints', 'structuredData', 'answer'],
        },
      };

      let responseText = '';
      const canTryInlineData =
        Boolean(resolvedMime) &&
        (resolvedMime === 'application/pdf' ||
          resolvedMime.includes('wordprocessingml') ||
          resolvedMime.includes('spreadsheetml') ||
          resolvedMime.includes('presentationml') ||
          resolvedMime.startsWith('image/') ||
          resolvedMime.startsWith('text/'));

      if (canTryInlineData) {
        try {
          const inlineRes = await withRetry(() =>
            ai.models.generateContent({
              model: MODEL_NAME,
              contents: {
                parts: [
                  { inlineData: { mimeType: resolvedMime, data: cleanBase64 } },
                  { text: taskInstruction },
                ],
              },
              config: schemaConfig,
            })
          );
          responseText = (inlineRes.text ?? '{}').trim();
        } catch (inlineErr) {
          const info = parseUpstreamError(inlineErr);
          if (info.retryable) throw inlineErr;
          // Fall through to structured local text parser for legacy/edge binary files
        }
      }

      if (!responseText) {
        const parsedDoc = await parseResumeDocument({
          fileName: cleanName,
          mimeType: cleanMime,
          base64Data: cleanBase64,
          ai,
          modelName: MODEL_NAME,
          withRetry,
          maxChars: 12000,
        });
        const textRes = await withRetry(() =>
          ai.models.generateContent({
            model: MODEL_NAME,
            contents: `${taskInstruction}\n\nDocument Content (${parsedDoc.detectedFormat}):\n"""\n${parsedDoc.extractedText}\n"""`,
            config: schemaConfig,
          })
        );
        responseText = (textRes.text ?? '{}').trim();
      }

      const parsed = JSON.parse(responseText);
      res.json(parsed);
    } catch (err) {
      if (billed) {
        await refundAiQuota(req, res, 'document_analyze');
      }
      handleApiError(res, err);
    }
  });

  // 17. Live Market & Role Search Grounding (Google Search tool + groundingChunks citations)
  app.post('/api/coach/market-search', async (req: AuthRequest, res) => {
    let billed = false;
    try {
      const { query = '', targetRole = '' } = req.body ?? {};
      const cleanQuery = String(query).trim().slice(0, 400);
      const cleanRole = String(targetRole).trim().slice(0, 120);

      if (!cleanQuery && !cleanRole) {
        res.status(400).json({ error: 'Please provide a search query or target role.' });
        return;
      }

      if (!(await enforceAiQuota(req, res, 'market_search'))) return;
      billed = true;

      const prompt = cleanQuery
        ? `Answer this career & job market question using up-to-date Google Search data${cleanRole ? ` (role context: ${cleanRole})` : ''}: ${cleanQuery}. Give practical, concise insights on current hiring demand, in-demand skills, certifications, and typical compensation.`
        : `Summarize current 2026 hiring market demand, top required skills, popular entry credentials, and salary trends for "${cleanRole}" using live web sources.`;

      const ai = getAiClient();
      let response;
      let groundedFallbackUsed = false;
      try {
        response = await ai.models.generateContent({
          model: MODEL_NAME,
          contents: prompt,
          config: {
            tools: [{ googleSearch: {} }],
            systemInstruction:
              'You are a labor market analyst providing grounded, concise, up-to-date job market briefs in clean plain text without excessive markdown.',
          },
        });
      } catch (searchErr) {
        const searchInfo = parseUpstreamError(searchErr);
        // Google Search grounding is unavailable on some free-tier keys (429 RESOURCE_EXHAUSTED);
        // degrade gracefully to a standard model market brief instead of failing.
        if (searchInfo.status === 429 || searchInfo.status === 403 || searchInfo.status === 400) {
          groundedFallbackUsed = true;
          response = await withRetry(() =>
            ai.models.generateContent({
              model: MODEL_NAME,
              contents: cleanQuery
                ? `Answer this career & job market question${cleanRole ? ` (role context: ${cleanRole})` : ''}: ${cleanQuery}. Give practical, concise insights on hiring demand, in-demand skills, certifications, and typical compensation ranges.`
                : `Summarize hiring market demand, top required skills, popular entry credentials, and typical salary trends for "${cleanRole}".`,
              config: {
                systemInstruction:
                  'You are a labor market analyst providing concise, structured career market briefs in clean plain text without excessive markdown. Do not fabricate URLs or live citations.',
              },
            })
          );
        } else {
          throw searchErr;
        }
      }

      const rawChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const seenUris = new Set<string>();
      const sources: Array<{ title: string; uri: string }> = [];
      for (const chunk of rawChunks) {
        const uri = chunk?.web?.uri;
        if (uri && !seenUris.has(uri)) {
          seenUris.add(uri);
          sources.push({
            title: chunk.web?.title || uri,
            uri,
          });
        }
      }

      res.json({
        answer: (response.text ?? '').trim(),
        sources: sources.slice(0, 8),
        grounded: !groundedFallbackUsed && sources.length > 0,
      });
    } catch (err) {
      if (billed) {
        await refundAiQuota(req, res, 'market_search');
      }
      handleApiError(res, err);
    }
  });

  // 17b. Lightweight User Feedback & Bug Report Intake (rate-limited, no AI quota cost)
  const feedbackRateMap = new Map<string, { count: number; resetAt: number }>();
  const FEEDBACK_WINDOW_MS = 15 * 60 * 1000;
  const FEEDBACK_MAX_PER_WINDOW = 5;

  app.post('/api/feedback', async (req: AuthRequest, res) => {
    try {
      const rateKey = req.user?.uid || extractClientIp(req) || 'anonymous';
      const now = Date.now();
      const bucket = feedbackRateMap.get(rateKey);
      if (bucket && now < bucket.resetAt && bucket.count >= FEEDBACK_MAX_PER_WINDOW) {
        res.status(429).json({
          error: 'Too many feedback submissions in a short period. Please try again in a few minutes.',
        });
        return;
      }

      const rawCategory = String(req.body?.category || 'general').trim().toLowerCase();
      const category =
        rawCategory === 'bug' || rawCategory === 'feature' ? rawCategory : 'general';
      const message = String(req.body?.message || '').trim();
      const page = String(req.body?.page || 'overview').trim().slice(0, 60);
      const contactEmail = String(req.body?.contactEmail || req.user?.email || '')
        .trim()
        .slice(0, 140);

      if (message.length < 10) {
        res.status(400).json({ error: 'Please include at least 10 characters describing your feedback or issue.' });
        return;
      }
      if (message.length > 2000) {
        res.status(400).json({ error: 'Feedback message must be 2,000 characters or fewer.' });
        return;
      }
      if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
        res.status(400).json({ error: 'Please enter a valid email address or leave it blank.' });
        return;
      }

      if (!bucket || now >= bucket.resetAt) {
        feedbackRateMap.set(rateKey, { count: 1, resetAt: now + FEEDBACK_WINDOW_MS });
      } else {
        bucket.count += 1;
      }

      // Prune stale buckets if map grows
      if (feedbackRateMap.size > 500) {
        for (const [k, v] of feedbackRateMap.entries()) {
          if (now >= v.resetAt) feedbackRateMap.delete(k);
        }
      }

      const referenceId = `RZM-${Date.now().toString(36).toUpperCase().slice(-6)}`;
      const receivedAt = new Date().toISOString();

      console.info(
        JSON.stringify({
          event: 'rezumix_user_feedback',
          referenceId,
          category,
          page,
          signedIn: Boolean(req.user?.uid),
          contactEmail: contactEmail || undefined,
          message: message.replace(/[\r\n]+/g, ' ').slice(0, 2000),
          receivedAt,
        })
      );

      res.json({ ok: true, referenceId, receivedAt });
    } catch {
      res.status(500).json({ error: 'Unable to submit feedback right now. Please try again shortly.' });
    }
  });

  // 18. Authenticated Cloud SQL Workspace Routes (Firebase ID Token + Drizzle PostgreSQL)
  app.get('/api/workspace', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      const displayName =
        typeof req.user!.name === 'string' && req.user!.name ? req.user!.name : 'Career Explorer';

      const profile = await getOrCreateUserProfile(uid, email, displayName);
      const [userRoadmaps, userReviews, userMentorSessions, quota] =
        await Promise.all([
          listRoadmapsForUid(uid),
          listResumeReviewsForUid(uid),
          listMentorSessionsForUid(uid),
          getDailyQuotaStatus({ uid, clientIp: extractClientIp(req) }),
        ]);

      setQuotaHeaders(res, quota);

      res.json({
        profile,
        roadmaps: userRoadmaps,
        resumeReviews: userReviews,
        mentorSessions: userMentorSessions,
        quota,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to load workspace.';
      res.status(500).json({ error: message });
    }
  });

  app.delete('/api/workspace/account', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      await deleteUserAccountData(uid);
      res.json({ ok: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to delete account data.';
      res.status(500).json({ error: message });
    }
  });

  app.put('/api/workspace/profile', requireAuth, async (req: AuthRequest, res) => {
    try {
      const body = req.body;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ error: 'Invalid profile payload.' });
        return;
      }
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      const profile = await updateUserProfileRecord(uid, email, body);
      res.json({ profile });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to save profile.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/workspace/roadmaps', requireAuth, async (req: AuthRequest, res) => {
    try {
      const body = req.body ?? {};
      if (!String(body.targetRole ?? '').trim() || !Array.isArray(body.modules)) {
        res.status(400).json({ error: 'Target role and roadmap modules list are required.' });
        return;
      }
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      const roadmap = await createRoadmapForUid(uid, email, body);
      res.status(201).json({ roadmap });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to create roadmap.';
      res.status(500).json({ error: message });
    }
  });

  app.patch('/api/workspace/roadmaps/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const roadmapId = String(req.params.id || '').trim();
      if (!roadmapId) {
        res.status(400).json({ error: 'Roadmap ID is required.' });
        return;
      }
      const { modules, status = 'active' } = req.body ?? {};
      if (!Array.isArray(modules)) {
        res.status(400).json({ error: 'Roadmap modules must be an array.' });
        return;
      }
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      const ok = await updateRoadmapProgressForUid(
        uid,
        email,
        roadmapId,
        modules,
        status === 'completed' || status === 'archived' ? status : 'active'
      );
      if (!ok) {
        res.status(404).json({ error: 'Roadmap not found.' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to update roadmap.';
      res.status(500).json({ error: message });
    }
  });

  app.delete('/api/workspace/roadmaps/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const roadmapId = String(req.params.id || '').trim();
      if (!roadmapId) {
        res.status(400).json({ error: 'Roadmap ID is required.' });
        return;
      }
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      const ok = await deleteRoadmapForUid(uid, email, roadmapId);
      if (!ok) {
        res.status(404).json({ error: 'Roadmap not found.' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to delete roadmap.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/workspace/resume-reviews', requireAuth, async (req: AuthRequest, res) => {
    try {
      const body = req.body ?? {};
      if (String(body.targetRole ?? '').trim().length < 2 || String(body.resumeExcerpt ?? '').trim().length < 10) {
        res.status(400).json({ error: 'Target role and resume excerpt are required.' });
        return;
      }
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      const review = await createResumeReviewForUid(uid, email, body);
      res.status(201).json({ review });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to save resume review.';
      res.status(500).json({ error: message });
    }
  });

  app.patch('/api/workspace/resume-reviews/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const reviewId = String(req.params.id || '').trim();
      if (!reviewId) {
        res.status(400).json({ error: 'Resume review ID is required.' });
        return;
      }
      const body = req.body ?? {};
      const hasValidForgedData =
        body.forgedData !== undefined &&
        typeof body.forgedData === 'object' &&
        body.forgedData !== null &&
        !Array.isArray(body.forgedData);
      const hasValidScore =
        typeof body.projectedScore === 'number' && Number.isFinite(body.projectedScore);

      const updates = {
        improvedResumeText:
          typeof body.improvedResumeText === 'string' ? body.improvedResumeText : undefined,
        projectedScore: hasValidScore ? body.projectedScore : undefined,
        positioningHeadline:
          typeof body.positioningHeadline === 'string' ? body.positioningHeadline : undefined,
        forgedData: hasValidForgedData ? body.forgedData : undefined,
      };

      if (
        updates.improvedResumeText === undefined &&
        updates.projectedScore === undefined &&
        updates.positioningHeadline === undefined &&
        updates.forgedData === undefined
      ) {
        res.status(400).json({ error: 'Provide at least one valid field to update.' });
        return;
      }

      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      const ok = await updateResumeReviewForUid(uid, email, reviewId, updates);
      if (!ok) {
        res.status(404).json({ error: 'Resume review not found.' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to update resume review.';
      res.status(500).json({ error: message });
    }
  });

  app.delete('/api/workspace/resume-reviews/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const reviewId = String(req.params.id || '').trim();
      if (!reviewId) {
        res.status(400).json({ error: 'Resume review ID is required.' });
        return;
      }
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      const ok = await deleteResumeReviewForUid(uid, email, reviewId);
      if (!ok) {
        res.status(404).json({ error: 'Resume review not found.' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to delete resume review.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/workspace/mentor-sessions', requireAuth, async (req: AuthRequest, res) => {
    try {
      const body = req.body ?? {};
      if (
        !String(body.mentorId ?? '').trim() ||
        !String(body.mentorName ?? '').trim() ||
        !String(body.scheduledDate ?? '').trim() ||
        !String(body.scheduledSlot ?? '').trim() ||
        String(body.topic ?? '').trim().length < 3
      ) {
        res.status(400).json({ error: 'Mentor, date, time slot, and topic (>= 3 chars) are required.' });
        return;
      }
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      const session = await createMentorSessionForUid(uid, email, body);
      res.status(201).json({ session });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to book mentor session.';
      res.status(500).json({ error: message });
    }
  });

  app.patch('/api/workspace/mentor-sessions/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const sessionId = String(req.params.id || '').trim();
      if (!sessionId) {
        res.status(400).json({ error: 'Mentor session ID is required.' });
        return;
      }
      const { status, topic, notes } = req.body ?? {};
      if (
        status !== undefined &&
        status !== 'completed' &&
        status !== 'cancelled'
      ) {
        res.status(400).json({ error: 'Invalid mentor session status.' });
        return;
      }
      if (typeof topic === 'string' && topic.trim().length < 3) {
        res.status(400).json({ error: 'Session topic must be at least 3 characters.' });
        return;
      }
      if (status === undefined && typeof topic !== 'string' && typeof notes !== 'string') {
        res.status(400).json({ error: 'No valid update fields supplied.' });
        return;
      }
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      const ok = await updateMentorSessionForUid(uid, email, sessionId, {
        status,
        topic,
        notes,
      });
      if (!ok) {
        res.status(404).json({ error: 'Mentor session not found.' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to update mentor session.';
      res.status(500).json({ error: message });
    }
  });

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  const httpServer = createServer(app);

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: { server: httpServer, path: '/__vite_ws' },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  // 9. Live API WebSocket Bridge (gemini-4-live)
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (request, socket, head) => {
    try {
      const reqUrl = new URL(request.url || '/', 'http://localhost');
      if (reqUrl.pathname === '/api/live') {
        const originAllowed = isAllowedOrigin(
          request.headers.origin,
          request.headers.host,
          request.headers['x-forwarded-host']
        );
        if (!originAllowed) {
          socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
          socket.destroy();
          return;
        }
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request);
        });
        return;
      }
      if (reqUrl.pathname === '/__vite_ws') {
        return;
      }
    } catch {
      // Fall through to destroy unhandled upgrade requests
    }
    socket.destroy();
  });

  wss.on('connection', (clientWs: WebSocket, req) => {
    let closed = false;
    let liveSession: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let sessionPromise: ReturnType<GoogleGenAI['live']['connect']> | null = null;
    let sessionInitStarted = false;
    let billedLive = false;
    let billedUid: string | undefined;
    const clientIp = (
      (typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0].trim()
        : undefined) ||
      req.socket.remoteAddress ||
      'unknown'
    ).slice(0, 64);

    const pingInterval = setInterval(() => {
      if (clientWs.readyState === clientWs.OPEN) {
        clientWs.ping();
      }
    }, 25000);

    let liveAi: GoogleGenAI;
    try {
      liveAi = getBetaAiClient();
    } catch (err) {
      clearInterval(pingInterval);
      const { message } = parseUpstreamError(err);
      if (clientWs.readyState === clientWs.OPEN) {
        clientWs.send(JSON.stringify({ error: message }));
        clientWs.close();
      }
      return;
    }

    const url = new URL(req.url || '/api/live', 'http://localhost');
    const voiceName = (url.searchParams.get('voice') || 'Zephyr').slice(0, 40);
    const targetRole = (url.searchParams.get('targetRole') || '').slice(0, 120);

    const systemInstruction = `You are a warm, practical Rezumix Voice Coach conducting a live career transition coaching session.${
      targetRole ? ` The candidate is pivoting toward ${targetRole}.` : ''
    } Keep spoken replies concise, conversational, and actionable.`;

    const startLiveBridge = async (authToken?: string): Promise<void> => {
      if (sessionInitStarted || closed) return;
      sessionInitStarted = true;

      try {
        const decoded = await verifyOptionalIdToken(authToken);
        billedUid = decoded?.uid;
        const quotaResult = await consumeDailyQuota({
          uid: billedUid,
          email: decoded?.email,
          displayName: typeof decoded?.name === 'string' ? decoded.name : undefined,
          clientIp,
          feature: 'live_voice',
          cost: 2,
        });

        if (!quotaResult.allowed) {
          if (!closed && clientWs.readyState === clientWs.OPEN) {
            clientWs.send(
              JSON.stringify({
                error: `Daily AI limit reached (${quotaResult.quota.used}/${quotaResult.quota.limit} credits used). Live Voice uses 2 credits per session. Switch to saved tools or wait for reset.`,
                code: 'DAILY_QUOTA_EXCEEDED',
                quota: quotaResult.quota,
              })
            );
            clientWs.close(1008, 'Daily quota exceeded');
          }
          return;
        }

        billedLive = true;
        if (!closed && clientWs.readyState === clientWs.OPEN) {
          clientWs.send(JSON.stringify({ quota: quotaResult.quota }));
        }

        sessionPromise = liveAi.live.connect({
          model: 'gemini-4-live',
          config: {
            responseModalities: [Modality.AUDIO],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
            systemInstruction,
          },
          callbacks: {
            onopen: () => {
              if (!closed && clientWs.readyState === clientWs.OPEN) {
                clientWs.send(JSON.stringify({ ready: true }));
              }
            },
            onmessage: (message: LiveServerMessage) => {
              if (closed || clientWs.readyState !== clientWs.OPEN) return;
              const content = message.serverContent;
              if (content?.inputTranscription?.text) {
                clientWs.send(
                  JSON.stringify({ inputTranscript: content.inputTranscription.text })
                );
              }
              if (content?.outputTranscription?.text) {
                clientWs.send(
                  JSON.stringify({ outputTranscript: content.outputTranscription.text })
                );
              }
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
                }
              }
              if (content?.interrupted) {
                clientWs.send(JSON.stringify({ interrupted: true }));
              }
              if (content?.turnComplete) {
                clientWs.send(JSON.stringify({ turnComplete: true }));
              }
            },
            onerror: (err: unknown) => {
              const { message } = parseUpstreamError(err);
              if (!closed && clientWs.readyState === clientWs.OPEN) {
                clientWs.send(JSON.stringify({ error: message || 'Live API session error' }));
              }
            },
            onclose: () => {
              if (!closed && clientWs.readyState === clientWs.OPEN) {
                clientWs.close();
              }
            },
          },
        });

        const session = await sessionPromise;
        if (closed) {
          try {
            session.close();
          } catch {
            // Ignore close errors
          }
          return;
        }
        liveSession = session;
      } catch (err) {
        if (billedLive) {
          billedLive = false;
          await refundDailyQuota({ uid: billedUid, clientIp, feature: 'live_voice', cost: 2 });
        }
        const { message } = parseUpstreamError(err);
        console.error('Live API connection error:', message);
        if (!closed && clientWs.readyState === clientWs.OPEN) {
          clientWs.send(JSON.stringify({ error: message || 'Unable to connect to Gemini Live API.' }));
          clientWs.close();
        }
      }
    };

    // Start live bridge shortly after connection if client did not send explicit init frame
    const autoInitTimer = setTimeout(() => {
      if (!closed && !sessionInitStarted) {
        void startLiveBridge();
      }
    }, 350);

    clientWs.on('message', (raw) => {
      if (closed) return;
      try {
        const parsed = JSON.parse(raw.toString()) as {
          type?: string;
          authToken?: string;
          audio?: string;
          text?: string;
          ping?: boolean;
        };
        if (parsed.ping) {
          if (clientWs.readyState === clientWs.OPEN) {
            clientWs.send(JSON.stringify({ pong: true }));
          }
          return;
        }
        if (parsed.type === 'init' || parsed.authToken !== undefined) {
          clearTimeout(autoInitTimer);
          void startLiveBridge(parsed.authToken);
          return;
        }
        if (!parsed.audio && !parsed.text) return;

        if (!sessionInitStarted) {
          clearTimeout(autoInitTimer);
          void startLiveBridge();
        }

        if (!sessionPromise) return;
        void sessionPromise
          .then((session) => {
            if (closed) return;
            if (parsed.audio) {
              session.sendRealtimeInput({
                audio: { data: parsed.audio, mimeType: 'audio/pcm;rate=16000' },
              });
            } else if (parsed.text) {
              session.sendClientContent({
                turns: [{ role: 'user', parts: [{ text: String(parsed.text).slice(0, 2000) }] }],
                turnComplete: true,
              });
            }
          })
          .catch(() => {
            // Connection rejection handled above
          });
      } catch {
        // Ignore malformed client frames
      }
    });

    const cleanupConnection = () => {
      if (closed) return;
      closed = true;
      clearTimeout(autoInitTimer);
      clearInterval(pingInterval);
      try {
        liveSession?.close();
      } catch {
        // Ignore close errors
      }
      liveSession = null;
    };

    clientWs.on('close', cleanupConnection);
    clientWs.on('error', cleanupConnection);
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Rezumix running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
