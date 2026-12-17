// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Canvas layout preset menu — save/load/delete named presets.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../../i18n/useI18n';
import { useIconPack, renderIcon } from '../../../theme/iconPacks';
import { useRailTooltip, railTooltipSide } from './Tooltip';
import { readNavSide } from '../../../theme/useNavSide';
import { titleBarBottom } from '../../ui/titleBarBottom';
import { railPopupAnchorFor, type RailPopupPos } from './railPopupAnchor';
import { RAIL_MENU_SURFACE } from './railMenuSurface';

interface PresetMenuProps {
  onSavePreset: (name: string) => Promise<boolean>;
  onLoadPreset: (id: string) => Promise<boolean>;
  onListPresets: () => Promise<{ id: string; name: string; createdAt: string }[]>;
  onDeletePreset: (id: string) => Promise<boolean>;
  onSaveNow?: () => void;
}

/** The panel's width, in px. */
const PANEL_W = 240;

export function PresetMenu({ onSavePreset, onLoadPreset, onListPresets, onDeletePreset, onSaveNow }: PresetMenuProps) {
  const { t } = useI18n();
  const { pack } = useIconPack();
  const [open, setOpen] = useState(false);
  // Same bubble as every other button in the rail — a native `title` beside them
  // reads as an unfinished control (field 2026-09-15).
  const tip = useRailTooltip(railTooltipSide());
  const [presets, setPresets] = useState<{ id: string; name: string; createdAt: string }[]>([]);
  const [newName, setNewName] = useState('');
  const [saving, setSaving] = useState(false);
  /**
   * The one line this menu speaks with. It carries its TONE, because the two
   * kinds of news do not deserve the same lifetime: a confirmation may fade,
   * a failure may not — a message that erases itself is how "it did nothing"
   * and "it failed" end up looking the same.
   */
  const [feedback, setFeedback] = useState<{ text: string; ok: boolean } | null>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  /** The fade timer, so it never outlives the menu or a second message. */
  const fade = useRef<number | null>(null);

  useEffect(() => () => { if (fade.current !== null) window.clearTimeout(fade.current); }, []);





  // Anchor the popup with a fixed position derived from the button rect so it can be
  // portaled to <body> — otherwise it stays trapped in the NavBar stacking context and
  // renders BEHIND canvas widgets (incl. a maximized/fullscreen one) and the chat rail.
  const [pos, setPos] = useState<RailPopupPos | null>(null);
  const calcPos = useCallback(() => {
    if (!btnRef.current) return;
    // Off the rail, on the board's side, whatever edge it is docked to
    // (railPopupAnchor): on a top rail it used to rise over the title bar.
    setPos(railPopupAnchorFor(btnRef.current, readNavSide(), PANEL_W, titleBarBottom()));
  }, []);

  useEffect(() => {
    if (!open) return;
    // 🪤 pointerdown, not mousedown: the canvas pan calls preventDefault() on
    // its pointerdown, which suppresses the compatibility mouse events — so a
    // click on the plane, the one place you click to dismiss this, never
    // reached the listener (field 2026-08-29).
    const handleClick = (e: PointerEvent) => {
      if (popupRef.current && !popupRef.current.contains(e.target as Node) && btnRef.current && !btnRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', handleClick, true);
    // Keep the fixed popup glued to the button while the rail scrolls/animates or the
    // window resizes.
    const reposition = () => calcPos();
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      document.removeEventListener('pointerdown', handleClick, true);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [open, calcPos]);

  const refresh = async () => { setPresets(await onListPresets()); };
  const toggle = async () => { if (!open) { await refresh(); calcPos(); } setOpen(v => !v); };

  /**
   * 🚨 Every operation here answers with a boolean and only one of them was
   * ever read, in the success direction alone. A preset that failed to save,
   * to load or to delete did EXACTLY what a working one does from the outside:
   * nothing visible. A control with no observable effect reads as a dead
   * control, and this menu had four of them.
   */
  const say = (text: string, ok: boolean) => {
    if (fade.current !== null) window.clearTimeout(fade.current);
    fade.current = null;
    setFeedback({ text, ok });
    // Only the good news fades. A failure stays until the next attempt.
    if (ok) fade.current = window.setTimeout(() => { fade.current = null; setFeedback(null); }, 2000);
  };
  const showSaved = () => say(t('shell.preset_saved'), true);

  const handleSave = async () => {
    if (!newName.trim()) return;
    setSaving(true);
    // `onSavePreset` is contracted to resolve to a verdict, but a rejection
    // here used to leave `saving` true forever — a button greyed out for the
    // life of the menu, which is the same screen as "still working".
    let ok = false;
    try {
      ok = await onSavePreset(newName.trim());
    } catch (err) {
      console.error('[PresetMenu] save threw:', err);
    } finally {
      setSaving(false);
    }
    if (!ok) { say(t('shell.preset_save_failed'), false); return; }
    setNewName('');
    showSaved();
    await refresh();
  };

  const handleLoad = async (id: string) => {
    let ok = false;
    try {
      ok = await onLoadPreset(id);
    } catch (err) {
      console.error('[PresetMenu] load threw:', err);
    }
    // The menu closes on success only: closing on a failure takes the sentence
    // away with it.
    if (ok) setOpen(false);
    else say(t('shell.preset_load_failed'), false);
  };

  const handleDelete = async (id: string) => {
    let ok = false;
    try {
      ok = await onDeletePreset(id);
    } catch (err) {
      console.error('[PresetMenu] delete threw:', err);
    }
    if (!ok) { say(t('shell.preset_delete_failed'), false); return; }
    await refresh();
  };

  return (
    <div style={{ position: 'relative' }}>
      <button ref={btnRef} onClick={toggle} aria-label={t('shell.preset_title')} style={{
        width: '36px', height: '36px', borderRadius: '8px',
        background: open ? 'var(--nav-btn-active)' : 'transparent',
        border: `1px solid ${open ? 'var(--border-subtle)' : 'transparent'}`,
        color: open ? 'var(--text-secondary)' : 'var(--text-muted)',
        cursor: 'pointer', fontSize: '15px',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        transition: 'all 200ms ease-out',
      }}
        onMouseEnter={e => { e.currentTarget.style.background = 'var(--nav-btn-hover)'; e.currentTarget.style.color = 'var(--text-primary)'; tip.show(e, t('shell.preset_title')); }}
        onMouseLeave={e => { e.currentTarget.style.background = open ? 'var(--nav-btn-active)' : 'transparent'; e.currentTarget.style.color = open ? 'var(--text-secondary)' : 'var(--text-muted)'; tip.hide(); }}
      >{renderIcon('sys-preset', '◫', pack)}</button>
      {tip.node}

      {open && pos && createPortal(
        <div ref={popupRef} style={{
          position: 'fixed', left: pos.left, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxHeight,
          overflowY: 'auto', width: PANEL_W,
          // Drawn as a window of the theme (surface, blur, shadow): under Glass
          // it is glass like the windows, opaque elsewhere and in light mode.
          ...RAIL_MENU_SURFACE,
          border: '1px solid var(--border-subtle)',
          borderRadius: '10px', padding: '10px', zIndex: 999999,
          display: 'flex', flexDirection: 'column', gap: '8px',
        }}>
          <div style={{ fontSize: '10px', letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ flex: 1 }}>{t('shell.preset_title')}</span>
            {onSaveNow && (
              <button onClick={() => { onSaveNow(); showSaved(); }} title={t('shell.preset_save_now')} style={{
                padding: '2px 6px', borderRadius: '4px', cursor: 'pointer', fontSize: '10px',
                background: 'rgba(0,229,118,0.08)', border: '1px solid rgba(0,229,118,0.25)', color: 'hsla(160,60%,60%,1)',
              }}>💾</button>
            )}
          </div>
          {feedback && (
            <div
              data-preset-feedback={feedback.ok ? 'ok' : 'failed'}
              style={{
                fontSize: '10px', padding: '2px 6px', borderRadius: '4px',
                color: feedback.ok ? 'var(--accent-success-text)' : 'var(--accent-danger-text)',
                background: feedback.ok ? 'var(--accent-success-bg)' : 'var(--accent-danger-bg)',
              }}
            >{feedback.text}</div>
          )}
          {presets.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '200px', overflowY: 'auto' }}>
              {presets.map(p => (
                <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '5px 8px', borderRadius: '6px', background: 'var(--bg-void)', border: '1px solid var(--border-subtle)' }}>
                  <span onClick={() => { void handleLoad(p.id); }} style={{ flex: 1, fontSize: '12px', color: 'var(--text-primary)', cursor: 'pointer', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={p.name}>{p.name}</span>
                  <button onClick={() => { void handleDelete(p.id); }} style={{ padding: '1px 4px', borderRadius: '3px', cursor: 'pointer', fontSize: '10px', background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-muted)' }} title={t('shell.preset_delete')}>✕</button>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', textAlign: 'center', padding: '8px 0' }}>{t('shell.preset_empty')}</div>
          )}
          <div style={{ display: 'flex', gap: '4px' }}>
            <input type="text" placeholder={t('shell.preset_name')} value={newName} onChange={e => setNewName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void handleSave(); }} style={{ flex: 1, padding: '5px 8px', borderRadius: '6px', fontSize: '11px', background: 'var(--bg-void)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)', outline: 'none' }} />
            <button onClick={() => { void handleSave(); }} disabled={!newName.trim() || saving} style={{ padding: '5px 10px', borderRadius: '6px', cursor: 'pointer', fontSize: '11px', background: 'color-mix(in srgb, var(--accent-violet, #7c4dff) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--accent-violet, #7c4dff) 30%, transparent)', color: 'var(--accent-violet, #7c4dff)', opacity: !newName.trim() || saving ? 0.4 : 1 }}>+</button>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

