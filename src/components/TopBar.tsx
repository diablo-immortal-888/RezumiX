import { User } from 'firebase/auth';
import {
  ChevronDown,
  Loader2,
  LogOut,
  Menu,
  MessageSquarePlus,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { QuotaStatus, WorkspaceTab } from '../types/career';

interface TopBarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  user: User | null;
  authReady: boolean;
  quota: QuotaStatus | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onDeleteAccount: () => Promise<void>;
  deletingAccount: boolean;
  onShare: () => void;
  onOpenFeedback: () => void;
}

const NAV_ITEMS: Array<{ id: WorkspaceTab; label: string }> = [
  { id: 'profiler', label: 'Skill Profiler' },
  { id: 'roadmap', label: 'Roadmap' },
  { id: 'resume', label: 'Resume Lab' },
];

function formatResetLocalTime(isoString?: string): string {
  if (!isoString) return '00:00 UTC';
  try {
    return new Date(isoString).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '00:00 UTC';
  }
}

export function TopBar({
  activeTab,
  onSelectTab,
  user,
  authReady,
  quota,
  onSignIn,
  onSignOut,
  onDeleteAccount,
  deletingAccount,
  onShare,
  onOpenFeedback,
}: TopBarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!accountMenuOpen && !confirmDeleteOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (accountMenuOpen && menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAccountMenuOpen(false);
        if (!deletingAccount) {
          setConfirmDeleteOpen(false);
        }
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [accountMenuOpen, confirmDeleteOpen, deletingAccount]);

  const handleNav = (tab: WorkspaceTab) => {
    onSelectTab(tab);
    setMobileOpen(false);
  };

  const shortName = user ? (user.displayName || user.email || 'Account').split(' ')[0] : '';
  const quotaPct =
    quota && quota.limit > 0
      ? Math.min(100, Math.round((quota.used / quota.limit) * 100))
      : 0;

  return (
    <>
      <header className="sticky top-0 z-30 bg-surface/95 backdrop-blur-sm border-b border-line">
        <div className="max-w-[1200px] mx-auto px-3.5 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-8">
          <button
            type="button"
            onClick={() => handleNav('overview')}
            className="inline-flex items-center gap-2 font-display text-base sm:text-lg font-bold tracking-tight text-ink whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-4 rounded"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 28 28"
              className="w-6 h-6 shrink-0"
              fill="none"
            >
              <rect width="28" height="28" rx="7" className="fill-accent" />
              <path
                d="M8.5 20V8h6.4c2.6 0 4.2 1.4 4.2 3.7 0 1.7-1.1 3-2.8 3.4L19.6 20h-3.1l-2.9-4.7h-2.2V20H8.5Zm2.9-6.9h3.3c1.1 0 1.7-.6 1.7-1.5 0-1-.6-1.5-1.7-1.5h-3.3v3Z"
                className="fill-accent-ink"
              />
            </svg>
            <span>REZUMIX</span>
          </button>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium" aria-label="Primary Navigation">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNav(item.id)}
                  className={`relative py-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-4 ${
                    active
                      ? 'text-ink font-semibold'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0 left-0 right-0 h-0.5 bg-accent rounded-full"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {!authReady ? (
              <span className="text-xs text-ink-muted whitespace-nowrap shrink-0">Loading...</span>
            ) : user ? (
              <div ref={menuRef} className="relative">
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={accountMenuOpen}
                  onClick={() => setAccountMenuOpen((o) => !o)}
                  title={`Account menu for ${user.email || user.displayName || 'User'}`}
                  className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 text-xs font-semibold text-ink bg-subtle hover:bg-subtle-hover border border-line-strong rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <span className="max-w-[78px] sm:max-w-[140px] truncate">{shortName}</span>
                  <ChevronDown className="w-3.5 h-3.5 text-ink-muted" />
                </button>

                {accountMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Account actions"
                    className="absolute right-0 mt-2 w-72 max-w-[calc(100vw-2rem)] bg-surface border border-line-strong rounded-xl shadow-lg p-3 space-y-3 z-40"
                  >
                    <div className="px-2 py-1 border-b border-line pb-2.5">
                      <p className="text-xs font-semibold text-ink truncate">
                        {user.displayName || 'Signed-in Account'}
                      </p>
                      {user.email && (
                        <p className="text-[11px] text-ink-muted truncate mt-0.5">
                          {user.email}
                        </p>
                      )}
                    </div>

                    {quota && (
                      <div className="px-2 space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-ink-muted font-medium">Daily AI Credits</span>
                          <span className="font-mono font-semibold text-ink tabular-nums">
                            {quota.remaining}/{quota.limit} left
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-subtle rounded-full overflow-hidden">
                          <div
                            className={`h-full transition-all duration-300 ${
                              quota.remaining === 0
                                ? 'bg-amber-600 dark:bg-amber-500'
                                : 'bg-accent'
                            }`}
                            style={{ width: `${quotaPct}%` }}
                          />
                        </div>
                        <p className="text-[11px] text-ink-muted">
                          Resets daily at {formatResetLocalTime(quota.resetAt)}
                        </p>
                      </div>
                    )}

                    <div className="pt-1 border-t border-line flex flex-col gap-1">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          onShare();
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-2 text-xs font-medium text-ink-secondary hover:bg-subtle hover:text-ink rounded-lg transition-colors cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>Share REZUMIX</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          onOpenFeedback();
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-2 text-xs font-medium text-ink-secondary hover:bg-subtle hover:text-ink rounded-lg transition-colors cursor-pointer"
                      >
                        <MessageSquarePlus className="w-3.5 h-3.5" />
                        <span>Send Feedback / Report Bug</span>
                      </button>

                      <div className="my-0.5 border-t border-line" />

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          onSignOut();
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-2 text-xs font-medium text-ink-secondary hover:bg-subtle hover:text-ink rounded-lg transition-colors cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Sign out</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          setConfirmDeleteOpen(true);
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-2 text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 rounded-lg transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete My Account &amp; Data</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={onSignIn}
                className="px-2.5 sm:px-4 py-2 text-xs font-semibold text-accent-ink bg-accent hover:bg-accent-hover rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2"
              >
                Sign in with Google
              </button>
            )}

            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-expanded={mobileOpen}
              aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
              className="md:hidden p-2 text-ink-secondary hover:text-ink rounded-lg shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-accent"
            >
              {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <nav
            aria-label="Mobile Navigation"
            className="md:hidden bg-surface border-t border-line px-4 py-3 flex flex-col gap-1"
          >
            <button
              type="button"
              onClick={() => handleNav('overview')}
              className={`text-left py-2.5 px-3 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                activeTab === 'overview'
                  ? 'bg-accent-soft text-accent-text font-semibold'
                  : 'text-ink-muted hover:bg-subtle hover:text-ink'
              }`}
            >
              Overview
            </button>
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNav(item.id)}
                  className={`text-left py-2.5 px-3 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-accent-soft text-accent-text font-semibold'
                      : 'text-ink-muted hover:bg-subtle hover:text-ink'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
            <div className="mt-2 pt-2 border-t border-line flex flex-col gap-1">
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  onShare();
                }}
                className="flex items-center gap-2 py-2 px-3 rounded-lg text-xs font-medium text-ink-secondary hover:bg-subtle hover:text-ink transition-colors cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5 shrink-0" />
                <span>Share REZUMIX</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  onOpenFeedback();
                }}
                className="flex items-center gap-2 py-2 px-3 rounded-lg text-xs font-medium text-ink-secondary hover:bg-subtle hover:text-ink transition-colors cursor-pointer"
              >
                <MessageSquarePlus className="w-3.5 h-3.5 shrink-0" />
                <span>Send Feedback / Report Bug</span>
              </button>
            </div>
          </nav>
        )}
      </header>

      {confirmDeleteOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-account-modal-title"
          className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
        >
          <div className="bg-surface border border-line-strong rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-4 border-b border-line pb-3">
              <div>
                <p className="text-xs font-semibold text-red-700 dark:text-red-400">
                  Permanent Data Erasure
                </p>
                <h2
                  id="delete-account-modal-title"
                  className="font-display text-lg font-bold text-ink mt-0.5"
                >
                  Delete My Account &amp; Data
                </h2>
              </div>
              <button
                type="button"
                disabled={deletingAccount}
                onClick={() => setConfirmDeleteOpen(false)}
                aria-label="Cancel account deletion"
                className="p-1 text-ink-muted hover:text-ink rounded cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-sm text-ink-secondary leading-relaxed">
              This will permanently erase your Rezumix profile, saved transition roadmaps, module drafts, resume evaluations, and usage logs from our PostgreSQL database, and sign you out immediately.
            </p>
            <p className="text-xs text-ink-muted">
              This action cannot be undone.
            </p>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-line">
              <button
                type="button"
                disabled={deletingAccount}
                onClick={() => setConfirmDeleteOpen(false)}
                className="px-4 py-2 text-xs font-medium text-ink-secondary bg-subtle hover:bg-subtle-hover border border-line-strong rounded-lg cursor-pointer disabled:opacity-50"
              >
                Keep Account
              </button>
              <button
                type="button"
                disabled={deletingAccount}
                onClick={async () => {
                  try {
                    await onDeleteAccount();
                    setConfirmDeleteOpen(false);
                  } catch {
                    // Errors surfaced via toast/notice in App
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                {deletingAccount && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{deletingAccount ? 'Deleting Account...' : 'Permanently Delete All Data'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
