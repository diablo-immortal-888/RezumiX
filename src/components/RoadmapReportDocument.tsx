import { Check } from 'lucide-react';
import { ModuleFeedback, TransitionRoadmap, UserProfile } from '../types/career';
import { computeRoadmapMetrics, RoadmapReportOptions } from '../utils/roadmapReport';

interface RoadmapReportDocumentProps {
  roadmap: TransitionRoadmap;
  profile: UserProfile;
  drillDrafts: Record<string, string>;
  drillFeedback: Record<string, ModuleFeedback>;
  options: RoadmapReportOptions;
  isPrintSheet?: boolean;
}

export function RoadmapReportDocument({
  roadmap,
  profile,
  drillDrafts,
  drillFeedback,
  options,
  isPrintSheet = false,
}: RoadmapReportDocumentProps) {
  const metrics = computeRoadmapMetrics(roadmap);

  return (
    <article
      className={
        isPrintSheet
          ? 'bg-white text-[#1a1230] w-full'
          : 'bg-white text-[#1a1230] border border-[#e4dbf9] rounded-xl p-6 sm:p-10 shadow-sm max-w-[860px] mx-auto'
      }
    >
      {/* Document Masthead */}
      <header className="border-b border-[#e4dbf9] pb-6">
        <p className="text-xs font-semibold text-[#6d28d9] mb-1.5">
          REZUMIX · Personalized Career Transition Studio
        </p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#1a1230] text-balance leading-tight">
          {roadmap.targetRole}
        </h1>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6c618f] mt-2">
          <span>
            Prepared for{' '}
            <strong className="font-semibold text-[#1a1230]">
              {profile.displayName || 'Career Explorer'}
            </strong>
          </span>
          {profile.currentRole && (
            <>
              <span aria-hidden="true">·</span>
              <span>Current Role: {profile.currentRole}</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span>Generated {metrics.generatedDateLabel}</span>
        </div>
      </header>

      {/* 4-Column Executive KPI Strip */}
      <section
        aria-label="Roadmap Metrics"
        className="grid grid-cols-2 sm:grid-cols-4 border border-[#e4dbf9] rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-[#e4dbf9] my-6"
      >
        <div className="p-4">
          <p className="text-[11px] font-medium text-[#6c618f]">Completion</p>
          <p className="font-mono text-xl font-bold text-[#1a1230] tabular-nums mt-1">
            {metrics.progressPercent}%
          </p>
          <p className="text-[11px] text-[#6c618f] tabular-nums mt-0.5">
            {metrics.completedCount} of {metrics.totalCount} modules
          </p>
        </div>

        <div className="p-4">
          <p className="text-[11px] font-medium text-[#6c618f]">Study Effort</p>
          <p className="font-mono text-xl font-bold text-[#1a1230] tabular-nums mt-1">
            {metrics.totalHours} hrs
          </p>
          <p className="text-[11px] text-[#6c618f] tabular-nums mt-0.5">
            {metrics.remainingHours} hrs remaining
          </p>
        </div>

        <div className="p-4">
          <p className="text-[11px] font-medium text-[#6c618f]">Target Timeline</p>
          <p className="font-mono text-xl font-bold text-[#1a1230] tabular-nums mt-1">
            {roadmap.estimatedWeeks} wks
          </p>
          <p className="text-[11px] text-[#6c618f] tabular-nums mt-0.5">
            {profile.weeklyHoursAvailable || 8} hrs / week pace
          </p>
        </div>

        <div className="p-4">
          <p className="text-[11px] font-medium text-[#6c618f]">Compensation & Demand</p>
          <p className="font-display text-sm font-bold text-[#1a1230] mt-1 leading-snug">
            {roadmap.salaryBand}
          </p>
          <p className="text-[11px] text-[#6c618f] mt-0.5 truncate">
            {roadmap.demandOutlook}
          </p>
        </div>
      </section>

      {/* Rationale */}
      {roadmap.rationale && (
        <section className="mb-6">
          <h2 className="font-display text-base font-bold text-[#1a1230] border-b border-[#e4dbf9] pb-1.5 mb-2.5">
            Executive Transition Rationale
          </h2>
          <p className="text-sm text-[#31274f] leading-relaxed">
            {roadmap.rationale}
          </p>
        </section>
      )}

      {/* Competency Bridge */}
      <section className="mb-6">
        <h2 className="font-display text-base font-bold text-[#1a1230] border-b border-[#e4dbf9] pb-1.5 mb-3">
          Competency Bridge
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <div>
            <h3 className="text-xs font-semibold text-[#4a3f6b] mb-2">
              Transferable Strengths
            </h3>
            {roadmap.transferableSkills.length > 0 ? (
              <ul className="space-y-1 text-sm text-[#31274f] list-disc pl-4">
                {roadmap.transferableSkills.map((skill, idx) => (
                  <li key={`${skill}-${idx}`}>{skill}</li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-[#6c618f]">Not specified</p>
            )}
          </div>

          <div>
            <h3 className="text-xs font-semibold text-[#4a3f6b] mb-2">
              Target Skill Gaps to Close
            </h3>
            {roadmap.skillGaps.length > 0 ? (
              <ul className="space-y-1 text-sm text-[#31274f] list-disc pl-4">
                {roadmap.skillGaps.map((gap, idx) => (
                  <li key={`${gap}-${idx}`}>{gap}</li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-[#6c618f]">Not specified</p>
            )}
          </div>
        </div>
      </section>

      {/* Phase Allocation Summary */}
      {metrics.phaseSummaries.length > 0 && (
        <section className="mb-6">
          <h2 className="font-display text-base font-bold text-[#1a1230] border-b border-[#e4dbf9] pb-1.5 mb-3">
            Phase Breakdown
          </h2>
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-[#e4dbf9] text-left text-xs text-[#6c618f]">
                <th className="py-2 pr-4 font-semibold">Phase</th>
                <th className="py-2 px-3 font-semibold text-right">Modules Completed</th>
                <th className="py-2 pl-3 font-semibold text-right">Study Hours</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e4dbf9] text-[#31274f]">
              {metrics.phaseSummaries.map((phase) => (
                <tr key={phase.phase}>
                  <td className="py-2 pr-4 font-medium text-[#1a1230]">{phase.phase}</td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums">
                    {phase.completedCount} / {phase.moduleCount}
                  </td>
                  <td className="py-2 pl-3 text-right font-mono tabular-nums">
                    {phase.completedHours} / {phase.hours} hrs
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {/* Sequenced Learning Curriculum */}
      <section>
        <h2 className="font-display text-base font-bold text-[#1a1230] border-b border-[#e4dbf9] pb-1.5 mb-2">
          Sequenced Learning Curriculum
        </h2>

        <div className="divide-y divide-[#e4dbf9]">
          {roadmap.modules.map((mod, idx) => {
            const num = String(idx + 1).padStart(2, '0');
            const draft = (drillDrafts[mod.id] || '').trim();
            const fb = drillFeedback[mod.id];

            const showOfflineTracker = options.includeOfflineTracker !== false;

            return (
              <div key={mod.id} className="py-4 break-inside-avoid">
                <div className="flex items-start gap-3">
                  {showOfflineTracker && (
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                        mod.completed
                          ? 'bg-[#6d28d9] border-[#6d28d9] text-white'
                          : 'bg-white border-[#c4b5fd]'
                      }`}
                    >
                      {mod.completed && <Check className="w-3 h-3" />}
                    </span>
                  )}

                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#6c618f] tabular-nums">
                        <span>
                          {num}. {mod.phase}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{mod.resourceType}</span>
                        <span aria-hidden="true">·</span>
                        <span>{mod.estimatedHours} hrs</span>
                      </div>

                      <span
                        className={`inline-flex items-center gap-1 text-xs font-semibold ${
                          mod.completed ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {mod.completed && <Check className="w-3.5 h-3.5" />}
                        <span>{mod.completed ? 'Completed' : 'In Progress'}</span>
                      </span>
                    </div>

                    <h3 className="font-display text-base font-bold text-[#1a1230]">
                      {mod.title}
                    </h3>
                    <p className="text-sm text-[#31274f] mt-1 leading-relaxed">
                      {mod.description}
                    </p>
                    <p className="text-xs text-[#4a3f6b] mt-1.5">
                      <span className="font-semibold text-[#1a1230]">
                        Recommended deliverable:{' '}
                      </span>
                      {mod.resourceTitle}
                    </p>

                    {options.includePracticePrompts && mod.drillPrompt && (
                      <div className="mt-2.5 p-3 rounded-lg bg-[#faf8ff] border border-[#e4dbf9] text-xs text-[#31274f]">
                        <p className="font-semibold text-[#4a3f6b] mb-0.5">
                          Practice Lab Prompt
                        </p>
                        <p className="leading-relaxed">{mod.drillPrompt}</p>
                      </div>
                    )}

                    {options.includePersonalDrafts && (draft || fb) && (
                      <div className="mt-2.5 p-3 rounded-lg bg-[#faf8ff] border border-[#e4dbf9] text-xs text-[#31274f] space-y-2">
                        {draft && (
                          <div>
                            <p className="font-semibold text-[#4a3f6b] mb-0.5">
                              Draft Deliverable
                            </p>
                            <p className="whitespace-pre-wrap leading-relaxed">{draft}</p>
                          </div>
                        )}
                        {fb && (
                          <div className="space-y-1">
                            <p className="font-semibold text-[#4a3f6b]">AI Coach Review</p>
                            {fb.strengths.length > 0 && (
                              <p>
                                <strong className="text-[#1a1230]">Strengths: </strong>
                                {fb.strengths.join(' · ')}
                              </p>
                            )}
                            {fb.refinements.length > 0 && (
                              <p>
                                <strong className="text-[#1a1230]">Refinements: </strong>
                                {fb.refinements.join(' · ')}
                              </p>
                            )}
                            {fb.nextAction && (
                              <p>
                                <strong className="text-[#1a1230]">Next step: </strong>
                                {fb.nextAction}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {showOfflineTracker && (
                      <div className="mt-3 pt-2 border-t border-dashed border-[#e4dbf9] flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-[#6c618f] font-mono">
                        {mod.completed ? (
                          <span>Completed · Review Notes: ____________________________________</span>
                        ) : (
                          <>
                            <span>Target Date: ___ / ___ / _____</span>
                            <span>Actual Hrs: _____</span>
                            <span>Notes: _______________________</span>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <footer className="mt-8 pt-4 border-t border-[#e4dbf9] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6c618f]">
        <span>Rezumix · Transition Roadmap Summary</span>
        <span>{metrics.generatedDateLabel}</span>
      </footer>
    </article>
  );
}
