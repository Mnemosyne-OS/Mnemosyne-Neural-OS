// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ToolRail — the column of tools, one button per intention.
 *
 * A press runs the variant you used last. A long press (or a right click, for
 * a mouse that expects one) opens the rest of the group, and whichever you pick
 * becomes the quick one. That is the whole interaction: nothing is buried in a
 * menu you have to reopen every time, and nothing is hidden from you either.
 *
 * A tool that cannot run right now is DISABLED with its reason in the tooltip —
 * a zone op with no zone drawn, anything at all with no plane selected. A greyed
 * button that says why is a rule; one that just does nothing is a bug report.
 */
import { useCallback, useRef, useState } from 'react';
import {
  Crop, Focus, Scissors, Sparkles, Sticker, Aperture, SquarePen, Eraser, Copy, Shuffle, Layers, ScanText, Type,
  type LucideIcon,
} from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import { useLongPress } from '../../../hooks/useLongPress';
import { TOOL_GROUPS, findVariant, type StudioOp, type ToolGroup } from './studioTools';

const ICONS: Record<string, LucideIcon> = {
  Crop, Focus, Scissors, Sparkles, Sticker, Aperture, SquarePen, Eraser, Copy, Shuffle, Layers, ScanText, Type,
};

export interface ToolRailProps {
  /** The remembered variant per group. */
  quick: Record<string, StudioOp>;
  onQuick: (groupId: string, op: StudioOp) => void;
  onRun: (op: StudioOp) => void;
  /** Why a given op cannot run now — empty string means it can. */
  blockedReason: (op: StudioOp) => string;
  /** The op currently armed (a zone being drawn, for instance). */
  activeOp: StudioOp | null;
  busy: boolean;
}

