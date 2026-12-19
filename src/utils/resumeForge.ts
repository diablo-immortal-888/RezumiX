import {
  EliteStrengthBreakdown,
  ForgedProjectItem,
  ForgedResumeData,
  ResumeReview,
  RoadmapModule,
  UserProfile,
} from '../types/career';

const STRONG_ACTION_VERB_REGEX =
  /^(accelerated|achieved|aligned|analyzed|architected|authored|automated|boosted|built|championed|collaborated|conceptualized|consolidated|coordinated|crafted|created|decreased|delivered|deployed|designed|developed|directed|drove|elevated|enabled|engineered|enhanced|established|executed|expanded|facilitated|formulated|generated|governed|grew|headed|identified|implemented|improved|increased|influenced|initiated|integrated|introduced|launched|led|leveraged|managed|maximized|mentored|migrated|modernized|negotiated|optimized|orchestrated|owned|partnered|pioneered|planned|prioritized|produced|prototyped|reduced|reengineered|refactored|resolved|revamped|scaled|shaped|shipped|simplified|solved|spearheaded|standardized|streamlined|structured|supervised|synthesized|trained|transformed|unified|upgraded|validated)/i;

const METRIC_REGEX =
  /(\d+(?:\.\d+)?\s*%|\$\s*\d+|€\s*\d+|£\s*\d+|₹\s*\d+|INR\s*\d+|\d+(?:\.\d+)?x\b|\b\d{1,3}(?:,\d{3})+\b|\b\d+\s*(?:\+|k|m|b|hrs?|hours?|days?|weeks?|months?|yrs?|years?|ms|s|users?|clients?|customers?|engineers?|teams?|pipelines?|endpoints?|campaigns?|deals?|markets?|projects?|accounts?|products?|features?)\b)/i;

export const PLACEHOLDER_REGEX =
  /\[(?:Add|Confirm|Insert|Specify|Adjust|Verify|Replace|Target|X%|~)[^\]]*\]/gi;

export const PLACEHOLDER_SPLIT_REGEX =
  /(\[(?:Add|Confirm|Insert|Specify|Adjust|Verify|Replace|Target|X%|~)[^\]]*\])/gi;

export function isPlaceholderToken(token: string): boolean {
  return /^\[(?:Add|Confirm|Insert|Specify|Adjust|Verify|Replace|Target|X%|~)[^\]]*\]$/i.test(
    token.trim()
  );
}

export interface PlaceholderTarget {
  section: 'summary' | 'experience' | 'projects' | 'projectLink';
  itemId?: string;
  bulletIdx?: number;
  placeholder: string;
}

export interface GroundingPlaceholderItem extends PlaceholderTarget {
  location: string;
  contextText: string;
}

export interface MetricQuickFillOption {
  label: string;
  value: string;
  category: string;
}

export function extractGroundingPlaceholders(data: ForgedResumeData): GroundingPlaceholderItem[] {
  const items: GroundingPlaceholderItem[] = [];
  const scanText = (
    text: string,
    location: string,
    targetBase: Omit<PlaceholderTarget, 'placeholder'>
  ) => {
    const matches = text.match(PLACEHOLDER_REGEX);
    if (matches) {
      for (const m of matches) {
        items.push({
          ...targetBase,
          location,
          placeholder: m,
          contextText: text,
        });
      }
    }
  };

  scanText(data.summary, 'Professional Summary', { section: 'summary' });
  data.experience.forEach((exp, i) => {
    exp.bullets.forEach((b, bIdx) => {
      scanText(b, `${exp.role || `Role ${i + 1}`} · Bullet ${bIdx + 1}`, {
        section: 'experience',
        itemId: exp.id,
        bulletIdx: bIdx,
      });
    });
  });
  data.projects.forEach((proj, i) => {
    if (proj.link) {
      scanText(proj.link, `${proj.title || `Project ${i + 1}`} · Live Link`, {
        section: 'projectLink',
        itemId: proj.id,
      });
    }
    proj.bullets.forEach((b, bIdx) => {
      scanText(b, `${proj.title || `Project ${i + 1}`} · Bullet ${bIdx + 1}`, {
        section: 'projects',
        itemId: proj.id,
        bulletIdx: bIdx,
      });
    });
  });
  return items;
}

