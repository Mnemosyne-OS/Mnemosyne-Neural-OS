// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WidgetShellHeader — the title bar every floating widget wears: icon, title,
 * the widget's own header actions, and the three window buttons.
 *
 * It is also the DRAG SURFACE (its pointer-down is the shell's `onHeaderDown`),
 * which is why the actions and the buttons stop propagation: a click on "+ Vault"
 * must not start a drag. Lifted out of WidgetShell as-is — same markup, same
 * inline styles; the shell hands it four callbacks instead of closing over them.
 */
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Bug, X } from 'lucide-react';
import { HEADER_H } from './widgetShellInteraction';
import { chromeLensScale } from './chromeLens';
import { OPAQUE_PANEL_BG } from './widgetShellStyles';

/** Spring-like overshoot: the lens lands a little past its size and settles. */
const LENS_EASE = 'cubic-bezier(0.34, 1.56, 0.64, 1)';
/**
 * Grace before the lens closes. The pointer travels from the thin title bar to
 * the magnified buttons and may graze an edge on the way; without it the group
 * shrinks under the pointer at the moment it was aimed at.
 */
const LENS_CLOSE_DELAY_MS = 220;

export interface WidgetShellHeaderProps {
  icon: string;
  title: string;
  headerActions?: ReactNode;
  isMini: boolean;
  isMax: boolean;
  canMaximize: boolean;
  /** Starts a drag — undefined when maximized (a fullscreen widget doesn't move). */
  onHeaderDown?: (e: React.PointerEvent) => void;
  onToggleMini: () => void;
  onToggleMax: () => void;
  onClose: () => void;
  /**
   * Open the bug report for this window.
   *
   * Undefined means no report is possible here (no provider mounted, or the
   * widget opted out), and then NO button is drawn. A control that cannot work
   * is worse than an absent one.
   */
  onReportBug?: () => void;
  /** Tooltip for the bug button, from the shell's `t()`. */
  reportBugLabel?: string;
  /**
   * The three window buttons' tooltips, already resolved by the shell.
   *
   * 🚨 They were English literals — "Minimize", "Restore", "Fullscreen",
   * "Close" — on the title bar of EVERY window in the product, right next to a
   * bug button that was correctly translated through this very prop. A locale
   * is not a preference the chrome gets to opt out of (rule 2).
   *
   * Passed rather than read here, like `reportBugLabel`: this component stays
   * a pure render of what the shell resolved.
   */
  toggleMiniLabel: string;
  toggleMaxLabel: string;
  closeLabel: string;
  /**
   * The board's committed zoom. Below `LENS_ZOOM_THRESHOLD` hovering the title
   * bar magnifies the window buttons (chromeLens). Absent = no lens.
   */
  zoom?: number;
}

const btnStyle: React.CSSProperties = {
  background: 'none', border: 'none', cursor: 'pointer',
  color: 'var(--text-muted)', fontSize: 13, lineHeight: 1,
  padding: '3px 5px', borderRadius: 4,
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  transition: 'color 120ms ease',
};

const CLOSE_FILL = 'color-mix(in srgb, var(--winbtn-close-hover) 30%, transparent)';
const CLOSE_FILL_HOVER = 'color-mix(in srgb, var(--winbtn-close-hover) 62%, transparent)';
/** The red glass close disc: translucent red, blurred backdrop, a light rim on top. */
const closeBtnStyle: React.CSSProperties = {
  width: 18, height: 18, padding: 0, marginLeft: 3, borderRadius: '50%',
  display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  cursor: 'pointer', color: '#fff',
  background: CLOSE_FILL,
  border: '1px solid color-mix(in srgb, var(--winbtn-close-hover) 70%, transparent)',
  backdropFilter: 'blur(12px) saturate(170%)',
  WebkitBackdropFilter: 'blur(12px) saturate(170%)',
  boxShadow: 'inset 0 1px 0 color-mix(in srgb, #fff 38%, transparent), 0 3px 10px -4px color-mix(in srgb, var(--winbtn-close-hover) 70%, transparent)',
  transition: 'background 120ms ease',
};

