import { ForgedResumeData } from '../types/career';

export interface OnePageDensityPreset {
  level: 0 | 1 | 2;
  label: 'Standard' | 'Compact' | 'Sharp Fit';
  marginX: number;
  marginY: number;
  nameSize: number;
  nameLineHeight: number;
  headlineSize: number;
  headlineLineHeight: number;
  contactSize: number;
  contactLineHeight: number;
  sectionSize: number;
  sectionGapBefore: number;
  sectionGapAfter: number;
  roleSize: number;
  roleLineHeight: number;
  bodySize: number;
  bodyLineHeight: number;
  metaSize: number;
  metaLineHeight: number;
  itemGap: number;
  bulletGap: number;
  headerGapAfter: number;
  // CSS preview tokens (mirroring PDF typography proportions)
  cssPadClass: string;
  cssSectionGapClass: string;
  cssItemGapClass: string;
  cssBodyTextClass: string;
  cssHeadingTextClass: string;
  cssNameTextClass: string;
}

export const ONE_PAGE_DENSITY_PRESETS: readonly OnePageDensityPreset[] = [
  {
    level: 0,
    label: 'Standard',
    marginX: 38,
    marginY: 32,
    nameSize: 17.5,
    nameLineHeight: 19,
    headlineSize: 10,
    headlineLineHeight: 13,
    contactSize: 8.6,
    contactLineHeight: 11,
    sectionSize: 9.2,
    sectionGapBefore: 8,
    sectionGapAfter: 9,
    roleSize: 9.8,
    roleLineHeight: 12.6,
    bodySize: 9.5,
    bodyLineHeight: 12.6,
    metaSize: 8.5,
    metaLineHeight: 11,
    itemGap: 5,
    bulletGap: 1.4,
    headerGapAfter: 8,
    cssPadClass: 'p-6 sm:p-8',
    cssSectionGapClass: 'space-y-3.5',
    cssItemGapClass: 'space-y-2.5',
    cssBodyTextClass: 'text-[11.5px] leading-[1.38]',
    cssHeadingTextClass: 'text-[10px]',
    cssNameTextClass: 'text-xl',
  },
  {
    level: 1,
    label: 'Compact',
    marginX: 34,
    marginY: 28,
    nameSize: 16.5,
    nameLineHeight: 17.8,
    headlineSize: 9.6,
    headlineLineHeight: 12.2,
    contactSize: 8.4,
    contactLineHeight: 10.5,
    sectionSize: 9.0,
    sectionGapBefore: 6.5,
    sectionGapAfter: 7.5,
    roleSize: 9.5,
    roleLineHeight: 11.9,
    bodySize: 9.2,
    bodyLineHeight: 11.9,
    metaSize: 8.3,
    metaLineHeight: 10.5,
    itemGap: 3.8,
    bulletGap: 1.0,
    headerGapAfter: 6.5,
    cssPadClass: 'p-5 sm:p-7',
    cssSectionGapClass: 'space-y-2.5',
    cssItemGapClass: 'space-y-2',
    cssBodyTextClass: 'text-[11px] leading-[1.32]',
    cssHeadingTextClass: 'text-[9.5px]',
    cssNameTextClass: 'text-[19px]',
  },
  {
    level: 2,
    label: 'Sharp Fit',
    marginX: 30,
    marginY: 24,
    nameSize: 15.5,
    nameLineHeight: 16.6,
    headlineSize: 9.3,
    headlineLineHeight: 11.6,
    contactSize: 8.2,
    contactLineHeight: 10,
    sectionSize: 8.8,
    sectionGapBefore: 5,
    sectionGapAfter: 6.5,
    roleSize: 9.2,
    roleLineHeight: 11.2,
    bodySize: 9.0,
    bodyLineHeight: 11.2,
    metaSize: 8.1,
    metaLineHeight: 10,
    itemGap: 2.8,
    bulletGap: 0.6,
    headerGapAfter: 5.5,
    cssPadClass: 'p-4 sm:p-6',
    cssSectionGapClass: 'space-y-2',
    cssItemGapClass: 'space-y-1.5',
    cssBodyTextClass: 'text-[10.5px] leading-[1.26]',
    cssHeadingTextClass: 'text-[9px]',
    cssNameTextClass: 'text-[18px]',
  },
];

export function isA4RegionFormat(regionFormat: string): boolean {
  const lower = (regionFormat || '').toLowerCase();
  return lower.includes('a4') || lower.includes('india') || lower.includes('europe') || lower.includes('uk');
}