export default function ToolRail({ quick, onQuick, onRun, blockedReason, activeOp, busy }: ToolRailProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState<string | null>(null);
  const railRef = useRef<HTMLDivElement | null>(null);

  // 🪤 Without this, the open variant menu had no way back except picking one
  // or right-clicking the same tool again: a click anywhere else on the board
  // — the exact gesture people use to dismiss a floating menu — left it
  // sitting over the canvas. Same trap as doc 59's `useDismissOnOutside`
  // (pan calls preventDefault on pointerdown, so a bare click on the plane
  // never reaches a `mousedown` listener), just never wired up for this menu.
  useDismissOnOutside(open !== null, () => setOpen(null), [railRef]);

  const runQuick = useCallback((group: ToolGroup) => {
    const op = quick[group.id] ?? group.variants[0].op;
    if (blockedReason(op) || busy) return;
    onRun(op);
  }, [quick, blockedReason, busy, onRun]);

  const pick = useCallback((group: ToolGroup, op: StudioOp) => {
    setOpen(null);
    onQuick(group.id, op);
    if (blockedReason(op) || busy) return;
    onRun(op);
  }, [onQuick, onRun, blockedReason, busy]);

  return (
    <div ref={railRef} style={railStyle} data-testid="tool-rail">
      {TOOL_GROUPS.map(group => {
        const op = quick[group.id] ?? group.variants[0].op;
        const variant = findVariant(op) ?? group.variants[0];
        const reason = blockedReason(variant.op);
        return (
          <div key={group.id} style={{ position: 'relative' }}>
            <RailToolButton
              group={group}
              label={t(variant.labelKey)}
              icon={ICONS[variant.icon] ?? Crop}
              reason={reason}
              disabled={busy || !!reason}
              active={activeOp === variant.op}
              open={open === group.id}
              onShort={() => runQuick(group)}
              onOpen={() => setOpen(group.id)}
              onToggle={() => setOpen(prev => (prev === group.id ? null : group.id))}
            />

            {open === group.id && (
              <div role="menu" data-testid={`tool-menu-${group.id}`} style={menuStyle}>
                {group.variants.map(v => {
                  const VIcon = ICONS[v.icon] ?? Crop;
                  const why = blockedReason(v.op);
                  return (
                    <button
                      key={v.op}
                      role="menuitem"
                      onClick={() => pick(group, v.op)}
                      disabled={busy || !!why}
                      title={why || undefined}
                      style={{
                        ...menuItemStyle,
                        opacity: busy || why ? 0.45 : 1,
                        ...(v.op === op ? { color: 'var(--accent-violet, #7c4dff)' } : {}),
                      }}
                    >
                      <VIcon size={13} strokeWidth={1.7} />
                      <span>{t(v.labelKey)}</span>
                      {/* A tool that spends money says so before it is pressed. */}
                      {v.costs && <span style={costStyle}>$</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

interface RailToolButtonProps {
  group: ToolGroup;
  label: string;
  icon: LucideIcon;
  /** Why the remembered variant cannot run now — empty string means it can. */
  reason: string;
  disabled: boolean;
  active: boolean;
  open: boolean;
  onShort: () => void;
  onOpen: () => void;
  onToggle: () => void;
}

/** One tool: `useLongPress` times the press, the rail only says what each press means. */
function RailToolButton({ group, label, icon: Icon, reason, disabled, active, open, onShort, onOpen, onToggle }: RailToolButtonProps) {
  // `disabled` is NOT handed to the hook: a held press on a greyed tool still
  // opens its group, because the group is the way to a variant that can run
  // (the remembered "variation" refused for want of a route, "duplicate"
  // beside it free). The short press refuses on its own, in `runQuick`.
  // The hook's keydown is left off: the rail's contextmenu already answers the
  // menu key (and Shift+F10), and being a toggle it would shut what the
  // keydown had just opened.
  const { onPointerDown, onPointerUp, onPointerLeave, onPointerCancel, onClick } = useLongPress({ onShort, onLong: onOpen });
  return (
    <button
      data-testid={`tool-${group.id}`}
      aria-label={label}
      aria-haspopup={group.variants.length > 1 ? 'menu' : undefined}
      aria-expanded={open ? true : undefined}
      // The name AND why it cannot run: a greyed button with no reason
      // is indistinguishable from a broken one.
      title={reason ? `${label} — ${reason}` : label}
      disabled={disabled}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerLeave={onPointerLeave}
      onPointerCancel={onPointerCancel}
      onClick={onClick}
      onContextMenu={e => { e.preventDefault(); onToggle(); }}
      style={{
        ...btnStyle,
        opacity: disabled ? 0.4 : 1,
        cursor: disabled ? 'default' : 'pointer',
        ...(active ? { border: '1px solid var(--accent-violet, #7c4dff)', color: 'var(--accent-violet, #7c4dff)' } : {}),
      }}
    >
      <Icon size={15} strokeWidth={1.7} />
      {group.variants.length > 1 && <span style={dotStyle} aria-hidden="true" />}
    </button>
  );
}

const railStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: 6, padding: 6, flexShrink: 0,
  borderRadius: 10, border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)',
  alignSelf: 'flex-start',
};

const btnStyle: React.CSSProperties = {
  position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center',
  width: 30, height: 30, borderRadius: 8,
  background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
};

const dotStyle: React.CSSProperties = {
  position: 'absolute', right: 3, bottom: 3, width: 3, height: 3, borderRadius: '50%',
  background: 'var(--text-muted)',
};

const menuStyle: React.CSSProperties = {
  position: 'absolute', left: 36, top: 0, zIndex: 5, minWidth: 168,
  display: 'flex', flexDirection: 'column', gap: 2, padding: 4,
  borderRadius: 9, background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
  boxShadow: '0 8px 24px rgba(0,0,0,0.28)',
};

const menuItemStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 7, padding: '6px 8px', borderRadius: 6,
  background: 'transparent', border: 'none', color: 'var(--text-primary)',
  fontSize: 11, cursor: 'pointer', textAlign: 'left', width: '100%',
};

const costStyle: React.CSSProperties = {
  marginLeft: 'auto', fontSize: 10, color: 'var(--text-muted)',
};
