import { CareerPathRecommendation, DiscoveryResult } from '../types/career';

export type SkillMatchStatus = 'matched' | 'partial' | 'gap';
export type SkillPriority = 'Core' | 'Important' | 'Differentiator';

export interface RoleRequirementBlueprint {
  name: string;
  priority: SkillPriority;
  aliases: string[];
  adjacentKeywords: string[];
}

export interface TargetRoleSpec {
  id: string;
  targetRole: string;
  source: 'recommended' | 'benchmark';
  salaryBand?: string;
  demandOutlook?: string;
  estimatedWeeks?: number;
  recommendation?: CareerPathRecommendation;
  requirements: RoleRequirementBlueprint[];
}

export interface SkillRequirementEvaluation {
  requirement: string;
  priority: SkillPriority;
  status: SkillMatchStatus;
  matchPercent: number;
  matchedUserSkills: string[];
  reason: string;
}

export interface RoleGapAnalysis {
  role: TargetRoleSpec;
  overallMatchPercent: number;
  matchedCount: number;
  partialCount: number;
  gapCount: number;
  totalRequirements: number;
  evaluations: SkillRequirementEvaluation[];
}

export interface CrossRoleMatrixRow {
  requirementKey: string;
  requirementLabel: string;
  matchedUserSkills: string[];
  cells: Record<
    string,
    {
      required: boolean;
      status?: SkillMatchStatus;
      matchPercent?: number;
      priority?: SkillPriority;
    }
  >;
}

const PRIORITY_WEIGHT: Record<SkillPriority, number> = {
  Core: 1.5,
  Important: 1.0,
  Differentiator: 0.7,
};

const STOP_WORDS = new Set([
  'and',
  'or',
  'for',
  'with',
  'the',
  'of',
  'to',
  'in',
  'on',
  'a',
  'an',
  'skills',
  'skill',
  'tools',
  'tool',
  'basic',
  'advanced',
  'fundamentals',
  'management',
  'experience',
  'proficiency',
  'knowledge',
]);

