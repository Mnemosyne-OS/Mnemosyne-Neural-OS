// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useI18n } from '../../i18n/useI18n';
import { useIconPack, renderIcon } from '../../theme/iconPacks';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { useRailTooltip, railTooltipSide } from './nav/Tooltip';
import { readNavSide, isVerticalNav } from '../../theme/useNavSide';
import { titleBarBottom } from '../ui/titleBarBottom';
import { railPopupAnchorFor, type RailPopupPos } from './nav/railPopupAnchor';
import { RAIL_MENU_SURFACE } from './nav/railMenuSurface';

/**
 * How long after opening or closing a window before we re-read the list. The
 * main side creates the window and returns; the map it answers from is only
 * right once that has happened.
 */
const RESETTLE_MS = 400;

interface DisplayInfo {
  index: number;
  id: number;
  label: string;
  bounds: { x: number; y: number; width: number; height: number };
  scaleFactor: number;
  isPrimary: boolean;
  isOpen: boolean;
}

/** The panel's width, in px. */
const PANEL_W = 260;

export default function DisplayPicker() {
  const { t } = useI18n();
  const { pack } = useIconPack();
  const [open, setOpen] = useState(false);
  // The rail's own bubble, not the OS one — see PresetMenu.
  const tip = useRailTooltip(railTooltipSide());
  const [displays, setDisplays] = useState<DisplayInfo[]>([]);
  const [loading, setLoading] = useState(false);
  /**
   * 🎭 The third state (rule 11). Without it a failed read left `displays` at
   * `[]` under a spinner that never cleared — "this machine has no screens",
   * printed from a measurement that never came back.
   */
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const alive = useRef(true);
  /** Re-reads queued after an open/close, so they die with the popover. */
  const resettle = useRef<number[]>([]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      for (const id of resettle.current) window.clearTimeout(id);

      resettle.current = [];
    };
  }, []);

  // Fixed anchor derived from the button rect so the popover can be portaled to <body>
  // and float above canvas widgets (incl. a maximized/fullscreen one) and the chat rail,
  // instead of being trapped in the NavBar stacking context.
  const [pos, setPos] = useState<RailPopupPos | null>(null);
  const calcPos = useCallback(() => {
    if (!ref.current) return;
    // Off the rail, on the board's side, whatever edge it is docked to
    // (railPopupAnchor): on a top rail it used to rise over the title bar.
    setPos(railPopupAnchorFor(ref.current, readNavSide(), PANEL_W, titleBarBottom()));
  }, []);
  // It slides in from the rail: sideways from a column, down or up from a row.
  const slide = isVerticalNav(readNavSide()) ? { x: -8 } : { y: pos?.top !== undefined ? -8 : 8 };

  /**
   * Read the screens. Bounded (rule 9) and caught (rule 7): the bare `await`
   * this replaces had neither, so a channel that rejected — or simply never
   * answered — left the panel on "Loading…" for as long as it stayed open, and
   * threw the rejection into nobody's hands.
   *
   * A failed read keeps whatever list we last had rather than clearing it: an
   * empty list is a claim about the machine, and a read that did not finish
   * makes no claim at all.
   */
  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const d = await withIpcTimeout(window.mnemo.display.getAll(), 'display.getAll');
      if (!alive.current) return;
      setDisplays(Array.isArray(d) ? d as DisplayInfo[] : []);
      setFailed(!Array.isArray(d));
    } catch (err) {
      console.error('[DisplayPicker] could not read the displays:', err);
      if (!alive.current) return;
      setFailed(true);
    } finally {
      if (alive.current) setLoading(false);
    }
  }, []);

  /** Queue a re-read once main has had time to create or destroy the window. */
  const refreshSoon = useCallback(() => {
    const id = window.setTimeout(() => {
      resettle.current = resettle.current.filter(t => t !== id);
      void refresh();
    }, RESETTLE_MS);
    resettle.current.push(id);
  }, [refresh]);

  useEffect(() => {
    if (open) { void refresh(); calcPos(); }
  }, [open, calcPos, refresh]);

  useEffect(() => {
    // With the popover portaled out of `ref`, also treat clicks inside it as "inside".
    // 🪤 pointerdown, not mousedown: the canvas pan calls preventDefault() on
    // its pointerdown, which suppresses the compatibility mouse events — so a
    // click on the plane, the one place you click to dismiss this, never
    // reached the listener (field 2026-08-29).
    const handler = (e: PointerEvent) => {
      const target = e.target as Node;
      if (ref.current && !ref.current.contains(target) && popRef.current && !popRef.current.contains(target)) setOpen(false);
    };
    const reposition = () => calcPos();
    if (open) {
      document.addEventListener('pointerdown', handler, true);
      window.addEventListener('resize', reposition);
      window.addEventListener('scroll', reposition, true);
    }
    return () => {
      document.removeEventListener('pointerdown', handler, true);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [open, calcPos]);

  const openWindows = displays.filter(d => d.isOpen).length;
  const badge = openWindows > 1 ? `${openWindows}` : null;

  const handleDuplicate = async () => {
    // 🎭 No list means no target. The old `?? 0` turned an unread list into a
    // duplicate on display 0 — an index nobody measured, aimed at a screen
    // nobody checked exists.
    const target = displays.find(d => d.isPrimary) ?? displays[0];
    if (!target) return;
    try {
      await withIpcTimeout(window.mnemo.display.duplicate(target.index), 'display.duplicate');
      refreshSoon();
    } catch (err) {
      console.error('[DisplayPicker] duplicate failed:', err);
    }
  };

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      {/* Bouton */}
      <button
        onClick={() => setOpen(v => !v)}
        aria-label={t('shell.workspacesTitle')}
        style={{
          width: '36px', height: '36px', borderRadius: '8px',
          background: open ? 'var(--nav-btn-active)' : 'transparent',
          border: `1px solid ${open ? 'var(--border-subtle)' : 'transparent'}`,
          color: openWindows > 1 ? 'var(--accent-info-text)' : 'var(--text-muted)',
          cursor: 'pointer', fontSize: '15px',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          transition: 'all 200ms ease-out', position: 'relative',
        }}
        onMouseEnter={e => { e.currentTarget.style.background = 'var(--nav-btn-hover)'; e.currentTarget.style.color = 'var(--text-primary)'; tip.show(e, t('shell.workspacesTitle')); }}
        onMouseLeave={e => { e.currentTarget.style.background = open ? 'var(--nav-btn-active)' : 'transparent'; e.currentTarget.style.color = openWindows > 1 ? 'var(--accent-info-text)' : 'var(--text-muted)'; tip.hide(); }}
      >
        {renderIcon('sys-display', '⊞', pack)}
        {badge && (
          <span style={{ position: 'absolute', top: '2px', right: '2px', fontSize: '7px', color: 'var(--accent-info-text)', lineHeight: 1 }}>
            {badge}
          </span>
        )}
      </button>
      {tip.node}

      {/* Popover — portaled to <body> so it floats above canvas widgets & the chat rail.
          The portal wraps AnimatePresence (not the reverse): AnimatePresence can't take a
          portal as a direct child, which previously stopped the popover from opening. */}
      {createPortal(
        <AnimatePresence>
          {open && pos && (
            <motion.div
              ref={popRef}
              initial={{ opacity: 0, ...slide, scale: 0.96 }}
              animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
              exit={{ opacity: 0, ...slide, scale: 0.96 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              style={{
                position: 'fixed',
                left: pos.left,
                top: pos.top,
                bottom: pos.bottom,
                maxHeight: pos.maxHeight,
                overflowY: 'auto',
              width: PANEL_W,
              // Drawn as a window of the theme (surface, blur, shadow): under Glass
              // it is glass like the windows, opaque elsewhere and in light mode.
              ...RAIL_MENU_SURFACE,
              border: '1px solid var(--border-focus)',
              borderRadius: '12px',
              padding: '14px',
              zIndex: 999999,
            }}
          >
            <p style={{ fontSize: '10px', color: 'var(--text-muted)', letterSpacing: '0.12em', textTransform: 'uppercase', marginBottom: '12px' }}>
              {t('shell.workspaces')}
            </p>

            {loading && <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{t('shell.workspacesLoading')}</p>}
            {!loading && failed && (
              <p style={{ fontSize: '12px', color: 'var(--accent-danger-text)' }}>
                {t('shell.workspacesError')}
              </p>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {displays.map(d => (
                <DisplayRow
                  key={d.id}
                  display={d}
                  onToggle={async () => {
                    // The row is drawn from the LIST, so a call that failed
                    // must still be followed by a re-read: without it the
                    // toggle keeps showing the state it tried to leave, and
                    // the rejection went nowhere (`onToggle` returns void).
                    try {
                      await withIpcTimeout(
                        d.isOpen
                          ? window.mnemo.display.closeOnDisplay(d.index)
                          : window.mnemo.display.openOnDisplay(d.index),
                        d.isOpen ? 'display.closeOnDisplay' : 'display.openOnDisplay',
                      );
                    } catch (err) {
                      console.error('[DisplayPicker] could not toggle display', d.index, err);
                    }
                    refreshSoon();
                  }}
                />
              ))}
            </div>

            <p style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '12px', lineHeight: 1.5 }}>
              {t('shell.workspace_desc')}
            </p>

            {/* Duplicate Infinity */}
            <div style={{ height: '1px', background: 'var(--border-subtle)', margin: '12px 0' }} />
            <button
              onClick={handleDuplicate}
              style={{
                width: '100%', padding: '8px 10px', borderRadius: '8px',
                background: 'color-mix(in srgb, var(--accent-violet, #7c4dff) 6%, transparent)',
                border: '1px solid color-mix(in srgb, var(--accent-violet, #7c4dff) 20%, transparent)',
                color: 'var(--accent-violet, #7c4dff)',
                cursor: 'pointer', fontSize: '12px', fontWeight: 500,
                display: 'flex', alignItems: 'center', gap: '8px',
                transition: 'all 150ms ease-out',
              }}
              onMouseEnter={e => { e.currentTarget.style.background = 'color-mix(in srgb, var(--accent-violet, #7c4dff) 12%, transparent)'; e.currentTarget.style.borderColor = 'color-mix(in srgb, var(--accent-violet, #7c4dff) 35%, transparent)'; }}
              onMouseLeave={e => { e.currentTarget.style.background = 'color-mix(in srgb, var(--accent-violet, #7c4dff) 6%, transparent)'; e.currentTarget.style.borderColor = 'color-mix(in srgb, var(--accent-violet, #7c4dff) 20%, transparent)'; }}
            >
              <span style={{ fontSize: '14px' }}>∞</span>
              <span>{t('shell.duplicate')}</span>
            </button>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  );
}

function DisplayRow({ display: d, onToggle }: { display: DisplayInfo; onToggle: () => void }) {
  const { t } = useI18n();
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: '10px',
      background: d.isOpen ? 'var(--accent-info-bg)' : 'var(--bg-surface)',
      border: `1px solid ${d.isOpen ? 'var(--accent-info-border)' : 'var(--border-subtle)'}`,
      borderRadius: '8px', padding: '8px 10px',
    }}>
      {/* Miniature display */}
      <div style={{
        width: '36px', height: '22px', flexShrink: 0,
        border: `1px solid ${d.isOpen ? 'var(--accent-info-border)' : 'var(--border-subtle)'}`,
        borderRadius: '2px',
        background: d.isOpen ? 'var(--accent-info-bg)' : 'var(--bg-surface)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: '9px', color: d.isOpen ? 'var(--accent-info-text)' : 'var(--text-muted)',
        fontWeight: 500,
      }}>
        {d.index + 1}
      </div>

      {/* Infos */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: '12px', color: d.isOpen ? 'rgba(200,225,255,0.9)' : 'var(--text-secondary)', marginBottom: '1px' }}>
          {t('shell.displayN', { n: d.index + 1 })}{d.isPrimary ? ` · ${t('shell.workspacePrimary')}` : ''}
        </div>
        <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
          {d.bounds.width}×{d.bounds.height} · ×{d.scaleFactor}
        </div>
      </div>

      {/* Toggle */}
      <button
        onClick={onToggle}
        disabled={d.isPrimary && d.isOpen}
        title={d.isOpen ? t('shell.workspaceClose') : t('shell.workspaceOpen')}
        style={{
          flexShrink: 0,
          width: '28px', height: '28px', borderRadius: '6px',
          background: d.isOpen ? 'rgba(255,80,80,0.1)' : 'rgba(120,180,255,0.1)',
          border: `1px solid ${d.isOpen ? 'rgba(255,80,80,0.2)' : 'rgba(120,180,255,0.2)'}`,
          color: d.isOpen ? 'rgba(255,120,120,0.8)' : 'rgba(150,200,255,0.8)',
          cursor: d.isPrimary && d.isOpen ? 'default' : 'pointer',
          fontSize: '13px',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          opacity: d.isPrimary && d.isOpen ? 0.3 : 1,
          transition: 'all 150ms ease-out',
        }}
      >
        {d.isOpen ? '×' : '+'}
      </button>
    </div>
  );
}
