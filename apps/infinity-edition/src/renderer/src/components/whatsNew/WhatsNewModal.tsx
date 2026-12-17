// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WhatsNewModal — the notes of one version, centred, by category.
 *
 * Raised once per version after an update (WhatsNewHost), and on demand from
 * About. It is a READER, not a decider: it shows the page it is given and
 * reports that it was closed (`onClose()`); recording "seen" is the host's
 * business, so the About path can reopen the notes without touching the
 * state, and the dev preview can close without writing anything. There is no
 * "do not show again" box: the notes come back at every update (Tony,
 * 2026-10-23), and a close already keeps them away until the next one.
 *
 * Closes on the cross, the button, or Escape. Never on a click outside: the
 * notes are long and a stray press on the backdrop would lose the place, and
 * the house rule for a review-sized dialog is Escape or a named control
 * (CaptureReview, doc 87 §7).
 *
 * Portaled to body: on the canvas plane a transformed ancestor turns
 * `position: fixed` into plane-relative placement.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Sparkles, RefreshCw, Wrench, Trash2, Shield, Info, FolderOpen, FlaskConical, Orbit, Sun, Bot, GitCommitHorizontal, LayoutGrid, ShieldCheck, Cpu, Mic, Lightbulb } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { TOUR_OFFERED_IN, requestOnboardingTour } from '../../lib/onboardingTour';
import { categoryTokens, formatNotesDate, groupRuns, itemTotal, inlineSegments, leadJoiner, linkBrand, firstLinkBrand, type AppAction, type InlineSegment, type WhatsNewCloseVia, type LinkBrand } from './whatsNewModel';
import { openMessagesCompose } from '../../lib/founderMessages';
import { GitHubIcon, YouTubeIcon } from '../widgets/wallet/BrandIcons';
import { artSvg, splashArt, type SplashArt } from '../../../../shared/windows/bootSplashArt';

/** The release's drawing on both sides of the sign, animated (SMIL in the SVG). */
function ArtPair({ art, width }: { art: SplashArt; width: number }) {
  return (
    <div aria-hidden style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
      <span className="boot-hand" style={{ display: 'inline-flex' }} dangerouslySetInnerHTML={{ __html: artSvg(art, 'left', width) }} />
      <span style={{ fontSize: Math.round(width * 0.55), color: 'var(--accent-violet)', lineHeight: 1 }}>∞</span>
      <span className="boot-hand" style={{ display: 'inline-flex' }} dangerouslySetInnerHTML={{ __html: artSvg(art, 'right', width) }} />
    </div>
  );
}

const DIALOG_Z = 9999;

/** The picture of each zone block (`### [icon] Title` in the notes). */
const ZONE_ICONS: Record<WhatsNewGroupIcon, typeof Sparkles> = {
  orb: Orbit,
  day: Sun,
  agents: Bot,
  timeline: GitCommitHorizontal,
  apps: LayoutGrid,
  shield: ShieldCheck,
  memory: Cpu,
  voice: Mic,
  spark: Sparkles,
};

const ICONS: Record<WhatsNewCategory, typeof Sparkles> = {
  added: Sparkles,
  changed: RefreshCw,
  fixed: Wrench,
  removed: Trash2,
  security: Shield,
  notes: Info,
};

/** The official mark of the site a link goes to (BrandIcons), or nothing for any other address. */
const BRAND_ICONS: Record<LinkBrand | 'none', typeof GitHubIcon | null> = {
  youtube: YouTubeIcon,
  github: GitHubIcon,
  none: null,
};

export interface WhatsNewModalProps {
  page: WhatsNewPage;
  /** The language the page is in; when it is not `askedLocale`, a line says so. */
  pageLocale: string;
  askedLocale: string;
  /** Absolute path of the on-disk notes folder, for the "open" control — null when nothing was written, and then nothing is claimed. */
  folder: string | null;
  /** Dev preview: the footer says nothing is written. */
  forced?: boolean;
  /** `via: 'action'` when an `app:` link closed it to open another window. */
  onClose: (via?: WhatsNewCloseVia) => void;
}

/**
 * Draws the inline marks of a bullet: code as code, bold as bold, the rest as text.
 * An `app:` action becomes a button that runs `onAction`.
 */
