// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CockpitHudLayer — the cockpit cards pinned to the SCREEN.
 *
 * A sibling of the world plane, not a child of it: it is never translated by
 * the pan nor scaled by the zoom, so a card here stays exactly where the
 * person put it whatever the board underneath is doing — pan, zoom, a desktop
 * switch, solo mode. That is the whole reason this level exists.
 *
 * Two things it deliberately does NOT do:
 *   - fight a maximized window: when one window IS the viewport, the layer
 *     renders nothing (`hidden`) and comes back when the window does. Painting
 *     over a fullscreen window would be the cockpit stealing the screen the
 *     person just gave to something else.
 *   - listen to `mousedown`: the pan surface preventDefaults its pointerdown,
 *     which suppresses the compatibility mouse events (doc 59 §6.8) — every
 *     press here is a pointer event, and the menu closes through
 *     useDismissOnOutside for the same reason.
 *
 * ⚡ A 10-second tick keeps "seen N ago" and the silence line honest while at
 * least one card is on screen, and stops the moment there is none.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, MoreHorizontal, X } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import { getCanvasPan, getCanvasZoom, getCanvasViewport } from '../canvasPan';
import CockpitCardView from './CockpitCardView';
import CockpitFieldMenu from './CockpitFieldMenu';
import { useCockpit, pinnedCards, patchPin, unpinCard, finishedCards, unfinishedAgentCounts, type PinnedCard } from './cockpitStore';
import { belongingOf, type CardBelonging } from './cockpitStack';
import type { RoutableDesktop } from '../desktops/desktopProject';
import { clampHud, hudToPlane } from './cockpitModel';
import { releaseCardAttention } from './cardAttention';
import { useCockpitClock } from './useCockpitClock';
import { COCKPIT_CSS } from './cockpitCss';
import { useCockpitCloseKept } from './useCockpitFields';
import { withoutAbsorbed } from './chantierAbsorb';
import FinishedDock from './FinishedCardsDock';
import OpenSourceButton from './OpenSourceButton';

/** Above every widget of the plane (their stacking context ends at the plane),
 *  below the space-pan surface (9400), the beta HUD (9200) and the shell. */
const HUD_Z = 9150;
const DRAG_THRESHOLD_PX = 4;

export interface CockpitHudLayerProps {
  
/** True while a window is maximized: the cards go behind it, i.e. away. */
  hidden: boolean;
  /**
   * The desktops, only so a card can NAME the one it belongs to. Nothing here
   * filters: a floating card follows the human onto every board, which is
   * exactly why it is the one that has to say where it came from.
   *
   * Passed in rather than read from a hook ON PURPOSE: this component is
   * mounted while the app runs, and adding a hook to it changes the hook order
   * React refuses to see change — a live canvas crashes on the spot.
   */
  desktops?: readonly RoutableDesktop[];
  /** The desktop on screen — the finished-cards dock says "here" or "elsewhere". */
  activeDesktopId?: string | null;
  /** Lets the dock take the person to a card anchored on another desktop. */
  onSwitchDesktop?: (desktopId: string) => void;
}

/**
 * Coding-session cards are never drawn here (doc 158 §11): the Chantier carries
 * them, and an agent waiting for the person is told by the chubi (doc 265 §6).
 */
export default function CockpitHudLayer({ hidden, desktops, activeDesktopId, onSwitchDesktop }: CockpitHudLayerProps) {
  const state = useCockpit();
  const cards = withoutAbsorbed(pinnedCards(state, 'hud'));
  const now = useCockpitClock(!hidden && cards.length > 0);
  const closeKept = useCockpitCloseKept();
  // The dock flies to a card: one the Chantier holds is drawn nowhere here.
  const finished = withoutAbsorbed(finishedCards(state, closeKept));

  // 🚨 The dock counts BOTH levels, so it must survive an empty HUD: a board
  // whose finished cards are all on the plane would otherwise offer nothing to
  // clear them with, at exactly the zoom where the plane cards are unreadable.
  if (hidden || (cards.length === 0 && finished.length === 0)) return null;

  return (
    <div
      data-cockpit-hud=""
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: HUD_Z }}
    >
      <style dangerouslySetInnerHTML={{ __html: COCKPIT_CSS }} />
      {finished.length > 0 && (
        <FinishedDock
          entries={finished}
          includeKept={closeKept}
          desktops={desktops}
          activeDesktopId={activeDesktopId}
          onSwitchDesktop={onSwitchDesktop}
          agents={unfinishedAgentCounts(state)}
        />
      )}
      {cards.map(item => (
        <HudCard key={item.key} item={item} now={now} belonging={belongingOf(item, desktops)} />
      ))}
    </div>
  );
}

