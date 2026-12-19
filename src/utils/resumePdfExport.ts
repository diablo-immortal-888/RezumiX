import { jsPDF } from 'jspdf';
import { ForgedResumeData } from '../types/career';
import {
  buildManualTrimSuggestions,
  condenseResumeForOnePage,
  isA4RegionFormat,
  ONE_PAGE_DENSITY_PRESETS,
  OnePageDensityPreset,
} from './resumeOnePageFit';

function slugifyRole(value: string): string {
  const cleaned = value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'transition';
}

const WIN_ANSI_EXTENDED = new Set([
  0x20ac, // €
  0x2013, // –
  0x2014, // —
  0x2022, // •
  0x2122, // ™
  0x2020, // †
  0x2021, // ‡
  0x2030, // ‰
  0x2039, // ‹
  0x203a, // ›
  0x0152, // Œ
  0x0153, // œ
  0x0160, // Š
  0x0161, // š
  0x0178, // Ÿ
  0x017d, // Ž
  0x017e, // ž
]);

/**
 * Normalizes Unicode punctuation, currency symbols (such as ₹), and unsupported glyphs
 * into WinAnsi-safe equivalents so jsPDF Helvetica never falls back to wide UTF-16 encoding.
 */
export function sanitizePdfText(raw: string): string {
  if (!raw) return '';
  const normalized = raw
    .replace(/\u20B9\s*/g, 'INR ')
    .replace(/\u20A9\s*/g, 'KRW ')
    .replace(/\u20BD\s*/g, 'RUB ')
    .replace(/\u20BA\s*/g, 'TRY ')
    .replace(/\u20B1\s*/g, 'PHP ')
    .replace(/\u0E3F\s*/g, 'THB ')
    .replace(/\u20AA\s*/g, 'ILS ')
    .replace(/\u20AB\s*/g, 'VND ')
    .replace(/[→➜➔⇒]/g, '->')
    .replace(/[←⇐]/g, '<-')
    .replace(/↔/g, '<->')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/≈/g, '~')
    .replace(/≠/g, '!=')
    .replace(/×/g, 'x')
    .replace(/÷/g, '/')
    .replace(/[✓✔☑]/g, '')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/…/g, '...')
    .replace(/ﬁ/g, 'fi')
    .replace(/ﬂ/g, 'fl')
    .replace(/[\u00A0\u202F\u2009]/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '');

  let out = '';
  for (const ch of normalized) {
    const code = ch.codePointAt(0) ?? 0;
    if (
      (code >= 0x20 && code <= 0x7e) ||
      (code >= 0xa0 && code <= 0xff) ||
      WIN_ANSI_EXTENDED.has(code)
    ) {
      out += ch;
    } else if (code === 0x09 || code === 0x0a || code === 0x0d) {
      out += ' ';
    }
  }
  return out.replace(/\s{2,}/g, ' ').trim();
}

export interface OnePageFitMeta {
  fittedData: ForgedResumeData;
  preset: OnePageDensityPreset;
  pageFormat: 'A4' | 'Letter';
  trimStage: number;
  bulletsPruned: number;
  bulletsShortened: number;
  rolesTrimmed: number;
  projectsTrimmed: number;
  wasCondensed: boolean;
  exceededNinePtFloor: boolean;
  hitHardClipFloor: boolean;
  adjustmentSummary: string;
  manualTrimSuggestions: string[];
  fillRatio: number;
}

export interface BuiltResumePdf extends OnePageFitMeta {
  doc: jsPDF;
  filename: string;
}

interface RenderAttemptResult {
  doc: jsPDF;
  overflowed: boolean;
  usedY: number;
  maxY: number;
}

/**
 * Renders a single-page PDF attempt for any of the 3 templates without EVER calling doc.addPage().
 * Tracks exact vertical bounds (for both columns in Compact Two-Column) so the auto-fit solver
 * can pick the cleanest density and condensation pass that strictly fits 1 A4/Letter page.
 */
