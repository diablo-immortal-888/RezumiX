import { jsPDF } from 'jspdf';
import { ModuleFeedback, TransitionRoadmap, UserProfile } from '../types/career';
import { sanitizePdfText } from './resumePdfExport';
import {
  computeRoadmapMetrics,
  RoadmapReportOptions,
  slugifyFilename,
} from './roadmapReport';

export interface BuiltRoadmapPdf {
  doc: jsPDF;
  filename: string;
  pageCount: number;
}

const COLORS = {
  ink: [26, 18, 48] as const,
  secondary: [74, 63, 107] as const,
  muted: [108, 97, 143] as const,
  accent: [109, 40, 217] as const,
  accentSoft: [245, 240, 255] as const,
  surfaceSubtle: [250, 248, 255] as const,
  line: [228, 219, 249] as const,
  lineStrong: [204, 190, 238] as const,
  emerald: [4, 120, 87] as const,
  emeraldSoft: [236, 253, 245] as const,
  amber: [180, 83, 9] as const,
  amberSoft: [255, 251, 235] as const,
  white: [255, 255, 255] as const,
};

function setTextRgb(doc: jsPDF, rgb: readonly [number, number, number]) {
  doc.setTextColor(rgb[0], rgb[1], rgb[2]);
}

function setFillRgb(doc: jsPDF, rgb: readonly [number, number, number]) {
  doc.setFillColor(rgb[0], rgb[1], rgb[2]);
}

function setDrawRgb(doc: jsPDF, rgb: readonly [number, number, number]) {
  doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
}

function drawCheckbox(doc: jsPDF, x: number, y: number, size: number, checked: boolean) {
  if (checked) {
    setFillRgb(doc, COLORS.accent);
    setDrawRgb(doc, COLORS.accent);
    doc.roundedRect(x, y, size, size, 2, 2, 'FD');
    setDrawRgb(doc, COLORS.white);
    doc.setLineWidth(1.3);
    doc.line(x + size * 0.23, y + size * 0.53, x + size * 0.44, y + size * 0.74);
    doc.line(x + size * 0.44, y + size * 0.74, x + size * 0.79, y + size * 0.28);
    doc.setLineWidth(0.6);
  } else {
    setFillRgb(doc, COLORS.white);
    setDrawRgb(doc, COLORS.lineStrong);
    doc.setLineWidth(0.9);
    doc.roundedRect(x, y, size, size, 2, 2, 'FD');
    doc.setLineWidth(0.6);
  }
}