function renderInline(text: string, onAction: (action: AppAction) => void) {
  return inlineSegments(text).map((seg: InlineSegment, i: number) => {
    if (seg.kind === 'code') {
      return (
        <code key={i} style={{ fontFamily: 'var(--font-mono, monospace)', fontSize: '0.92em', padding: '0 4px', borderRadius: 4, background: 'var(--bg-surface)' }}>
          {seg.value}
        </code>
      );
    }
    if (seg.kind === 'strong') return <strong key={i} style={{ fontWeight: 600 }}>{seg.value}</strong>;
    if (seg.kind === 'link' && seg.href) {
      const href = seg.href;
      const BrandIcon = BRAND_ICONS[linkBrand(href) ?? 'none'];
      // Opened in the system browser, never inside the app's own window.
      return (
        <a
          key={i}
          href={href}
          data-brand={linkBrand(href) ?? undefined}
          onClick={(e) => {
            e.preventDefault();
            window.mnemo?.openExternal?.(href)?.catch((err: unknown) => console.warn('[whats-new] link failed to open:', err));
          }}
          style={{ color: 'var(--accent)', textDecoration: 'underline' }}
        >
          {BrandIcon && (
            <span style={{ display: 'inline-flex', verticalAlign: '-2px', marginRight: 4 }}>
              <BrandIcon size={14} />
            </span>
          )}
          {seg.value}
        </a>
      );
    }
    if (seg.kind === 'action' && seg.action) {
      const action = seg.action;
      // A button styled as a link: it acts inside the app, it goes nowhere.
      return (
        <button
          key={i}
          type="button"
          data-app-action={action}
          onClick={() => onAction(action)}
          style={{ color: 'var(--accent)', textDecoration: 'underline', background: 'none', border: 'none', padding: 0, font: 'inherit', cursor: 'pointer' }}
        >
          {seg.value}
        </button>
      );
    }
    return <span key={i}>{seg.value}</span>;
  });
}

