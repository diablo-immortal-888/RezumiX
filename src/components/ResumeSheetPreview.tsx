import { Fragment, useMemo } from 'react';
import { ForgedResumeData } from '../types/career';
import {
  isPlaceholderToken,
  PLACEHOLDER_SPLIT_REGEX,
  PlaceholderTarget,
} from '../utils/resumeForge';
import { computeOnePageFitPlan, OnePageFitMeta } from '../utils/resumePdfExport';
import { MetricQuickFillPopover } from './MetricQuickFillPopover';

interface ResumeSheetPreviewProps {
  data: ForgedResumeData;
  fitPlan?: OnePageFitMeta;
  isPrintSheet?: boolean;
  onQuickFillPlaceholder?: (target: PlaceholderTarget, replacement: string) => void;
}

function HighlightedText({
  text,
  highlightPlaceholders,
  targetBase,
  onQuickFillPlaceholder,
}: {
  text: string;
  highlightPlaceholders: boolean;
  targetBase?: Omit<PlaceholderTarget, 'placeholder'>;
  onQuickFillPlaceholder?: (target: PlaceholderTarget, replacement: string) => void;
}) {
  if (!highlightPlaceholders) {
    return <>{text}</>;
  }
  const parts = text.split(PLACEHOLDER_SPLIT_REGEX);
  return (
    <>
      {parts.map((part, i) =>
        isPlaceholderToken(part) ? (
          onQuickFillPlaceholder && targetBase ? (
            <MetricQuickFillPopover
              key={i}
              placeholder={part}
              contextText={text}
              surface="sheet"
              onApply={(replacement) =>
                onQuickFillPlaceholder({ ...targetBase, placeholder: part }, replacement)
              }
            />
          ) : (
            <mark
              key={i}
              className="bg-amber-100 text-amber-900 px-1 py-0.5 rounded font-medium"
            >
              {part}
            </mark>
          )
        ) : (
          <Fragment key={i}>{part}</Fragment>
        )
      )}
    </>
  );
}

