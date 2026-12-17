// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * One MnemoHub store card — App-Store-style: icon, name, rating, tags, description,
 * one primary pill action, and the secondary actions as a row of icon buttons.
 *
 * Two densities: the full card, and a `compact` row (icon + name + state) for a
 * narrow store window, where a 320px-wide card leaves room for barely one app.
 * The full card has the width for its secondary actions, so they sit in plain
 * sight; only the compact row folds them into a ⋯ menu.
 *
 * A hybrid app's primary action is the CANVAS: it is how people actually run
 * them, and the own-window launch is one icon away.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { AppWindow, LayoutDashboard, Pin, PinOff, Star, Trash2 } from 'lucide-react';
import { localizedDescription, isNewerVersion, isSecurityCritical, isMemoryPack, shownCategory, type AppItem } from './appCatalog';
import { usePinToDock } from './usePinToDock';
import { HUB_CTA } from './hubStyles';
import { OPAQUE_PANEL_BG } from '../widgetShellStyles';
import { useI18n } from '../../../i18n/useI18n';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import { useIconTint } from './iconTint';
import { copyToClipboard } from '../../../utils/clipboard';

/** How long "Copied" stays on the button before it goes back to offering. */
const COPIED_MS = 2200;

interface AppCardProps {
  app: AppItem;
  /** Whether the user holds a valid Engramm license; `null` = not read yet
   *  (then nothing is locked here: main enforces the license on the press). */
  licensed: boolean | null;
  /** Whether this app is in the user's favorites (local-only for now). */
  isFavorite: boolean;
  onInstall: (app: AppItem) => void;
  onUpdate: (app: AppItem) => void;
  onUninstall: (app: AppItem) => void;
  onLaunchWindow: (app: AppItem) => void;
  onRunWidget: (app: AppItem) => void;
  /** Called when a locked (premium + unlicensed) card's action is clicked. */
  onLocked: (app: AppItem) => void;
  /** Toggle this app's favorite state. */
  onToggleFavorite: (app: AppItem) => void;
  /** Dense single-line row instead of the full card — for a narrow store window. */
  compact?: boolean;
  /**
   * This cartridge is already open (own window, or a widget on the canvas).
   * The card tints green and offers "open" rather than "launch": relaunching
   * is at best a no-op, and it is what makes people click twice.
   */
  running?: boolean;
  /**
   * Opens the rating dialog. Passed only for apps of the signed catalog: the
   * gate rates catalog ids and refuses anything else.
   */
  onRate?: (app: AppItem) => void;
  /** Opens the app's own page (icon or name pressed on the full card);
   *  `'reviews'` when the rating was pressed, to land on the reviews. */
  onOpenDetail?: (app: AppItem, section?: 'reviews') => void;
}

/** A coloured tier chip — kept only for what must be read before pressing. */
const chip: CSSProperties = {
  fontSize: '0.62rem', textTransform: 'uppercase', letterSpacing: '0.04em',
  padding: '2px 6px', borderRadius: '4px', flexShrink: 0,
  display: 'inline-flex', alignItems: 'center', gap: '3px',
};

/** Shared pill shape for the primary action button. */
const pill: CSSProperties = {
  flex: 1,
  minWidth: 0,
  whiteSpace: 'nowrap',
  borderRadius: '999px',
  padding: '8px 0',
  fontSize: '0.8rem',
  fontWeight: 500,
  cursor: 'pointer',
  outline: 'none',
  textAlign: 'center',
};