function HudCard({ item, now, belonging }: {
  item: PinnedCard; now: number;
  /** Null = this card carries no project, so it says nothing about one. */
  belonging?: CardBelonging | null;
}) {
  const { t } = useI18n();
  const { key, card, pin, publishedAt } = item;
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const menuBtnRef = useRef<HTMLButtonElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  /** Live position during a drag — the store is written once, on release. */
  const [live, setLive] = useState<{ x: number; y: number } | null>(null);
  const dragCleanup = useRef<(() => void) | null>(null);

  useDismissOnOutside(menuOpen, () => setMenuOpen(false), [menuRef, menuBtnRef]);
  useEffect(() => () => { dragCleanup.current?.(); }, []);

  const onHeaderPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    // A press on a control inside the header is that control's, not a drag.
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    e.stopPropagation();
    dragCleanup.current?.();
    const el = e.currentTarget;
    const pointerId = e.pointerId;
    const sx = e.clientX;
    const sy = e.clientY;
    const ox = pin.x;
    const oy = pin.y;
    let moved = false;
    let last = { x: ox, y: oy };
    try { el.setPointerCapture(pointerId); } catch (err) { console.warn('[cockpit] pointer capture unavailable:', err); }

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const dx = ev.clientX - sx;
      const dy = ev.clientY - sy;
      if (!moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
      moved = true;
      last = clampHud(ox + dx, oy + dy, getCanvasViewport());
      setLive(last);
    };
    const finish = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      cleanup();
      if (moved) patchPin(key, { x: last.x, y: last.y });
      setLive(null);
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      try { el.releasePointerCapture(pointerId); } catch { /* already released with the pointer */ }
      dragCleanup.current = null;
    };
    dragCleanup.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  }, [key, pin.x, pin.y]);

  const toPlane = useCallback(() => {
    setMenuOpen(false);
    // The pan is read at the gesture, in the frame the card is leaving from:
    // a card dropped on the plane lands under the spot it occupied on screen.
    const world = hudToPlane({ x: pin.x, y: pin.y }, getCanvasPan(), getCanvasZoom());
    patchPin(key, { level: 'plane', x: world.x, y: world.y });
  }, [key, pin.x, pin.y]);

  const remove = useCallback(() => {
    setMenuOpen(false);
    unpinCard(item.sourceId, card.id);
  }, [item.sourceId, card.id]);

  const pos = live ?? pin;

  return (
    <div
      ref={boxRef}
      data-cockpit-hud-card={key}
      // A press anywhere on a card that asked for the eye is the eye arriving:
      // the taskbar stops flashing. The card's own pulse follows the module's
      // next update — the host does not rewrite what the agent declared.
      onPointerDownCapture={() => { if (card.attention) releaseCardAttention(item.sourceId); }}
      style={{
        position: 'absolute', left: pos.x, top: pos.y,
        pointerEvents: 'auto',
        cursor: live ? 'grabbing' : undefined,
        transition: live ? 'none' : 'box-shadow 120ms ease',
      }}
    >
      <CockpitCardView
        card={card}
        publishedAt={publishedAt}
        now={now}
        collapsed={pin.collapsed}
        onToggleCollapsed={() => patchPin(key, { collapsed: !pin.collapsed })}
        belonging={belonging}
        headerProps={{
          onPointerDown: onHeaderPointerDown,
          style: { cursor: live ? 'grabbing' : 'grab', touchAction: 'none' },
          title: t('cockpit.drag'),
        }}
        controls={(
          <>
          <OpenSourceButton sourceId={item.sourceId} cardId={card.id} />
          <button
            ref={menuBtnRef}
            type="button"
            aria-label={t('cockpit.menu')}
            title={t('cockpit.menu')}
            aria-expanded={menuOpen}
            onPointerDown={e => e.stopPropagation()}
            onClick={e => { e.stopPropagation(); setMenuOpen(o => !o); }}
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              width: 20, height: 20, padding: 0, borderRadius: 5, flexShrink: 0,
              background: 'transparent', border: 'none', cursor: 'pointer',
              color: 'var(--text-muted)',
            }}
          >
            <MoreHorizontal size={14} strokeWidth={2} />
          </button>
          </>
        )}
      />
      {menuOpen && (
        <div
          ref={menuRef}
          role="menu"
          onPointerDown={e => e.stopPropagation()}
          style={{
            position: 'absolute', top: 30, right: 6, minWidth: 168,
            padding: 4, borderRadius: 8,
            background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
            boxShadow: 'var(--shadow-widget)',
            display: 'flex', flexDirection: 'column', gap: 2,
            zIndex: 1,
          }}
        >
          <MenuItem icon={<ArrowDownToLine size={13} strokeWidth={2} />} label={t('cockpit.toPlane')} onClick={toPlane} />
          <MenuItem icon={<X size={13} strokeWidth={2} />} label={t('cockpit.remove')} onClick={remove} danger />
          <div style={{ height: 1, background: 'var(--border-subtle)', margin: '3px 0' }} />
          <CockpitFieldMenu />
        </div>
      )}
    </div>
  );
}

export function MenuItem({ icon, label, onClick, danger }: {
  icon: React.ReactNode; label: string; onClick: () => void; danger?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={e => { e.stopPropagation(); onClick(); }}
      style={{
        display: 'flex', alignItems: 'center', gap: 8,
        padding: '6px 8px', borderRadius: 6, textAlign: 'left',
        background: 'transparent', border: 'none', cursor: 'pointer',
        fontSize: 12, color: danger ? 'var(--accent-danger)' : 'var(--text-primary)',
      }}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}
