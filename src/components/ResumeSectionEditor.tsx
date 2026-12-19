import { AlertTriangle, Plus, Save, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
  ForgedEducationItem,
  ForgedExperienceItem,
  ForgedProjectItem,
  ForgedResumeData,
} from '../types/career';
import {
  extractGroundingPlaceholders,
  PLACEHOLDER_REGEX,
  PlaceholderTarget,
  replacePlaceholderInForgedData,
} from '../utils/resumeForge';
import { MetricQuickFillPopover } from './MetricQuickFillPopover';

interface ResumeSectionEditorProps {
  data: ForgedResumeData;
  matchedKeywords: string[];
  missingKeywords: string[];
  isSignedIn: boolean;
  onSignIn: () => void;
  onChange: (next: ForgedResumeData) => void;
  onSaveChanges: () => Promise<void>;
  saving?: boolean;
  hasUnsavedEdits?: boolean;
  onQuickFillPlaceholder?: (target: PlaceholderTarget, replacement: string) => void;
}

function getPlaceholdersInText(text: string): string[] {
  const matches = text.match(PLACEHOLDER_REGEX);
  return matches ? Array.from(new Set(matches)) : [];
}

export function ResumeSectionEditor({
  data,
  missingKeywords,
  isSignedIn,
  onSignIn,
  onChange,
  onSaveChanges,
  saving = false,
  hasUnsavedEdits = false,
  onQuickFillPlaceholder,
}: ResumeSectionEditorProps) {
  const [newSkill, setNewSkill] = useState('');
  const [newCert, setNewCert] = useState('');
  const [newLink, setNewLink] = useState('');

  const handleQuickFill = (target: PlaceholderTarget, replacement: string) => {
    if (onQuickFillPlaceholder) {
      onQuickFillPlaceholder(target, replacement);
    } else {
      onChange(replacePlaceholderInForgedData(data, target, replacement));
    }
  };

  const unresolvedPlaceholders = extractGroundingPlaceholders(data);
  const existingCompLower = new Set(data.coreCompetencies.map((c) => c.toLowerCase()));
  const unaddedMissingKeywords = missingKeywords.filter(
    (kw) => !existingCompLower.has(kw.toLowerCase())
  );

  const updateHeader = (patch: Partial<ForgedResumeData['header']>) => {
    onChange({
      ...data,
      header: { ...data.header, ...patch },
    });
  };

  const addLink = () => {
    const clean = newLink.trim();
    if (!clean) return;
    if (!data.header.links.includes(clean)) {
      updateHeader({ links: [...data.header.links, clean] });
    }
    setNewLink('');
  };

  const removeLink = (idx: number) => {
    updateHeader({ links: data.header.links.filter((_, i) => i !== idx) });
  };

  const addCompetency = (skill: string) => {
    const clean = skill.trim();
    if (!clean) return;
    if (!data.coreCompetencies.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      onChange({
        ...data,
        coreCompetencies: [...data.coreCompetencies, clean],
      });
    }
    setNewSkill('');
  };

  const removeCompetency = (idx: number) => {
    onChange({
      ...data,
      coreCompetencies: data.coreCompetencies.filter((_, i) => i !== idx),
    });
  };

  const updateExperience = (id: string, patch: Partial<ForgedExperienceItem>) => {
    onChange({
      ...data,
      experience: data.experience.map((item) =>
        item.id === id ? { ...item, ...patch } : item
      ),
    });
  };

  const addExperience = () => {
    onChange({
      ...data,
      experience: [
        ...data.experience,
        {
          id: `exp_${Date.now()}`,
          role: '',
          company: '',
          location: '',
          period: '',
          bullets: [''],
        },
      ],
    });
  };

  const removeExperience = (id: string) => {
    onChange({
      ...data,
      experience: data.experience.filter((item) => item.id !== id),
    });
  };

  const updateProject = (id: string, patch: Partial<ForgedProjectItem>) => {
    onChange({
      ...data,
      projects: data.projects.map((item) =>
        item.id === id ? { ...item, ...patch } : item
      ),
    });
  };

  const addProject = () => {
    onChange({
      ...data,
      projects: [
        ...data.projects,
        {
          id: `proj_${Date.now()}`,
          title: '',
          subtitle: '',
          link: '',
          bullets: [''],
        },
      ],
    });
  };

  const removeProject = (id: string) => {
    onChange({
      ...data,
      projects: data.projects.filter((item) => item.id !== id),
    });
  };

  const updateEducation = (id: string, patch: Partial<ForgedEducationItem>) => {
    onChange({
      ...data,
      education: data.education.map((item) =>
        item.id === id ? { ...item, ...patch } : item
      ),
    });
  };

  const addEducation = () => {
    onChange({
      ...data,
      education: [
        ...data.education,
        {
          id: `edu_${Date.now()}`,
          degree: '',
          institution: '',
          year: '',
          details: '',
        },
      ],
    });
  };

  const removeEducation = (id: string) => {
    onChange({
      ...data,
      education: data.education.filter((item) => item.id !== id),
    });
  };

  const addCertification = () => {
    const clean = newCert.trim();
    if (!clean) return;
    if (!data.certifications.includes(clean)) {
      onChange({
        ...data,
        certifications: [...data.certifications, clean],
      });
    }
    setNewCert('');
  };

  const removeCertification = (idx: number) => {
    onChange({
      ...data,
      certifications: data.certifications.filter((_, i) => i !== idx),
    });
  };

  return (
    <div className="space-y-6">
      {/* Top Save & Grounding Status Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-line">
        <div className="space-y-0.5 min-w-0">
          <h3 className="font-display text-base font-semibold text-ink">
            Structured Section Editor
          </h3>
          <p className="text-xs text-ink-muted">
            {unresolvedPlaceholders.length > 0 ? (
              <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-300 font-medium">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {unresolvedPlaceholders.length} placeholder{unresolvedPlaceholders.length === 1 ? '' : 's'} flagged — replace bracketed prompts with verified numbers.
                </span>
              </span>
            ) : (
              'All sections verified — live strength recalculates as you refine.'
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!isSignedIn ? (
            <button
              type="button"
              onClick={onSignIn}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-accent-ink bg-accent hover:bg-accent-hover rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Sign in to Save</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={() => void onSaveChanges()}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-accent-ink bg-accent hover:bg-accent-hover disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : hasUnsavedEdits ? 'Save Edits' : 'Saved'}</span>
            </button>
          )}
        </div>
      </div>

      {!isSignedIn && (
        <div className="px-3.5 py-2.5 rounded-lg bg-subtle border border-line text-xs text-ink-secondary flex flex-wrap items-center justify-between gap-2">
          <span>
            Guest mode — your edits stay preserved locally in this browser. Sign in with Google to sync and save permanently.
          </span>
        </div>
      )}

      {/* Contact & Header */}
      <section className="space-y-3">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
          Header &amp; Contact Links
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-ink-secondary mb-1">Full Name</label>
            <input
              type="text"
              value={data.header.fullName}
              onChange={(e) => updateHeader({ fullName: e.target.value })}
              className="w-full px-3 py-2 text-xs text-ink bg-canvas border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-ink-secondary mb-1">Positioning Headline</label>
            <input
              type="text"
              value={data.header.headline}
              onChange={(e) => updateHeader({ headline: e.target.value })}
              className="w-full px-3 py-2 text-xs text-ink bg-canvas border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-ink-secondary mb-1">Email</label>
            <input
              type="email"
              value={data.header.email}
              onChange={(e) => updateHeader({ email: e.target.value })}
              className="w-full px-3 py-2 text-xs text-ink bg-canvas border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-ink-secondary mb-1">Phone &amp; Location</label>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Phone"
                value={data.header.phone}
                onChange={(e) => updateHeader({ phone: e.target.value })}
                className="w-full px-3 py-2 text-xs text-ink bg-canvas border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
              />
              <input
                type="text"
                placeholder="City, Country"
                value={data.header.location}
                onChange={(e) => updateHeader({ location: e.target.value })}
                className="w-full px-3 py-2 text-xs text-ink bg-canvas border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </div>
          </div>
        </div>

        <div className="space-y-2 pt-1">
          <div className="flex flex-wrap gap-2">
            {data.header.links.map((link, idx) => (
              <div
                key={`${link}-${idx}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs text-ink-secondary bg-subtle border border-line rounded-md"
              >
                <span className="truncate max-w-[200px]">{link}</span>
                <button
                  type="button"
                  onClick={() => removeLink(idx)}
                  aria-label={`Remove link ${link}`}
                  className="text-ink-muted hover:text-ink cursor-pointer"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={newLink}
              onChange={(e) => setNewLink(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addLink();
                }
              }}
              placeholder="Add LinkedIn, GitHub, or portfolio URL..."
              className="flex-1 px-3 py-1.5 text-xs text-ink bg-canvas border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
            />
            <button
              type="button"
              onClick={addLink}
              className="px-3 py-1.5 text-xs font-semibold text-ink-secondary bg-subtle hover:bg-subtle-hover border border-line rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              + Link
            </button>
          </div>
        </div>
      </section>

      {/* Executive Summary */}
      <section className="space-y-2 pt-4 border-t border-line">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Professional Summary
          </h4>
          <span className="text-xs font-mono text-ink-muted tabular-nums">
            {data.summary.length} chars
          </span>
        </div>
        <textarea
          rows={4}
          value={data.summary}
          onChange={(e) => onChange({ ...data, summary: e.target.value })}
          className="w-full px-3 py-2 text-xs text-ink bg-canvas border border-line-strong rounded-lg leading-relaxed focus:outline-none focus:ring-2 focus:ring-accent"
        />
        {getPlaceholdersInText(data.summary).length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[11px] font-medium text-ink-muted">Quick-fill:</span>
            {getPlaceholdersInText(data.summary).map((ph) => (
              <MetricQuickFillPopover
                key={ph}
                placeholder={ph}
                contextText={data.summary}
                onApply={(val) => handleQuickFill({ section: 'summary', placeholder: ph }, val)}
              />
            ))}
          </div>
        )}
      </section>

      {/* Core Competencies */}
      <section className="space-y-3 pt-4 border-t border-line">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
          Core Competencies ({data.coreCompetencies.length})
        </h4>
        <div className="flex flex-wrap gap-1.5">
          {data.coreCompetencies.map((comp, idx) => (
            <span
              key={`${comp}-${idx}`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-ink bg-subtle border border-line rounded-md"
            >
              <span>{comp}</span>
              <button
                type="button"
                onClick={() => removeCompetency(idx)}
                aria-label={`Remove ${comp}`}
                className="text-ink-muted hover:text-ink cursor-pointer"
              >
                ×
              </button>
            </span>
          ))}
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={newSkill}
            onChange={(e) => setNewSkill(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addCompetency(newSkill);
              }
            }}
            placeholder="Add a verified tool, methodology, or domain competency..."
            className="flex-1 px-3 py-1.5 text-xs text-ink bg-canvas border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
          />
          <button
            type="button"
            onClick={() => addCompetency(newSkill)}
            className="px-3 py-1.5 text-xs font-semibold text-ink-secondary bg-subtle hover:bg-subtle-hover border border-line rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            + Add
          </button>
        </div>
        {unaddedMissingKeywords.length > 0 && (
          <div className="space-y-1.5 pt-1">
            <p className="text-[11px] font-medium text-ink-muted">
              Quick-add missing role signals (only add skills you genuinely possess):
            </p>
            <div className="flex flex-wrap gap-1.5">
              {unaddedMissingKeywords.slice(0, 8).map((kw) => (
                <button
                  key={kw}
                  type="button"
                  onClick={() => addCompetency(kw)}
                  className="px-2 py-1 text-[11px] font-medium text-accent-text bg-accent-soft/60 hover:bg-accent-soft border border-accent-line rounded-md cursor-pointer"
                >
                  + {kw}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Experience */}
      <section className="space-y-4 pt-4 border-t border-line">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Professional Experience ({data.experience.length})
          </h4>
          <button
            type="button"
            onClick={addExperience}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-accent-text hover:bg-accent-soft rounded-md cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Role</span>
          </button>
        </div>

        <div className="divide-y divide-line border border-line rounded-lg">
          {data.experience.map((exp, roleIdx) => (
            <div key={exp.id} className="p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-mono font-semibold text-ink-muted">
                  Role #{roleIdx + 1}
                </span>
                <button
                  type="button"
                  onClick={() => removeExperience(exp.id)}
                  className="inline-flex items-center gap-1 text-xs text-ink-muted hover:text-red-700 dark:hover:text-red-400 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remove</span>
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  placeholder="Role Title"
                  value={exp.role}
                  onChange={(e) => updateExperience(exp.id, { role: e.target.value })}
                  className="px-3 py-1.5 text-xs text-ink bg-canvas border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                />
                <input
                  type="text"
                  placeholder="Company / Organization"
                  value={exp.company}
                  onChange={(e) => updateExperience(exp.id, { company: e.target.value })}
                  className="px-3 py-1.5 text-xs text-ink bg-canvas border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                />
                <input
                  type="text"
                  placeholder="Location"
                  value={exp.location}
                  onChange={(e) => updateExperience(exp.id, { location: e.target.value })}
                  className="px-3 py-1.5 text-xs text-ink bg-canvas border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                />
                <input
                  type="text"
                  placeholder="Dates (e.g., 2022 – Present)"
                  value={exp.period}
                  onChange={(e) => updateExperience(exp.id, { period: e.target.value })}
                  className="px-3 py-1.5 text-xs text-ink bg-canvas border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>

              <div className="space-y-2">
                {exp.bullets.map((bullet, bIdx) => {
                  const bulletPlaceholders = getPlaceholdersInText(bullet);
                  const hasPlaceholder = bulletPlaceholders.length > 0;
                  return (
                    <div key={bIdx} className="space-y-1.5">
                      <div className="flex items-start gap-2">
                        <textarea
                          rows={2}
                          value={bullet}
                          onChange={(e) => {
                            const nextBullets = [...exp.bullets];
                            nextBullets[bIdx] = e.target.value;
                            updateExperience(exp.id, { bullets: nextBullets });
                          }}
                          placeholder="Accomplished [X] as measured by [Y], by doing [Z]..."
                          className={`flex-1 px-3 py-1.5 text-xs text-ink bg-canvas rounded-lg leading-relaxed focus:outline-none focus:ring-2 focus:ring-accent ${
                            hasPlaceholder
                              ? 'border-2 border-amber-400 dark:border-amber-600'
                              : 'border border-line-strong'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateExperience(exp.id, {
                              bullets: exp.bullets.filter((_, idx) => idx !== bIdx),
                            })
                          }
                          aria-label="Delete bullet"
                          className="p-1.5 text-ink-muted hover:text-red-700 dark:hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {hasPlaceholder && (
                        <div className="flex flex-wrap items-center gap-1.5 pl-0.5">
                          <span className="text-[11px] font-medium text-ink-muted">Quick-fill:</span>
                          {bulletPlaceholders.map((ph) => (
                            <MetricQuickFillPopover
                              key={ph}
                              placeholder={ph}
                              contextText={bullet}
                              onApply={(val) =>
                                handleQuickFill(
                                  {
                                    section: 'experience',
                                    itemId: exp.id,
                                    bulletIdx: bIdx,
                                    placeholder: ph,
                                  },
                                  val
                                )
                              }
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
                <button
                  type="button"
                  onClick={() => updateExperience(exp.id, { bullets: [...exp.bullets, ''] })}
                  className="text-xs font-medium text-accent-text hover:opacity-80 cursor-pointer"
                >
                  + Add impact bullet
                </button>
              </div>
            </div>
          ))}
          {data.experience.length === 0 && (
            <div className="p-4 text-xs text-ink-muted">
              No roles added yet. Click &ldquo;Add Role&rdquo; above to add work history.
            </div>
          )}
        </div>
      </section>

      {/* Projects */}
      <section className="space-y-4 pt-4 border-t border-line">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Key Projects ({data.projects.length})
          </h4>
          <button
            type="button"
            onClick={addProject}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-accent-text hover:bg-accent-soft rounded-md cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Project</span>
          </button>
        </div>

        {data.projects.length > 0 && (
          <div className="divide-y divide-line border border-line rounded-lg">
            {data.projects.map((proj) => (
              <div key={proj.id} className="p-4 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    placeholder="Project Title"
                    value={proj.title}
                    onChange={(e) => updateProject(proj.id, { title: e.target.value })}
                    className="px-3 py-1.5 text-xs text-ink bg-canvas border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                  />
                  <input
                    type="text"
                    placeholder="Stack / Context"
                    value={proj.subtitle}
                    onChange={(e) => updateProject(proj.id, { subtitle: e.target.value })}
                    className="px-3 py-1.5 text-xs text-ink bg-canvas border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                  />
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder="Link / Repo"
                      value={proj.link}
                      onChange={(e) => updateProject(proj.id, { link: e.target.value })}
                      className="flex-1 px-3 py-1.5 text-xs text-ink bg-canvas border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
                    />
                    <button
                      type="button"
                      onClick={() => removeProject(proj.id)}
                      aria-label="Remove project"
                      className="p-1.5 text-ink-muted hover:text-red-700 dark:hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                {getPlaceholdersInText(proj.link || '').length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-medium text-ink-muted">Quick-fill link:</span>
                    {getPlaceholdersInText(proj.link || '').map((ph) => (
                      <MetricQuickFillPopover
                        key={ph}
                        placeholder={ph}
                        contextText={`${proj.title} ${proj.link}`}
                        onApply={(val) =>
                          handleQuickFill(
                            { section: 'projectLink', itemId: proj.id, placeholder: ph },
                            val
                          )
                        }
                      />
                    ))}
                  </div>
                )}
                {proj.bullets.map((bullet, bIdx) => {
                  const bulletPlaceholders = getPlaceholdersInText(bullet);
                  const hasPlaceholder = bulletPlaceholders.length > 0;
                  return (
                    <div key={bIdx} className="space-y-1.5">
                      <div className="flex items-start gap-2">
                        <textarea
                          rows={2}
                          value={bullet}
                          onChange={(e) => {
                            const nextBullets = [...proj.bullets];
                            nextBullets[bIdx] = e.target.value;
                            updateProject(proj.id, { bullets: nextBullets });
                          }}
                          className={`flex-1 px-3 py-1.5 text-xs text-ink bg-canvas rounded-lg focus:outline-none focus:ring-2 focus:ring-accent ${
                            hasPlaceholder
                              ? 'border-2 border-amber-400 dark:border-amber-600'
                              : 'border border-line-strong'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateProject(proj.id, {
                              bullets: proj.bullets.filter((_, idx) => idx !== bIdx),
                            })
                          }
                          aria-label="Delete project bullet"
                          className="p-1.5 text-ink-muted hover:text-red-700 dark:hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {hasPlaceholder && (
                        <div className="flex flex-wrap items-center gap-1.5 pl-0.5">
                          <span className="text-[11px] font-medium text-ink-muted">Quick-fill:</span>
                          {bulletPlaceholders.map((ph) => (
                            <MetricQuickFillPopover
                              key={ph}
                              placeholder={ph}
                              contextText={bullet}
                              onApply={(val) =>
                                handleQuickFill(
                                  {
                                    section: 'projects',
                                    itemId: proj.id,
                                    bulletIdx: bIdx,
                                    placeholder: ph,
                                  },
                                  val
                                )
                              }
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
                <button
                  type="button"
                  onClick={() => updateProject(proj.id, { bullets: [...proj.bullets, ''] })}
                  className="text-xs font-medium text-accent-text hover:opacity-80 cursor-pointer"
                >
                  + Add project bullet
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Education & Certifications */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-line">
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Education ({data.education.length})
            </h4>
            <button
              type="button"
              onClick={addEducation}
              className="text-xs font-semibold text-accent-text hover:opacity-80 cursor-pointer"
            >
              + Add
            </button>
          </div>
          <div className="space-y-2.5">
            {data.education.map((edu) => (
              <div key={edu.id} className="p-3 border border-line rounded-lg space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <input
                    type="text"
                    placeholder="Degree / Program"
                    value={edu.degree}
                    onChange={(e) => updateEducation(edu.id, { degree: e.target.value })}
                    className="flex-1 px-2.5 py-1.5 text-xs text-ink bg-canvas border border-line-strong rounded-md focus:outline-none focus:ring-2 focus:ring-accent"
                  />
                  <button
                    type="button"
                    onClick={() => removeEducation(edu.id)}
                    aria-label="Remove education"
                    className="p-1 text-ink-muted hover:text-red-700 dark:hover:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Institution"
                    value={edu.institution}
                    onChange={(e) => updateEducation(edu.id, { institution: e.target.value })}
                    className="px-2.5 py-1.5 text-xs text-ink bg-canvas border border-line-strong rounded-md focus:outline-none focus:ring-2 focus:ring-accent"
                  />
                  <input
                    type="text"
                    placeholder="Year"
                    value={edu.year}
                    onChange={(e) => updateEducation(edu.id, { year: e.target.value })}
                    className="px-2.5 py-1.5 text-xs text-ink bg-canvas border border-line-strong rounded-md focus:outline-none focus:ring-2 focus:ring-accent"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Certifications ({data.certifications.length})
          </h4>
          <div className="space-y-1.5">
            {data.certifications.map((cert, idx) => (
              <div
                key={`${cert}-${idx}`}
                className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs text-ink bg-canvas border border-line rounded-md"
              >
                <span className="truncate">{cert}</span>
                <button
                  type="button"
                  onClick={() => removeCertification(idx)}
                  aria-label={`Remove ${cert}`}
                  className="text-ink-muted hover:text-ink cursor-pointer"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={newCert}
              onChange={(e) => setNewCert(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addCertification();
                }
              }}
              placeholder="Add certification or license..."
              className="flex-1 px-3 py-1.5 text-xs text-ink bg-canvas border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
            />
            <button
              type="button"
              onClick={addCertification}
              className="px-3 py-1.5 text-xs font-semibold text-ink-secondary bg-subtle hover:bg-subtle-hover border border-line rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              + Add
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
