// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Single dock button — draggable, with active state and danger variant.
 */
import { useRailTooltip, railTooltipSide, type TooltipSide } from './Tooltip';
import { NAV_BUTTON_TRANSITION } from './dockLens';

export interface NavButtonProps {
  icon: React.ReactNode;
  label: string;
  isActive: boolean;
  onClick: () => void;
  isDanger?: boolean;
  onContextMenu?: (e: React.MouseEvent) => void;
  /** The button's identity: the drag payload for dock items, and the handle
   *  (`data-nav-item`) any test uses to click it. System-tool buttons are not
   *  draggable but still name themselves, so they stay reachable too. */
  itemId?: string;
  draggable?: boolean;
  /** Fired on hover — used to pre-fetch the target widget's lazy chunk. */
  onHover?: () => void;
  /**
   * Something is waiting behind this button (e.g. duplicate clusters to review).
   * Drawn as a ring ON the button — never as a badge floating over it, which is
   * what used to knock two rail icons off centre. Say WHAT is waiting in `label`:
   * the ring carries the attention, the tooltip carries the number.
   */
  attention?: boolean;
  /** Pulse the ring three times — for the moment the count grows, not forever. */
  attentionPulsing?: boolean;
  /**
   * This entry has just been added to the dock: a ring in the accent spreads
   * from it three times (`.nav-just-added`, globals.css), so the eye finds
   * where it landed. Under reduced motion the ring holds still.
   */
  justAdded?: boolean;
  /** A dock entry: swells under the pointer (useDockLens, doc 59 §8.1). */
  lens?: boolean;
  /**
   * Which way the label bubble opens. Defaults to the rail's own axis
   * (railTooltipSide); a button drawn outside the rail, such as the row in the
   * Settings preview, passes the axis of where it actually is.
   */
  tooltipSide?: TooltipSide;
  /** -1 for a button that does nothing, such as the Settings preview's: out of the Tab order. */
  tabIndex?: number;
  /**
   * A number drawn INSIDE the button, bottom right (doc 282 §9, Tony's ask:
   * a badge on the My Day icon). Inside its 36 px box, so the rail never moves.
   * 0 or absent = nothing drawn.
   */
  badge?: number;
}

export function NavButton({
  icon, label, isActive, onClick, isDanger, onContextMenu, itemId, draggable: drag, onHover,
  attention = false, attentionPulsing = false, justAdded = false, lens = false, tooltipSide, tabIndex, badge,
}: NavButtonProps) {
  const tip = useRailTooltip(tooltipSide ?? railTooltipSide());
  const className = [
    attention ? `nav-attention${attentionPulsing ? ' is-pulsing' : ''}` : '',
    justAdded ? 'nav-just-added' : '',
  ].filter(Boolean).join(' ') || undefined;
  return (
    <>
      <button
        onClick={onClick}
        onContextMenu={onContextMenu}
        aria-label={label}
        tabIndex={tabIndex}
        className={className}
        // Stable handle for the render E2E: the label is translated and the icon
        // is theme-dependent, the dock id is neither.
        data-nav-item={itemId}
        data-dock-lens={lens ? '' : undefined}
        draggable={drag}
        onDragStart={e => {
          tip.hide();
          if (itemId) {
            e.dataTransfer.setData('text/plain', itemId);
            e.dataTransfer.effectAllowed = 'move';
          }
        }}
        style={{
          width: '36px', height: '36px', borderRadius: '8px',
          background: isActive ? 'var(--nav-btn-active)' : 'transparent',
          border: `1px solid ${isActive ? 'var(--border-subtle)' : 'transparent'}`,
          color: isDanger ? 'var(--accent-danger-text)' : isActive ? 'var(--text-secondary)' : 'var(--text-muted)',
          cursor: 'pointer', fontSize: '15px',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          transition: NAV_BUTTON_TRANSITION, position: 'relative',
        }}
        onMouseEnter={e => {
          e.currentTarget.style.background = 'var(--nav-btn-hover)';
          e.currentTarget.style.color = isDanger ? 'var(--accent-danger-hover)' : 'var(--text-primary)';
          tip.show(e, label);
          onHover?.();
        }}
        onMouseLeave={e => {
          e.currentTarget.style.background = isActive ? 'var(--nav-btn-active)' : 'transparent';
          e.currentTarget.style.color = isDanger ? 'var(--accent-danger-text)' : isActive ? 'var(--text-secondary)' : 'var(--text-muted)';
          tip.hide();
        }}
      >
        {icon}
        {badge !== undefined && badge > 0 && (
          <span data-testid="nav-badge" aria-hidden="true" style={{
            position: 'absolute', right: '1px', bottom: '1px',
            minWidth: '14px', height: '14px', padding: '0 3px', boxSizing: 'border-box',
            borderRadius: '7px', fontSize: '9px', lineHeight: '14px', fontWeight: 700, textAlign: 'center',
            background: 'var(--accent)', color: 'var(--text-on-accent)', pointerEvents: 'none',
          }}>{badge > 99 ? '99+' : badge}</span>
        )}
        {isActive && (
          <span style={{
            position: 'absolute', right: '4px', top: '4px',
            width: '4px', height: '4px', borderRadius: '50%',
            background: 'var(--nav-dot-active)',
          }} />
        )}
      </button>
      {tip.node}
    </>
  );
}

// ── NavFolderButton (drop target) ───────────────────────────────────────────