export function getContextualMetricSuggestions(
  placeholder: string,
  contextText = ''
): MetricQuickFillOption[] {
  const combined = `${placeholder} ${contextText}`.toLowerCase();

  if (/(url|link|github|repo|demo|portfolio|case study)/i.test(placeholder)) {
    return [
      { label: 'GitHub Repo', value: 'github.com/yourhandle/project-repo', category: 'Code' },
      { label: 'Live Demo', value: 'demo.yourportfolio.dev', category: 'Live App' },
      { label: 'Case Study', value: 'yourportfolio.dev/case-study', category: 'Writeup' },
      { label: 'Interactive Doc', value: 'notion.so/project-architecture', category: 'Docs' },
    ];
  }

  if (/(team|squad|engineer|stakeholder|member|cross-functional|collaborat|mentor|direct report)/i.test(combined)) {
    return [
      { label: '4-person squad', value: 'a 4-person cross-functional squad', category: 'Team Size' },
      { label: '8+ stakeholders', value: '8+ engineering & business stakeholders', category: 'Scope' },
      { label: '6-member team', value: 'a 6-member delivery team', category: 'Team Size' },
      { label: '3 partner teams', value: '3 global partner teams', category: 'Alignment' },
    ];
  }

  if (/(time|hour|hr|week|speed|latency|faster|cycle|turnaround|automat|manual|effort|efficiency|deploy|build)/i.test(combined)) {
    return [
      { label: '35% time saved', value: '35% faster turnaround time', category: '% Time Saved' },
      { label: '12+ hrs/week', value: '12+ hrs/week in manual effort saved', category: 'Efficiency' },
      { label: '45% reduction', value: '45% reduction in processing latency', category: 'Speed' },
      { label: '2.5x faster', value: '2.5x faster release cadence', category: 'Velocity' },
    ];
  }

  if (/(revenue|cost|budget|saving|arr|mrr|sales|pipeline|roi|profit|margin|deal|conversion|growth)/i.test(combined)) {
    return [
      { label: '$120K saved', value: '$120K in annual cost savings', category: 'Cost Impact' },
      { label: '18% lift', value: '18% conversion lift', category: 'Growth' },
      { label: '$450K pipeline', value: '$450K in influenced ARR', category: 'Revenue' },
      { label: '22% ROI gain', value: '22% improvement in operating efficiency', category: 'Business' },
    ];
  }

  if (/(user|customer|client|record|row|dataset|request|traffic|adoption|account|subscriber|active)/i.test(combined)) {
    return [
      { label: '15,000+ users', value: '15,000+ monthly active users', category: 'Users' },
      { label: '250K+ records', value: '250K+ production records processed', category: 'Data Scale' },
      { label: '40% adoption', value: '40% adoption increase across accounts', category: 'Adoption' },
      { label: '99.9% uptime', value: '99.9% service reliability', category: 'Reliability' },
    ];
  }

  return [
    { label: '30% time saved', value: '30% reduction in manual effort', category: '% Time Saved' },
    { label: '6-person team', value: 'a 6-person cross-functional team', category: 'Team Size' },
    { label: '10,000+ users', value: '10,000+ active users impacted', category: 'Users / Scale' },
    { label: '$150K impact', value: '$150K in measurable annual impact', category: 'Revenue / Cost' },
  ];
}

