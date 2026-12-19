import { Check, Copy, Download, FileCode2, FileText, Loader2, Printer, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ModuleFeedback, TransitionRoadmap, UserProfile } from '../types/career';
import { exportRoadmapToPdf } from '../utils/roadmapPdfExport';
import {
  formatRoadmapHtmlDocument,
  formatRoadmapMarkdown,
  RoadmapReportOptions,
  slugifyFilename,
} from '../utils/roadmapReport';
import { RoadmapReportDocument } from './RoadmapReportDocument';
import { ToastVariant } from './ToastContainer';

interface RoadmapExportModalProps {
  open: boolean;
  onClose: () => void;
  roadmap: TransitionRoadmap;
  profile: UserProfile;
  drillDrafts: Record<string, string>;
  drillFeedback: Record<string, ModuleFeedback>;
  options: RoadmapReportOptions;
  onChangeOptions: (next: RoadmapReportOptions) => void;
  onNotify?: (message: string, variant?: ToastVariant) => void;
}

function triggerFileDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function RoadmapExportModal({
  open,
  onClose,
  roadmap,
  profile,
  drillDrafts,
  drillFeedback,
  options,
  onChangeOptions,
  onNotify,
}: RoadmapExportModalProps) {
  const [copied, setCopied] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const hasDraftsOrFeedback = roadmap.modules.some(
    (m) => Boolean((drillDrafts[m.id] || '').trim()) || Boolean(drillFeedback[m.id])
  );

  const dateSuffix = new Date().toISOString().slice(0, 10);
  const baseFilename = `rezumix-roadmap-report-${slugifyFilename(roadmap.targetRole)}-${dateSuffix}`;
  const includeOfflineTracker = options.includeOfflineTracker !== false;
  const pageFormat = options.pageFormat === 'a4' ? 'a4' : 'letter';

  const handleDownloadPdf = () => {
    setExportingPdf(true);
    try {
      const { filename, pageCount } = exportRoadmapToPdf(
        roadmap,
        profile,
        drillDrafts,
        drillFeedback,
        {
          ...options,
          includeOfflineTracker,
          pageFormat,
        }
      );
      onNotify?.(
        `Downloaded ${filename} (${pageCount} ${pageCount === 1 ? 'page' : 'pages'}).`,
        'success'
      );
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'Unable to generate roadmap PDF.',
        'error'
      );
    } finally {
      setExportingPdf(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadHtml = () => {
    const html = formatRoadmapHtmlDocument(
      roadmap,
      profile,
      drillDrafts,
      drillFeedback,
      options
    );
    triggerFileDownload(`${baseFilename}.html`, html, 'text/html;charset=utf-8');
    onNotify?.('Downloaded printable HTML report.', 'success');
  };

  const handleDownloadMarkdown = () => {
    const md = formatRoadmapMarkdown(
      roadmap,
      profile,
      drillDrafts,
      drillFeedback,
      options
    );
    triggerFileDownload(`${baseFilename}.md`, md, 'text/markdown;charset=utf-8');
    onNotify?.('Downloaded Markdown roadmap report.', 'success');
  };

  const handleCopySummary = async () => {
    const md = formatRoadmapMarkdown(
      roadmap,
      profile,
      drillDrafts,
      drillFeedback,
      options
    );
    try {
      await navigator.clipboard.writeText(md);
      setCopied(true);
      onNotify?.('Copied roadmap report to clipboard.', 'success');
      setTimeout(() => setCopied(false), 2200);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = md;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      textarea.remove();
      setCopied(true);
      onNotify?.('Copied roadmap report to clipboard.', 'success');
      setTimeout(() => setCopied(false), 2200);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-roadmap-title"
      className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-3 sm:p-6"
    >
      <div className="bg-surface border border-line rounded-xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-line flex items-start justify-between gap-4 shrink-0">
          <div>
            <p className="text-xs font-semibold text-accent-text">
              Printable Dossier & Summary Export
            </p>
            <h2
              id="export-roadmap-title"
              className="font-display text-xl font-bold text-ink mt-0.5"
            >
              {roadmap.targetRole}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export preview"
            className="p-1.5 text-ink-muted hover:text-ink rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Export Controls Bar */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-line bg-canvas flex flex-col gap-3 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4 text-xs text-ink-secondary">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeOfflineTracker}
                  onChange={(e) =>
                    onChangeOptions({
                      ...options,
                      includeOfflineTracker: e.target.checked,
                    })
                  }
                  className="w-4 h-4 rounded accent-[var(--accent-bg)]"
                />
                <span>Offline tracking checklist</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={options.includePracticePrompts}
                  onChange={(e) =>
                    onChangeOptions({
                      ...options,
                      includePracticePrompts: e.target.checked,
                    })
                  }
                  className="w-4 h-4 rounded accent-[var(--accent-bg)]"
                />
                <span>Include practice lab prompts</span>
              </label>

              <label
                className={`inline-flex items-center gap-2 ${
                  hasDraftsOrFeedback ? 'cursor-pointer' : 'opacity-50 cursor-not-allowed'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={!hasDraftsOrFeedback}
                  checked={options.includePersonalDrafts && hasDraftsOrFeedback}
                  onChange={(e) =>
                    onChangeOptions({
                      ...options,
                      includePersonalDrafts: e.target.checked,
                    })
                  }
                  className="w-4 h-4 rounded accent-[var(--accent-bg)]"
                />
                <span>Include drafts &amp; coach feedback</span>
              </label>
            </div>

            <div className="inline-flex items-center gap-1 p-0.5 bg-subtle border border-line rounded-lg text-xs">
              {(
                [
                  { id: 'letter', label: 'US Letter' },
                  { id: 'a4', label: 'A4' },
                ] as const
              ).map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() =>
                    onChangeOptions({
                      ...options,
                      pageFormat: fmt.id,
                    })
                  }
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                    pageFormat === fmt.id
                      ? 'bg-surface text-ink shadow-sm'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {fmt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopySummary}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-ink-secondary bg-surface border border-line-strong hover:bg-subtle rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-teal-300" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copied ? 'Copied Summary' : 'Copy Summary'}</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadMarkdown}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-ink-secondary bg-surface border border-line-strong hover:bg-subtle rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Markdown (.md)</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadHtml}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-ink-secondary bg-surface border border-line-strong hover:bg-subtle rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileCode2 className="w-3.5 h-3.5" />
                <span>HTML (.html)</span>
              </button>

              <button
                type="button"
                onClick={handlePrint}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-ink-secondary bg-surface border border-line-strong hover:bg-subtle rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print</span>
              </button>
            </div>

            <button
              type="button"
              disabled={exportingPdf}
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-accent-ink bg-accent hover:bg-accent-hover disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {exportingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>{exportingPdf ? 'Generating PDF...' : 'Download PDF'}</span>
            </button>
          </div>
        </div>

        {/* Scrollable Document Sheet Preview */}
        <div className="flex-1 overflow-y-auto bg-subtle p-4 sm:p-8">
          <RoadmapReportDocument
            roadmap={roadmap}
            profile={profile}
            drillDrafts={drillDrafts}
            drillFeedback={drillFeedback}
            options={options}
          />
        </div>
      </div>
    </div>
  );
}
