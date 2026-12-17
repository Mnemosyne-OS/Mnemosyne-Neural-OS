// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoQuickAdd — a task in one line, from anywhere on the board.
 *
 * Opened from the distance view, where the composer at the foot of the widget
 * is three screen pixels tall and unusable. So the composer is not shrunk, it
 * is REPLACED: a dialog **portalled out of the canvas**, which is what makes it
 * readable — everything inside the plane is painted at the board's zoom, and the
 * portal is not in the plane (the same trick as the vault creation dialog and
 * the vault menu of the far view).
 *
 * It asks two things and nothing else: the text, and which list it goes to. The
 * list is pre-set to the one the window is showing, so the common case is type,
 * Enter, done — and the other lists are one click away as chips wearing their
 * own colour, the colour their tab and their card already carry.
 *
 * 🚨 Nothing is written from here. It hands `(list, text)` up and the widget
 * calls the store, so the rule that a mutation before the first read writes
 * nothing stays in one place. It closes only when the parent says the write
 * happened: a dialog that vanished on a failed save would be the failure with an
 * animation.
 *
 * Pure and `t`-injected like the other far pieces: no store, no hooks beyond
 * its own draft, so it can be asserted without a canvas under it.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Plus, X } from 'lucide-react';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import type { TodoCategory } from './todoShared';
import { onCapRefused } from './todoActions';

/** Same layer as the vault creation dialog: over the app, under nothing. */
const DIALOG_Z = 9999;

