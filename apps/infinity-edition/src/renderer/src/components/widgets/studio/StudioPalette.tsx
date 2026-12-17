// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StudioPalette — the tool column, docked to the board rather than floating.
 *
 * It started as a Photoshop-style floating window: draggable, remembered where
 * it was left, hovering over the board. That is the right shape on a 27-inch
 * desktop and the wrong one inside a widget. It positioned itself against the
 * VIEWPORT while living inside a widget-sized box, so on a folded canvas the
 * palette hung off the right edge and half its controls were unreachable — a
 * panel clipped by the frame it belongs to.
 *
 * So it docks: a column in the same flex row as the board, which cannot
 * overflow what contains it, and the widget GROWS by its width when it opens
 * (`ensureMinWidth` on the shell, the same brick the chat's history sidebar
 * uses). The board keeps the room it had; the panel is added beside it rather
 * than taken out of it.
 *
 * It is a container and nothing more: every module is its own component, which
 * is what makes adding one (a histogram, a curve, a batch export) a matter of
 * appending to the list rather than editing this file's behaviour.
 *
 * 🪤 Its width is a PROP, not an export of this file. React Fast Refresh only
 * handles a module that exports components alone: a component plus a constant
 * beside it gets re-executed inconsistently, and the consumer is told the
 * module "does not provide an export named PALETTE_W" — for a constant sitting
 * right there, in a build that compiles. It only bites in dev, so tsc and the
 * tests are both green while the canvas is dead (field 2026-08-28).
 */
import { useCallback, useState, type ReactNode } from 'react';
import { ChevronRight, ChevronDown, X } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';

export interface PaletteModule {
  id: string;
  labelKey: string;
  body: ReactNode;
  /** Open the first time the palette is ever shown. */
  openByDefault?: boolean;
}

const OPEN_KEY = 'mnemo_studio_palette_open';
/** Below this it stops being readable, so it shrinks no further and the board
 *  takes the squeeze instead. */
const PALETTE_MIN_W = 172;

function readOpen(): Record<string, boolean> {
  try {
    const raw = window.localStorage.getItem(OPEN_KEY);
    return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

export default function StudioPalette({
  modules, width, onClose,
}: {
  modules: PaletteModule[];
  /** The dock's width, and the room the shell grew by to make space for it.
   *  One number, owned by the widget that asks for both. */
  width: number;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState<Record<string, boolean>>(() => {
    const stored = readOpen();
    const seeded: Record<string, boolean> = { ...stored };
    for (const m of modules) {
      if (!(m.id in seeded)) seeded[m.id] = m.openByDefault === true;
    }
    return seeded;
  });

  /**
   * Whether a module is unfolded.
   *
   * 🪤 The stored map is seeded ONCE, on mount. A module that appears later —
   * the text panel, which exists only while a text plane is picked — was never
   * seeded, so its openByDefault did nothing and it rendered as a header
   * with no body (field 2026-08-29, caught by its own test). Reading the
   * default here means a module answers for itself whenever it arrives.
   */
  const isOpen = (m: PaletteModule): boolean => open[m.id] ?? m.openByDefault === true;

  const toggle = useCallback((id: string) => {
    setOpen(prev => {
      const next = { ...prev, [id]: !prev[id] };
      try {
        window.localStorage.setItem(OPEN_KEY, JSON.stringify(next));
      } catch (err) {
        // A palette that forgets what was folded is a mild annoyance, never a
        // failure.
        console.warn('[STUDIO] palette state could not be saved:', err);
      }
      return next;
    });
  }, []);

  return (
    <div
      data-testid="studio-palette"
      style={{ ...dockStyle, flex: `0 1 ${width}px`, width }}
    >
      <div style={barStyle}>
        <span style={titleStyle}>{t('imageStudio.palette')}</span>
        <button onClick={onClose} aria-label={t('imageStudio.close')} style={closeStyle}>
          <X size={13} />
        </button>
      </div>

      <div style={{ overflowY: 'auto', overflowX: 'hidden', display: 'flex', flexDirection: 'column' }}>
        {modules.map(m => (
          <div key={m.id} style={moduleStyle}>
            <button
              onClick={() => toggle(m.id)}
              aria-expanded={isOpen(m)}
              style={headerStyle}
            >
              {isOpen(m) ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              {t(m.labelKey)}
            </button>
            {isOpen(m) && <div style={{ padding: '2px 8px 8px', minWidth: 0 }}>{m.body}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}

const dockStyle: React.CSSProperties = {
  // In the flow, never over it. The flex basis is the caller's width, applied
  // at the call site, and it may give ground down to a floor where it is still
  // readable.
  minWidth: PALETTE_MIN_W,
  display: 'flex', flexDirection: 'column', minHeight: 0,
  borderRadius: 10, overflow: 'hidden',
  background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
};

const barStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 6, padding: '6px 8px',
  borderBottom: '1px solid var(--border-subtle)',
};

const titleStyle: React.CSSProperties = {
  flex: 1, fontSize: 10, letterSpacing: '0.12em', textTransform: 'uppercase',
  color: 'var(--text-secondary)',
};

const closeStyle: React.CSSProperties = {
  display: 'flex', padding: 2, borderRadius: 6, cursor: 'pointer',
  background: 'transparent', border: 'none', color: 'var(--text-muted)',
};

const moduleStyle: React.CSSProperties = {
  borderBottom: '1px solid var(--border-subtle)',
};

const headerStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 6, width: '100%',
  padding: '7px 8px', fontSize: 10.5, letterSpacing: '0.06em', textTransform: 'uppercase',
  cursor: 'pointer', textAlign: 'left',
  background: 'transparent', border: 'none', color: 'var(--text-secondary)',
};