const LEADING_FILLER_REPLACEMENTS: Array<[RegExp, string]> = [
  [/^(?:was\s+)?(?:primarily\s+)?responsible\s+for\s+(?:the\s+)?/i, 'Led '],
  [/^duties\s+included\s+/i, 'Delivered '],
  [/^tasked\s+with\s+/i, 'Executed '],
  [/^successfully\s+/i, ''],
  [/^effectively\s+/i, ''],
  [/^proactively\s+/i, ''],
  [/^helped\s+(?:to\s+)?/i, 'Supported '],
  [/^assisted\s+(?:with|in)\s+/i, 'Supported '],
  [/^worked\s+closely\s+with\s+/i, 'Partnered with '],
];

const INLINE_FILLER_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bin\s+order\s+to\b/gi, 'to'],
  [/\ba\s+wide\s+variety\s+of\b/gi, 'diverse'],
  [/\bon\s+a\s+daily\s+basis\b/gi, 'daily'],
  [/\bon\s+a\s+weekly\s+basis\b/gi, 'weekly'],
  [/\bvarious\s+different\b/gi, 'multiple'],
  [/\bclosely\s+with\s+cross-functional\s+teams\b/gi, 'cross-functionally'],
  [/\bwith\s+the\s+goal\s+of\b/gi, 'to'],
  [/\butilizing\b/gi, 'using'],
  [/\butilized\b/gi, 'used'],
  [/\bleveraging\b/gi, 'using'],
  [/\bleveraged\b/gi, 'used'],
];

const STRONG_ACTION_VERB_REGEX =
  /^(accelerated|architected|automated|built|consolidated|cut|delivered|designed|developed|drove|eliminated|engineered|expanded|grew|implemented|improved|increased|launched|led|migrated|modernized|negotiated|optimized|orchestrated|owned|partnered|pioneered|rebuilt|redesigned|reduced|scaled|shipped|spearheaded|streamlined|transformed|triaged|unified)\b/i;

const METRIC_SIGNAL_REGEX =
  /(\d+%|\$\s?\d|₹\s?\d|€\s?\d|£\s?\d|\binr\s?\d|\b\d+(?:\.\d+)?[kmbx+]\b|\b\d+\s*(?:hours?|hrs?|days?|weeks?|months?|engineers?|users?|customers?|accounts?|clients?|teams?|services?|pipelines?)\b)/i;

const GROUNDING_PLACEHOLDER_REGEX = /\[(?:Add|Confirm|Insert|Specify|X%)[^\]]*\]/i;

export function sharpenBulletText(raw: string, maxChars?: number): string {
  let text = (raw || '').replace(/\s+/g, ' ').trim();
  if (!text) return '';

  for (const [pattern, replacement] of LEADING_FILLER_REPLACEMENTS) {
    text = text.replace(pattern, replacement);
  }
  for (const [pattern, replacement] of INLINE_FILLER_REPLACEMENTS) {
    text = text.replace(pattern, replacement);
  }

  text = text.replace(/\s{2,}/g, ' ').trim();
  if (text.length > 0) {
    text = text[0].toUpperCase() + text.slice(1);
  }

  if (maxChars && text.length > maxChars) {
    // Preserve any bracketed grounding placeholder intact when trimming
    const placeholderMatch = text.match(GROUNDING_PLACEHOLDER_REGEX);
    if (placeholderMatch && placeholderMatch.index !== undefined) {
      const endOfPlaceholder = placeholderMatch.index + placeholderMatch[0].length;
      if (endOfPlaceholder <= maxChars + 18) {
        const sliced = text.slice(0, Math.max(maxChars, endOfPlaceholder));
        text = trimAtCleanBoundary(sliced);
      } else {
        text = trimAtCleanBoundary(text.slice(0, maxChars));
      }
    } else {
      text = trimAtCleanBoundary(text.slice(0, maxChars));
    }
  }

  return text;
}

function trimAtCleanBoundary(raw: string): string {
  const cleaned = raw.trim().replace(/[,;:\-–—]+$/, '').trim();
  if (cleaned.length < 24) return cleaned;

  // Prefer ending at a complete sentence if near the end
  const lastSentence = Math.max(cleaned.lastIndexOf('. '), cleaned.lastIndexOf('; '));
  if (lastSentence >= cleaned.length * 0.62) {
    return cleaned.slice(0, lastSentence + 1).replace(/;$/, '.').trim();
  }

  // Otherwise end on a clean word boundary without leaving dangling prepositions
  const lastSpace = cleaned.lastIndexOf(' ');
  const candidate = (lastSpace > cleaned.length * 0.7 ? cleaned.slice(0, lastSpace) : cleaned)
    .replace(/[\s,;:\-–—]+(?:and|or|to|with|for|of|in|by|the|a|an)$/i, '')
    .replace(/[,;:\-–—]+$/, '')
    .trim();

  if (!candidate) return cleaned;
  return /[.!?]$/.test(candidate) ? candidate : `${candidate}.`;
}

