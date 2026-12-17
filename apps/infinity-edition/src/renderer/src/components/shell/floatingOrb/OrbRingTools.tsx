// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbRingTools — the icons along the bottom of the orb's ring (doc 31 §14).
 *
 * Rendered INSIDE the ring by PinnedOrbView, so the pointer going from the ring
 * to an icon never leaves the ring and the row stays up. Only while the
 * pointer is on the ring (Tony, 2026-10-15: « hors survol, rien »), except a
 * `sticky` icon (an open microphone) and an open choice menu.
 *
 * Every icon and the menu carry `data-orb-tool`: a press on them is theirs,
 * never the start of a drag of the orb (PinnedOrbView's isRingPress).
 *
 * A held icon with variants opens its choices laid over the orb's disc, the
 * place her right-click menu already uses; the one picked runs and becomes the
 * icon's face (useOrbDetachTarget for « détacher »).
 *
 * A host drawn ON THE PLANE (the chat's far view, doc 59 §6.11) opens them at
 * screen size instead, under the held icon (`menuAt="screen"`): on the plane
 * they would be painted at the board's zoom, and the menus of a far view leave
 * the plane (doc 59 §6.7). The « + ajouter » form follows the same rule.
 *
 * @module shell/floatingOrb/OrbRingTools
 */
import { Fragment, useRef, useState, type CSSProperties } from 'react';
import { useLongPress } from '../../../hooks/useLongPress';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import ContextMenuShell, { menuItemStyle } from '../../ui/ContextMenuShell';
import { ringToolSlots, RING_TOOL_PX, type OrbRingTool, type RingSlot } from './orbRingToolsModel';

export interface OrbRingToolsProps {
  tools: OrbRingTool[];
  /** The pointer is on the ring. */
  hovered: boolean;
  /**
   * Where a held icon's choices open: over the orb's disc (her own window or a
   * fixed place on the screen), or at screen size under the icon, out of the
   * plane (a host painted at the board's zoom).
   */
  menuAt?: 'disc' | 'screen';
}

/** Where a choice menu opens at screen size: under the held icon, in viewport px. */
interface ScreenAnchor { x: number; y: number }

/** The width of a choice menu opened at screen size. */
const SCREEN_MENU_W = 220;
/** The width of the « + ajouter » form, on the disc and at screen size alike. */
const ADD_PANEL_W = 248;

/** The row, or only what must stay seen when the pointer is elsewhere. */
export default function OrbRingTools({ tools, hovered, menuAt = 'disc' }: OrbRingToolsProps) {
  const [menuFor, setMenuFor] = useState<string | null>(null);
  /** The tool whose « + ajouter » form is open, in place of its menu. */
  const [addingFor, setAddingFor] = useState<string | null>(null);
  /** Under which icon a screen-size menu opens (menuAt="screen"). */
  const [anchor, setAnchor] = useState<ScreenAnchor | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const addRef = useRef<HTMLDivElement | null>(null);
  const onScreen = menuAt === 'screen';
  // On the disc these close them; at screen size ContextMenuShell does, and a
  // ref left empty here would read every press INSIDE the portal as outside.
  useDismissOnOutside(!onScreen && menuFor !== null, () => setMenuFor(null), [menuRef]);
  useDismissOnOutside(!onScreen && addingFor !== null, () => setAddingFor(null), [addRef]);

  // Slots for the whole row, so an icon that stays (sticky) keeps its place.
  const slots = ringToolSlots(tools.length);
  const showAll = hovered || menuFor !== null || addingFor !== null;
  const shown = tools.map((tool, i) => ({ tool, slot: slots[i] as RingSlot })).filter(({ tool }) => showAll || tool.sticky);
  const menuTool = menuFor ? tools.find(tool => tool.key === menuFor && tool.variants) : undefined;
  const variants = menuTool?.variants;
  const addTool = addingFor ? tools.find(tool => tool.key === addingFor && tool.variants?.add) : undefined;
  const add = addTool?.variants?.add;
  const note = shown.find(({ tool }) => tool.note)?.tool.note;
  /** The row's top edge: the sentence sits over it. */
  const highest = slots.reduce((y, s) => Math.min(y, s.dy), 0);

  if (shown.length === 0 && !variants && !add) return null;

  return (
    <>
      {shown.map(({ tool, slot }) => (
        <RingToolButton key={tool.key} tool={tool} slot={slot} onLong={at => { setAnchor(at); setMenuFor(tool.key); }} />
      ))}
      {note && (
        <span
          data-orb-tool
          data-testid="orb-ring-note"
          role="status"
          style={{ ...noteStyle, transform: `translate(-50%, calc(${highest - RING_TOOL_PX / 2 - 6}px - 100%))` }}
        >
          {note}
        </span>
      )}
      {onScreen && anchor && menuTool && variants && (
        <ContextMenuShell
          x={anchor.x - SCREEN_MENU_W / 2}
          y={anchor.y}
          width={SCREEN_MENU_W}
          title={menuTool.label}
          onClose={() => setMenuFor(null)}
        >
          {variants.items.map((v, i) => (
            <Fragment key={v.key}>
            {v.group && v.group !== variants.items[i - 1]?.group && <div role="presentation" style={screenGroupStyle}>{v.group}</div>}
            <button
              type="button"
              role="menuitem"
              data-testid={`orb-ring-variant-${v.key}`}
              aria-current={v.key === variants.chosen ? true : undefined}
              title={v.title}
              disabled={v.disabled}
              onClick={() => { if (v.disabled) return; setMenuFor(null); variants.onChoose(v.key); }}
              style={{
                ...menuItemStyle,
                ...(v.key === variants.chosen ? { color: 'var(--accent-violet)' } : {}),
                ...(v.disabled ? { opacity: 0.45, cursor: 'default' } : {}),
              }}
            >
              {v.icon} {v.label}
            </button>
            </Fragment>
          ))}
          {variants.add && (
            <button
              type="button"
              role="menuitem"
              data-testid={`orb-ring-add-${menuTool.key}`}
              onClick={() => { setMenuFor(null); setAddingFor(menuTool.key); }}
              style={menuItemStyle}
            >
              {variants.add.icon} {variants.add.label}
            </button>
          )}
        </ContextMenuShell>
      )}
      {!onScreen && menuTool && variants && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={menuTool.label}
          data-orb-tool
          data-testid={`orb-ring-menu-${menuTool.key}`}
          onPointerDown={e => e.stopPropagation()}
          onClick={() => setMenuFor(null)}
          style={menuStyle}
        >
          {variants.items.map((v, i) => (
            <Fragment key={v.key}>
            {v.group && v.group !== variants.items[i - 1]?.group && <div role="presentation" onClick={e => e.stopPropagation()} style={discGroupStyle}>{v.group}</div>}
            <button
              type="button"
              role="menuitem"
              data-testid={`orb-ring-variant-${v.key}`}
              aria-current={v.key === variants.chosen ? true : undefined}
              title={v.title}
              disabled={v.disabled}
              onClick={e => { e.stopPropagation(); if (v.disabled) return; setMenuFor(null); variants.onChoose(v.key); }}
              style={{
                ...pillStyle,
                ...(v.key === variants.chosen ? { borderColor: 'var(--accent-violet)', color: 'var(--accent-violet)' } : {}),
                ...(v.disabled ? { opacity: 0.45, cursor: 'default' } : {}),
              }}
            >
              {v.icon} {v.label}
            </button>
            </Fragment>
          ))}
          {variants.add && (
            <button
              type="button"
              role="menuitem"
              data-testid={`orb-ring-add-${menuTool.key}`}
              onClick={e => { e.stopPropagation(); setMenuFor(null); setAddingFor(menuTool.key); }}
              style={pillStyle}
            >
              {variants.add.icon} {variants.add.label}
            </button>
          )}
        </div>
      )}
      {onScreen && anchor && add && (
        <ContextMenuShell
          x={anchor.x - ADD_PANEL_W / 2}
          y={anchor.y}
          width={ADD_PANEL_W}
          title={add.label}
          onClose={() => setAddingFor(null)}
        >
          <div data-testid={`orb-ring-add-panel-${addingFor}`} style={{ padding: '0 4px 4px' }}>
            {add.render(() => setAddingFor(null))}
          </div>
        </ContextMenuShell>
      )}
      {!onScreen && add && (
        <div
          ref={addRef}
          role="dialog"
          aria-label={add.label}
          data-orb-tool
          data-testid={`orb-ring-add-panel-${addingFor}`}
          onPointerDown={e => e.stopPropagation()}
          style={addPanelStyle}
        >
          {add.render(() => setAddingFor(null))}
        </div>
      )}
    </>
  );
}

/** One icon: a short press runs it, a held press opens its choices when it has some. */
function RingToolButton({ tool, slot, onLong }: { tool: OrbRingTool; slot: RingSlot; onLong: (at: ScreenAnchor) => void }) {
  const ref = useRef<HTMLButtonElement | null>(null);
  /** Opens the choices under this icon, read where it is NOW (the plane may have moved). */
  const openChoices = () => {
    const r = ref.current?.getBoundingClientRect();
    onLong(r ? { x: r.left + r.width / 2, y: r.bottom + 6 } : { x: 0, y: 0 });
  };
  const press = useLongPress({
    // [doc 31 §14.16] A tool whose only action is a choice opens it on a short press too.
    onShort: tool.pressOpens && tool.variants ? openChoices : tool.onPress,
    // Held without choices, it is a slow click: a press that does nothing reads as a dead control.
    onLong: tool.variants ? openChoices : tool.onPress,
    disabled: tool.disabled,
  });
  const color = tool.failed ? 'var(--accent-danger)' : tool.active ? 'var(--accent-violet)' : 'var(--text-primary)';
  return (
    <button
      ref={ref}
      type="button"
      data-orb-tool
      data-testid={`orb-ring-tool-${tool.key}`}
      aria-label={tool.label}
      aria-pressed={tool.active ? true : undefined}
      aria-haspopup={tool.variants ? 'menu' : undefined}
      aria-disabled={tool.disabled ? true : undefined}
      title={tool.label}
      {...press}
      // The ring moves her on a press: an icon's press is the icon's.
      onPointerDown={e => { e.stopPropagation(); press.onPointerDown(e); }}
      // Her right click is her menu; on an icon with choices it is the choices.
      onContextMenu={e => { e.preventDefault(); e.stopPropagation(); if (tool.variants && !tool.disabled) openChoices(); }}
      style={{
        ...toolStyle,
        transform: `translate(${slot.dx - RING_TOOL_PX / 2}px, ${slot.dy - RING_TOOL_PX / 2}px)`,
        color,
        borderColor: tool.failed ? 'var(--accent-danger)' : tool.active ? 'var(--accent-violet)' : 'var(--border-subtle)',
        opacity: tool.disabled ? 0.45 : 1,
        cursor: tool.disabled ? 'default' : 'pointer',
      }}
    >
      {tool.icon}
      {/* A tool that remembers a choice says so: the studio rail's corner dot. */}
      {tool.variants && <span aria-hidden="true" style={dotStyle} />}
    </button>
  );
}

const toolStyle: CSSProperties = {
  position: 'absolute', left: '50%', top: '50%',
  width: RING_TOOL_PX, height: RING_TOOL_PX, padding: 0, borderRadius: '50%',
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)',
  boxShadow: 'var(--shadow-widget)', pointerEvents: 'auto', zIndex: 2,
};