export default function WhatsNewModal({
  page, pageLocale, askedLocale, folder, forced = false, onClose,
}: WhatsNewModalProps) {
  const { t, lang } = useI18n();
  const [folderError, setFolderError] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const close = (): void => onClose();

  /** What an `app:` link of the notes opens. The modal closes so the window it opens is seen. */
  const runAction = (action: AppAction): void => {
    switch (action) {
      case 'partner-contact':
        openMessagesCompose({ subject: t('whatsNew.action.partnerSubject'), draft: t('whatsNew.action.partnerDraft') });
        break;
      default: {
        // A new id in APP_ACTIONS must get its case here, or tsc stops.
        const unhandled: never = action;
        throw new Error(`whats-new: no handler for app:${String(unhandled)}`);
      }
    }
    onClose('action');
  };
  const inline = (text: string) => renderInline(text, runAction);

  // Escape closes; the listener leaves with the modal.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  useEffect(() => { panelRef.current?.focus(); }, []);

  const openFolder = async (): Promise<void> => {
    setFolderError(null);
    try {
      const r = await window.mnemo.whatsNew.openFolder();
      if (!r.success) setFolderError(r.error);
    } catch (err) {
      setFolderError(err instanceof Error ? err.message : String(err));
    }
  };

  const total = itemTotal(page);
  const releaseArt = splashArt(page.version);
  const banners = [page.banner, page.banner2].filter((line): line is string => Boolean(line));

  return createPortal(
    <div
      data-testid="whats-new-backdrop"
      // The canvas pan would otherwise take this press as the start of a drag.
      onPointerDown={e => e.stopPropagation()}
      style={{
        position: 'fixed', inset: 0, zIndex: DIALOG_Z,
        background: 'rgba(0, 0, 0, 0.5)', backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="whats-new-title"
        tabIndex={-1}
        data-testid="whats-new-modal"
        style={{
          width: 'min(720px, calc(100vw - 32px))',
          maxHeight: 'min(86vh, 900px)',
          boxSizing: 'border-box',
          display: 'flex', flexDirection: 'column',
          background: 'var(--bg-panel)',
          border: '1px solid var(--border-subtle)',
          borderRadius: 14,
          boxShadow: 'var(--shadow-widget)',
          fontFamily: 'var(--font-family)',
          color: 'var(--text-primary)',
          outline: 'none',
          overflow: 'hidden',
        }}
      >
        {/* ── Header ─────────────────────────────────────────────────────── */}
        <div style={{
          display: 'flex', alignItems: 'flex-start', gap: 12,
          padding: '18px 20px 14px', borderBottom: '1px solid var(--border-subtle)',
        }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{
              fontSize: 10, letterSpacing: '0.15em', textTransform: 'uppercase',
              color: 'var(--text-muted)', marginBottom: 4,
            }}>
              {t('whatsNew.title')} · {t('whatsNew.version', { v: page.version })}
            </div>
            <h2 id="whats-new-title" style={{ margin: 0, fontSize: 20, fontWeight: 600, lineHeight: 1.25 }}>
              {page.title}
            </h2>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
              {formatNotesDate(page.date, lang)} · {t('whatsNew.changeCount', { n: total })}
            </div>
          </div>
          <button
            type="button"
            onClick={close}
            title={t('whatsNew.close')}
            aria-label={t('whatsNew.close')}
            data-testid="whats-new-close"
            style={{
              background: 'transparent', border: 'none', padding: 4,
              color: 'var(--text-muted)', cursor: 'pointer', display: 'flex', flexShrink: 0,
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* ── Category chips ──────────────────────────────────────────────────
            One glance says what kind of release this is, and each chip jumps
            to its section. OUTSIDE the scrolling body: inside it, the first
            click scrolled the row itself out of view and the other chips were
            gone ("les ancres ne sont plus visibles", field 2026-09-02). */}
        <div
          data-testid="whats-new-chips"
          style={{
            display: 'flex', flexWrap: 'wrap', gap: 6, padding: '10px 20px',
            borderBottom: '1px solid var(--border-subtle)', background: 'var(--bg-panel)', flexShrink: 0,
          }}
        >
          {page.sections.map(s => {
            const tk = categoryTokens(s.category);
            const Icon = ICONS[s.category];
            return (
              <a
                key={s.category}
                href={`#whats-new-${s.category}`}
                onClick={e => {
                  e.preventDefault();
                  document.getElementById(`whats-new-${s.category}`)?.scrollIntoView({ block: 'start' });
                }}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 5,
                  fontSize: 11, fontWeight: 600, padding: '4px 9px', borderRadius: 999,
                  background: tk.bg, border: `1px solid ${tk.border}`, color: tk.text,
                  textDecoration: 'none',
                }}
              >
                <Icon size={11} />
                {t(`whatsNew.category.${s.category}`)}
                <span style={{ opacity: 0.85 }}>{s.items.length}</span>
              </a>
            );
          })}
        </div>

        {/* ── Body (scrolls on its own) ───────────────────────────────────── */}
        <div style={{ overflowY: 'auto', padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 18 }}>
          {pageLocale !== askedLocale && (
            <div
              data-testid="whats-new-fallback"
              style={{
                fontSize: 12, padding: '8px 10px', borderRadius: 8,
                background: 'var(--accent-warning-bg)', border: '1px solid var(--accent-warning-border)',
                color: 'var(--accent-warning-text)',
              }}
            >
              {t('whatsNew.inEnglish')}
            </div>
          )}

          {/* The release's own banner: its splash drawing, animated, and its
              name. Only for a version the splash table names; never invented. */}
          {releaseArt && (
            <div
              data-testid="whats-new-banner"
              style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 18, padding: '16px 18px', borderRadius: 12,
                background: 'color-mix(in srgb, var(--accent-violet) 10%, var(--bg-surface))',
                border: '1px solid color-mix(in srgb, var(--accent-violet) 35%, transparent)',
              }}
            >
              <ArtPair art={releaseArt} width={48} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 11, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
                  v{page.version}
                </div>
                <div style={{ fontSize: 18, fontWeight: 600, color: 'var(--text-primary)' }}>{page.title}</div>
              </div>
            </div>
          )}

          {page.intro && (
            <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55, color: 'var(--text-secondary)', whiteSpace: 'pre-line' }}>
              {page.intro}
            </p>
          )}

          {/* The banners: one line, or two, the release wants said before anything else.
              A strip that sends to a site leads with that site's mark; any other keeps the flask. */}
          {banners.map((line, n) => {
            const BrandIcon = BRAND_ICONS[firstLinkBrand(line) ?? 'none'];
            const suffix = n === 0 ? '' : `-${n + 1}`;
            return (
              <div
                key={n}
                data-testid={`whats-new-banner${suffix}`}
                role="note"
                style={{
                  display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 14px', borderRadius: 10,
                  background: 'var(--accent-warning-bg)',
                  border: '1px solid var(--accent-warning-border)',
                  fontSize: 13, lineHeight: 1.5, color: 'var(--text-primary)',
                }}
              >
                <span data-testid={`whats-new-banner-icon${suffix}`} style={{ display: 'inline-flex', color: 'var(--accent-warning-text)', flexShrink: 0, marginTop: 2 }} aria-hidden>
                  {BrandIcon ? <BrandIcon size={16} /> : <FlaskConical size={16} />}
                </span>
                <span>{inline(line)}</span>
              </div>
            );
          })}

          {/* The spotlight: one feature in a box, with a splash drawing. The
              SVG is our own static markup (bootSplashArt), never page text. */}
          {page.spotlight && (
            <div
              data-testid="whats-new-spotlight"
              style={{
                display: 'flex', alignItems: 'center', gap: 16, padding: '14px 16px', borderRadius: 12,
                background: 'color-mix(in srgb, var(--accent-violet) 10%, var(--bg-surface))',
                border: '1px solid color-mix(in srgb, var(--accent-violet) 35%, transparent)',
              }}
            >
              <ArtPair art={page.spotlight.art} width={40} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 14.5, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 4 }}>
                  {inline(page.spotlight.title)}
                </div>
                <div style={{ fontSize: 13, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
                  {inline(page.spotlight.text)}
                </div>
              </div>
            </div>
          )}

          {page.sections.map(s => {
            const tk = categoryTokens(s.category);
            const Icon = ICONS[s.category];
            return (
              <section key={s.category} id={`whats-new-${s.category}`} data-testid={`whats-new-section-${s.category}`}>
                <div style={{
                  display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8,
                  paddingBottom: 6, borderBottom: `1px solid ${tk.border}`,
                }}>
                  <span style={{
                    display: 'inline-flex', width: 22, height: 22, borderRadius: 6,
                    alignItems: 'center', justifyContent: 'center',
                    background: tk.bg, color: tk.text,
                  }}>
                    <Icon size={13} />
                  </span>
                  <span style={{ fontSize: 13, fontWeight: 600, color: tk.text }}>
                    {t(`whatsNew.category.${s.category}`)}
                  </span>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{s.items.length}</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {groupRuns(s.items).map((run, r) => {
                    const list = (
                      <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {run.items.map((item, i) => (
                        <li
                          key={i}
                          style={{
                            display: 'grid', gridTemplateColumns: '3px 1fr', gap: 10,
                            fontSize: 13, lineHeight: 1.5, color: 'var(--text-secondary)',
                          }}
                        >
                          <span aria-hidden style={{ background: tk.border, borderRadius: 2, marginTop: 4, marginBottom: 4 }} />
                          <span>
                            {item.lead && (
                              <strong style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
                                {inline(item.lead)}{item.text ? leadJoiner(item.text) : ''}
                              </strong>
                            )}
                            {inline(item.text)}
                          </span>
                        </li>
                        ))}
                      </ul>
                    );
                    if (!run.group) return <div key={r}>{list}</div>;
                    const ZoneIcon = ZONE_ICONS[run.group.icon] ?? Sparkles;
                    // A shield block is a warning the reader must not scroll past: it wears the warning colours.
                    const warn = run.group.icon === 'shield';
                    return (
                      <div
                        key={r}
                        data-testid="whats-new-zone"
                        style={{
                          border: `1px solid ${warn ? 'var(--accent-warning-border)' : tk.border}`, borderRadius: 10, padding: '10px 12px',
                          background: warn ? 'var(--accent-warning-bg)' : 'color-mix(in srgb, var(--bg-surface) 70%, transparent)',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                          <ZoneIcon size={15} style={{ color: warn ? 'var(--accent-warning-text)' : tk.text, flexShrink: 0 }} aria-hidden />
                          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{run.group.title}</span>
                        </div>
                        {list}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}

          {/* "Did you know?": one app or feature worth a look, after the changes.
              Its picture is the mark of its first link (YouTube), else a bulb. */}
          {page.tip && (() => {
            const TipIcon = BRAND_ICONS[firstLinkBrand(page.tip) ?? 'none'];
            return (
              <div
                data-testid="whats-new-tip"
                style={{
                  display: 'flex', alignItems: 'flex-start', gap: 12, padding: '12px 14px', borderRadius: 12,
                  background: 'var(--accent-info-bg)',
                  border: '1px solid var(--accent-info-border)',
                }}
              >
                <span data-testid="whats-new-tip-icon" style={{ display: 'inline-flex', color: 'var(--accent-info-text)', flexShrink: 0, marginTop: 2 }} aria-hidden>
                  {TipIcon ? <TipIcon size={18} /> : <Lightbulb size={18} />}
                </span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 4 }}>
                    {t('whatsNew.didYouKnow')}
                  </div>
                  <div style={{ fontSize: 13, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
                    {inline(page.tip)}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* The folder: said here because the notes are also a document on this machine — only once they are. */}
          {folder !== null && <div style={{
            display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 12px', borderRadius: 10,
            background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
          }}>
            <FolderOpen size={14} style={{ color: 'var(--text-muted)', flexShrink: 0, marginTop: 2 }} />
            <div style={{ flex: 1, minWidth: 0, fontSize: 11.5, lineHeight: 1.5, color: 'var(--text-muted)' }}>
              {t('whatsNew.folderHint')}
              <div style={{ fontFamily: 'monospace', fontSize: 10.5, marginTop: 4, wordBreak: 'break-all', color: 'var(--text-secondary)' }}>
                {folder}
              </div>
              {folderError && (
                <div data-testid="whats-new-folder-error" style={{ marginTop: 4, color: 'var(--accent-error-text)' }}>
                  {t('whatsNew.folderError', { error: folderError })}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => { void openFolder(); }}
              data-testid="whats-new-open-folder"
              style={{
                flexShrink: 0, fontSize: 11.5, padding: '6px 10px', borderRadius: 8, cursor: 'pointer',
                background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
                fontFamily: 'inherit',
              }}
            >
              {t('whatsNew.openFolder')}
            </button>
          </div>}
        </div>

        {/* ── Footer ─────────────────────────────────────────────────────── */}
        <div style={{
          display: 'flex', alignItems: 'center', gap: 12, padding: '12px 20px 16px',
          borderTop: '1px solid var(--border-subtle)',
        }}>
          {forced ? (
            <span data-testid="whats-new-dev-note" style={{ flex: 1, fontSize: 11.5, color: 'var(--accent-warning-text)' }}>
              {t('whatsNew.devPreview')}
            </span>
          ) : TOUR_OFFERED_IN.has(page.version) ? (
            // A release that changed the onboarding offers to walk it again, settings kept.
            <span style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 11.5, lineHeight: 1.45, color: 'var(--text-muted)', flex: '1 1 220px' }}>
                {t('onboardingTour.reassure')}
              </span>
              <button
                type="button"
                data-testid="whats-new-tour"
                onClick={() => { close(); requestOnboardingTour(); }}
                style={{
                  padding: '8px 14px', borderRadius: 9, cursor: 'pointer', fontSize: 12,
                  background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
                  fontFamily: 'inherit',
                }}
              >
                {t('onboardingTour.button')}
              </button>
            </span>
          ) : (
            <span style={{ flex: 1 }} />
          )}
          <button
            type="button"
            onClick={close}
            data-testid="whats-new-got-it"
            // The house primary button (TodoQuickAdd): accent tint + accent
            // hairline, never a filled block with a guessed text colour.
            style={{
              padding: '9px 16px', borderRadius: 9, cursor: 'pointer',
              background: 'color-mix(in srgb, var(--accent) 18%, transparent)',
              border: '1px solid var(--accent)', color: 'var(--accent)',
              fontSize: 12, fontWeight: 700, letterSpacing: '0.08em',
              fontFamily: 'var(--font-mono)', textTransform: 'uppercase',
            }}
          >
            {t('whatsNew.gotIt')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