function renderOnePageAttempt(
  data: ForgedResumeData,
  preset: OnePageDensityPreset,
  isA4: boolean,
  hardClip = false
): RenderAttemptResult {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: isA4 ? 'a4' : 'letter',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = preset.marginX;
  const marginY = preset.marginY;
  const contentWidth = pageWidth - marginX * 2;
  const maxY = pageHeight - marginY;

  const isModern = data.templateId === 'modern-technical';
  const isTwoCol = data.templateId === 'compact-two-column';

  const inkDark: [number, number, number] = [26, 18, 48];
  const inkMuted: [number, number, number] = [82, 74, 112];
  const accentRgb: [number, number, number] = isModern ? [109, 40, 217] : [45, 36, 72];
  const ruleRgb: [number, number, number] = [214, 205, 236];

  let y = marginY + preset.nameSize * 0.72;
  let overflowed = false;

  const canDrawAt = (targetY: number, neededHeight = 0): boolean => {
    if (targetY + neededHeight > maxY) {
      overflowed = true;
      return !hardClip;
    }
    return true;
  };

  // --- Streamlined Header (Single-line contact row prioritized) ---
  const cleanName = sanitizePdfText(data.header.fullName || 'Candidate Name');
  const cleanHeadline = sanitizePdfText(data.header.headline);
  const contactItems = [
    data.header.email,
    data.header.phone,
    data.header.location,
    ...data.header.links,
  ]
    .map((s) => sanitizePdfText(s))
    .filter(Boolean);

  const headerInnerWidth = isModern ? contentWidth - 14 : contentWidth;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(preset.nameSize);
  const nameLines = doc.splitTextToSize(cleanName, headerInnerWidth) as string[];

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(preset.headlineSize);
  const headlineLines = cleanHeadline
    ? (doc.splitTextToSize(cleanHeadline, headerInnerWidth) as string[])
    : [];

  // Fit contact line on a single crisp horizontal row whenever possible
  let contactFontSize = preset.contactSize;
  let contactStr = contactItems.join('  ·  ');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(contactFontSize);
  if (contactStr && doc.getTextWidth(contactStr) > headerInnerWidth) {
    contactStr = contactItems.join(' · ');
  }
  if (contactStr && doc.getTextWidth(contactStr) > headerInnerWidth) {
    contactFontSize = Math.max(7.8, preset.contactSize - 0.6);
    doc.setFontSize(contactFontSize);
  }
  const contactLines = contactStr
    ? (doc.splitTextToSize(contactStr, headerInnerWidth) as string[])
    : [];

  const headerTextHeight =
    nameLines.length * preset.nameLineHeight +
    (headlineLines.length > 0 ? headlineLines.length * preset.headlineLineHeight + 1.5 : 0) +
    (contactLines.length > 0 ? contactLines.length * preset.contactLineHeight + 2 : 0);

  if (isModern) {
    const boxTop = marginY - 2;
    const boxHeight = headerTextHeight + 14;
    doc.setFillColor(246, 243, 254);
    doc.rect(marginX - 6, boxTop, contentWidth + 12, boxHeight, 'F');
    doc.setFillColor(109, 40, 217);
    doc.rect(marginX - 6, boxTop, 3.5, boxHeight, 'F');
    y = boxTop + 14 + preset.nameSize * 0.45;
  }

  const headerTextX = isModern ? marginX + 5 : marginX;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(preset.nameSize);
  doc.setTextColor(...inkDark);
  for (const line of nameLines) {
    doc.text(line, headerTextX, y);
    y += preset.nameLineHeight;
  }

  if (headlineLines.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(preset.headlineSize);
    doc.setTextColor(...accentRgb);
    for (const line of headlineLines) {
      doc.text(line, headerTextX, y);
      y += preset.headlineLineHeight;
    }
    y += 1.5;
  }

  if (contactLines.length > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(contactFontSize);
    doc.setTextColor(...inkMuted);
    for (const line of contactLines) {
      doc.text(line, headerTextX, y);
      y += preset.contactLineHeight;
    }
    y += 2;
  }

  if (!isModern) {
    doc.setDrawColor(...inkDark);
    doc.setLineWidth(1.0);
    doc.line(marginX, y, marginX + contentWidth, y);
    y += preset.headerGapAfter;
  } else {
    y += preset.headerGapAfter + 2;
  }

  // --- TEMPLATE A: COMPACT TWO-COLUMN (Strict 1-Page, Independent Left + Sidebar Tracking) ---
  if (isTwoCol) {
    const leftWidth = contentWidth * 0.65;
    const gutter = 15;
    const dividerX = marginX + leftWidth + gutter / 2;
    const rightX = marginX + leftWidth + gutter;
    const rightWidth = contentWidth - leftWidth - gutter;

    const startColumnsY = y;
    let leftY = startColumnsY;
    let rightY = startColumnsY;

    const drawLeftHeading = (title: string) => {
      if (leftY > startColumnsY + 2) leftY += preset.sectionGapBefore;
      if (!canDrawAt(leftY, preset.sectionSize + preset.sectionGapAfter + preset.bodyLineHeight)) {
        if (hardClip) return false;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(preset.sectionSize);
      doc.setTextColor(...accentRgb);
      doc.text(sanitizePdfText(title).toUpperCase(), marginX, leftY);
      leftY += 3.5;
      doc.setDrawColor(...ruleRgb);
      doc.setLineWidth(0.7);
      doc.line(marginX, leftY, marginX + leftWidth, leftY);
      leftY += preset.sectionGapAfter;
      return true;
    };

    const drawLeftText = (
      rawText: string,
      size: number,
      lh: number,
      color: [number, number, number],
      style: 'normal' | 'bold' = 'normal',
      indent = 0
    ) => {
      const clean = sanitizePdfText(rawText);
      if (!clean) return;
      doc.setFont('helvetica', style);
      doc.setFontSize(size);
      doc.setTextColor(...color);
      const lines = doc.splitTextToSize(clean, leftWidth - indent) as string[];
      for (const line of lines) {
        if (!canDrawAt(leftY, 0)) {
          if (hardClip) return;
        }
        doc.text(line, marginX + indent, leftY);
        leftY += lh;
      }
    };

    const drawLeftBullets = (bullets: string[]) => {
      for (const rawBullet of bullets) {
        const clean = sanitizePdfText(rawBullet);
        if (!clean) continue;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(preset.bodySize);
        doc.setTextColor(...inkDark);
        const wrapped = doc.splitTextToSize(clean, leftWidth - 10) as string[];
        for (let idx = 0; idx < wrapped.length; idx += 1) {
          if (!canDrawAt(leftY, 0)) {
            if (hardClip) return;
          }
          if (idx === 0) doc.text('•', marginX + 1.5, leftY);
          doc.text(wrapped[idx], marginX + 10, leftY);
          leftY += preset.bodyLineHeight;
        }
        leftY += preset.bulletGap;
      }
    };

    if (sanitizePdfText(data.summary)) {
      if (drawLeftHeading('Summary')) {
        drawLeftText(data.summary, preset.bodySize, preset.bodyLineHeight, inkDark);
      }
    }

    if (data.experience.length > 0) {
      if (drawLeftHeading('Experience')) {
        for (const exp of data.experience) {
          if (!canDrawAt(leftY, preset.roleLineHeight + preset.bodyLineHeight)) {
            if (hardClip) break;
          }
          drawLeftText(
            `${exp.role}${exp.company ? ` — ${exp.company}` : ''}`,
            preset.roleSize,
            preset.roleLineHeight,
            inkDark,
            'bold'
          );
          const sub = [exp.period, exp.location].map(sanitizePdfText).filter(Boolean).join(' · ');
          if (sub) {
            drawLeftText(sub, preset.metaSize, preset.metaLineHeight, inkMuted);
          }
          drawLeftBullets(exp.bullets);
          leftY += preset.itemGap;
        }
      }
    }

    if (data.projects.length > 0) {
      if (drawLeftHeading('Selected Projects')) {
        for (const proj of data.projects) {
          if (!canDrawAt(leftY, preset.roleLineHeight + preset.bodyLineHeight)) {
            if (hardClip) break;
          }
          drawLeftText(
            `${proj.title}${proj.subtitle ? ` — ${proj.subtitle}` : ''}`,
            preset.roleSize - 0.1,
            preset.roleLineHeight - 0.3,
            inkDark,
            'bold'
          );
          if (sanitizePdfText(proj.link)) {
            drawLeftText(proj.link, preset.metaSize, preset.metaLineHeight, inkMuted);
          }
          drawLeftBullets(proj.bullets);
          leftY += preset.itemGap;
        }
      }
    }

    // Sidebar Column
    const drawRightHeading = (title: string) => {
      if (rightY > startColumnsY + 2) rightY += preset.sectionGapBefore;
      if (!canDrawAt(rightY, preset.sectionSize + preset.sectionGapAfter + preset.metaLineHeight)) {
        if (hardClip) return false;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(preset.sectionSize - 0.2);
      doc.setTextColor(...accentRgb);
      doc.text(sanitizePdfText(title).toUpperCase(), rightX, rightY);
      rightY += 3.5;
      doc.setDrawColor(...ruleRgb);
      doc.setLineWidth(0.7);
      doc.line(rightX, rightY, rightX + rightWidth, rightY);
      rightY += preset.sectionGapAfter;
      return true;
    };

    const drawRightWrapped = (
      rawText: string,
      size: number,
      lh: number,
      color: [number, number, number],
      style: 'normal' | 'bold' = 'normal',
      bulletPrefix = false
    ) => {
      const clean = sanitizePdfText(rawText);
      if (!clean) return;
      doc.setFont('helvetica', style);
      doc.setFontSize(size);
      doc.setTextColor(...color);
      const indent = bulletPrefix ? 8 : 0;
      const lines = doc.splitTextToSize(clean, rightWidth - indent) as string[];
      for (let idx = 0; idx < lines.length; idx += 1) {
        if (!canDrawAt(rightY, 0)) {
          if (hardClip) return;
        }
        if (bulletPrefix && idx === 0) {
          doc.text('•', rightX + 1, rightY);
        }
        doc.text(lines[idx], rightX + indent, rightY);
        rightY += lh;
      }
    };

    if (data.coreCompetencies.length > 0) {
      if (drawRightHeading('Competencies')) {
        // Inline comma/dot-separated skills keep sidebar compact and scannable on 1 page
        const inlineSkills = data.coreCompetencies.map(sanitizePdfText).filter(Boolean).join(' · ');
        drawRightWrapped(inlineSkills, preset.bodySize, preset.bodyLineHeight - 0.2, inkDark);
      }
    }

    if (data.education.length > 0) {
      if (drawRightHeading('Education')) {
        for (const edu of data.education) {
          if (!canDrawAt(rightY, preset.bodyLineHeight * 2)) {
            if (hardClip) break;
          }
          drawRightWrapped(edu.degree, preset.bodySize, preset.bodyLineHeight - 0.2, inkDark, 'bold');
          const sub = [edu.institution, edu.year].map(sanitizePdfText).filter(Boolean).join(' · ');
          if (sub) drawRightWrapped(sub, preset.metaSize, preset.metaLineHeight, inkMuted);
          if (sanitizePdfText(edu.details)) {
            drawRightWrapped(edu.details, preset.metaSize, preset.metaLineHeight, inkMuted);
          }
          rightY += preset.itemGap;
        }
      }
    }

    if (data.certifications.length > 0) {
      if (drawRightHeading('Certifications')) {
        for (const cert of data.certifications) {
          drawRightWrapped(cert, preset.bodySize - 0.1, preset.bodyLineHeight - 0.3, inkDark, 'normal', true);
        }
      }
    }

    // Hairline vertical divider strictly inside Page 1
    doc.setDrawColor(...ruleRgb);
    doc.setLineWidth(0.5);
    const colBottom = Math.min(maxY, Math.max(leftY, rightY));
    if (colBottom > startColumnsY + 14) {
      doc.line(dividerX, startColumnsY - 3, dividerX, colBottom);
    }

    return {
      doc,
      overflowed,
      usedY: Math.max(leftY, rightY),
      maxY,
    };
  }

  // --- TEMPLATE B & C: EXECUTIVE CLEAN / MODERN TECHNICAL (Single-Column 1-Page) ---
  let hasDrawnSection = false;

  const drawSectionHeading = (title: string): boolean => {
    if (hasDrawnSection) y += preset.sectionGapBefore;
    hasDrawnSection = true;
    if (!canDrawAt(y, preset.sectionSize + preset.sectionGapAfter + preset.bodyLineHeight)) {
      if (hardClip) return false;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(preset.sectionSize);
    doc.setTextColor(...accentRgb);
    doc.text(sanitizePdfText(title).toUpperCase(), marginX, y);
    y += 3.5;
    doc.setDrawColor(...ruleRgb);
    doc.setLineWidth(0.7);
    doc.line(marginX, y, marginX + contentWidth, y);
    y += preset.sectionGapAfter;
    return true;
  };

  const drawWrapped = (
    rawText: string,
    fontSize: number,
    lineHeight: number,
    color: [number, number, number],
    fontStyle: 'normal' | 'bold' | 'italic' = 'normal'
  ) => {
    const clean = sanitizePdfText(rawText);
    if (!clean) return;
    doc.setFont('helvetica', fontStyle);
    doc.setFontSize(fontSize);
    doc.setTextColor(...color);
    const lines = doc.splitTextToSize(clean, contentWidth) as string[];
    for (const line of lines) {
      if (!canDrawAt(y, 0)) {
        if (hardClip) return;
      }
      doc.text(line, marginX, y);
      y += lineHeight;
    }
  };

  const drawHeadingWithRightMeta = (
    leftRaw: string,
    rightRaw: string,
    fontSize: number,
    lineHeight: number
  ): boolean => {
    const leftText = sanitizePdfText(leftRaw);
    const rightText = sanitizePdfText(rightRaw);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(preset.metaSize);
    const rightWidth = rightText ? doc.getTextWidth(rightText) : 0;
    const inlineMetaFits = rightText.length > 0 && rightWidth <= contentWidth * 0.42;
    const leftMaxWidth = inlineMetaFits ? contentWidth - rightWidth - 10 : contentWidth;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(fontSize);
    const leftLines = leftText ? (doc.splitTextToSize(leftText, leftMaxWidth) as string[]) : [];
    const blockHeight =
      Math.max(1, leftLines.length) * lineHeight +
      (rightText && !inlineMetaFits ? preset.metaLineHeight : 0);

    if (!canDrawAt(y, blockHeight)) {
      if (hardClip) return false;
    }

    const startY = y;
    doc.setTextColor(...inkDark);
    for (const line of leftLines) {
      doc.text(line, marginX, y);
      y += lineHeight;
    }

    if (rightText) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(preset.metaSize);
      doc.setTextColor(...inkMuted);
      if (inlineMetaFits) {
        doc.text(rightText, marginX + contentWidth, startY, { align: 'right' });
      } else {
        const metaLines = doc.splitTextToSize(rightText, contentWidth) as string[];
        for (const line of metaLines) {
          if (!canDrawAt(y, 0)) {
            if (hardClip) return false;
          }
          doc.text(line, marginX, y);
          y += preset.metaLineHeight;
        }
      }
    }
    return true;
  };

  const drawBullets = (bullets: string[]) => {
    for (const rawBullet of bullets) {
      const clean = sanitizePdfText(rawBullet);
      if (!clean) continue;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(preset.bodySize);
      doc.setTextColor(...inkDark);
      const wrapped = doc.splitTextToSize(clean, contentWidth - 12) as string[];
      for (let idx = 0; idx < wrapped.length; idx += 1) {
        if (!canDrawAt(y, 0)) {
          if (hardClip) return;
        }
        if (idx === 0) doc.text('•', marginX + 2.5, y);
        doc.text(wrapped[idx], marginX + 12, y);
        y += preset.bodyLineHeight;
      }
      y += preset.bulletGap;
    }
  };

  if (sanitizePdfText(data.summary)) {
    if (drawSectionHeading('Professional Summary')) {
      drawWrapped(data.summary, preset.bodySize, preset.bodyLineHeight, inkDark);
    }
  }

  if (data.coreCompetencies.length > 0) {
    if (drawSectionHeading('Core Competencies')) {
      drawWrapped(
        data.coreCompetencies.map(sanitizePdfText).filter(Boolean).join(' · '),
        preset.bodySize,
        preset.bodyLineHeight,
        inkDark
      );
    }
  }

  if (data.experience.length > 0) {
    if (drawSectionHeading('Professional Experience')) {
      for (const exp of data.experience) {
        const roleLine = `${exp.role}${exp.company ? ` — ${exp.company}` : ''}`;
        const rightMeta = [exp.location, exp.period].filter(Boolean).join(' · ');
        if (!drawHeadingWithRightMeta(roleLine, rightMeta, preset.roleSize, preset.roleLineHeight)) {
          if (hardClip) break;
        }
        drawBullets(exp.bullets);
        y += preset.itemGap;
      }
    }
  }

  if (data.projects.length > 0) {
    if (drawSectionHeading('Key Projects & Initiatives')) {
      for (const proj of data.projects) {
        const projTitle = `${proj.title}${proj.subtitle ? ` — ${proj.subtitle}` : ''}`;
        if (!drawHeadingWithRightMeta(projTitle, proj.link, preset.roleSize - 0.1, preset.roleLineHeight - 0.2)) {
          if (hardClip) break;
        }
        drawBullets(proj.bullets);
        y += preset.itemGap;
      }
    }
  }

  if (data.education.length > 0) {
    if (drawSectionHeading('Education')) {
      for (const edu of data.education) {
        const eduTitle = `${edu.degree}${edu.institution ? `, ${edu.institution}` : ''}`;
        if (!drawHeadingWithRightMeta(eduTitle, edu.year, preset.roleSize - 0.2, preset.roleLineHeight - 0.3)) {
          if (hardClip) break;
        }
        if (sanitizePdfText(edu.details)) {
          drawWrapped(edu.details, preset.metaSize, preset.metaLineHeight, inkMuted);
        }
        y += Math.max(1.5, preset.itemGap * 0.5);
      }
    }
  }

  if (data.certifications.length > 0) {
    if (drawSectionHeading('Certifications')) {
      drawWrapped(
        data.certifications.map(sanitizePdfText).filter(Boolean).join(' · '),
        preset.bodySize,
        preset.bodyLineHeight,
        inkDark
      );
    }
  }

  return {
    doc,
    overflowed,
    usedY: y,
    maxY,
  };
}

/**
 * Search sequence prioritizing full content with gentle density scaling first,
 * then progressive 1-Page Sharp Fit condensation only if needed to fit 1 page.
 */
const AUTO_FIT_PASSES: ReadonlyArray<{ trimStage: number; densityLevel: 0 | 1 | 2 }> = [
  { trimStage: 0, densityLevel: 0 },
  { trimStage: 0, densityLevel: 1 },
  { trimStage: 0, densityLevel: 2 },
  { trimStage: 1, densityLevel: 1 },
  { trimStage: 1, densityLevel: 2 },
  { trimStage: 2, densityLevel: 2 },
  { trimStage: 3, densityLevel: 2 },
  { trimStage: 4, densityLevel: 2 },
  { trimStage: 5, densityLevel: 2 },
  { trimStage: 6, densityLevel: 2 },
];

function formatAdjustmentSummary(params: {
  bulletsPruned: number;
  bulletsShortened: number;
  rolesTrimmed: number;
  projectsTrimmed: number;
  preset: OnePageDensityPreset;
  hitHardClipFloor: boolean;
}): string {
  const parts: string[] = [];
  const totalBulletsAdjusted = params.bulletsPruned + params.bulletsShortened;
  if (totalBulletsAdjusted > 0) {
    parts.push(
      `Condensed ${totalBulletsAdjusted} long bullet${totalBulletsAdjusted === 1 ? '' : 's'}`
    );
  }
  if (params.rolesTrimmed > 0) {
    parts.push(`Focused top roles (-${params.rolesTrimmed})`);
  }
  if (params.projectsTrimmed > 0) {
    parts.push(`Trimmed ${params.projectsTrimmed} extra project${params.projectsTrimmed === 1 ? '' : 's'}`);
  }
  if (params.preset.level > 0) {
    parts.push(`Scaled to ${params.preset.bodySize}pt`);
  }
  if (params.hitHardClipFloor) {
    parts.push('9pt floor reached');
  }
  return parts.join(' · ');
}

export function buildResumePdfDocument(
  data: ForgedResumeData,
  targetRole: string
): BuiltResumePdf {
  const isA4 = isA4RegionFormat(data.regionFormat);
  const pageFormat: 'A4' | 'Letter' = isA4 ? 'A4' : 'Letter';
  const filename = `rezumix-resume-${slugifyRole(targetRole || data.header.headline)}.pdf`;

  const condensedCache = new Map<number, ReturnType<typeof condenseResumeForOnePage>>();
  const getCondensed = (stage: number) => {
    const cached = condensedCache.get(stage);
    if (cached) return cached;
    const computed = condenseResumeForOnePage(data, stage);
    condensedCache.set(stage, computed);
    return computed;
  };

  for (const pass of AUTO_FIT_PASSES) {
    const condensed = getCondensed(pass.trimStage);
    const preset = ONE_PAGE_DENSITY_PRESETS[pass.densityLevel];
    const attempt = renderOnePageAttempt(condensed.data, preset, isA4, false);
    if (!attempt.overflowed) {
      const wasCondensed =
        condensed.trimStage > 0 ||
        condensed.bulletsPruned > 0 ||
        condensed.bulletsShortened > 0 ||
        condensed.rolesTrimmed > 0 ||
        condensed.projectsTrimmed > 0;
      const exceededNinePtFloor = preset.level === 2 && condensed.trimStage >= 1;
      const adjustmentSummary = formatAdjustmentSummary({
        bulletsPruned: condensed.bulletsPruned,
        bulletsShortened: condensed.bulletsShortened,
        rolesTrimmed: condensed.rolesTrimmed,
        projectsTrimmed: condensed.projectsTrimmed,
        preset,
        hitHardClipFloor: false,
      });
      return {
        doc: attempt.doc,
        filename,
        fittedData: condensed.data,
        preset,
        pageFormat,
        trimStage: condensed.trimStage,
        bulletsPruned: condensed.bulletsPruned,
        bulletsShortened: condensed.bulletsShortened,
        rolesTrimmed: condensed.rolesTrimmed,
        projectsTrimmed: condensed.projectsTrimmed,
        wasCondensed,
        exceededNinePtFloor,
        hitHardClipFloor: false,
        adjustmentSummary,
        manualTrimSuggestions: exceededNinePtFloor ? buildManualTrimSuggestions(data) : [],
        fillRatio: Math.min(1, Number((attempt.usedY / attempt.maxY).toFixed(2))),
      };
    }
  }

  // Final hard-clipped safety render at max compression — surface clear non-blocking warning & trim suggestions
  const finalCondensed = getCondensed(6);
  const sharpestPreset = ONE_PAGE_DENSITY_PRESETS[2];
  const clippedAttempt = renderOnePageAttempt(finalCondensed.data, sharpestPreset, isA4, true);

  return {
    doc: clippedAttempt.doc,
    filename,
    fittedData: finalCondensed.data,
    preset: sharpestPreset,
    pageFormat,
    trimStage: finalCondensed.trimStage,
    bulletsPruned: finalCondensed.bulletsPruned,
    bulletsShortened: finalCondensed.bulletsShortened,
    rolesTrimmed: finalCondensed.rolesTrimmed,
    projectsTrimmed: finalCondensed.projectsTrimmed,
    wasCondensed: true,
    exceededNinePtFloor: true,
    hitHardClipFloor: true,
    adjustmentSummary: formatAdjustmentSummary({
      bulletsPruned: finalCondensed.bulletsPruned,
      bulletsShortened: finalCondensed.bulletsShortened,
      rolesTrimmed: finalCondensed.rolesTrimmed,
      projectsTrimmed: finalCondensed.projectsTrimmed,
      preset: sharpestPreset,
      hitHardClipFloor: true,
    }),
    manualTrimSuggestions: buildManualTrimSuggestions(data),
    fillRatio: 1,
  };
}

/**
 * Computes the exact 1-page fitted layout plan (fittedData + density preset + metrics)
 * so the live preview and browser Print-to-PDF match the exported PDF 1:1.
 */
export function computeOnePageFitPlan(
  data: ForgedResumeData,
  targetRole = ''
): OnePageFitMeta {
  const {
    fittedData,
    preset,
    pageFormat,
    trimStage,
    bulletsPruned,
    bulletsShortened,
    rolesTrimmed,
    projectsTrimmed,
    wasCondensed,
    exceededNinePtFloor,
    hitHardClipFloor,
    adjustmentSummary,
    manualTrimSuggestions,
    fillRatio,
  } = buildResumePdfDocument(data, targetRole);

  return {
    fittedData,
    preset,
    pageFormat,
    trimStage,
    bulletsPruned,
    bulletsShortened,
    rolesTrimmed,
    projectsTrimmed,
    wasCondensed,
    exceededNinePtFloor,
    hitHardClipFloor,
    adjustmentSummary,
    manualTrimSuggestions,
    fillRatio,
  };
}

export function exportResumeToPdf(data: ForgedResumeData, targetRole: string): string {
  const { doc, filename } = buildResumePdfDocument(data, targetRole);
  doc.save(filename);
  return filename;
}
