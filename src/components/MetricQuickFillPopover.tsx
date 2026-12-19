import { Check, Sparkles, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getContextualMetricSuggestions } from '../utils/resumeForge';

interface MetricQuickFillPopoverProps {
  placeholder: string;
  contextText?: string;
  onApply: (replacement: string) => void;
  /** 'sheet' uses high-contrast paper-friendly trigger inside the white resume preview; 'ui' follows app theme tokens */
  surface?: 'sheet' | 'ui';
}

export function MetricQuickFillPopover({
  placeholder,
  contextText = '',
  onApply,
  surface = 'ui',
}: MetricQuickFillPopoverProps) {
  const [open, setOpen] = useState(false);
  const [customValue, setCustomValue] = useState('');
  const containerRef = useRef<HTMLSpanElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const suggestions = useMemo(
    () => getContextualMetricSuggestions(placeholder, contextText),
    [placeholder, contextText]
  );

  const isLinkPlaceholder = /(url|link|github|repo|demo|portfolio|case study)/i.test(placeholder);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const applyValue = (val: string) => {
    const trimmed = val.trim();
    if (!trimmed) return;
    onApply(trimmed);
    setCustomValue('');
    setOpen(false);
  };

  const triggerClass =
    surface === 'sheet'
      ? 'inline-flex items-center gap-1 bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 px-1.5 py-0.5 rounded font-semibold cursor-pointer transition-colors align-baseline text-[inherit] leading-tight'
      : 'inline-flex items-center gap-1 bg-amber-100 dark:bg-amber-950/60 hover:bg-amber-200 dark:hover:bg-amber-900/70 text-amber-950 dark:text-amber-200 border border-amber-300 dark:border-amber-700 px-2 py-0.5 rounded-md font-medium text-xs cursor-pointer transition-colors';

  return (
    <span ref={containerRef} className="relative inline-block">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        title="Click to quick-fill this impact metric"
        className={triggerClass}
      >
        <Sparkles className="w-3 h-3 shrink-0 text-amber-700 dark:text-amber-300" />
        <span>{placeholder}</span>
      </button>

      {open && (
        <span
          role="dialog"
          aria-label="Quick-fill impact metric"
          onClick={(e) => e.stopPropagation()}
          className="fixed sm:absolute left-4 right-4 sm:left-0 sm:right-auto bottom-4 sm:bottom-auto sm:top-full sm:mt-1.5 z-50 block sm:w-[320px] max-w-[calc(100vw-2rem)] rounded-xl border border-line-strong bg-surface text-ink shadow-xl p-3.5 text-left font-sans font-normal not-italic"
        >
          <span className="flex items-start justify-between gap-2 mb-2.5">
            <span className="block min-w-0">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-accent-text">
                <Sparkles className="w-3 h-3 shrink-0" />
                <span>{isLinkPlaceholder ? 'Quick-Fill Project Link' : 'Quick-Fill Impact Metric'}</span>
              </span>
              <span className="block text-[11px] text-ink-muted truncate mt-0.5">
                Replaces {placeholder}
              </span>
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close quick-fill popover"
              className="p-1 text-ink-muted hover:text-ink rounded-md cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </span>

          <span className="grid grid-cols-2 gap-1.5 mb-2.5">
            {suggestions.map((opt) => (
              <button
                key={`${opt.category}-${opt.label}`}
                type="button"
                onClick={() => applyValue(opt.value)}
                className="flex flex-col items-start px-2.5 py-2 rounded-lg border border-line bg-subtle hover:border-accent-line hover:bg-accent-soft/60 text-left transition-colors cursor-pointer"
              >
                <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  {opt.category}
                </span>
                <span className="text-xs font-semibold text-ink leading-snug mt-0.5">
                  {opt.label}
                </span>
              </button>
            ))}
          </span>

          <span className="flex items-center gap-1.5 pt-2 border-t border-line">
            <input
              ref={inputRef}
              type="text"
              value={customValue}
              onChange={(e) => setCustomValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  applyValue(customValue);
                }
              }}
              placeholder={
                isLinkPlaceholder
                  ? 'Or paste your live URL...'
                  : 'Or type custom metric (e.g. 28% faster)...'
              }
              className="flex-1 min-w-0 px-2.5 py-1.5 text-xs text-ink bg-canvas border border-line-strong rounded-lg focus:outline-none focus:ring-2 focus:ring-accent"
            />
            <button
              type="button"
              disabled={!customValue.trim()}
              onClick={() => applyValue(customValue)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-accent-ink bg-accent hover:bg-accent-hover disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Apply</span>
            </button>
          </span>
        </span>
      )}
    </span>
  );
}