export function ResumeSheetPreview({
  data,
  fitPlan,
  isPrintSheet = false,
  onQuickFillPlaceholder,
}: ResumeSheetPreviewProps) {
  const computedPlan = useMemo(
    () => fitPlan ?? computeOnePageFitPlan(data),
    [fitPlan, data]
  );

  const fitted = computedPlan.fittedData;
  const preset = computedPlan.preset;
  const isA4 = computedPlan.pageFormat === 'A4';
  const isModern = fitted.templateId === 'modern-technical';
  const isTwoCol = fitted.templateId === 'compact-two-column';
  const highlightPlaceholders = !isPrintSheet;

  const contactItems = [
    fitted.header.email,
    fitted.header.phone,
    fitted.header.location,
    ...fitted.header.links,
  ]
    .map((s) => s.trim())
    .filter(Boolean);

  const pageBoxClass = isPrintSheet
    ? `resume-one-page-sheet ${isA4 ? 'resume-page-a4' : 'resume-page-letter'} bg-white text-[#1a1230] w-full ${preset.cssPadClass} ${preset.cssBodyTextClass} overflow-hidden break-inside-avoid`
    : `resume-one-page-sheet bg-white text-[#1a1230] border border-[#e4dbf9] rounded-xl ${preset.cssPadClass} shadow-sm w-full max-w-[794px] mx-auto ${
        isA4 ? 'sm:min-h-[1123px]' : 'sm:min-h-[1027px]'
      } ${preset.cssBodyTextClass} overflow-visible break-inside-avoid`;

  return (
    <article className={pageBoxClass}>
      {/* Streamlined Single-Page Masthead */}
      <header
        className={
          isModern
            ? 'bg-[#faf8ff] border-l-[3.5px] border-l-[#6d28d9] border border-[#e4dbf9] rounded-r-lg px-3.5 py-2.5 mb-3'
            : 'border-b-[1.5px] border-[#1a1230] pb-2 mb-3'
        }
      >
        <h2
          className={`font-display ${preset.cssNameTextClass} font-bold text-[#1a1230] leading-tight`}
        >
          {fitted.header.fullName || 'Candidate Name'}
        </h2>
        {fitted.header.headline && (
          <p className="text-[12px] font-semibold text-[#6d28d9] mt-0.5 leading-snug">
            {fitted.header.headline}
          </p>
        )}
        {contactItems.length > 0 && (
          <p className="text-[10.5px] text-[#4a3f6b] mt-1 leading-tight truncate sm:whitespace-nowrap">
            {contactItems.join(' · ')}
          </p>
        )}
      </header>

      {isTwoCol ? (
        <div
          className={
            isPrintSheet
              ? 'grid grid-cols-12 gap-4 items-start'
              : 'grid grid-cols-1 md:grid-cols-12 gap-4 items-start'
          }
        >
          {/* Main Column */}
          <div
            className={
              isPrintSheet
                ? `col-span-8 ${preset.cssSectionGapClass} min-w-0`
                : `md:col-span-8 ${preset.cssSectionGapClass} min-w-0`
            }
          >
            {fitted.summary && (
              <section className="break-inside-avoid">
                <h3
                  className={`${preset.cssHeadingTextClass} font-bold tracking-wider uppercase text-[#6d28d9] border-b border-[#e4dbf9] pb-0.5 mb-1.5 break-after-avoid`}
                >
                  Summary
                </h3>
                <p className="text-[#31274f]">
                  <HighlightedText
                    text={fitted.summary}
                    highlightPlaceholders={highlightPlaceholders}
                    targetBase={{ section: 'summary' }}
                    onQuickFillPlaceholder={onQuickFillPlaceholder}
                  />
                </p>
              </section>
            )}

            {fitted.experience.length > 0 && (
              <section className={preset.cssItemGapClass}>
                <h3
                  className={`${preset.cssHeadingTextClass} font-bold tracking-wider uppercase text-[#6d28d9] border-b border-[#e4dbf9] pb-0.5 break-after-avoid`}
                >
                  Experience
                </h3>
                {fitted.experience.map((exp) => (
                  <div key={exp.id} className="break-inside-avoid space-y-0.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                      <p className="font-semibold text-[#1a1230]">
                        {exp.role}
                        {exp.company ? ` — ${exp.company}` : ''}
                      </p>
                      <span className="text-[10px] text-[#6c618f] tabular-nums">
                        {[exp.period, exp.location].filter(Boolean).join(' · ')}
                      </span>
                    </div>
                    <ul className="list-disc pl-3.5 space-y-0.5 text-[#31274f]">
                      {exp.bullets.map((b, i) => (
                        <li key={i}>
                          <HighlightedText
                            text={b}
                            highlightPlaceholders={highlightPlaceholders}
                            targetBase={{ section: 'experience', itemId: exp.id, bulletIdx: i }}
                            onQuickFillPlaceholder={onQuickFillPlaceholder}
                          />
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </section>
            )}

            {fitted.projects.length > 0 && (
              <section className={preset.cssItemGapClass}>
                <h3
                  className={`${preset.cssHeadingTextClass} font-bold tracking-wider uppercase text-[#6d28d9] border-b border-[#e4dbf9] pb-0.5 break-after-avoid`}
                >
                  Selected Projects
                </h3>
                {fitted.projects.map((proj) => (
                  <div key={proj.id} className="break-inside-avoid space-y-0.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                      <p className="font-semibold text-[#1a1230]">
                        {proj.title}
                        {proj.subtitle ? ` — ${proj.subtitle}` : ''}
                      </p>
                      {proj.link && (
                        <span className="text-[10px] text-[#6c618f]">
                          <HighlightedText
                            text={proj.link}
                            highlightPlaceholders={highlightPlaceholders}
                            targetBase={{ section: 'projectLink', itemId: proj.id }}
                            onQuickFillPlaceholder={onQuickFillPlaceholder}
                          />
                        </span>
                      )}
                    </div>
                    <ul className="list-disc pl-3.5 space-y-0.5 text-[#31274f]">
                      {proj.bullets.map((b, i) => (
                        <li key={i}>
                          <HighlightedText
                            text={b}
                            highlightPlaceholders={highlightPlaceholders}
                            targetBase={{ section: 'projects', itemId: proj.id, bulletIdx: i }}
                            onQuickFillPlaceholder={onQuickFillPlaceholder}
                          />
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </section>
            )}
          </div>

          {/* Sidebar Column */}
          <aside
            className={
              isPrintSheet
                ? `col-span-4 ${preset.cssSectionGapClass} border-l border-[#e4dbf9] pl-3.5 min-w-0`
                : `md:col-span-4 ${preset.cssSectionGapClass} md:border-l border-[#e4dbf9] md:pl-3.5 min-w-0`
            }
          >
            {fitted.coreCompetencies.length > 0 && (
              <section className="break-inside-avoid">
                <h3
                  className={`${preset.cssHeadingTextClass} font-bold tracking-wider uppercase text-[#6d28d9] border-b border-[#e4dbf9] pb-0.5 mb-1.5 break-after-avoid`}
                >
                  Competencies
                </h3>
                <p className="text-[#31274f] leading-snug">
                  {fitted.coreCompetencies.join(' · ')}
                </p>
              </section>
            )}

            {fitted.education.length > 0 && (
              <section className="space-y-1.5 break-inside-avoid">
                <h3
                  className={`${preset.cssHeadingTextClass} font-bold tracking-wider uppercase text-[#6d28d9] border-b border-[#e4dbf9] pb-0.5 break-after-avoid`}
                >
                  Education
                </h3>
                {fitted.education.map((edu) => (
                  <div key={edu.id} className="leading-snug">
                    <p className="font-semibold text-[#1a1230]">{edu.degree}</p>
                    <p className="text-[10px] text-[#4a3f6b]">
                      {[edu.institution, edu.year].filter(Boolean).join(' · ')}
                    </p>
                    {edu.details && (
                      <p className="text-[10px] text-[#6c618f]">{edu.details}</p>
                    )}
                  </div>
                ))}
              </section>
            )}

            {fitted.certifications.length > 0 && (
              <section className="break-inside-avoid">
                <h3
                  className={`${preset.cssHeadingTextClass} font-bold tracking-wider uppercase text-[#6d28d9] border-b border-[#e4dbf9] pb-0.5 mb-1.5`}
                >
                  Certifications
                </h3>
                <ul className="space-y-0.5 text-[#31274f]">
                  {fitted.certifications.map((cert, i) => (
                    <li key={`${cert}-${i}`}>• {cert}</li>
                  ))}
                </ul>
              </section>
            )}
          </aside>
        </div>
      ) : (
        <div className={preset.cssSectionGapClass}>
          {fitted.summary && (
            <section className="break-inside-avoid">
              <h3
                className={`${preset.cssHeadingTextClass} font-bold tracking-wider uppercase text-[#6d28d9] border-b border-[#e4dbf9] pb-0.5 mb-1.5`}
              >
                Professional Summary
              </h3>
              <p className="text-[#31274f]">
                <HighlightedText
                  text={fitted.summary}
                  highlightPlaceholders={highlightPlaceholders}
                  targetBase={{ section: 'summary' }}
                  onQuickFillPlaceholder={onQuickFillPlaceholder}
                />
              </p>
            </section>
          )}

          {fitted.coreCompetencies.length > 0 && (
            <section className="break-inside-avoid">
              <h3
                className={`${preset.cssHeadingTextClass} font-bold tracking-wider uppercase text-[#6d28d9] border-b border-[#e4dbf9] pb-0.5 mb-1.5`}
              >
                Core Competencies
              </h3>
              <p className="text-[#31274f]">{fitted.coreCompetencies.join(' · ')}</p>
            </section>
          )}

          {fitted.experience.length > 0 && (
            <section className={preset.cssItemGapClass}>
              <h3
                className={`${preset.cssHeadingTextClass} font-bold tracking-wider uppercase text-[#6d28d9] border-b border-[#e4dbf9] pb-0.5 break-after-avoid`}
              >
                Professional Experience
              </h3>
              {fitted.experience.map((exp) => (
                <div key={exp.id} className="break-inside-avoid space-y-0.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                    <p className="font-semibold text-[#1a1230]">
                      {exp.role}
                      {exp.company ? ` — ${exp.company}` : ''}
                    </p>
                    <span className="text-[10px] text-[#6c618f] tabular-nums">
                      {[exp.location, exp.period].filter(Boolean).join(' · ')}
                    </span>
                  </div>
                  <ul className="list-disc pl-3.5 space-y-0.5 text-[#31274f]">
                    {exp.bullets.map((b, i) => (
                      <li key={i}>
                        <HighlightedText
                          text={b}
                          highlightPlaceholders={highlightPlaceholders}
                          targetBase={{ section: 'experience', itemId: exp.id, bulletIdx: i }}
                          onQuickFillPlaceholder={onQuickFillPlaceholder}
                        />
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          )}

          {fitted.projects.length > 0 && (
            <section className={preset.cssItemGapClass}>
              <h3
                className={`${preset.cssHeadingTextClass} font-bold tracking-wider uppercase text-[#6d28d9] border-b border-[#e4dbf9] pb-0.5 break-after-avoid`}
              >
                Key Projects &amp; Initiatives
              </h3>
              {fitted.projects.map((proj) => (
                <div key={proj.id} className="break-inside-avoid space-y-0.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                    <p className="font-semibold text-[#1a1230]">
                      {proj.title}
                      {proj.subtitle ? ` — ${proj.subtitle}` : ''}
                    </p>
                    {proj.link && (
                      <span className="text-[10px] text-[#6c618f]">
                        <HighlightedText
                          text={proj.link}
                          highlightPlaceholders={highlightPlaceholders}
                          targetBase={{ section: 'projectLink', itemId: proj.id }}
                          onQuickFillPlaceholder={onQuickFillPlaceholder}
                        />
                      </span>
                    )}
                  </div>
                  <ul className="list-disc pl-3.5 space-y-0.5 text-[#31274f]">
                    {proj.bullets.map((b, i) => (
                      <li key={i}>
                        <HighlightedText
                          text={b}
                          highlightPlaceholders={highlightPlaceholders}
                          targetBase={{ section: 'projects', itemId: proj.id, bulletIdx: i }}
                          onQuickFillPlaceholder={onQuickFillPlaceholder}
                        />
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          )}

          {fitted.education.length > 0 && (
            <section className="space-y-1 break-inside-avoid">
              <h3
                className={`${preset.cssHeadingTextClass} font-bold tracking-wider uppercase text-[#6d28d9] border-b border-[#e4dbf9] pb-0.5 break-after-avoid`}
              >
                Education
              </h3>
              {fitted.education.map((edu) => (
                <div key={edu.id} className="break-inside-avoid">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                    <p className="font-semibold text-[#1a1230]">
                      {edu.degree}
                      {edu.institution ? `, ${edu.institution}` : ''}
                    </p>
                    {edu.year && (
                      <span className="text-[10px] text-[#6c618f] tabular-nums">
                        {edu.year}
                      </span>
                    )}
                  </div>
                  {edu.details && (
                    <p className="text-[10px] text-[#4a3f6b]">{edu.details}</p>
                  )}
                </div>
              ))}
            </section>
          )}

          {fitted.certifications.length > 0 && (
            <section className="break-inside-avoid">
              <h3
                className={`${preset.cssHeadingTextClass} font-bold tracking-wider uppercase text-[#6d28d9] border-b border-[#e4dbf9] pb-0.5 mb-1`}
              >
                Certifications
              </h3>
              <p className="text-[#31274f]">{fitted.certifications.join(' · ')}</p>
            </section>
          )}
        </div>
      )}
    </article>
  );
}
