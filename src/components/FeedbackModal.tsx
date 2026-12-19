import { Check, Copy, Loader2, MessageSquarePlus, X } from 'lucide-react';
import { FormEvent, useEffect, useState } from 'react';
import { optionalAuthFetch } from '../lib/firebase';
import { WorkspaceTab } from '../types/career';
import { ToastVariant } from './ToastContainer';

interface FeedbackModalProps {
  open: boolean;
  onClose: () => void;
  activeTab: WorkspaceTab;
  defaultEmail?: string;
  onNotify?: (message: string, variant?: ToastVariant) => void;
}

type FeedbackCategory = 'bug' | 'feature' | 'general';

const CATEGORY_OPTIONS: Array<{ id: FeedbackCategory; label: string }> = [
  { id: 'bug', label: 'Bug Report' },
  { id: 'feature', label: 'Feature Request' },
  { id: 'general', label: 'General Feedback' },
];

export function FeedbackModal({
  open,
  onClose,
  activeTab,
  defaultEmail = '',
  onNotify,
}: FeedbackModalProps) {
  const [category, setCategory] = useState<FeedbackCategory>('bug');
  const [message, setMessage] = useState('');
  const [contactEmail, setContactEmail] = useState(defaultEmail);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);
  const [copiedDiag, setCopiedDiag] = useState(false);

  useEffect(() => {
    if (defaultEmail && !contactEmail) {
      setContactEmail(defaultEmail);
    }
  }, [defaultEmail, contactEmail]);

  useEffect(() => {
    if (!open) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [open, submitting, onClose]);

  if (!open) return null;

  const handleClose = () => {
    if (submitting) return;
    setError(null);
    setSubmittedRef(null);
    onClose();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanMsg = message.trim();
    if (cleanMsg.length < 10) {
      setError('Please enter at least 10 characters so we can act on your report.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await optionalAuthFetch('/api/feedback', {
        method: 'POST',
        body: JSON.stringify({
          category,
          message: cleanMsg,
          page: activeTab,
          contactEmail: contactEmail.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Unable to submit feedback right now.');
      }
      setSubmittedRef(String(data.referenceId || 'SUBMITTED'));
      setMessage('');
      onNotify?.('Feedback submitted. Thank you for helping improve Rezumix.', 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit feedback.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyDiagnostic = async () => {
    const summary = [
      'REZUMIX Diagnostic Summary',
      `Category: ${category}`,
      `Workspace Tab: ${activeTab}`,
      `Viewport: ${window.innerWidth}x${window.innerHeight}`,
      `Timestamp: ${new Date().toISOString()}`,
      message.trim() ? `Notes: ${message.trim()}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      await navigator.clipboard.writeText(summary);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = summary;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopiedDiag(true);
    onNotify?.('Copied diagnostic summary to clipboard.', 'info');
    setTimeout(() => setCopiedDiag(false), 2000);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="rezumix-feedback-title"
      className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
    >
      <div className="bg-surface border border-line-strong rounded-xl max-w-lg w-full p-5 sm:p-6 space-y-4 max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4 border-b border-line pb-3">
          <div className="space-y-0.5">
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent-text">
              <MessageSquarePlus className="w-3.5 h-3.5" />
              <span>Product Feedback &amp; Issue Report</span>
            </p>
            <h2
              id="rezumix-feedback-title"
              className="font-display text-lg font-bold text-ink"
            >
              Send Feedback or Report a Bug
            </h2>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={handleClose}
            aria-label="Close feedback modal"
            className="p-1 text-ink-muted hover:text-ink rounded cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {submittedRef ? (
          <div className="space-y-4 py-2">
            <div className="p-4 rounded-lg bg-canvas border border-line space-y-1.5">
              <p className="text-sm font-semibold text-emerald-700 dark:text-teal-300">
                Feedback received
              </p>
              <p className="text-xs text-ink-secondary leading-relaxed">
                Your note has been logged for review. Reference ID:{' '}
                <span className="font-mono font-semibold text-ink tabular-nums">{submittedRef}</span>
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSubmittedRef(null)}
                className="px-3.5 py-2 text-xs font-medium text-ink-secondary bg-subtle hover:bg-subtle-hover border border-line-strong rounded-lg cursor-pointer"
              >
                Send Another Note
              </button>
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 text-xs font-semibold text-accent-ink bg-accent hover:bg-accent-hover rounded-lg cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-ink-secondary">Category</span>
              <div
                role="group"
                aria-label="Feedback category"
                className="grid grid-cols-3 gap-1.5 p-1 bg-subtle border border-line rounded-lg"
              >
                {CATEGORY_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={category === opt.id}
                    onClick={() => setCategory(opt.id)}
                    className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      category === opt.id
                        ? 'bg-surface text-ink shadow-sm font-semibold'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="feedbackMessage" className="text-xs font-semibold text-ink-secondary">
                  Details
                </label>
                <span className="text-[11px] font-mono text-ink-muted tabular-nums">
                  {message.length}/2000
                </span>
              </div>
              <textarea
                id="feedbackMessage"
                rows={4}
                maxLength={2000}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={
                  category === 'bug'
                    ? 'What happened, which file/feature were you using, and what did you expect?'
                    : 'Share an idea, workflow friction point, or improvement you would like to see...'
                }
                className="w-full px-3.5 py-2.5 text-xs text-ink bg-canvas border border-line-strong rounded-lg leading-relaxed placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="feedbackEmail" className="text-xs font-semibold text-ink-secondary">
                Reply Email (Optional)
              </label>
              <input
                id="feedbackEmail"
                type="email"
                maxLength={140}
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full px-3.5 py-2 text-xs text-ink bg-canvas border border-line-strong rounded-lg placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-accent"
              />
              <p className="text-[11px] text-ink-muted">
                Current workspace context: <span className="font-mono">{activeTab}</span> · Does not use AI credits.
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 text-xs text-red-800 dark:text-red-200"
              >
                {error}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-line">
              <button
                type="button"
                onClick={() => void handleCopyDiagnostic()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-ink-secondary bg-subtle hover:bg-subtle-hover border border-line-strong rounded-lg cursor-pointer"
              >
                {copiedDiag ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-teal-300" />
                    <span>Copied Info</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Context</span>
                  </>
                )}
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleClose}
                  className="px-3.5 py-2 text-xs font-medium text-ink-secondary bg-subtle hover:bg-subtle-hover border border-line-strong rounded-lg cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-accent-ink bg-accent hover:bg-accent-hover disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                >
                  {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{submitting ? 'Submitting...' : 'Submit Feedback'}</span>
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
