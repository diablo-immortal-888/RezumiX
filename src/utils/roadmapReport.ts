import { ModuleFeedback, TransitionRoadmap, UserProfile } from '../types/career';

export interface RoadmapReportOptions {
  includePracticePrompts: boolean;
  includePersonalDrafts: boolean;
  includeOfflineTracker?: boolean;
  pageFormat?: 'letter' | 'a4';
}

export interface PhaseSummary {
  phase: string;
  moduleCount: number;
  completedCount: number;
  hours: number;
  completedHours: number;
}

export interface RoadmapReportMetrics {
  completedCount: number;
  totalCount: number;
  progressPercent: number;
  totalHours: number;
  completedHours: number;
  remainingHours: number;
  phaseSummaries: PhaseSummary[];
  generatedDateLabel: string;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function slugifyFilename(value: string): string {
  const cleaned = value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'transition-roadmap';
}

export function computeRoadmapMetrics(roadmap: TransitionRoadmap): RoadmapReportMetrics {
  const totalCount = roadmap.modules.length;
  const completedCount = roadmap.modules.filter((m) => m.completed).length;
  const progressPercent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  let totalHours = 0;
  let completedHours = 0;
  const phaseMap = new Map<string, PhaseSummary>();

  for (const mod of roadmap.modules) {
    const hrs = Math.max(0, Number(mod.estimatedHours) || 0);
    totalHours += hrs;
    if (mod.completed) {
      completedHours += hrs;
    }

    const phaseName = mod.phase?.trim() || 'Core Phase';
    const existing = phaseMap.get(phaseName) || {
      phase: phaseName,
      moduleCount: 0,
      completedCount: 0,
      hours: 0,
      completedHours: 0,
    };
    existing.moduleCount += 1;
    existing.hours += hrs;
    if (mod.completed) {
      existing.completedCount += 1;
      existing.completedHours += hrs;
    }
    phaseMap.set(phaseName, existing);
  }

  const generatedDateLabel = new Date().toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  return {
    completedCount,
    totalCount,
    progressPercent,
    totalHours,
    completedHours,
    remainingHours: Math.max(0, totalHours - completedHours),
    phaseSummaries: Array.from(phaseMap.values()),
    generatedDateLabel,
  };
}

export function formatRoadmapMarkdown(
  roadmap: TransitionRoadmap,
  profile: UserProfile,
  drillDrafts: Record<string, string>,
  drillFeedback: Record<string, ModuleFeedback>,
  options: RoadmapReportOptions
): string {
  const metrics = computeRoadmapMetrics(roadmap);
  const lines: string[] = [];

  lines.push(`# Rezumix Transition Roadmap Report: ${roadmap.targetRole}`);
  lines.push('');
  lines.push(`- **Prepared For:** ${profile.displayName || 'Career Explorer'}${profile.currentRole ? ` (Current Role: ${profile.currentRole})` : ''}`);
  lines.push(`- **Generated On:** ${metrics.generatedDateLabel}`);
  lines.push(`- **Estimated Timeline:** ${roadmap.estimatedWeeks} weeks (${profile.weeklyHoursAvailable || 8} hrs/week pace)`);
  lines.push(`- **Market Outlook:** ${roadmap.demandOutlook} | **Compensation Band:** ${roadmap.salaryBand}`);
  lines.push(`- **Completion Progress:** ${metrics.completedCount} of ${metrics.totalCount} modules (${metrics.progressPercent}%) — ${metrics.completedHours}/${metrics.totalHours} study hours`);
  lines.push('');

  if (roadmap.rationale) {
    lines.push('## Executive Transition Rationale');
    lines.push('');
    lines.push(roadmap.rationale);
    lines.push('');
  }

  lines.push('## Competency Bridge');
  lines.push('');
  lines.push('### Transferable Strengths');
  if (roadmap.transferableSkills.length > 0) {
    for (const skill of roadmap.transferableSkills) {
      lines.push(`- ${skill}`);
    }
  } else {
    lines.push('- None listed');
  }
  lines.push('');
  lines.push('### Target Skill Gaps to Close');
  if (roadmap.skillGaps.length > 0) {
    for (const gap of roadmap.skillGaps) {
      lines.push(`- ${gap}`);
    }
  } else {
    lines.push('- None listed');
  }
  lines.push('');

  if (metrics.phaseSummaries.length > 0) {
    lines.push('## Phase Breakdown');
    lines.push('');
    lines.push('| Phase | Modules | Completed | Study Hours |');
    lines.push('| --- | ---: | ---: | ---: |');
    for (const p of metrics.phaseSummaries) {
      const safePhase = p.phase.replace(/\|/g, '\\|');
      lines.push(`| ${safePhase} | ${p.moduleCount} | ${p.completedCount}/${p.moduleCount} | ${p.hours} hrs |`);
    }
    lines.push('');
  }

  lines.push('## Sequenced Learning Modules');
  lines.push('');

  roadmap.modules.forEach((mod, index) => {
    const num = String(index + 1).padStart(2, '0');
    const check = mod.completed ? '[x]' : '[ ]';
    lines.push(`### ${num}. ${check} ${mod.title}`);
    lines.push(`- **Phase:** ${mod.phase} | **Format:** ${mod.resourceType} | **Effort:** ${mod.estimatedHours} hrs | **Status:** ${mod.completed ? 'Completed' : 'In Progress'}`);
    lines.push(`- **Summary:** ${mod.description}`);
    lines.push(`- **Recommended Deliverable:** ${mod.resourceTitle}`);

    if (options.includePracticePrompts && mod.drillPrompt) {
      lines.push(`- **Practice Lab Prompt:** ${mod.drillPrompt}`);
    }

    if (options.includePersonalDrafts) {
      const draft = (drillDrafts[mod.id] || '').trim();
      const fb = drillFeedback[mod.id];
      if (draft) {
        lines.push(`- **Draft Notes:** ${draft.replace(/\n+/g, ' ')}`);
      }
      if (fb) {
        if (fb.strengths.length > 0) {
          lines.push(`- **Coach Feedback — Strengths:** ${fb.strengths.join('; ')}`);
        }
        if (fb.refinements.length > 0) {
          lines.push(`- **Coach Feedback — Refinements:** ${fb.refinements.join('; ')}`);
        }
        if (fb.nextAction) {
          lines.push(`- **Immediate Next Step:** ${fb.nextAction}`);
        }
      }
    }

    lines.push('');
  });

  lines.push('---');
  lines.push(`*Exported from Rezumix — Personalized Career Transition Studio on ${metrics.generatedDateLabel}.*`);
  return lines.join('\n');
}

export function formatRoadmapHtmlDocument(
  roadmap: TransitionRoadmap,
  profile: UserProfile,
  drillDrafts: Record<string, string>,
  drillFeedback: Record<string, ModuleFeedback>,
  options: RoadmapReportOptions
): string {
  const metrics = computeRoadmapMetrics(roadmap);
  const title = `${roadmap.targetRole} — Rezumix Transition Roadmap Report`;

  const transferableHtml =
    roadmap.transferableSkills.length > 0
      ? roadmap.transferableSkills.map((s) => `<li>${escapeHtml(s)}</li>`).join('')
      : '<li class="muted">Not specified</li>';

  const gapsHtml =
    roadmap.skillGaps.length > 0
      ? roadmap.skillGaps.map((g) => `<li>${escapeHtml(g)}</li>`).join('')
      : '<li class="muted">Not specified</li>';

  const phaseRowsHtml = metrics.phaseSummaries
    .map(
      (p) => `
      <tr>
        <td>${escapeHtml(p.phase)}</td>
        <td class="num">${p.completedCount} / ${p.moduleCount}</td>
        <td class="num">${p.completedHours} / ${p.hours} hrs</td>
      </tr>`
    )
    .join('');

  const modulesHtml = roadmap.modules
    .map((mod, idx) => {
      const num = String(idx + 1).padStart(2, '0');
      const draft = (drillDrafts[mod.id] || '').trim();
      const fb = drillFeedback[mod.id];

      const promptSection =
        options.includePracticePrompts && mod.drillPrompt
          ? `<div class="subbox">
               <div class="subbox-label">Practice Lab Prompt</div>
               <p>${escapeHtml(mod.drillPrompt)}</p>
             </div>`
          : '';

      const personalSection =
        options.includePersonalDrafts && (draft || fb)
          ? `<div class="subbox">
               ${draft ? `<div class="subbox-label">Your Draft Deliverable</div><p class="pre">${escapeHtml(draft)}</p>` : ''}
               ${
                 fb
                   ? `<div class="subbox-label" style="margin-top:${draft ? '10px' : '0'}">AI Coach Review</div>
                      ${
                        fb.strengths.length > 0
                          ? `<p><strong>Strengths:</strong> ${escapeHtml(fb.strengths.join(' · '))}</p>`
                          : ''
                      }
                      ${
                        fb.refinements.length > 0
                          ? `<p><strong>Refinements:</strong> ${escapeHtml(fb.refinements.join(' · '))}</p>`
                          : ''
                      }
                      ${fb.nextAction ? `<p><strong>Next step:</strong> ${escapeHtml(fb.nextAction)}</p>` : ''}`
                   : ''
               }
             </div>`
          : '';

      return `
      <article class="module">
        <div class="module-head">
          <div class="module-meta">
            <span>${num}. ${escapeHtml(mod.phase)}</span>
            <span aria-hidden="true">·</span>
            <span>${escapeHtml(mod.resourceType)}</span>
            <span aria-hidden="true">·</span>
            <span class="num">${Number(mod.estimatedHours) || 0} hrs</span>
          </div>
          <div class="status ${mod.completed ? 'done' : 'pending'}">
            ${mod.completed ? '✓ Completed' : 'In Progress'}
          </div>
        </div>
        <h3>${escapeHtml(mod.title)}</h3>
        <p class="desc">${escapeHtml(mod.description)}</p>
        <p class="deliverable"><strong>Recommended deliverable:</strong> ${escapeHtml(mod.resourceTitle)}</p>
        ${promptSection}
        ${personalSection}
      </article>`;
    })
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: letter; margin: 0.6in; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 32px 20px 48px;
      background: #faf8ff;
      color: #1a1230;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      line-height: 1.55;
    }
    .toolbar {
      max-width: 860px;
      margin: 0 auto 16px;
      display: flex;
      justify-content: flex-end;
      gap: 10px;
    }
    .print-btn {
      background: #6d28d9;
      color: #ffffff;
      border: 0;
      border-radius: 8px;
      padding: 10px 18px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .sheet {
      max-width: 860px;
      margin: 0 auto;
      background: #ffffff;
      border: 1px solid #e4dbf9;
      border-radius: 12px;
      padding: 40px 44px;
    }
    .kicker {
      font-size: 12px;
      font-weight: 600;
      color: #6d28d9;
      margin: 0 0 6px;
    }
    h1 {
      font-size: 28px;
      line-height: 1.18;
      margin: 0 0 10px;
      color: #1a1230;
    }
    .subtitle {
      font-size: 13px;
      color: #4a3f6b;
      margin: 0 0 24px;
    }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      border: 1px solid #e4dbf9;
      border-radius: 10px;
      margin-bottom: 26px;
    }
    .kpi {
      padding: 14px 16px;
      border-right: 1px solid #e4dbf9;
    }
    .kpi:last-child { border-right: 0; }
    .kpi-label { font-size: 11px; color: #6c618f; margin-bottom: 4px; }
    .kpi-val { font-size: 18px; font-weight: 700; font-variant-numeric: tabular-nums; color: #1a1230; }
    .kpi-sub { font-size: 11px; color: #6c618f; margin-top: 2px; }
    h2 {
      font-size: 16px;
      margin: 26px 0 10px;
      padding-bottom: 6px;
      border-bottom: 1px solid #e4dbf9;
      color: #1a1230;
    }
    .rationale { font-size: 14px; color: #31274f; margin: 0; }
    .two-col {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 24px;
      margin-top: 12px;
    }
    .col-title { font-size: 12px; font-weight: 700; color: #4a3f6b; margin: 0 0 6px; }
    ul { margin: 0; padding-left: 18px; font-size: 13px; color: #31274f; }
    li { margin-bottom: 4px; }
    .muted { color: #6c618f; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 8px; }
    th, td { padding: 9px 10px; border-bottom: 1px solid #e4dbf9; text-align: left; }
    th { font-size: 11px; color: #6c618f; font-weight: 600; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .module {
      padding: 16px 0;
      border-bottom: 1px solid #e4dbf9;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .module:last-child { border-bottom: 0; }
    .module-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      margin-bottom: 6px;
    }
    .module-meta {
      font-size: 12px;
      color: #6c618f;
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .status { font-size: 12px; font-weight: 600; white-space: nowrap; }
    .status.done { color: #047857; }
    .status.pending { color: #b45309; }
    h3 { font-size: 16px; margin: 0 0 6px; color: #1a1230; }
    .desc { font-size: 13.5px; color: #31274f; margin: 0 0 8px; }
    .deliverable { font-size: 12.5px; color: #4a3f6b; margin: 0; }
    .subbox {
      margin-top: 10px;
      padding: 10px 12px;
      background: #faf8ff;
      border: 1px solid #e4dbf9;
      border-radius: 8px;
      font-size: 12.5px;
      color: #31274f;
    }
    .subbox p { margin: 4px 0 0; }
    .subbox-label { font-size: 11px; font-weight: 700; color: #4a3f6b; }
    .pre { white-space: pre-wrap; }
    .doc-footer {
      margin-top: 28px;
      padding-top: 14px;
      border-top: 1px solid #e4dbf9;
      display: flex;
      justify-content: space-between;
      font-size: 11px;
      color: #6c618f;
    }
    @media print {
      body { background: #ffffff; padding: 0; }
      .toolbar { display: none; }
      .sheet { border: 0; border-radius: 0; padding: 0; max-width: 100%; }
    }
    @media (max-width: 640px) {
      .sheet { padding: 24px 20px; }
      .kpi-grid, .two-col { grid-template-columns: 1fr; }
      .kpi { border-right: 0; border-bottom: 1px solid #e4dbf9; }
      .kpi:last-child { border-bottom: 0; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <button class="print-btn" onclick="window.print()">Print / Save as PDF</button>
  </div>
  <main class="sheet">
    <p class="kicker">REZUMIX · Personalized Career Transition Studio</p>
    <h1>${escapeHtml(roadmap.targetRole)}</h1>
    <p class="subtitle">
      Prepared for ${escapeHtml(profile.displayName || 'Career Explorer')}${
        profile.currentRole ? ` · Current Role: ${escapeHtml(profile.currentRole)}` : ''
      } · Generated ${escapeHtml(metrics.generatedDateLabel)}
    </p>

    <section class="kpi-grid">
      <div class="kpi">
        <div class="kpi-label">Progress</div>
        <div class="kpi-val">${metrics.progressPercent}%</div>
        <div class="kpi-sub">${metrics.completedCount} of ${metrics.totalCount} modules</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Study Effort</div>
        <div class="kpi-val">${metrics.totalHours} hrs</div>
        <div class="kpi-sub">${metrics.remainingHours} hrs remaining</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Estimated Pace</div>
        <div class="kpi-val">${Number(roadmap.estimatedWeeks) || 12} wks</div>
        <div class="kpi-sub">${Number(profile.weeklyHoursAvailable) || 8} hrs / week</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Market Band</div>
        <div class="kpi-val" style="font-size:15px">${escapeHtml(roadmap.salaryBand)}</div>
        <div class="kpi-sub">${escapeHtml(roadmap.demandOutlook)}</div>
      </div>
    </section>

    <h2>Executive Rationale</h2>
    <p class="rationale">${escapeHtml(roadmap.rationale)}</p>

    <h2>Competency Bridge</h2>
    <div class="two-col">
      <div>
        <div class="col-title">Transferable Strengths</div>
        <ul>${transferableHtml}</ul>
      </div>
      <div>
        <div class="col-title">Target Skill Gaps to Close</div>
        <ul>${gapsHtml}</ul>
      </div>
    </div>

    <h2>Phase Summary</h2>
    <table>
      <thead>
        <tr>
          <th>Phase</th>
          <th class="num">Modules Completed</th>
          <th class="num">Study Hours</th>
        </tr>
      </thead>
      <tbody>${phaseRowsHtml}</tbody>
    </table>

    <h2>Sequenced Learning Curriculum</h2>
    <section>${modulesHtml}</section>

    <footer class="doc-footer">
      <span>Rezumix · Transition Roadmap Summary</span>
      <span>${escapeHtml(metrics.generatedDateLabel)}</span>
    </footer>
  </main>
</body>
</html>`;
}