const dotStyle: CSSProperties = {
  position: 'absolute', right: 2, bottom: 2, width: 4, height: 4, borderRadius: '50%',
  background: 'currentColor', opacity: 0.7,
};

const noteStyle: CSSProperties = {
  position: 'absolute', left: '50%', top: '50%', width: 220, textAlign: 'center',
  fontSize: 11, lineHeight: 1.35, color: 'var(--text-secondary)',
  background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)', borderRadius: 8, padding: '4px 8px',
  pointerEvents: 'none', zIndex: 2, boxSizing: 'border-box',
};

/** Over the orb's disc, the place her right-click menu uses. */
const menuStyle: CSSProperties = {
  position: 'absolute', inset: 0, borderRadius: '50%', zIndex: 3,
  // `safe center`: a long list (the models, doc 31 §14.16) scrolls from its top
  // instead of overflowing above the disc where nothing can reach it.
  display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'safe center', gap: 6,
  overflowY: 'auto', padding: '14% 0',
  pointerEvents: 'auto',
};
/** A group's heading in a choice menu opened at screen size (« Cloud », « Local »). */
const screenGroupStyle: CSSProperties = {
  padding: '6px 10px 2px', fontSize: 10, fontWeight: 600, letterSpacing: '0.08em',
  textTransform: 'uppercase', color: 'var(--text-muted)',
};
/** The same heading over the disc, between the pills. */
const discGroupStyle: CSSProperties = {
  marginTop: 4, fontSize: 10, fontWeight: 600, letterSpacing: '0.08em',
  textTransform: 'uppercase', color: 'var(--text-secondary)',
};

/** The « + ajouter » form: wider than her disc, centred on it. */
const addPanelStyle: CSSProperties = {
  position: 'absolute', left: '50%', top: '50%', width: ADD_PANEL_W, transform: 'translate(-50%, -50%)', zIndex: 4,
  padding: 10, borderRadius: 12, boxSizing: 'border-box', pointerEvents: 'auto',
  background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', boxShadow: 'var(--shadow-widget)',
  backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)',
};

const pillStyle: CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 6, maxWidth: 200,
  padding: '6px 10px', borderRadius: 999, fontSize: 11, cursor: 'pointer',
  background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
  boxShadow: 'var(--shadow-widget)',
};