function tokenizeNormalized(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9%]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);
  return new Set(words);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const tok of a) {
    if (b.has(tok)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union > 0 ? intersection / union : 0;
}

function scoreBulletImpact(bullet: string, competencyTerms: Set<string>): number {
  let score = 0;
  if (METRIC_SIGNAL_REGEX.test(bullet)) score += 6;
  if (STRONG_ACTION_VERB_REGEX.test(bullet)) score += 2.5;
  if (bullet.length >= 45 && bullet.length <= 165) score += 1.5;
  if (GROUNDING_PLACEHOLDER_REGEX.test(bullet)) score += 1;

  const lower = bullet.toLowerCase();
  let skillHits = 0;
  for (const term of competencyTerms) {
    if (term.length >= 2 && lower.includes(term)) {
      skillHits += 1;
      if (skillHits >= 3) break;
    }
  }
  score += skillHits * 1.2;
  return score;
}

function deduplicateAndRankBullets(
  bullets: string[],
  competencyTerms: Set<string>,
  maxCount: number,
  maxChars?: number
): { kept: string[]; prunedCount: number; shortenedCount: number } {
  let shortenedCount = 0;
  const sharpened: string[] = [];
  for (const raw of bullets) {
    const normalizedOrig = (raw || '').replace(/\s+/g, ' ').trim();
    if (!normalizedOrig) continue;
    const next = sharpenBulletText(normalizedOrig, maxChars);
    if (!next) continue;
    if (next.length + 6 < normalizedOrig.length) {
      shortenedCount += 1;
    }
    sharpened.push(next);
  }

  if (sharpened.length === 0) return { kept: [], prunedCount: 0, shortenedCount: 0 };

  // Deduplicate overlapping points while keeping the stronger/higher-metric version
  const deduped: Array<{ text: string; index: number; score: number; tokens: Set<string> }> = [];
  for (let i = 0; i < sharpened.length; i += 1) {
    const text = sharpened[i];
    const tokens = tokenizeNormalized(text);
    const score = scoreBulletImpact(text, competencyTerms);
    const dupIdx = deduped.findIndex((existing) => jaccardSimilarity(existing.tokens, tokens) >= 0.72);
    if (dupIdx >= 0) {
      if (score > deduped[dupIdx].score) {
        deduped[dupIdx] = { text, index: deduped[dupIdx].index, score, tokens };
      }
    } else {
      deduped.push({ text, index: i, score, tokens });
    }
  }

  if (deduped.length <= maxCount) {
    return {
      kept: deduped.map((item) => item.text),
      prunedCount: Math.max(0, sharpened.length - deduped.length),
      shortenedCount,
    };
  }

  // Pick top N by impact score, then restore original chronological/logical order
  const selected = [...deduped]
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, maxCount)
    .sort((a, b) => a.index - b.index)
    .map((item) => item.text);

  return {
    kept: selected,
    prunedCount: Math.max(0, sharpened.length - selected.length),
    shortenedCount,
  };
}

interface TrimStageSpec {
  summaryMaxChars: number | undefined;
  maxCompetencies: number;
  maxLinks: number;
  maxRoles: number;
  primaryRoleBullets: number;
  secondaryRoleBullets: number;
  bulletMaxChars: number | undefined;
  maxProjects: number;
  projectBullets: number;
  maxEducation: number;
  keepEducationDetails: boolean;
  maxCertifications: number;
}