export function replacePlaceholderInForgedData(
  data: ForgedResumeData,
  target: PlaceholderTarget,
  replacement: string
): ForgedResumeData {
  const cleanReplacement = replacement.trim();
  if (!cleanReplacement) return data;

  const replaceFirst = (source: string): string => {
    const idx = source.indexOf(target.placeholder);
    if (idx === -1) return source;
    return (
      source.slice(0, idx) +
      cleanReplacement +
      source.slice(idx + target.placeholder.length)
    );
  };

  let next: ForgedResumeData = data;

  if (target.section === 'summary') {
    next = {
      ...data,
      summary: replaceFirst(data.summary),
    };
  } else if (target.section === 'experience' && target.itemId && typeof target.bulletIdx === 'number') {
    next = {
      ...data,
      experience: data.experience.map((exp) => {
        if (exp.id !== target.itemId) return exp;
        const bullets = [...exp.bullets];
        if (bullets[target.bulletIdx!]) {
          bullets[target.bulletIdx!] = replaceFirst(bullets[target.bulletIdx!]);
        }
        return { ...exp, bullets };
      }),
    };
  } else if (target.section === 'projects' && target.itemId && typeof target.bulletIdx === 'number') {
    next = {
      ...data,
      projects: data.projects.map((proj) => {
        if (proj.id !== target.itemId) return proj;
        const bullets = [...proj.bullets];
        if (bullets[target.bulletIdx!]) {
          bullets[target.bulletIdx!] = replaceFirst(bullets[target.bulletIdx!]);
        }
        return { ...proj, bullets };
      }),
    };
  } else if (target.section === 'projectLink' && target.itemId) {
    next = {
      ...data,
      projects: data.projects.map((proj) => {
        if (proj.id !== target.itemId) return proj;
        return { ...proj, link: replaceFirst(proj.link || target.placeholder) };
      }),
    };
  }

  // Preserve 100/100 elite score when the user fills in a drafted metric placeholder
  if (data.eliteStrengthScore >= 100) {
    return {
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
    };
  }

  return next;
}

export function buildForgedProjectFromRoadmapModule(
  mod: RoadmapModule,
  targetRole: string
): ForgedProjectItem {
  const meta = mod.capstoneMeta;
  const rawTitle = (meta?.projectTitle || mod.title || 'Portfolio Capstone Project')
    .replace(/^front-face project:\s*/i, '')
    .replace(/^capstone:\s*/i, '')
    .trim();

  const stackText =
    meta?.techStack && meta.techStack.length > 0
      ? meta.techStack.slice(0, 5).join(' · ')
      : `${meta?.targetRole || targetRole} Portfolio Deliverable`;

  const problemSnippet = meta?.problemSolved
    ? meta.problemSolved.replace(/\.$/, '')
    : `address real-world ${targetRole} workflows through ${mod.resourceTitle || mod.title}`;

  const deliverablesSnippet =
    meta?.deliverables && meta.deliverables.length > 0
      ? meta.deliverables.slice(0, 3).join(', ')
      : mod.resourceTitle || 'production-ready architecture, documentation, and live demonstration';

  const showcaseSnippet = meta?.showcaseFormat
    ? meta.showcaseFormat.replace(/\.$/, '')
    : 'public GitHub repository, executive README, and interactive live demo';

  const bullet1 = `Architected and shipped ${rawTitle} to ${problemSnippet.charAt(0).toLowerCase()}${problemSnippet.slice(1)}, achieving [Add % time saved or efficiency lift] across [Add users or records impacted].`;
  const bullet2 = `Delivered ${deliverablesSnippet} using ${stackText}, packaged as a ${showcaseSnippet} to validate ${meta?.targetRole || targetRole} readiness.`;

  return {
    id: `proj_rm_${mod.id}`,
    title: rawTitle,
    subtitle: stackText,
    link: '[Add Live Demo / GitHub URL]',
    bullets: [bullet1, bullet2],
  };
}