export default function WidgetShellHeader({
  icon, title, headerActions, isMini, isMax, canMaximize,
  onHeaderDown, onToggleMini, onToggleMax, onClose,
  onReportBug, reportBugLabel,
  toggleMiniLabel, toggleMaxLabel, closeLabel, zoom = 1,
}: WidgetShellHeaderProps) {
  const [lensOpen, setLensOpen] = useState(false);
  const closeTimer = useRef<number | null>(null);
  const lensScale = chromeLensScale(zoom);
  const lensActive = lensOpen && lensScale > 1 && !isMax;

  const cancelClose = (): void => {
    if (closeTimer.current !== null) { window.clearTimeout(closeTimer.current); closeTimer.current = null; }
  };
  const openLens = (): void => { cancelClose(); setLensOpen(true); };
  const closeLensSoon = (): void => {
    cancelClose();
    closeTimer.current = window.setTimeout(() => { closeTimer.current = null; setLensOpen(false); }, LENS_CLOSE_DELAY_MS);
  };
  // The grace timer must not outlive the header (rule 10).
  useEffect(() => () => {
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
  }, []);

  const reducedMotion = typeof window !== 'undefined'
    && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  return (
    <div
      onPointerDown={onHeaderDown}
      onDoubleClick={onToggleMini}
      onMouseEnter={lensScale > 1 ? openLens : undefined}
      onMouseLeave={lensScale > 1 ? closeLensSoon : undefined}
      style={{
        height: HEADER_H, flexShrink: 0,
        display: 'flex', alignItems: 'center',
        padding: '0 8px 0 14px',
        borderBottom: isMini ? 'none' : '1px solid var(--border-subtle)',
        // Its own variable, falling back to the generic wash: Appearance can
        // colour the title bar without repainting every other --bg-surface
        // in the app (settings cards, hovers, chips…).
        background: 'var(--widget-header-bg, var(--bg-surface))',
        cursor: isMax ? 'default' : 'grab',
        gap: 8,
      }}
    >
      {/* Icon + Title */}
      <span style={{ fontSize: 12, color: 'var(--text-muted)', flexShrink: 0 }}>{icon}</span>
      <span style={{
        fontSize: 11, fontFamily: 'var(--font-family)', fontWeight: 500,
        color: 'var(--text-secondary)', letterSpacing: '0.05em',
        flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
      }}>
        {title}
      </span>

      {/* Custom actions (e.g. "+ Vault" button) */}
      {headerActions && (
        <div
          onPointerDown={e => e.stopPropagation()}
          style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}
        >
          {headerActions}
        </div>
      )}

      {/* Window buttons */}
      <div
        onPointerDown={e => e.stopPropagation()}
        data-widget-chrome-lens={lensActive ? 'open' : 'closed'}
        style={{
          display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0, marginLeft: 4,
          // The lens. Grows from the top-right corner so the magnified group
          // stays inside the panel (which clips) and spills over the content,
          // never past the window's edge. Its own layer so the content painted
          // after the header does not cover it.
          position: 'relative', zIndex: lensActive ? 5 : undefined,
          transform: `scale(${lensActive ? lensScale : 1})`,
          transformOrigin: 'right top',
          transition: reducedMotion ? 'none' : `transform ${lensActive ? 320 : 200}ms ${lensActive ? LENS_EASE : 'ease-out'}`,
          borderRadius: 6,
          // Opaque: the header wash is translucent, and over the window's content
          // the magnified buttons were unreadable. The wash is laid over the
          // opaque panel stack, so the colour stays the title bar's.
          background: lensActive
            ? `linear-gradient(var(--widget-header-bg, var(--bg-surface)), var(--widget-header-bg, var(--bg-surface))), ${OPAQUE_PANEL_BG}`
            : undefined,
          boxShadow: lensActive ? 'var(--shadow-widget)' : undefined,
        }}
      >
        {/* Report a problem with THIS window.
            Permanent chrome, like the three window buttons beside it. It rested
            invisible until hovered, on the reasoning that a bug icon on twelve
            open panels is noise on eleven of them — but a control nobody can see
            is one nobody uses, and the whole point of putting it on every window
            was to catch the report at the moment the thing broke. Discretion was
            the wrong side of that trade. */}
        {onReportBug && !isMini && (
          <button
            onClick={onReportBug}
            title={reportBugLabel}
            aria-label={reportBugLabel}
            data-testid="widget-report-bug"
            style={btnStyle}
            onMouseEnter={e => (e.currentTarget.style.color = 'var(--text-secondary)')}
            onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-muted)')}
          ><Bug size={11} /></button>
        )}
        {/* Mini / Restore */}
        <button
          onClick={onToggleMini}
          title={toggleMiniLabel}
          style={btnStyle}
          onMouseEnter={e => (e.currentTarget.style.color = 'var(--text-secondary)')}
          onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-muted)')}
        >{isMini ? '▲' : '▁'}</button>

        {/* Max / Restore */}
        {canMaximize && (
          <button
            onClick={onToggleMax}
            title={toggleMaxLabel}
            style={btnStyle}
            onMouseEnter={e => (e.currentTarget.style.color = 'var(--text-secondary)')}
            onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-muted)')}
          >{isMax ? '❐' : '⛶'}</button>
        )}

        {/* Close — a red liquid-glass disc with an X icon (Tony, 12/10: « une
            croix rouge, bouton liquid glass » on every window). The only window
            button in glass: it is the one people aim at from across the canvas,
            the others stay muted text so the title bar does not turn into a
            row of pills. Hover deepens the red tint. */}
        <button
          onClick={onClose}
          title={closeLabel}
          aria-label={closeLabel}
          data-testid="widget-close"
          style={closeBtnStyle}
          onMouseEnter={e => { e.currentTarget.style.background = CLOSE_FILL_HOVER; }}
          onMouseLeave={e => { e.currentTarget.style.background = CLOSE_FILL; }}
        ><X size={11} strokeWidth={2.75} /></button>
      </div>
    </div>
  );
}