// Curated role requirement blueprints for instant benchmarking before or alongside AI discovery
export const BENCHMARK_ROLE_SPECS: TargetRoleSpec[] = [
  {
    id: 'bench-pm',
    targetRole: 'Product Manager',
    source: 'benchmark',
    salaryBand: '$125k – $175k',
    demandOutlook: 'High Demand',
    estimatedWeeks: 12,
    requirements: [
      {
        name: 'Product Strategy & Roadmapping',
        priority: 'Core',
        aliases: ['product strategy', 'roadmapping', 'product management', 'roadmap', 'prd'],
        adjacentKeywords: ['planning', 'operations', 'project', 'strategy', 'backlog', 'agile'],
      },
      {
        name: 'SQL & Funnel Analytics',
        priority: 'Core',
        aliases: ['sql', 'funnel analytics', 'product analytics', 'mixpanel', 'amplitude'],
        adjacentKeywords: ['excel', 'analytics', 'kpi', 'reporting', 'data', 'tableau', 'power bi'],
      },
      {
        name: 'A/B Testing & Experimentation',
        priority: 'Core',
        aliases: ['a/b testing', 'experimentation', 'ab testing', 'statistics'],
        adjacentKeywords: ['metrics', 'analysis', 'hypothesis', 'conversion', 'growth'],
      },
      {
        name: 'User Research & Discovery',
        priority: 'Important',
        aliases: ['user research', 'customer discovery', 'ux research', 'interviews'],
        adjacentKeywords: ['customer', 'support', 'feedback', 'stakeholder', 'crm', 'empathy'],
      },
      {
        name: 'Cross-Functional Leadership',
        priority: 'Important',
        aliases: ['stakeholder management', 'cross-functional', 'leadership', 'communication'],
        adjacentKeywords: ['coordination', 'scrum', 'jira', 'client', 'team', 'presentation'],
      },
      {
        name: 'Wireframing & UX Prototyping',
        priority: 'Differentiator',
        aliases: ['figma', 'wireframing', 'prototyping', 'ux', 'ui'],
        adjacentKeywords: ['design', 'mockup', 'miro', 'notion', 'workflow'],
      },
    ],
  },
  {
    id: 'bench-analytics-eng',
    targetRole: 'Analytics Engineer',
    source: 'benchmark',
    salaryBand: '$130k – $180k',
    demandOutlook: 'Fast Growing',
    estimatedWeeks: 14,
    requirements: [
      {
        name: 'Advanced SQL & Window Functions',
        priority: 'Core',
        aliases: ['sql', 'postgresql', 'postgres', 'bigquery', 'snowflake', 'redshift', 'mysql'],
        adjacentKeywords: ['database', 'query', 'relational', 'excel', 'data'],
      },
      {
        name: 'dbt & Dimensional Data Modeling',
        priority: 'Core',
        aliases: ['dbt', 'data modeling', 'star schema', 'kimball', 'etl', 'elt'],
        adjacentKeywords: ['warehouse', 'pipeline', 'schema', 'transformation', 'analytics'],
      },
      {
        name: 'Python for Data Pipelines',
        priority: 'Core',
        aliases: ['python', 'pandas', 'pyspark', 'scripting'],
        adjacentKeywords: ['r', 'automation', 'coding', 'programming', 'javascript', 'typescript'],
      },
      {
        name: 'BI Dashboards & Metric Layers',
        priority: 'Important',
        aliases: ['tableau', 'power bi', 'looker', 'metabase', 'bi', 'data visualization'],
        adjacentKeywords: ['dashboard', 'reporting', 'kpi', 'excel', 'charts'],
      },
      {
        name: 'Git, CI/CD & Data Testing',
        priority: 'Important',
        aliases: ['git', 'github', 'ci/cd', 'testing', 'devops', 'airflow'],
        adjacentKeywords: ['version control', 'qa', 'automation', 'engineering', 'linux'],
      },
      {
        name: 'Stakeholder Requirements & KPI Design',
        priority: 'Differentiator',
        aliases: ['stakeholder management', 'kpi', 'business intelligence', 'requirements'],
        adjacentKeywords: ['communication', 'operations', 'product', 'reporting', 'finance'],
      },
    ],
  },
  {
    id: 'bench-ai-eng',
    targetRole: 'Applied AI Engineer',
    source: 'benchmark',
    salaryBand: '$150k – $220k',
    demandOutlook: 'Surging Demand',
    estimatedWeeks: 16,
    requirements: [
      {
        name: 'Python & Backend APIs',
        priority: 'Core',
        aliases: ['python', 'fastapi', 'flask', 'node.js', 'typescript', 'rest api', 'api'],
        adjacentKeywords: ['javascript', 'java', 'go', 'backend', 'software', 'coding'],
      },
      {
        name: 'LLM Prompting & Structured Outputs',
        priority: 'Core',
        aliases: ['prompt engineering', 'llm', 'genai', 'gemini', 'openai', 'langchain'],
        adjacentKeywords: ['ai', 'nlp', 'machine learning', 'ml', 'automation'],
      },
      {
        name: 'RAG & Vector Databases',
        priority: 'Core',
        aliases: ['rag', 'vector database', 'embeddings', 'pgvector', 'pinecone', 'retrieval'],
        adjacentKeywords: ['search', 'sql', 'postgres', 'database', 'indexing'],
      },
      {
        name: 'Evaluation Harnesses & Guardrails',
        priority: 'Important',
        aliases: ['evals', 'model evaluation', 'testing', 'guardrails', 'benchmarking'],
        adjacentKeywords: ['qa', 'metrics', 'statistics', 'experimentation', 'monitoring'],
      },
      {
        name: 'Cloud Deployment & Containers',
        priority: 'Important',
        aliases: ['docker', 'kubernetes', 'gcp', 'aws', 'azure', 'cloud', 'ci/cd'],
        adjacentKeywords: ['linux', 'devops', 'server', 'git', 'deployment'],
      },
      {
        name: 'Full-Stack UI Prototyping',
        priority: 'Differentiator',
        aliases: ['react', 'next.js', 'typescript', 'frontend', 'html', 'css'],
        adjacentKeywords: ['ui', 'ux', 'web', 'figma', 'javascript'],
      },
    ],
  },
  {
    id: 'bench-fullstack',
    targetRole: 'Full-Stack Software Engineer',
    source: 'benchmark',
    salaryBand: '$120k – $175k',
    demandOutlook: 'Steady High Demand',
    estimatedWeeks: 14,
    requirements: [
      {
        name: 'TypeScript / JavaScript',
        priority: 'Core',
        aliases: ['typescript', 'javascript', 'es6', 'js', 'ts'],
        adjacentKeywords: ['python', 'java', 'c#', 'coding', 'programming', 'web'],
      },
      {
        name: 'React & Modern Frontend Architecture',
        priority: 'Core',
        aliases: ['react', 'next.js', 'vue', 'angular', 'frontend', 'tailwind', 'css', 'html'],
        adjacentKeywords: ['ui', 'ux', 'figma', 'design', 'web'],
      },
      {
        name: 'Node.js / REST & API Design',
        priority: 'Core',
        aliases: ['node.js', 'express', 'api', 'rest', 'graphql', 'backend', 'python'],
        adjacentKeywords: ['server', 'microservices', 'integration', 'troubleshooting'],
      },
      {
        name: 'SQL & Relational Databases',
        priority: 'Important',
        aliases: ['sql', 'postgresql', 'postgres', 'mysql', 'prisma', 'drizzle', 'mongodb'],
        adjacentKeywords: ['database', 'data', 'firebase', 'firestore', 'schema'],
      },
      {
        name: 'Git, Testing & CI/CD',
        priority: 'Important',
        aliases: ['git', 'github', 'jest', 'vitest', 'playwright', 'ci/cd', 'testing'],
        adjacentKeywords: ['qa', 'debugging', 'agile', 'jira', 'automation'],
      },
      {
        name: 'Cloud Hosting & System Observability',
        priority: 'Differentiator',
        aliases: ['aws', 'gcp', 'docker', 'cloud', 'linux', 'devops'],
        adjacentKeywords: ['networking', 'security', 'monitoring', 'support'],
      },
    ],
  },
  {
    id: 'bench-ux',
    targetRole: 'Product / UX Designer',
    source: 'benchmark',
    salaryBand: '$110k – $160k',
    demandOutlook: 'Strong Demand',
    estimatedWeeks: 12,
    requirements: [
      {
        name: 'Figma & Interactive Prototyping',
        priority: 'Core',
        aliases: ['figma', 'prototyping', 'sketch', 'adobe xd', 'wireframing'],
        adjacentKeywords: ['design', 'ui', 'visual', 'canva', 'graphics'],
      },
      {
        name: 'User Research & Usability Testing',
        priority: 'Core',
        aliases: ['user research', 'usability testing', 'interviews', 'ux research'],
        adjacentKeywords: ['customer', 'feedback', 'survey', 'empathy', 'support'],
      },
      {
        name: 'Design Systems & Accessibility',
        priority: 'Core',
        aliases: ['design systems', 'accessibility', 'wcag', 'component library', 'ui design'],
        adjacentKeywords: ['css', 'tailwind', 'frontend', 'branding', 'typography'],
      },
      {
        name: 'Information Architecture & Flows',
        priority: 'Important',
        aliases: ['information architecture', 'user flows', 'journey mapping', 'ux'],
        adjacentKeywords: ['product', 'strategy', 'process', 'operations', 'documentation'],
      },
      {
        name: 'HTML/CSS & Engineer Handoff',
        priority: 'Differentiator',
        aliases: ['html', 'css', 'react', 'frontend', 'developer handoff'],
        adjacentKeywords: ['web', 'javascript', 'agile', 'jira', 'stakeholder'],
      },
    ],
  },
];

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9+#/.\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTokens(value: string): string[] {
  return normalizeText(value)
    .split(/[\s/,&-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

function evaluateSingleRequirement(
  req: RoleRequirementBlueprint,
  userSkills: string[],
  knownTransferable?: Set<string>
): SkillRequirementEvaluation {
  const normReq = normalizeText(req.name);
  const reqTokens = extractTokens(req.name);
  const aliasNorms = [normReq, ...req.aliases.map(normalizeText)].filter(Boolean);
  const adjacentNorms = req.adjacentKeywords.map(normalizeText).filter(Boolean);

  const directMatches: string[] = [];
  const partialMatches: string[] = [];

  for (const rawSkill of userSkills) {
    const cleanSkill = rawSkill.trim();
    if (!cleanSkill) continue;
    const normSkill = normalizeText(cleanSkill);
    if (!normSkill) continue;
    const skillTokens = extractTokens(cleanSkill);

    // 1. Direct exact / substring match against name or aliases
    const isDirectAlias = aliasNorms.some(
      (alias) =>
        alias === normSkill ||
        (alias.length >= 3 && normSkill.includes(alias)) ||
        (normSkill.length >= 3 && alias.includes(normSkill))
    );

    if (isDirectAlias) {
      directMatches.push(cleanSkill);
      continue;
    }

    // 2. High token overlap against requirement name
    const overlappingReqTokens = skillTokens.filter((tok) =>
      reqTokens.some((rt) => rt === tok || (tok.length >= 4 && rt.startsWith(tok.slice(0, 4))))
    );
    if (
      overlappingReqTokens.length >= 2 ||
      (overlappingReqTokens.length === 1 && reqTokens.length <= 2 && overlappingReqTokens[0].length >= 4)
    ) {
      directMatches.push(cleanSkill);
      continue;
    }

    // 3. Adjacent / transferable keyword match
    const isAdjacent =
      overlappingReqTokens.length >= 1 ||
      adjacentNorms.some(
        (adj) =>
          adj === normSkill ||
          (adj.length >= 3 && normSkill.includes(adj)) ||
          (normSkill.length >= 3 && adj.includes(normSkill))
      );

    if (isAdjacent) {
      partialMatches.push(cleanSkill);
    }
  }

  if (directMatches.length > 0) {
    return {
      requirement: req.name,
      priority: req.priority,
      status: 'matched',
      matchPercent: 100,
      matchedUserSkills: directMatches.slice(0, 3),
      reason: `Direct match via ${directMatches.slice(0, 2).join(', ')}`,
    };
  }

  // If AI Discovery explicitly marked this requirement as transferable for the user
  if (knownTransferable && knownTransferable.has(normReq)) {
    const supporting = partialMatches.length > 0 ? partialMatches : userSkills.slice(0, 1);
    return {
      requirement: req.name,
      priority: req.priority,
      status: 'matched',
      matchPercent: 95,
      matchedUserSkills: supporting.slice(0, 2),
      reason:
        partialMatches.length > 0
          ? `Transferable strength via ${partialMatches.slice(0, 2).join(', ')}`
          : 'Verified transferable skill from your profile',
    };
  }

  if (partialMatches.length > 0) {
    const partialScore = Math.min(75, 55 + (partialMatches.length - 1) * 10);
    return {
      requirement: req.name,
      priority: req.priority,
      status: 'partial',
      matchPercent: partialScore,
      matchedUserSkills: partialMatches.slice(0, 3),
      reason: `Adjacent foundation from ${partialMatches.slice(0, 2).join(', ')}`,
    };
  }

  return {
    requirement: req.name,
    priority: req.priority,
    status: 'gap',
    matchPercent: 0,
    matchedUserSkills: [],
    reason: 'Missing target requirement — prioritize in roadmap',
  };
}

export function buildSpecsFromDiscovery(discovery: DiscoveryResult | null): TargetRoleSpec[] {
  if (!discovery || !Array.isArray(discovery.recommendedPaths)) return [];

  return discovery.recommendedPaths.map((path, idx) => {
    const seen = new Set<string>();
    const requirements: RoleRequirementBlueprint[] = [];

    const pushUnique = (name: string, priority: SkillPriority) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      const key = normalizeText(trimmed);
      if (seen.has(key)) return;
      seen.add(key);
      requirements.push({
        name: trimmed,
        priority,
        aliases: [trimmed],
        adjacentKeywords: extractTokens(trimmed),
      });
    };

    // Map AI-identified transferable strengths & gaps into structured target requirements
    path.transferableSkills.forEach((s, i) => pushUnique(s, i < 2 ? 'Core' : 'Important'));
    path.skillGaps.forEach((g, i) => pushUnique(g, i < 2 ? 'Core' : i < 4 ? 'Important' : 'Differentiator'));

    return {
      id: `rec-${idx}-${normalizeText(path.targetRole).replace(/\s+/g, '-')}`,
      targetRole: path.targetRole,
      source: 'recommended',
      salaryBand: path.salaryBand,
      demandOutlook: path.demandOutlook,
      estimatedWeeks: path.estimatedWeeks,
      recommendation: path,
      requirements,
    };
  });
}

export function evaluateRoleGap(spec: TargetRoleSpec, userSkills: string[]): RoleGapAnalysis {
  const knownTransferable =
    spec.source === 'recommended' && spec.recommendation
      ? new Set(spec.recommendation.transferableSkills.map(normalizeText))
      : undefined;

  const evaluations = spec.requirements.map((req) =>
    evaluateSingleRequirement(req, userSkills, knownTransferable)
  );

  let weightedSum = 0;
  let totalWeight = 0;
  let matchedCount = 0;
  let partialCount = 0;
  let gapCount = 0;

  for (const ev of evaluations) {
    const w = PRIORITY_WEIGHT[ev.priority];
    weightedSum += ev.matchPercent * w;
    totalWeight += w;
    if (ev.status === 'matched') matchedCount += 1;
    else if (ev.status === 'partial') partialCount += 1;
    else gapCount += 1;
  }

  const overallMatchPercent = totalWeight > 0 ? Math.round(weightedSum / totalWeight) : 0;

  return {
    role: spec,
    overallMatchPercent,
    matchedCount,
    partialCount,
    gapCount,
    totalRequirements: evaluations.length,
    evaluations,
  };
}

export function buildCrossRoleMatrixRows(analyses: RoleGapAnalysis[]): CrossRoleMatrixRow[] {
  const rowMap = new Map<string, CrossRoleMatrixRow>();

  for (const analysis of analyses) {
    for (const ev of analysis.evaluations) {
      const key = normalizeText(ev.requirement);
      let row = rowMap.get(key);
      if (!row) {
        row = {
          requirementKey: key,
          requirementLabel: ev.requirement,
          matchedUserSkills: [...ev.matchedUserSkills],
          cells: {},
        };
        rowMap.set(key, row);
      } else {
        for (const s of ev.matchedUserSkills) {
          if (!row.matchedUserSkills.includes(s)) {
            row.matchedUserSkills.push(s);
          }
        }
      }
      row.cells[analysis.role.id] = {
        required: true,
        status: ev.status,
        matchPercent: ev.matchPercent,
        priority: ev.priority,
      };
    }
  }

  // Ensure every role column has an entry and sort rows so shared/highest-priority gaps surface cleanly
  const rows = Array.from(rowMap.values());
  for (const row of rows) {
    for (const analysis of analyses) {
      if (!row.cells[analysis.role.id]) {
        row.cells[analysis.role.id] = { required: false };
      }
    }
  }

  return rows.sort((a, b) => {
    const aRequiredCount = Object.values(a.cells).filter((c) => c.required).length;
    const bRequiredCount = Object.values(b.cells).filter((c) => c.required).length;
    if (bRequiredCount !== aRequiredCount) return bRequiredCount - aRequiredCount;
    const aAvg =
      Object.values(a.cells)
        .filter((c) => c.required)
        .reduce((s, c) => s + (c.matchPercent ?? 0), 0) / Math.max(1, aRequiredCount);
    const bAvg =
      Object.values(b.cells)
        .filter((c) => c.required)
        .reduce((s, c) => s + (c.matchPercent ?? 0), 0) / Math.max(1, bRequiredCount);
    return bAvg - aAvg;
  });
}