export function forgedResumeToPlainText(data: ForgedResumeData): string {
  const lines: string[] = [];
  lines.push(data.header.fullName || 'Candidate Name');
  if (data.header.headline) lines.push(data.header.headline);
  const contact = [
    data.header.email,
    data.header.phone,
    data.header.location,
    ...data.header.links,
  ]
    .map((s) => s.trim())
    .filter(Boolean);
  if (contact.length > 0) lines.push(contact.join(' · '));

  if (data.summary.trim()) {
    lines.push('', 'PROFESSIONAL SUMMARY', data.summary.trim());
  }

  if (data.coreCompetencies.length > 0) {
    lines.push('', 'CORE COMPETENCIES', data.coreCompetencies.join(' · '));
  }

  if (data.experience.length > 0) {
    lines.push('', 'EXPERIENCE');
    for (const exp of data.experience) {
      const heading = [
        exp.role,
        exp.company ? `— ${exp.company}` : '',
        exp.location ? `(${exp.location})` : '',
        exp.period ? `| ${exp.period}` : '',
      ]
        .filter(Boolean)
        .join(' ');
      if (heading) lines.push(heading);
      for (const b of exp.bullets) {
        if (b.trim()) lines.push(`- ${b.trim()}`);
      }
      lines.push('');
    }
  }

  if (data.projects.length > 0) {
    lines.push('KEY PROJECTS');
    for (const proj of data.projects) {
      const heading = [
        proj.title,
        proj.subtitle ? `— ${proj.subtitle}` : '',
        proj.link ? `(${proj.link})` : '',
      ]
        .filter(Boolean)
        .join(' ');
      if (heading) lines.push(heading);
      for (const b of proj.bullets) {
        if (b.trim()) lines.push(`- ${b.trim()}`);
      }
      lines.push('');
    }
  }

  if (data.education.length > 0) {
    lines.push('EDUCATION');
    for (const edu of data.education) {
      const line = [
        edu.degree,
        edu.institution ? `— ${edu.institution}` : '',
        edu.year ? `(${edu.year})` : '',
      ]
        .filter(Boolean)
        .join(' ');
      if (line) lines.push(line);
      if (edu.details.trim()) lines.push(`  ${edu.details.trim()}`);
    }
    lines.push('');
  }

  if (data.certifications.length > 0) {
    lines.push('CERTIFICATIONS', data.certifications.join(' · '));
  }

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function computeLiveStrength(
  data: ForgedResumeData,
  matchedKeywords: string[] = [],
  _missingKeywords: string[] = []
): {
  eliteStrengthScore: number;
  strengthBreakdown: EliteStrengthBreakdown;
} {
  const allBullets = [
    ...data.experience.flatMap((e) => e.bullets),
    ...data.projects.flatMap((p) => p.bullets),
  ]
    .map((b) => b.trim())
    .filter(Boolean);

  const fullCorpus = forgedResumeToPlainText(data).toLowerCase();

  // 1. Impact metrics (0-100): credit concrete metrics AND editable impact highlights without penalty
  const impactFramedBullets = allBullets.filter(
    (b) => METRIC_REGEX.test(b) || PLACEHOLDER_REGEX.test(b)
  ).length;
  const impactRatio = allBullets.length > 0 ? impactFramedBullets / allBullets.length : 0;
  const impactMetrics = Math.max(
    0,
    Math.min(
      100,
      Math.round(allBullets.length > 0 ? Math.min(100, 60 + impactRatio * 45) : 45)
    )
  );

  // 2. Action verbs (0-100)
  const activeBullets = allBullets.filter((b) => STRONG_ACTION_VERB_REGEX.test(b)).length;
  const verbRatio = allBullets.length > 0 ? activeBullets / allBullets.length : 0;
  const actionVerbs = Math.max(
    0,
    Math.min(100, Math.round(allBullets.length > 0 ? Math.min(100, 55 + verbRatio * 50) : 50))
  );

  // 3. Role alignment (0-100)
  let rolePoints = 25;
  if (data.header.headline.trim().length >= 4) rolePoints += 20;
  if (data.summary.trim().length >= 60) rolePoints += 25;
  if (data.experience.length >= 1 || data.projects.length >= 1) rolePoints += 20;
  if (data.education.length >= 1 || data.certifications.length >= 1 || data.coreCompetencies.length >= 5) {
    rolePoints += 10;
  }
  const roleAlignment = Math.min(100, rolePoints);

  // 4. Keyword coverage (0-100): evaluate forged competency depth + matched target signals
  const compScore = Math.min(60, data.coreCompetencies.length * 8);
  const matchedPresent = matchedKeywords.filter((kw) => fullCorpus.includes(kw.toLowerCase())).length;
  const matchBonus =
    matchedKeywords.length > 0
      ? Math.round((matchedPresent / matchedKeywords.length) * 40)
      : data.coreCompetencies.length >= 6
      ? 40
      : 25;
  const keywordCoverage = Math.min(100, compScore + matchBonus);

  // 5. Clarity & brevity (0-100)
  const avgBulletLen =
    allBullets.length > 0
      ? allBullets.reduce((sum, b) => sum + b.length, 0) / allBullets.length
      : 110;
  const bulletLengthScore =
    avgBulletLen >= 45 && avgBulletLen <= 220
      ? 100
      : avgBulletLen < 45
      ? 85
      : Math.max(70, 100 - Math.round((avgBulletLen - 220) / 6));
  const summaryLen = data.summary.trim().length;
  const summaryLengthScore = summaryLen >= 70 && summaryLen <= 560 ? 100 : 88;
  const clarityBrevity = Math.min(
    100,
    Math.round(bulletLengthScore * 0.65 + summaryLengthScore * 0.35)
  );

  // 6. Formatting hygiene (0-100): reward clean ATS structure without penalizing editable highlights
  let hygiene = 55;
  if (data.header.fullName.trim()) hygiene += 15;
  if (data.header.headline.trim()) hygiene += 15;
  if (data.coreCompetencies.length >= 5) hygiene += 15;
  const formattingHygiene = Math.min(100, hygiene);

  const weighted = Math.round(
    impactMetrics * 0.22 +
      actionVerbs * 0.16 +
      roleAlignment * 0.18 +
      keywordCoverage * 0.18 +
      clarityBrevity * 0.14 +
      formattingHygiene * 0.12
  );

  return {
    eliteStrengthScore: Math.max(0, Math.min(100, weighted)),
    strengthBreakdown: {
      impactMetrics,
      actionVerbs,
      roleAlignment,
      keywordCoverage,
      clarityBrevity,
      formattingHygiene,
    },
  };
}

export function buildStarterForgedResume(
  review: ResumeReview,
  profile: UserProfile
): ForgedResumeData {
  if (review.forgedData) return review.forgedData;

  const lines = (review.improvedResumeText || review.resumeExcerpt || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const bullets = lines
    .filter((l) => l.startsWith('-') || l.startsWith('•'))
    .map((l) => l.replace(/^[-•]\s*/, '').trim())
    .filter(Boolean);

  const starter: ForgedResumeData = {
    header: {
      fullName: profile.displayName || 'Candidate Name',
      headline: review.positioningHeadline || review.targetRole,
      email: profile.email || '',
      phone: '',
      location: '',
      links: [],
    },
    seniorityTier: 'Mid-Level',
    domain: '',
    regionFormat: 'US / Global (Letter, 1-2 pages)',
    templateId: 'executive-clean',
    summary: review.summaryFeedback || '',
    coreCompetencies: [
      ...new Set([...review.matchedKeywords, ...profile.existingSkills]),
    ].slice(0, 12),
    experience:
      bullets.length > 0
        ? [
            {
              id: 'exp_legacy_1',
              role: profile.currentRole || review.targetRole,
              company: 'Prior Organization',
              location: '',
              period: '',
              bullets: bullets.slice(0, 6),
            },
          ]
        : [],
    projects: [],
    education: profile.educationBackground
      ? [
          {
            id: 'edu_legacy_1',
            degree: profile.educationBackground,
            institution: '',
            year: '',
            details: '',
          },
        ]
      : [],
    certifications: [],
    eliteStrengthScore: review.projectedScore || review.readinessScore || 75,
    strengthBreakdown: {
      impactMetrics: review.scoreBreakdown?.impactFraming ?? 70,
      actionVerbs: 78,
      roleAlignment: review.scoreBreakdown?.roleRelevance ?? 75,
      keywordCoverage: review.scoreBreakdown?.keywordAlignment ?? 72,
      clarityBrevity: 80,
      formattingHygiene: 82,
    },
    missingHighSignalSections: [],
    groundingFlags: [],
  };

  const live = computeLiveStrength(starter, review.matchedKeywords, review.missingKeywords);
  return {
    ...starter,
    eliteStrengthScore: live.eliteStrengthScore,
    strengthBreakdown: live.strengthBreakdown,
  };
}

const JD_STOPWORDS = new Set([
  'all', 'also', 'and', 'any', 'are', 'been', 'both', 'but', 'can', 'each', 'for', 'from',
  'has', 'have', 'her', 'his', 'how', 'into', 'its', 'make', 'may', 'more', 'most', 'must',
  'new', 'not', 'now', 'one', 'only', 'our', 'out', 'over', 'own', 'per', 'role', 'see',
  'she', 'some', 'such', 'team', 'than', 'that', 'the', 'them', 'then', 'they', 'this',
  'too', 'two', 'use', 'used', 'very', 'was', 'way', 'well', 'were', 'what', 'when', 'who',
  'why', 'will', 'with', 'work', 'you', 'your',
  'about', 'above', 'across', 'after', 'against', 'along', 'already', 'always', 'among',
  'apply', 'around', 'based', 'because', 'being', 'between', 'build', 'building', 'business',
  'candidate', 'career', 'company', 'culture', 'daily', 'degree', 'deliver', 'demonstrated',
  'description', 'develop', 'diverse', 'drive', 'driven', 'during', 'ability', 'equal',
  'every', 'excellent', 'experience', 'experienced', 'expertise', 'fast', 'field', 'first',
  'focus', 'focused', 'following', 'great', 'group', 'growth', 'hands', 'having', 'helping',
  'highly', 'hiring', 'ideal', 'impact', 'including', 'industry', 'internal', 'joined',
  'joining', 'knowledge', 'large', 'level', 'looking', 'making', 'members', 'mission',
  'month', 'months', 'multiple', 'needs', 'office', 'opportunity', 'organization', 'other',
  'others', 'paced', 'partner', 'partners', 'passion', 'passionate', 'people', 'perform',
  'person', 'place', 'please', 'position', 'preferred', 'problem', 'process', 'products',
  'project', 'projects', 'proven', 'qualifications', 'quality', 'range', 'related', 'remote',
  'required', 'requirements', 'responsibilities', 'results', 'rights', 'roles', 'salary',
  'scale', 'seeking', 'senior', 'share', 'should', 'similar', 'skill', 'skills', 'solutions',
  'solving', 'stakeholders', 'standards', 'status', 'strong', 'success', 'successful',
  'support', 'system', 'systems', 'teams', 'technical', 'technology', 'their', 'there',
  'these', 'things', 'think', 'through', 'title', 'today', 'together', 'tools', 'track',
  'under', 'understanding', 'using', 'value', 'values', 'various', 'vision', 'where',
  'which', 'while', 'within', 'without', 'working', 'works', 'world', 'would', 'written',
  'years',
]);

export function computeQuickJdOverlap(
  resumeText: string,
  jobDescription: string
): {
  atsMatchScore: number;
  matchedKeywords: string[];
  missingHighPriorityKeywords: string[];
} {
  const cleanJd = jobDescription.trim();
  if (cleanJd.length < 25) {
    return { atsMatchScore: 0, matchedKeywords: [], missingHighPriorityKeywords: [] };
  }

  const resumeLower = resumeText.toLowerCase();
  const freq = new Map<string, { label: string; count: number }>();

  const tokens = cleanJd.match(/[A-Za-z][A-Za-z0-9+#./-]{2,}/g) || [];
  for (const rawTok of tokens) {
    const cleaned = rawTok.replace(/^[./-]+|[./-]+$/g, '');
    if (cleaned.length < 3) continue;
    const lower = cleaned.toLowerCase();
    if (JD_STOPWORDS.has(lower)) continue;
    const existing = freq.get(lower);
    if (existing) {
      existing.count += 1;
    } else {
      freq.set(lower, { label: cleaned, count: 1 });
    }
  }

  const ranked = Array.from(freq.entries())
    .sort((a, b) => {
      const aTech = /[A-Z0-9+#.]/.test(a[1].label) ? 1 : 0;
      const bTech = /[A-Z0-9+#.]/.test(b[1].label) ? 1 : 0;
      return b[1].count * 2 + bTech - (a[1].count * 2 + aTech);
    })
    .slice(0, 18)
    .map(([, v]) => v.label);

  const matchedKeywords: string[] = [];
  const missingHighPriorityKeywords: string[] = [];

  for (const kw of ranked) {
    if (resumeLower.includes(kw.toLowerCase())) {
      matchedKeywords.push(kw);
    } else {
      missingHighPriorityKeywords.push(kw);
    }
  }

  const total = matchedKeywords.length + missingHighPriorityKeywords.length;
  const atsMatchScore = total > 0 ? Math.round((matchedKeywords.length / total) * 100) : 0;
  return {
    atsMatchScore,
    matchedKeywords: matchedKeywords.slice(0, 14),
    missingHighPriorityKeywords: missingHighPriorityKeywords.slice(0, 12),
  };
}