export interface TodoQuickAddProps {
  /** Every list, in tab order, with the name already resolved for display. */
  lists: ReadonlyArray<{ cat: TodoCategory; label: string }>;
  /** The list the window is showing — preselected, so Enter alone is enough. */
  initialKey: string;
  /**
   * Called with the chosen list and the trimmed text. Returns whether the task
   * was written; the dialog closes only on `true`.
   */
  onAdd: (key: string, text: string) => Promise<boolean>;
  onClose: () => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

export default function TodoQuickAdd({
  lists, initialKey, onAdd, onClose, t,
}: TodoQuickAddProps) {
  const panelRef = useRef<HTMLFormElement | null>(null);
  const [text, setText] = useState('');
  // Falls back to the first list when the preset one is gone: a list can be
  // deleted while its tab is on screen, and a chip strip with nothing pressed
  // would write to a list that does not exist.
  const [key, setKey] = useState(() =>
    lists.some(l => l.cat.key === initialKey) ? initialKey : (lists[0]?.cat.key ?? initialKey));
  const [busy, setBusy] = useState(false);
  // The person's cap refused the add (doc 221): the dialog stays open, as on
  // any failure, and says why instead of sitting there silent.
  const [capRefused, setCapRefused] = useState(false);
  useEffect(() => onCapRefused(() => setCapRefused(true)), []);

  // Pointerdown on the backdrop, or Escape — the house rule, not a copy of it.
  useDismissOnOutside(true, onClose, [panelRef]);

  const ready = text.trim().length > 0 && !busy;

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!ready) return;
    setBusy(true);
    setCapRefused(false);
    const ok = await onAdd(key, text.trim());
    setBusy(false);
    if (ok) onClose();
  };

  const chosen = lists.find(l => l.cat.key === key);
  const accent = chosen?.cat.color ?? 'var(--accent)';

  // PORTALED to body: on the canvas plane, a transformed ancestor turns
  // `position: fixed` into plane-relative placement, and the whole point is to
  // come up at screen size however far away the board is.
  return createPortal(
    <div
      data-testid="todo-quick-add-backdrop"
      // The canvas pan would otherwise take this press as the start of a drag.
      onPointerDown={e => e.stopPropagation()}
      style={{
        position: 'fixed', inset: 0, zIndex: DIALOG_Z,
        background: 'var(--overlay-scrim, rgba(0, 0, 0, 0.5))', backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      <form
        ref={panelRef}
        role="dialog"
        aria-label={t('todo.far.quickTitle')}
        data-testid="todo-quick-add"
        onSubmit={submit}
        style={{
          width: 'min(420px, calc(100vw - 32px))',
          boxSizing: 'border-box',
          padding: 20,
          display: 'flex', flexDirection: 'column', gap: 14,
          background: 'var(--bg-panel)',
          border: '1px solid var(--border-subtle)',
          borderRadius: 14,
          boxShadow: 'var(--shadow-widget)',
          fontFamily: 'var(--font-family)',
          color: 'var(--text-primary)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ flex: 1, fontSize: 14, fontWeight: 600 }}>{t('todo.far.quickTitle')}</div>
          <button
            type="button"
            onClick={onClose}
            title={t('todo.far.close')}
            aria-label={t('todo.far.close')}
            style={{
              background: 'transparent', border: 'none', padding: 2,
              color: 'var(--text-muted)', cursor: 'pointer', display: 'flex',
            }}
          >
            <X size={16} />
          </button>
        </div>

        <input
          autoFocus
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder={t('todo.far.placeholder')}
          data-testid="todo-quick-add-text"
          style={{
            width: '100%', boxSizing: 'border-box',
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-subtle)', borderRadius: 8,
            padding: '11px 12px', color: 'var(--text-primary)',
            fontSize: 15, outline: 'none', fontFamily: 'inherit',
          }}
          onFocus={e => { e.currentTarget.style.borderColor = accent; }}
          onBlur={e => { e.currentTarget.style.borderColor = 'var(--border-subtle)'; }}
        />

        {/* ── Which list ─────────────────────────────────────────────────
            Chips rather than a select: every list is visible at once, and
            each wears its own colour — from a distance the colour is how the
            tabs are told apart, so the choice here reads the same way. */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={labelStyle}>{t('todo.far.listLabel')}</span>
          <div role="radiogroup" aria-label={t('todo.far.listLabel')} style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {lists.map(({ cat, label }) => {
              const on = cat.key === key;
              return (
                <button
                  key={cat.key}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  data-testid={`todo-quick-add-list-${cat.key}`}
                  onClick={() => setKey(cat.key)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 6,
                    padding: '6px 11px', borderRadius: 999,
                    background: on ? `color-mix(in srgb, ${cat.color} 18%, transparent)` : 'transparent',
                    border: `1px solid ${on ? cat.color : 'var(--border-subtle)'}`,
                    color: on ? cat.color : 'var(--text-secondary)',
                    fontSize: 12, fontWeight: on ? 700 : 500,
                    fontFamily: 'inherit', cursor: 'pointer',
                  }}
                >
                  <span aria-hidden="true" style={{
                    width: 8, height: 8, borderRadius: '50%', background: cat.color, flex: '0 0 auto',
                  }} />
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="submit"
          disabled={!ready}
          data-testid="todo-quick-add-submit"
          style={{
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
            padding: '11px 14px', borderRadius: 9,
            background: ready ? `color-mix(in srgb, ${accent} 18%, transparent)` : 'transparent',
            border: `1px solid ${ready ? accent : 'var(--border-subtle)'}`,
            color: ready ? accent : 'var(--text-muted)',
            fontSize: 12, fontWeight: 700, letterSpacing: '0.08em',
            fontFamily: 'var(--font-mono)', textTransform: 'uppercase',
            cursor: ready ? 'pointer' : 'default',
          }}
        >
          <Plus size={14} />
          {t('todo.far.submit')}
        </button>
        {capRefused && (
          <div role="alert" data-testid="todo-quick-add-cap" style={{ fontSize: 11, color: 'var(--accent-danger)', lineHeight: 1.4 }}>
            {t('todo.assist.capRefused')}
          </div>
        )}
      </form>
    </div>,
    document.body,
  );
}

const labelStyle: CSSProperties = {
  fontSize: 9, fontFamily: 'var(--font-mono)', letterSpacing: '0.14em',
  textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 600,
};