export function buildRoadmapPdf(
  roadmap: TransitionRoadmap,
  profile: UserProfile,
  drillDrafts: Record<string, string>,
  drillFeedback: Record<string, ModuleFeedback>,
  options: RoadmapReportOptions
): BuiltRoadmapPdf {
  const format = options.pageFormat === 'a4' ? 'a4' : 'letter';
  const includeOfflineTracker = options.includeOfflineTracker !== false;
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format,
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 42;
  const marginTop = 44;
  const footerReserve = 40;
  const contentWidth = pageWidth - marginX * 2;
  const maxY = pageHeight - footerReserve;

  const metrics = computeRoadmapMetrics(roadmap);
  const safeRole = sanitizePdfText(roadmap.targetRole || 'Career Transition Roadmap');
  const safeName = sanitizePdfText(profile.displayName || 'Career Explorer');
  const safeCurrentRole = sanitizePdfText(profile.currentRole || '');
  const safeDate = sanitizePdfText(metrics.generatedDateLabel);

  let y = marginTop;

  const startNewPage = () => {
    doc.addPage();
    // Subtle running header on pages 2+
    setFillRgb(doc, COLORS.accent);
    doc.rect(0, 0, pageWidth, 4, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    setTextRgb(doc, COLORS.accent);
    doc.text('REZUMIX', marginX, 24);
    doc.setFont('helvetica', 'normal');
    setTextRgb(doc, COLORS.muted);
    const headerSuffix = `  ·  Transition Roadmap: ${safeRole}`;
    const trimmedSuffix = doc.splitTextToSize(headerSuffix, contentWidth - 60)[0] || '';
    doc.text(trimmedSuffix, marginX + 42, 24);
    setDrawRgb(doc, COLORS.line);
    doc.setLineWidth(0.6);
    doc.line(marginX, 31, pageWidth - marginX, 31);
    y = 46;
  };

  const ensureSpace = (neededPt: number) => {
    if (y + neededPt > maxY) {
      startNewPage();
    }
  };

  const drawSectionHeading = (title: string) => {
    ensureSpace(34);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    setTextRgb(doc, COLORS.ink);
    doc.text(sanitizePdfText(title), marginX, y);
    y += 6;
    setDrawRgb(doc, COLORS.line);
    doc.setLineWidth(0.9);
    doc.line(marginX, y, pageWidth - marginX, y);
    y += 14;
  };

  // --- PAGE 1 TOP ACCENT BAND ---
  setFillRgb(doc, COLORS.accent);
  doc.rect(0, 0, pageWidth, 6, 'F');

  // --- MASTHEAD ---
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  setTextRgb(doc, COLORS.accent);
  doc.text('REZUMIX  ·  PERSONALIZED CAREER TRANSITION STUDIO', marginX, y);
  y += 20;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(21);
  setTextRgb(doc, COLORS.ink);
  const roleLines: string[] = doc.splitTextToSize(safeRole, contentWidth);
  doc.text(roleLines, marginX, y);
  y += roleLines.length * 24 + 2;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.2);
  setTextRgb(doc, COLORS.muted);
  const metaParts = [
    `Prepared for ${safeName}`,
    safeCurrentRole ? `Current Role: ${safeCurrentRole}` : '',
    `Generated ${safeDate}`,
  ].filter(Boolean);
  const metaLines: string[] = doc.splitTextToSize(metaParts.join('  ·  '), contentWidth);
  doc.text(metaLines, marginX, y);
  y += metaLines.length * 13 + 8;

  // Overall Progress Bar
  const barHeight = 6;
  setFillRgb(doc, COLORS.accentSoft);
  doc.roundedRect(marginX, y, contentWidth, barHeight, 3, 3, 'F');
  if (metrics.progressPercent > 0) {
    const fillW = Math.max(8, (contentWidth * Math.min(100, metrics.progressPercent)) / 100);
    setFillRgb(doc, COLORS.accent);
    doc.roundedRect(marginX, y, fillW, barHeight, 3, 3, 'F');
  }
  y += barHeight + 14;

  // --- 4-COLUMN EXECUTIVE KPI STRIP ---
  const kpiHeight = 56;
  const colW = contentWidth / 4;
  setFillRgb(doc, COLORS.surfaceSubtle);
  setDrawRgb(doc, COLORS.line);
  doc.setLineWidth(0.75);
  doc.roundedRect(marginX, y, contentWidth, kpiHeight, 6, 6, 'FD');

  const kpis = [
    {
      label: 'COMPLETION',
      value: `${metrics.progressPercent}%`,
      sub: `${metrics.completedCount} of ${metrics.totalCount} modules`,
    },
    {
      label: 'STUDY EFFORT',
      value: `${metrics.totalHours} hrs`,
      sub: `${metrics.remainingHours} hrs remaining`,
    },
    {
      label: 'TARGET TIMELINE',
      value: `${Number(roadmap.estimatedWeeks) || 12} wks`,
      sub: `${Number(profile.weeklyHoursAvailable) || 8} hrs / week pace`,
    },
    {
      label: 'MARKET BAND',
      value: sanitizePdfText(roadmap.salaryBand || 'Market competitive'),
      sub: sanitizePdfText(roadmap.demandOutlook || 'Active hiring'),
    },
  ];

  kpis.forEach((kpi, idx) => {
    const cellX = marginX + idx * colW;
    if (idx > 0) {
      setDrawRgb(doc, COLORS.line);
      doc.line(cellX, y + 6, cellX, y + kpiHeight - 6);
    }
    const padX = cellX + 10;
    const innerW = colW - 18;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    setTextRgb(doc, COLORS.muted);
    doc.text(kpi.label, padX, y + 14);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(idx === 3 ? 9.5 : 13);
    setTextRgb(doc, COLORS.ink);
    const valLine = (doc.splitTextToSize(kpi.value, innerW) as string[])[0] || kpi.value;
    doc.text(valLine, padX, y + 31);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    setTextRgb(doc, COLORS.secondary);
    const subLine = (doc.splitTextToSize(kpi.sub, innerW) as string[])[0] || kpi.sub;
    doc.text(subLine, padX, y + 45);
  });

  y += kpiHeight + 20;

  // --- EXECUTIVE TRANSITION RATIONALE ---
  if (roadmap.rationale && roadmap.rationale.trim()) {
    drawSectionHeading('Executive Transition Rationale');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    setTextRgb(doc, COLORS.secondary);
    const rationaleLines: string[] = doc.splitTextToSize(
      sanitizePdfText(roadmap.rationale),
      contentWidth
    );
    for (const line of rationaleLines) {
      ensureSpace(14);
      doc.text(line, marginX, y);
      y += 13.5;
    }
    y += 10;
  }

  // --- COMPETENCY BRIDGE (2-COLUMN) ---
  if (roadmap.transferableSkills.length > 0 || roadmap.skillGaps.length > 0) {
    drawSectionHeading('Competency Bridge');
    const halfGap = 18;
    const halfW = (contentWidth - halfGap) / 2;
    const leftX = marginX;
    const rightX = marginX + halfW + halfGap;

    const leftItems =
      roadmap.transferableSkills.length > 0
        ? roadmap.transferableSkills.map((s) => sanitizePdfText(s))
        : ['Not specified'];
    const rightItems =
      roadmap.skillGaps.length > 0
        ? roadmap.skillGaps.map((g) => sanitizePdfText(g))
        : ['Not specified'];

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    const measureListHeight = (items: string[]) =>
      items.reduce((sum, item) => {
        const lines: string[] = doc.splitTextToSize(item, halfW - 14);
        return sum + lines.length * 12.5 + 3.5;
      }, 16);

    const blockH = Math.max(measureListHeight(leftItems), measureListHeight(rightItems));
    ensureSpace(Math.min(blockH, 160));

    const startY = y;

    // Left column: Transferable Strengths
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    setTextRgb(doc, COLORS.emerald);
    doc.text('TRANSFERABLE STRENGTHS', leftX, startY);
    let ly = startY + 13;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    setTextRgb(doc, COLORS.ink);
    for (const item of leftItems) {
      const lines: string[] = doc.splitTextToSize(item, halfW - 14);
      setFillRgb(doc, COLORS.emerald);
      doc.circle(leftX + 3, ly - 3, 2, 'F');
      doc.text(lines, leftX + 11, ly);
      ly += lines.length * 12.5 + 3.5;
    }

    // Right column: Target Skill Gaps
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    setTextRgb(doc, COLORS.accent);
    doc.text('TARGET SKILL GAPS TO CLOSE', rightX, startY);
    let ry = startY + 13;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    setTextRgb(doc, COLORS.ink);
    for (const item of rightItems) {
      const lines: string[] = doc.splitTextToSize(item, halfW - 14);
      setFillRgb(doc, COLORS.accent);
      doc.circle(rightX + 3, ry - 3, 2, 'F');
      doc.text(lines, rightX + 11, ry);
      ry += lines.length * 12.5 + 3.5;
    }

    y = Math.max(ly, ry) + 12;
  }

  // --- PHASE BREAKDOWN TABLE ---
  if (metrics.phaseSummaries.length > 0) {
    drawSectionHeading('Phase Breakdown');
    const rowH = 22;
    const tableNeed = rowH * (metrics.phaseSummaries.length + 1) + 8;
    ensureSpace(Math.min(tableNeed, 160));

    // Table header
    setFillRgb(doc, COLORS.accentSoft);
    doc.rect(marginX, y - 4, contentWidth, rowH, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    setTextRgb(doc, COLORS.secondary);
    doc.text('PHASE', marginX + 10, y + 10);
    doc.text('MODULES', marginX + contentWidth - 155, y + 10, { align: 'right' });
    doc.text('STUDY HOURS', marginX + contentWidth - 75, y + 10, { align: 'right' });
    doc.text('PROGRESS', marginX + contentWidth - 10, y + 10, { align: 'right' });
    y += rowH;

    metrics.phaseSummaries.forEach((phase, idx) => {
      ensureSpace(rowH + 4);
      if (idx % 2 === 1) {
        setFillRgb(doc, COLORS.surfaceSubtle);
        doc.rect(marginX, y - 4, contentWidth, rowH, 'F');
      }
      const pct =
        phase.moduleCount > 0
          ? Math.round((phase.completedCount / phase.moduleCount) * 100)
          : 0;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.8);
      setTextRgb(doc, COLORS.ink);
      const phaseText =
        (doc.splitTextToSize(sanitizePdfText(phase.phase), contentWidth - 220) as string[])[0] ||
        sanitizePdfText(phase.phase);
      doc.text(phaseText, marginX + 10, y + 10);

      doc.setFont('helvetica', 'normal');
      setTextRgb(doc, COLORS.secondary);
      doc.text(
        `${phase.completedCount} / ${phase.moduleCount}`,
        marginX + contentWidth - 155,
        y + 10,
        { align: 'right' }
      );
      doc.text(
        `${phase.completedHours} / ${phase.hours} hrs`,
        marginX + contentWidth - 75,
        y + 10,
        { align: 'right' }
      );

      doc.setFont('helvetica', 'bold');
      setTextRgb(doc, pct === 100 ? COLORS.emerald : COLORS.accent);
      doc.text(`${pct}%`, marginX + contentWidth - 10, y + 10, { align: 'right' });

      setDrawRgb(doc, COLORS.line);
      doc.setLineWidth(0.5);
      doc.line(marginX, y + rowH - 4, marginX + contentWidth, y + rowH - 4);
      y += rowH;
    });

    y += 14;
  }

  // --- SEQUENCED LEARNING CURRICULUM (OFFLINE TRACKING CARDS) ---
  drawSectionHeading('Sequenced Learning Curriculum & Offline Tracker');

  roadmap.modules.forEach((mod, idx) => {
    const num = String(idx + 1).padStart(2, '0');
    const safePhase = sanitizePdfText(mod.phase || 'Core Phase');
    const safeType = sanitizePdfText(mod.resourceType || 'Module');
    const safeTitle = sanitizePdfText(mod.title || `Module ${num}`);
    const safeDesc = sanitizePdfText(mod.description || '');
    const safeDeliverable = sanitizePdfText(mod.resourceTitle || '');
    const safePrompt =
      options.includePracticePrompts && mod.drillPrompt ? sanitizePdfText(mod.drillPrompt) : '';
    const rawDraft = (drillDrafts[mod.id] || '').trim();
    const safeDraft = options.includePersonalDrafts && rawDraft ? sanitizePdfText(rawDraft) : '';
    const fb = options.includePersonalDrafts ? drillFeedback[mod.id] : undefined;

    const cardPadX = 14;
    const checkColW = 24;
    const textX = marginX + cardPadX + checkColW;
    const textW = contentWidth - cardPadX * 2 - checkColW;

    // Pre-measure heights to keep each module card clean & non-orphaned
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    const titleLines: string[] = doc.splitTextToSize(safeTitle, textW);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    const descLines: string[] = safeDesc ? doc.splitTextToSize(safeDesc, textW) : [];

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.4);
    const deliverableLines: string[] = safeDeliverable
      ? doc.splitTextToSize(`Recommended deliverable: ${safeDeliverable}`, textW)
      : [];

    const promptLines: string[] = safePrompt
      ? doc.splitTextToSize(safePrompt, textW - 18)
      : [];
    const draftLines: string[] = safeDraft
      ? doc.splitTextToSize(safeDraft, textW - 18)
      : [];

    const fbLines: string[] = [];
    if (fb) {
      if (fb.strengths.length > 0) {
        fbLines.push(
          ...doc.splitTextToSize(
            `Strengths: ${sanitizePdfText(fb.strengths.join(' · '))}`,
            textW - 18
          )
        );
      }
      if (fb.refinements.length > 0) {
        fbLines.push(
          ...doc.splitTextToSize(
            `Refinements: ${sanitizePdfText(fb.refinements.join(' · '))}`,
            textW - 18
          )
        );
      }
      if (fb.nextAction) {
        fbLines.push(
          ...doc.splitTextToSize(
            `Next step: ${sanitizePdfText(fb.nextAction)}`,
            textW - 18
          )
        );
      }
    }

    const coreHeight =
      22 + // meta line
      titleLines.length * 14 +
      (descLines.length > 0 ? descLines.length * 12 + 4 : 0) +
      (deliverableLines.length > 0 ? deliverableLines.length * 11.5 + 4 : 0) +
      10;

    const promptBoxH = promptLines.length > 0 ? promptLines.length * 11 + 22 : 0;
    const personalBoxH =
      draftLines.length > 0 || fbLines.length > 0
        ? (draftLines.length > 0 ? draftLines.length * 11 + 16 : 0) +
          (fbLines.length > 0 ? fbLines.length * 11 + 16 : 0) +
          10
        : 0;
    const trackerStripH = includeOfflineTracker ? 24 : 0;
    const totalCardH =
      coreHeight +
      (promptBoxH > 0 ? promptBoxH + 8 : 0) +
      (personalBoxH > 0 ? personalBoxH + 8 : 0) +
      (trackerStripH > 0 ? trackerStripH + 6 : 0) +
      8;

    // If the entire card fits on one page and won't fit here, move to a fresh page
    if (totalCardH <= maxY - 50 && y + totalCardH > maxY) {
      startNewPage();
    } else if (y + coreHeight + 16 > maxY) {
      startNewPage();
    }

    const cardStartY = y;
    const cardFitsSinglePage = y + totalCardH <= maxY;

    if (cardFitsSinglePage) {
      setFillRgb(doc, COLORS.white);
      setDrawRgb(doc, COLORS.line);
      doc.setLineWidth(0.75);
      doc.roundedRect(marginX, cardStartY, contentWidth, totalCardH, 6, 6, 'FD');
    } else {
      // Top rule for extra-long module cards that span pages
      setDrawRgb(doc, COLORS.lineStrong);
      doc.setLineWidth(0.8);
      doc.line(marginX, cardStartY, marginX + contentWidth, cardStartY);
    }

    // Draw offline checkbox
    drawCheckbox(doc, marginX + cardPadX, cardStartY + 13, 13, Boolean(mod.completed));

    let cy = cardStartY + 16;

    // Meta row + Status pill
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    setTextRgb(doc, COLORS.muted);
    const metaLabel = `${num}. ${safePhase}  ·  ${safeType}  ·  ${Number(mod.estimatedHours) || 0} hrs`;
    const metaShort = (doc.splitTextToSize(metaLabel, textW - 85) as string[])[0] || metaLabel;
    doc.text(metaShort, textX, cy);

    const statusLabel = mod.completed ? 'COMPLETED' : 'IN PROGRESS';
    const pillW = mod.completed ? 62 : 66;
    const pillX = marginX + contentWidth - cardPadX - pillW;
    setFillRgb(doc, mod.completed ? COLORS.emeraldSoft : COLORS.amberSoft);
    doc.roundedRect(pillX, cy - 8.5, pillW, 13, 3, 3, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    setTextRgb(doc, mod.completed ? COLORS.emerald : COLORS.amber);
    doc.text(statusLabel, pillX + pillW / 2, cy, { align: 'center' });

    cy += 15;

    // Module Title
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    setTextRgb(doc, COLORS.ink);
    doc.text(titleLines, textX, cy);
    cy += titleLines.length * 14;

    // Module Description
    if (descLines.length > 0) {
      cy += 2;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.8);
      setTextRgb(doc, COLORS.secondary);
      for (const line of descLines) {
        if (cy + 12 > maxY) {
          startNewPage();
          cy = y;
        }
        doc.text(line, textX, cy);
        cy += 12;
      }
    }

    // Deliverable
    if (deliverableLines.length > 0) {
      cy += 4;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.4);
      setTextRgb(doc, COLORS.ink);
      for (const line of deliverableLines) {
        if (cy + 11.5 > maxY) {
          startNewPage();
          cy = y;
        }
        doc.text(line, textX, cy);
        cy += 11.5;
      }
    }

    // Optional Practice Prompt Box
    if (promptLines.length > 0) {
      cy += 6;
      const boxH = promptLines.length * 11 + 20;
      if (cy + boxH > maxY) {
        startNewPage();
        cy = y;
      }
      setFillRgb(doc, COLORS.surfaceSubtle);
      setDrawRgb(doc, COLORS.line);
      doc.setLineWidth(0.55);
      doc.roundedRect(textX, cy, textW, boxH, 4, 4, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      setTextRgb(doc, COLORS.accent);
      doc.text('PRACTICE LAB PROMPT', textX + 9, cy + 12);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      setTextRgb(doc, COLORS.secondary);
      doc.text(promptLines, textX + 9, cy + 23);
      cy += boxH + 4;
    }

    // Optional Draft & Coach Feedback Box
    if (draftLines.length > 0 || fbLines.length > 0) {
      cy += 5;
      const boxH =
        (draftLines.length > 0 ? draftLines.length * 11 + 16 : 0) +
        (fbLines.length > 0 ? fbLines.length * 11 + 16 : 0) +
        8;
      if (cy + Math.min(boxH, 120) > maxY) {
        startNewPage();
        cy = y;
      }
      if (cy + boxH <= maxY) {
        setFillRgb(doc, COLORS.surfaceSubtle);
        setDrawRgb(doc, COLORS.line);
        doc.setLineWidth(0.55);
        doc.roundedRect(textX, cy, textW, boxH, 4, 4, 'FD');
      }
      let innerY = cy + 12;
      if (draftLines.length > 0) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        setTextRgb(doc, COLORS.secondary);
        doc.text('YOUR DRAFT DELIVERABLE', textX + 9, innerY);
        innerY += 11;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.2);
        setTextRgb(doc, COLORS.ink);
        for (const line of draftLines) {
          if (innerY + 11 > maxY) {
            startNewPage();
            innerY = y;
          }
          doc.text(line, textX + 9, innerY);
          innerY += 11;
        }
        innerY += 5;
      }
      if (fbLines.length > 0) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        setTextRgb(doc, COLORS.accent);
        doc.text('AI COACH REVIEW', textX + 9, innerY);
        innerY += 11;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.2);
        setTextRgb(doc, COLORS.secondary);
        for (const line of fbLines) {
          if (innerY + 11 > maxY) {
            startNewPage();
            innerY = y;
          }
          doc.text(line, textX + 9, innerY);
          innerY += 11;
        }
      }
      cy = innerY + 6;
    }

    // Offline Tracking Write-In Strip
    if (includeOfflineTracker) {
      cy += 6;
      if (cy + 20 > maxY) {
        startNewPage();
        cy = y;
      }
      setDrawRgb(doc, COLORS.line);
      doc.setLineWidth(0.5);
      doc.line(textX, cy, textX + textW, cy);
      cy += 13;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6);
      setTextRgb(doc, COLORS.muted);
      doc.text(
        mod.completed
          ? 'Completed  ·  Review Notes: _________________________________________________________'
          : 'Target Date: ____ / ____ / ______    Actual Hours: ______    Notes: __________________________',
        textX,
        cy
      );
      cy += 6;
    }

    y = cardFitsSinglePage ? cardStartY + totalCardH + 10 : cy + 12;
  });

  // --- STAMP FOOTERS & PAGE NUMBERS ON EVERY PAGE ---
  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p += 1) {
    doc.setPage(p);
    const footerY = pageHeight - 22;
    setDrawRgb(doc, COLORS.line);
    doc.setLineWidth(0.6);
    doc.line(marginX, footerY - 10, pageWidth - marginX, footerY - 10);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    setTextRgb(doc, COLORS.muted);
    doc.text(
      `Rezumix  ·  Personalized Career Transition Studio  ·  ${safeDate}`,
      marginX,
      footerY
    );
    doc.text(`Page ${p} of ${pageCount}`, pageWidth - marginX, footerY, {
      align: 'right',
    });
  }

  const dateSuffix = new Date().toISOString().slice(0, 10);
  const filename = `rezumix-roadmap-${slugifyFilename(roadmap.targetRole)}-${dateSuffix}.pdf`;

  return { doc, filename, pageCount };
}

export function exportRoadmapToPdf(
  roadmap: TransitionRoadmap,
  profile: UserProfile,
  drillDrafts: Record<string, string>,
  drillFeedback: Record<string, ModuleFeedback>,
  options: RoadmapReportOptions
): { filename: string; pageCount: number } {
  const { doc, filename, pageCount } = buildRoadmapPdf(
    roadmap,
    profile,
    drillDrafts,
    drillFeedback,
    options
  );
  doc.save(filename);
  return { filename, pageCount };
}