const TRIM_STAGE_SPECS: readonly TrimStageSpec[] = [
  // Stage 0: Pure cleanup & deduplication only — keep all items intact
  {
    summaryMaxChars: undefined,
    maxCompetencies: 18,
    maxLinks: 3,
    maxRoles: 10,
    primaryRoleBullets: 8,
    secondaryRoleBullets: 6,
    bulletMaxChars: undefined,
    maxProjects: 6,
    projectBullets: 4,
    maxEducation: 5,
    keepEducationDetails: true,
    maxCertifications: 8,
  },
  // Stage 1: Recruiter 1-page standard — crisp 3-4 bullets per role, 1-2 lines each
  {
    summaryMaxChars: 270,
    maxCompetencies: 14,
    maxLinks: 2,
    maxRoles: 5,
    primaryRoleBullets: 4,
    secondaryRoleBullets: 3,
    bulletMaxChars: 175,
    maxProjects: 3,
    projectBullets: 2,
    maxEducation: 3,
    keepEducationDetails: true,
    maxCertifications: 5,
  },
  // Stage 2: Focused executive 1-page — top 4 roles, top 2 projects
  {
    summaryMaxChars: 215,
    maxCompetencies: 12,
    maxLinks: 2,
    maxRoles: 4,
    primaryRoleBullets: 3,
    secondaryRoleBullets: 2,
    bulletMaxChars: 155,
    maxProjects: 2,
    projectBullets: 2,
    maxEducation: 2,
    keepEducationDetails: true,
    maxCertifications: 4,
  },
  // Stage 3: High-signal 1-page — top 3 roles, concise 1-2 line bullets
  {
    summaryMaxChars: 175,
    maxCompetencies: 10,
    maxLinks: 2,
    maxRoles: 3,
    primaryRoleBullets: 3,
    secondaryRoleBullets: 2,
    bulletMaxChars: 140,
    maxProjects: 2,
    projectBullets: 1,
    maxEducation: 2,
    keepEducationDetails: false,
    maxCertifications: 3,
  },
  // Stage 4: Ultra-sharp 1-page — top 3 roles (2 bullets each), top 1 project
  {
    summaryMaxChars: 145,
    maxCompetencies: 9,
    maxLinks: 1,
    maxRoles: 3,
    primaryRoleBullets: 2,
    secondaryRoleBullets: 2,
    bulletMaxChars: 128,
    maxProjects: 1,
    projectBullets: 1,
    maxEducation: 1,
    keepEducationDetails: false,
    maxCertifications: 2,
  },
  // Stage 5: Heavy dossier squeeze — top 2 roles, top 1 project
  {
    summaryMaxChars: 120,
    maxCompetencies: 8,
    maxLinks: 1,
    maxRoles: 2,
    primaryRoleBullets: 2,
    secondaryRoleBullets: 2,
    bulletMaxChars: 118,
    maxProjects: 1,
    projectBullets: 1,
    maxEducation: 1,
    keepEducationDetails: false,
    maxCertifications: 2,
  },
  // Stage 6: Extreme input safeguard — guarantees strict 1-page fit on any dataset
  {
    summaryMaxChars: 105,
    maxCompetencies: 6,
    maxLinks: 1,
    maxRoles: 2,
    primaryRoleBullets: 1,
    secondaryRoleBullets: 1,
    bulletMaxChars: 110,
    maxProjects: 0,
    projectBullets: 0,
    maxEducation: 1,
    keepEducationDetails: false,
    maxCertifications: 1,
  },
];

export interface CondensedResumeResult {
  data: ForgedResumeData;
  trimStage: number;
  bulletsPruned: number;
  bulletsShortened: number;
  rolesTrimmed: number;
  projectsTrimmed: number;
}

export function buildManualTrimSuggestions(source: ForgedResumeData): string[] {
  const suggestions: string[] = [];
  if (source.summary.trim().length > 260) {
    suggestions.push('Shorten Professional Summary to 2–3 crisp lines');
  }
  const heavyRoles = source.experience.filter((e) => e.bullets.length > 4);
  if (heavyRoles.length > 0) {
    suggestions.push(
      `Trim extra bullets in Experience (${heavyRoles.length} role${heavyRoles.length === 1 ? '' : 's'} have 5+ bullets)`
    );
  } else if (source.experience.length > 3) {
    suggestions.push(`Keep only your top 3 most relevant roles (currently ${source.experience.length})`);
  }
  if (source.projects.length > 1) {
    suggestions.push(`Trim Key Projects from ${source.projects.length} entries to your strongest 1`);
  }
  if (source.certifications.length > 2) {
    suggestions.push(`Limit Certifications (${source.certifications.length}) to your top 2`);
  }
  if (source.coreCompetencies.length > 12) {
    suggestions.push(`Trim Core Competencies (${source.coreCompetencies.length}) to your 8–10 strongest role skills`);
  }
  if (suggestions.length === 0) {
    suggestions.push('Shorten long multi-line bullets to 1–2 crisp lines each in Section Editor');
  }
  return suggestions.slice(0, 3);
}