export function AppCard({ app, licensed, isFavorite, onInstall, onUpdate, onUninstall, onLaunchWindow, onRunWidget, onLocked, onToggleFavorite, compact = false, running = false, onRate, onOpenDetail }: AppCardProps) {
  const { t, lang } = useI18n();
  /** The icon's measured colour, for the card's top band (null = no band). */
  const iconTint = useIconTint(app.iconUrl, app.icon);
  const locked = !!app.requiresLicense && licensed === false;
  const { pinned, pin, unpin, toggle: togglePin } = usePinToDock(app);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  // Close the overflow menu on a press outside. Escape comes with the hook,
  // which this menu never had.
  useDismissOnOutside(menuOpen, () => setMenuOpen(false), [menuRef]);

  // ── Copying an announced cartridge's repository link ───────────────────────
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle');
  const alive = useRef(true);
  useEffect(() => {
    // Re-armed at the top, not only initialised: a cleanup also runs when React
    // hides and reveals this subtree, and twice under StrictMode.
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  useEffect(() => {
    if (copied === 'idle') return;
    const id = setTimeout(() => setCopied('idle'), COPIED_MS);
    return () => clearTimeout(id);
  }, [copied]);

  const copyLink = async () => {
    const ok = await copyToClipboard(app.gitUrl);
    if (!alive.current) return;
    // Never claim a copy that did not land: the point of this button is that
    // the person leaves with the link.
    setCopied(ok ? 'done' : 'failed');
  };

  const runThenClose = (fn: () => void) => () => { setMenuOpen(false); fn(); };

  /** Hybrids and widgets open on the canvas first; only standalone apps open a window. */
  const prefersCanvas = app.type !== 'standalone';
  const launchPrimary = () => (prefersCanvas ? onRunWidget(app) : onLaunchWindow(app));
  const launchPrimaryLabel = prefersCanvas ? t('hub.runOnCanvas') : t('hub.launchApp');

  /** A square icon button for the full card's action row. */
  const iconAction = (key: string, label: string, onClick: () => void, icon: ReactNode, opts: { danger?: boolean; active?: boolean } = {}) => (
    <button
      key={key}
      className="hub-action-btn"
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-pressed={opts.active}
      style={{
        width: '34px', height: '34px', flexShrink: 0, borderRadius: '10px',
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        background: opts.active ? 'var(--active-bg)' : 'transparent',
        border: `1px solid ${opts.active ? 'var(--active-border)' : 'var(--border-subtle)'}`,
        color: opts.danger ? 'var(--hub-red)' : opts.active ? 'var(--text-primary)' : 'var(--text-secondary)',
        cursor: 'pointer', outline: 'none', padding: 0,
      }}
    >
      {icon}
    </button>
  );

  /**
   * The installed app's secondary actions, all visible. The launch target that
   * is NOT the primary pill comes first, then pin, rate, and uninstall last
   * (it opens a confirmation, so one press never removes anything).
   * A hybrid pins in canvas mode; the dock's own menu switches the mode.
   */
  const actionIcons = () => {
    const out: ReactNode[] = [];
    const canvas = <LayoutDashboard size={16} strokeWidth={1.8} />;
    const win = <AppWindow size={16} strokeWidth={1.8} />;
    if (app.updateAvailable) {
      // The pill is "Update": both launch targets stay one press away.
      if (app.type !== 'standalone') out.push(iconAction('canvas', t('hub.runOnCanvas'), () => onRunWidget(app), canvas));
      if (app.type !== 'widget') out.push(iconAction('window', t('hub.launchApp'), () => onLaunchWindow(app), win));
    } else if (app.type === 'both') {
      out.push(iconAction('window', t('hub.launchApp'), () => onLaunchWindow(app), win));
    }
    out.push(pinned
      ? iconAction('pin', t('hub.unpin'), unpin, <PinOff size={16} strokeWidth={1.8} />, { active: true })
      : iconAction('pin', app.type === 'both' ? t('hub.pinCanvas') : t('hub.pin'),
        () => (app.type === 'both' ? pin('widget') : togglePin()), <Pin size={16} strokeWidth={1.8} />));
    if (onRate) out.push(iconAction('rate', t('hub.rate.menu'), () => onRate(app), <Star size={16} strokeWidth={1.8} />));
    out.push(iconAction('uninstall', t('hub.uninstall'), () => onUninstall(app), <Trash2 size={16} strokeWidth={1.8} />, { danger: true }));
    return out;
  };

  const menuItemStyle = (danger = false): CSSProperties => ({
    width: '100%',
    textAlign: 'left',
    background: 'transparent',
    border: 'none',
    color: danger ? 'var(--hub-red)' : 'var(--text-secondary)',
    borderRadius: '6px',
    padding: '7px 10px',
    fontSize: '0.78rem',
    cursor: 'pointer',
    outline: 'none',
  });

  /**
   * The card's colour, when it has one, as the three tokens of its family.
   *
   * 🚨 Tokens and not a hex: each family is defined once per THEME, so the tile
   * keeps its contrast when the app switches between light and dark. A hex
   * chosen by looking at the dark panel is the one that vanishes on the light
   * one — cyan measures 12.82:1 against the dark panel and 1.41:1 against the
   * light one. `offCatalog.ts` carries the numbers.
   */
  const tone = (part: 'bg' | 'border' | 'text'): string | null =>
    app.accentFamily ? `var(--accent-${app.accentFamily}-${part})` : null;

  /** The app's icon tile — same treatment at both densities, different size. */
  const iconTile = (box: number, img: number) => (
    // The running state is a dot on the icon, not a wash over the whole card:
    // the card's colour belongs to the app, and the pill already says it.
    <div className="hub-card-icon" style={{ position: 'relative', flexShrink: 0 }}>
    <div style={{
      width: `${box}px`, height: `${box}px`, borderRadius: box >= 40 ? '12px' : '8px',
      background: tone('bg') ?? 'var(--bg-surface)',
      border: `1px solid ${tone('border') ?? 'var(--border-subtle)'}`,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontSize: box >= 34 ? '1.25rem' : '0.95rem', color: 'var(--text-primary)',
      flexShrink: 0, overflow: 'hidden',
    }}>
      {/* Embedded cartridge icon (data-URI) as <img> — script-inert for untrusted
          SVG — with the emoji as the fallback when the app ships no icon. */}
      {app.iconUrl
        ? <img src={app.iconUrl} width={img} height={img} alt="" aria-hidden="true" style={{ objectFit: 'contain', display: 'block' }} />
        : app.icon}
    </div>
    {running && (
      <span
        role="status"
        title={t('hub.alreadyRunning')}
        aria-label={t('hub.alreadyRunning')}
        style={{
          position: 'absolute', right: '-3px', bottom: '-3px',
          width: box >= 40 ? '12px' : '9px', height: box >= 40 ? '12px' : '9px', borderRadius: '50%',
          background: 'var(--hub-green)', boxShadow: '0 0 0 2px var(--bg-panel)',
        }}
      />
    )}
    </div>
  );

  const favButton = (size: string) => (
    <button
      className="hub-action-btn hub-fav-btn"
      onClick={() => onToggleFavorite(app)}
      title={t(isFavorite ? 'hub.fav.remove' : 'hub.fav.add')}
      aria-pressed={isFavorite}
      style={{ background: 'transparent', border: 'none', cursor: 'pointer', outline: 'none', padding: 0, lineHeight: 1, fontSize: size, color: isFavorite ? 'var(--hub-red)' : 'var(--text-muted)', flexShrink: 0 }}
    >
      {isFavorite ? '♥' : '♡'}
    </button>
  );

  /**
   * The ⋯ overflow menu for an installed app — pin, alternate launch target,
   * uninstall. Shared by both densities so the compact row is not a dead end.
   */
  const overflowMenu = (small: boolean) => app.status !== 'installed' ? null : (
    <div style={{ position: 'relative', flexShrink: 0 }} ref={menuRef}>
      <button
        className="hub-action-btn"
        onClick={() => setMenuOpen(o => !o)}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        title={t('hub.more')}
        style={{
          background: 'transparent', border: '1px solid var(--border-subtle)',
          color: 'var(--text-secondary)', borderRadius: '999px',
          width: small ? '26px' : '36px', height: small ? '24px' : '34px',
          cursor: 'pointer', outline: 'none', fontSize: small ? '0.85rem' : '1rem', lineHeight: 1,
        }}
      >
        ⋯
      </button>
      {menuOpen && (
        <div role="menu" style={{
          position: 'absolute', right: 0, bottom: 'calc(100% + 6px)', minWidth: '170px',
          // Raised ground: --bg-panel is a 4 % wash inside a Glass window.
          background: OPAQUE_PANEL_BG, border: '1px solid var(--border-subtle)', borderRadius: '8px',
          boxShadow: '0 8px 24px rgba(0, 0, 0, 0.4)', padding: '4px', zIndex: 20,
          display: 'flex', flexDirection: 'column', gap: '2px',
        }}>
          {/* When the primary pill is "Update", keep launch available here. */}
          {app.updateAvailable && (
            <button className="hub-action-btn" style={menuItemStyle()} onClick={runThenClose(launchPrimary)}>
              {launchPrimaryLabel}
            </button>
          )}
          {/* The row runs a hybrid on the canvas; its own window lives here. */}
          {app.type === 'both' && (
            <button className="hub-action-btn" style={menuItemStyle()} onClick={runThenClose(() => onLaunchWindow(app))}>
              {t('hub.launchApp')}
            </button>
          )}
          {onRate && (
            <button className="hub-action-btn" style={menuItemStyle()} onClick={runThenClose(() => onRate(app))}>
              ★ {t('hub.rate.menu')}
            </button>
          )}
          {/* Dual-target apps ask HOW the dock icon should launch them;
              single-target apps pin with their only mode. */}
          {pinned ? (
            <button className="hub-action-btn" style={menuItemStyle()} onClick={runThenClose(unpin)}>
              📌 {t('hub.unpin')}
            </button>
          ) : app.type === 'both' ? (
            <>
              <button className="hub-action-btn" style={menuItemStyle()} onClick={runThenClose(() => pin('widget'))}>
                📌 {t('hub.pinCanvas')}
              </button>
              <button className="hub-action-btn" style={menuItemStyle()} onClick={runThenClose(() => pin('standalone'))}>
                📌 {t('hub.pinWindow')}
              </button>
            </>
          ) : (
            <button className="hub-action-btn" style={menuItemStyle()} onClick={runThenClose(togglePin)}>
              📌 {t('hub.pin')}
            </button>
          )}
          <button className="hub-action-btn" style={menuItemStyle(true)} onClick={runThenClose(() => onUninstall(app))}>
            {t('hub.uninstall')}
          </button>
        </div>
      )}
    </div>
  );

  // ── Compact row ────────────────────────────────────────────────────────────
  // Icon + name + one state glyph. The row IS the primary action (install /
  // launch / update — exactly what the full card's pill does), so a narrow store
  // stays one tap from running an app.
  if (compact) {
    const primary: { run: () => void; label: string; glyph: string; color: string } | null =
      locked ? { run: () => onLocked(app), label: t('hub.licenseRequiredHint'), glyph: '🔒', color: 'var(--hub-accent)' }
      // 🔗 rather than ⤓ for an announced cartridge: the row opens the external
      // door, and a download glyph would promise a press that does not happen.
      : app.status === 'available' ? { run: () => onInstall(app), label: app.offCatalog ? t('hub.offCatalog.get') : t('hub.getApp'), glyph: app.offCatalog ? '🔗' : '⤓', color: 'var(--text-muted)' }
      : app.status === 'installed' && app.updateAvailable ? { run: () => onUpdate(app), label: `${t('hub.update.updateTo')} v${app.version}`, glyph: '↑', color: 'var(--hub-accent-2)' }
      : app.status === 'installed' ? {
          run: launchPrimary,
          label: running ? t('hub.alreadyRunning') : launchPrimaryLabel,
          // A filled dot for "already there", the play caret for "start it".
          glyph: running ? '●' : '▸', color: 'var(--hub-green)',
        }
      : null; // installing — no action, the spinner speaks

    return (
      <div className="hub-app-card" style={{
        borderRadius: '10px', padding: '7px 9px',
        display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0,
      }}>
        <button
          className="hub-action-btn"
          onClick={() => primary?.run()}
          disabled={!primary}
          title={primary ? `${app.displayName} — ${primary.label}` : t('hub.cloning')}
          style={{
            flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: '9px',
            background: 'transparent', border: 'none', padding: 0, outline: 'none',
            textAlign: 'left', cursor: primary ? 'pointer' : 'default',
          }}
        >
          {iconTile(26, 18)}
          <span style={{ flex: 1, minWidth: 0, fontSize: '0.82rem', fontWeight: 500, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {app.displayName}
          </span>
          {primary ? (
            <span aria-hidden="true" style={{ fontSize: '0.8rem', color: primary.color, flexShrink: 0 }}>{primary.glyph}</span>
          ) : (
            <span style={{ width: '10px', height: '10px', borderRadius: '50%', border: '2px solid var(--text-secondary)', borderTopColor: 'transparent', animation: 'spin 1s linear infinite', flexShrink: 0 }} />
          )}
        </button>
        {favButton('0.85rem')}
        {overflowMenu(true)}
      </div>
    );
  }

  /** The name: two lines before it cuts, so long names stay readable. */
  const nameStyle: CSSProperties = {
    flex: 1, minWidth: 0, fontSize: '0.9rem', fontWeight: 500, lineHeight: 1.25,
    color: 'var(--text-primary)', overflowWrap: 'anywhere',
    display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
  };
  const ratingStyle: CSSProperties = {
    fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '3px',
    display: 'flex', alignItems: 'center', gap: '4px',
  };
  const ratingLine = typeof app.rating === 'number' ? (
    <>
      <span style={{ color: 'var(--hub-amber)' }}>★</span>
      <span style={{ color: 'var(--text-secondary)' }}>{app.rating.toFixed(1)}</span>
      {app.ratingCount === 1
        ? <span>· {t('hub.rate.oneRating')}</span>
        : app.ratingCount ? <span>· {app.ratingCount} {t('hub.ratings')}</span> : null}
    </>
  ) : null;

  return (
    <div
      className="hub-app-card"
      style={{
        borderRadius: '12px',
        padding: '16px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        // An announced cartridge is an ANNOUNCEMENT, and it reads as one: its
        // colour washes the whole tile rather than sitting in two pills. The
        // ring is inset so it does not move anything in the grid.
        ...(app.accentFamily
          ? {
            background: `linear-gradient(135deg, var(--accent-${app.accentFamily}-bg), transparent 70%)`,
            boxShadow: `inset 0 0 0 1px var(--accent-${app.accentFamily}-border)`,
          }
          : null),
        // The band sits under the content (isolation keeps z -1 inside the card).
        position: 'relative',
        isolation: 'isolate',
      }}
    >
      {!app.accentFamily && iconTint && (
        <div aria-hidden="true" data-testid="hub-card-band" style={{
          position: 'absolute', top: 0, left: 0, right: 0, height: '96px', zIndex: -1,
          borderRadius: '12px 12px 0 0', pointerEvents: 'none',
          background: `linear-gradient(180deg, color-mix(in srgb, ${iconTint} 18%, transparent), transparent)`,
        }} />
      )}
      <div>
        {/* Header */}
        <div style={{ display: 'flex', gap: '12px', marginBottom: '12px' }}>
          {onOpenDetail ? (
            <button className="hub-action-btn" onClick={() => onOpenDetail(app)} title={t('hub.detail.open', { name: app.displayName })} aria-label={t('hub.detail.open', { name: app.displayName })}
              style={{ background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', outline: 'none', alignSelf: 'flex-start' }}>
              {iconTile(44, 30)}
            </button>
          ) : iconTile(44, 30)}

          <div style={{ flex: 1, minWidth: 0 }}>
            {/* The name owns its line, with only the heart beside it. It used
                to share the row with the version and the DEV / catalogue
                badges, which never shrink, so a DEV card printed « MnemoRe… »
                or a single letter. It now wraps to two lines before cutting,
                and the full name is always in the title. */}
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px' }}>
              {onOpenDetail ? (
                <button className="hub-action-btn hub-card-name" onClick={() => onOpenDetail(app)} title={app.displayName} aria-label={t('hub.detail.open', { name: app.displayName })}
                  style={{ ...nameStyle, background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', outline: 'none', textAlign: 'left' }}>
                  {app.displayName}
                </button>
              ) : (
                <span title={app.displayName} style={nameStyle}>{app.displayName}</span>
              )}
              {favButton('0.95rem')}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px 8px', fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
              <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t('hub.by')} {app.developer}</span>
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
              {/* The DURABLE half of the security signal. The shell's advisory
                  card speaks once and can be answered forever; this marker is
                  on the store card for as long as the installed version is
                  below the catalog's `criticalSince`, so "I closed that
                  notice" never means "I can no longer find out". */}
              {isSecurityCritical(app) && (
                <span
                  title={t('hub.security.cardHint', { since: app.criticalSince ?? '' })}
                  style={{ fontSize: '0.6rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', padding: '1px 5px', borderRadius: '4px', background: 'var(--accent-danger-bg)', border: '1px solid var(--accent-danger-border)', color: 'var(--accent-warning-text, #f8b4b4)' }}
                >
                  {t('hub.security.cardBadge')}
                </span>
              )}
              {app.updateAvailable ? (
                <span
                  title={t('hub.update.available')}
                  style={{ fontSize: '0.65rem', fontWeight: 600, ...HUB_CTA, borderRadius: '4px', padding: '1px 6px', display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                >
                  ↑ v{app.installedVersion} → v{app.version}
                </span>
              ) : app.isDev ? (
                <span title={t('hub.update.devHint')} style={{ fontSize: '0.72rem', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  {/* 🎭 An installed version that could not be read prints
                      nothing, never the catalog's version as if installed. */}
                  {(app.installedVersion ?? app.version) ? `v${app.installedVersion ?? app.version}` : null}
                  <span style={{ fontSize: '0.6rem', textTransform: 'uppercase', letterSpacing: '0.04em', padding: '1px 5px', borderRadius: '4px', background: 'var(--bg-surface-hover)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}>{t('hub.badge.dev')}</span>
                  {!!app.installedVersion && isNewerVersion(app.version, app.installedVersion) && (
                    // Informational only (accent wash + ring, no action): a dev
                    // install is never store-updated, but the dev should still
                    // SEE that the catalog now serves a newer version to users.
                    <span title={t('hub.update.devCatalogNewerHint')} style={{ fontSize: '0.6rem', padding: '1px 5px', borderRadius: '4px', background: 'color-mix(in srgb, var(--hub-accent-2) 14%, transparent)', border: '1px solid color-mix(in srgb, var(--hub-accent-2) 35%, transparent)', color: 'var(--hub-accent-2)' }}>
                      {t('hub.update.catalogNewer')} v{app.version}
                    </span>
                  )}
                </span>
              ) : app.version ? (
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>v{app.version}</span>
              ) : (
                // 🎭 No version, so nothing is printed. An announced cartridge
                // has none until its manifest is read at the door, and "v" —
                // or worse, a number copied into the source months ago — is
                // an answer nobody measured.
                null
              )}
              </div>
            </div>
            {typeof app.rating === 'number' && (
              onOpenDetail ? (
                // The rating opens the app's page ON its reviews: it is the
                // question a person asks when they press « 1 avis ».
                <button
                  className="hub-action-btn hub-card-rating"
                  onClick={() => onOpenDetail(app, 'reviews')}
                  title={t('hub.detail.reviewsTitle')}
                  style={{ ...ratingStyle, background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', outline: 'none' }}
                >
                  {ratingLine}
                </button>
              ) : (
                <div style={ratingStyle}>{ratingLine}</div>
              )
            )}
          </div>
        </div>

        {/* Meta line — one quiet line instead of three pills fighting for the
            eye: category · target · tier. Only the tiers a person must read
            BEFORE pressing keep a coloured chip: off-catalog (nothing vouches
            for it, and calling it "free" would be true of the price and false
            about everything else) and premium (the lock). */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px', minWidth: 0 }}>
          {app.offCatalog ? (
            <span title={t('hub.offCatalog.badgeHint')} style={{ ...chip, background: tone('bg') ?? 'var(--accent-warning-bg)', border: `1px solid ${tone('border') ?? 'var(--accent-warning-border)'}`, color: tone('text') ?? 'var(--accent-warning-text)' }}>
              🔗 {t('hub.offCatalog.badge')}
            </span>
          ) : null}
          {/* A pack listed among the apps (under Health, Legal…) says what it
              is before the press: it fills memory, it is not an app to run. */}
          {isMemoryPack(app) ? (
            <span data-testid="hub-pack-badge" style={{ ...chip, background: 'var(--accent-soft)', border: '1px solid color-mix(in srgb, var(--accent) 45%, transparent)', color: 'var(--text-primary)' }}>
              {t('hub.badge.memoryPack')}
            </span>
          ) : null}
          {app.unpublished ? (
            <span data-testid="hub-unpublished-badge" title={t('hub.badge.unpublishedCartridge')} style={{ ...chip, background: 'color-mix(in srgb, var(--warning, var(--accent)) 14%, transparent)', border: '1px solid color-mix(in srgb, var(--warning, var(--accent)) 45%, transparent)', color: 'var(--warning, var(--text-primary))' }}>
              {t('hub.badge.unpublished')}
            </span>
          ) : null}
          {app.requiresLicense ? (
            <span style={{ ...chip, background: 'color-mix(in srgb, var(--hub-accent) 6%, transparent)', border: '1px solid color-mix(in srgb, var(--hub-accent) 25%, transparent)', color: 'var(--hub-accent)' }}>
              {licensed === true ? '✦ ' : licensed === false ? '🔒 ' : ''}{t('hub.premium')}
            </span>
          ) : null}
          <span style={{ fontSize: '0.65rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
            {[
              t(`hub.cat.${shownCategory(app).toLowerCase()}`),
              t(app.type === 'standalone' ? 'hub.target.standalone' : app.type === 'both' ? 'hub.target.hybrid' : 'hub.target.widget'),
              app.offCatalog || app.requiresLicense ? null : app.local ? t('hub.badge.dev') : t('hub.badge.free'),
              app.forDevs ? t('hub.offCatalog.forDevs') : null,
            ].filter(Boolean).join(' · ')}
          </span>
        </div>

        {/* Description — two lines at rest; hovering the text itself unfolds
            it UPWARD over the card's head (hubStyles), so the grid never
            reflows and the action row below stays reachable. */}
        <div className="hub-card-desc-wrap">
          <p className="hub-card-desc">{localizedDescription(app, lang)}</p>
        </div>

        {/* The repository, in full and selectable.
            It is on the card and not behind a tooltip because it is the only
            thing here a person can CHECK before pressing: nothing vouches for
            an announced cartridge, so the least the tile owes them is the
            address they are about to install from. It is also how these
            cartridges travel — a link in a chat, a README, a reply — hence the
            copy beside it, which never claims a copy that did not land. */}
        {app.offCatalog && !!app.gitUrl && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', margin: '0 0 12px 0' }}>
            <code
              title={app.gitUrl}
              style={{
                flex: 1, minWidth: 0, userSelect: 'text', fontSize: '0.7rem',
                fontFamily: 'var(--font-mono, monospace)', color: 'var(--text-secondary)',
                background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
                borderRadius: '7px', padding: '5px 8px', overflow: 'hidden',
                // Truncated at the END on purpose: what a person checks before
                // installing is the host and the owner, and those are the first
                // thing in a URL.
                textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              }}
            >{app.gitUrl}</code>
            <button
              className="hub-action-btn"
              onClick={() => { void copyLink(); }}
              title={t('hub.offCatalog.copy')}
              aria-label={t('hub.offCatalog.copy')}
              style={{
                flexShrink: 0, borderRadius: '7px', padding: '5px 9px', fontSize: '0.72rem',
                cursor: 'pointer', outline: 'none', background: 'var(--bg-surface)',
                border: '1px solid var(--border-subtle)',
                color: copied === 'failed' ? 'var(--accent-warning-text)' : 'var(--text-secondary)',
              }}
            >
              {copied === 'done' ? `✓ ${t('hub.offCatalog.copied')}`
                : copied === 'failed' ? t('hub.offCatalog.copyFailed')
                  : '⧉'}
            </button>
          </div>
        )}
      </div>

      {/* Actions — one primary pill + a ⋯ overflow menu for secondary actions. */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', borderTop: '1px solid var(--border-subtle)', paddingTop: '12px' }}>
        {app.status === 'available' && (
          locked ? (
            <button
              className="hub-action-btn"
              onClick={() => onLocked(app)}
              title={t('hub.licenseRequiredHint')}
              style={{ ...pill, background: 'color-mix(in srgb, var(--hub-accent) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--hub-accent) 30%, transparent)', color: 'var(--hub-accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px' }}
            >
              🔒 {t('hub.licenseRequired')}
            </button>
          ) : (
            <>
              <button
                className="hub-action-btn"
                onClick={() => onInstall(app)}
                // The ellipsis is the promise: an announced cartridge opens the
                // external door, where its manifest is read and confirmed. It
                // must not read like a one-press download.
                title={app.offCatalog ? app.gitUrl : undefined}
                style={{
                  ...pill,
                  background: tone('bg') ?? 'var(--active-bg)',
                  border: `1px solid ${tone('border') ?? 'var(--active-border)'}`,
                  color: tone('text') ?? 'var(--text-primary)',
                }}
              >
                {app.offCatalog ? t('hub.offCatalog.get') : t('hub.getApp')}
              </button>
            </>
          )
        )}

        {app.status === 'installing' && (
          <div style={{ ...pill, background: 'var(--bg-surface-hover)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', cursor: 'default' }}>
            <div style={{ width: '10px', height: '10px', borderRadius: '50%', border: '2px solid var(--text-primary)', borderTopColor: 'transparent', animation: 'spin 1s linear infinite' }} />
            <span>{t('hub.cloning')}</span>
          </div>
        )}

        {app.status === 'installed' && (
          <>
            {app.updateAvailable ? (
              <button
                className="hub-action-btn"
                onClick={() => onUpdate(app)}
                title={`${t('hub.update.updateTo')} v${app.version}`}
                style={{ ...pill, ...HUB_CTA, border: 'none', fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px' }}
              >
                ↑ {t('hub.update.action')}
              </button>
            ) : (
              <button
                className="hub-action-btn"
                onClick={launchPrimary}
                // Still clickable when running — it raises the existing window
                // (main focuses instead of cloning) rather than doing nothing.
                title={running ? t('hub.alreadyRunning') : undefined}
                style={running
                  ? { ...pill, background: 'color-mix(in srgb, var(--hub-green) 16%, transparent)', border: '1px solid color-mix(in srgb, var(--hub-green) 45%, transparent)', color: 'var(--hub-green)', fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }
                  : { ...pill, background: 'var(--active-bg)', border: '1px solid var(--active-border)', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
              >
                {prefersCanvas
                  ? <LayoutDashboard size={14} strokeWidth={1.8} aria-hidden="true" />
                  : <AppWindow size={14} strokeWidth={1.8} aria-hidden="true" />}
                {running ? t('hub.alreadyRunning') : launchPrimaryLabel}
              </button>
            )}

            {actionIcons()}
          </>
        )}
      </div>
    </div>
  );
}