export function condenseResumeForOnePage(
  source: ForgedResumeData,
  trimStage: number
): CondensedResumeResult {
  const stageIndex = Math.max(0, Math.min(TRIM_STAGE_SPECS.length - 1, trimStage));
  const spec = TRIM_STAGE_SPECS[stageIndex];

  // Deduplicate competencies case-insensitively
  const seenComp = new Set<string>();
  const cleanCompetencies: string[] = [];
  for (const rawComp of source.coreCompetencies) {
    const clean = rawComp.replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seenComp.has(key)) {
      seenComp.add(key);
      cleanCompetencies.push(clean);
    }
    if (cleanCompetencies.length >= spec.maxCompetencies) break;
  }

  const competencyTerms = new Set<string>([
    ...cleanCompetencies.map((c) => c.toLowerCase()),
    ...(source.jdMatch?.matchedKeywords || []).map((k) => k.toLowerCase()),
  ]);

  let bulletsPruned = 0;
  let bulletsShortened = 0;

  const keptExperience = (source.experience ?? []).slice(0, spec.maxRoles).map((exp, idx) => {
    const maxBullets = idx < 2 ? spec.primaryRoleBullets : spec.secondaryRoleBullets;
    const { kept, prunedCount, shortenedCount } = deduplicateAndRankBullets(
      Array.isArray(exp.bullets) ? exp.bullets : [],
      competencyTerms,
      maxBullets,
      spec.bulletMaxChars
    );
    bulletsPruned += prunedCount;
    bulletsShortened += shortenedCount;
    return {
      ...exp,
      role: (exp.role ?? '').trim(),
      company: (exp.company ?? '').trim(),
      location: (exp.location ?? '').trim(),
      period: (exp.period ?? '').trim(),
      bullets: kept,
    };
  });

  const keptProjects =
    spec.maxProjects > 0
      ? (source.projects ?? []).slice(0, spec.maxProjects).map((proj) => {
          const { kept, prunedCount, shortenedCount } = deduplicateAndRankBullets(
            Array.isArray(proj.bullets) ? proj.bullets : [],
            competencyTerms,
            spec.projectBullets,
            spec.bulletMaxChars
          );
          bulletsPruned += prunedCount;
          bulletsShortened += shortenedCount;
          return {
            ...proj,
            title: (proj.title ?? '').trim(),
            subtitle: (proj.subtitle ?? '').trim(),
            link: (proj.link ?? '').trim(),
            bullets: kept,
          };
        })
      : [];

  const keptEducation = (source.education ?? []).slice(0, spec.maxEducation).map((edu) => ({
    ...edu,
    degree: (edu.degree ?? '').trim(),
    institution: (edu.institution ?? '').trim(),
    year: (edu.year ?? '').trim(),
    details: spec.keepEducationDetails ? (edu.details ?? '').trim() : '',
  }));

  const seenCerts = new Set<string>();
  const keptCertifications: string[] = [];
  for (const rawCert of source.certifications ?? []) {
    const clean = String(rawCert ?? '').replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seenCerts.has(key)) {
      seenCerts.add(key);
      keptCertifications.push(clean);
    }
    if (keptCertifications.length >= spec.maxCertifications) break;
  }

  const cleanLinks = (source.header?.links ?? [])
    .map((l) => String(l ?? '').replace(/^https?:\/\/(?:www\.)?/i, '').replace(/\/+$/, '').trim())
    .filter(Boolean)
    .slice(0, spec.maxLinks);

  const sharpenedSummary = sharpenBulletText(source.summary, spec.summaryMaxChars);

  return {
    data: {
      ...source,
      header: {
        ...source.header,
        fullName: (source.header.fullName || 'Candidate Name').trim(),
        headline: sharpenBulletText(
          source.header.headline,
          stageIndex >= 2 ? 92 : 120
        ).replace(/\.$/, ''),
        email: source.header.email.trim(),
        phone: source.header.phone.trim(),
        location: source.header.location.trim(),
        links: cleanLinks,
      },
      summary: sharpenedSummary,
      coreCompetencies: cleanCompetencies,
      experience: keptExperience,
      projects: keptProjects,
      education: keptEducation,
      certifications: keptCertifications,
    },
    trimStage: stageIndex,
    bulletsPruned,
    bulletsShortened,
    rolesTrimmed: Math.max(0, source.experience.length - keptExperience.length),
    projectsTrimmed: Math.max(0, source.projects.length - keptProjects.length),
  };
}
