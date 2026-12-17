// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CommandPalette — Ctrl+K launcher for widgets, apps and canvas actions.
 *
 * A searchable modal: type to filter, ↑/↓ to move, Enter to run, Esc to close.
 * Each entry shows its assigned keyboard shortcut (if any). The list of entries
 * is supplied by the canvas, which owns the actual action handlers.
 *
 * A bindable entry's shortcut slot is a button: a click records a new combo
 * right here, with the same rules as Settings › Shortcuts (shared recorder):
 * a combo another action holds is named and taken only on « Replace ».
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useI18n } from '../../i18n/useI18n';
import { formatCombo, saveKeybindings, type Keybindings } from '../../lib/keybindings';
import { useShortcutRecorder } from '../../lib/useShortcutRecorder';

const IS_MAC = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);
const NO_BINDINGS: Keybindings = {};

const lineButton: CSSProperties = {
  padding: '3px 10px', borderRadius: 6, fontSize: 11.5, cursor: 'pointer', fontFamily: 'inherit',
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
};

/** A single launchable entry in the palette. */
export interface PaletteEntry {
  id: string;
  icon: string;
  label: string;
  /** Formatted shortcut for display (e.g. 'Ctrl + 1'), or undefined if unbound */
  shortcut?: string;
  /** Whether the target is currently open (shown as a subtle dot) */
  active?: boolean;
  /** The id is a bindable action (lib/keybindings): its shortcut can be set from here. */
  bindable?: boolean;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  entries: PaletteEntry[];
  placeholder: string;
  emptyText: string;
  /** The effective bindings, checked when a combo is recorded here. */
  bindings?: Keybindings;
  /** The label of any action id, to name the holder of a taken combo (it may not be listed, e.g. the palette itself). */
  actionLabel?: (id: string) => string;
}

/**
 * The searchable launcher. The canvas supplies the entries (its actions, the widgets, the other desktops)
 * and owns their handlers. A bindable entry's shortcut can be recorded here.
 */
export default function CommandPalette({ open, onClose, entries, placeholder, emptyText, bindings = NO_BINDINGS, actionLabel }: CommandPaletteProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // Saved bindings fire KEYBINDINGS_CHANGED_EVENT: the canvas reloads and hands new entries back.
  const recorder = useShortcutRecorder(bindings, useCallback((next: Keybindings) => saveKeybindings(next), []));
  const { recordingId, bareKey, taken } = recorder;
  const recorderStop = recorder.stop;
  const recorderCancelTaken = recorder.cancelTaken;

  // A closed palette records nothing and asks nothing.
  useEffect(() => {
    if (!open) { recorderStop(); recorderCancelTaken(); }
    // The two callbacks are fresh each render; `open` is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Back to the search field once a recording ends, so the arrows answer again.
  useEffect(() => {
    if (open && !recordingId) inputRef.current?.focus();
  }, [open, recordingId]);

  // Reset state each time the palette opens, and focus the search field.
  useEffect(() => {
    if (open) {
      setQuery('');
      setSelected(0);
      // rAF so focus lands after the element is mounted/visible
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  // Alphabetical, in the reading language: a list of ~60 names is scanned by
  // its first letter, and the catalogue's own order (system, then dock) meant
  // nothing to the person. Accents and case do not move a name.
  const sorted = useMemo(() => {
    const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
    return [...entries].sort((a, b) => collator.compare(a.label, b.label));
  }, [entries]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter(e => e.label.toLowerCase().includes(q));
  }, [query, sorted]);

  // Keep the selected index in range as the filtered list changes.
  useEffect(() => {
    setSelected(s => Math.min(s, Math.max(0, filtered.length - 1)));
  }, [filtered.length]);

  // Scroll the active row into view as the selection moves.
  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>(`[data-idx="${selected}"]`);
    node?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  if (!open) return null;

  const runAt = (idx: number) => {
    const entry = filtered[idx];
    if (!entry) return;
    onClose();
    // Defer so the palette unmounts before the action mutates the canvas.
    requestAnimationFrame(() => entry.run());
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelected(s => Math.min(filtered.length - 1, s + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelected(s => Math.max(0, s - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      runAt(selected);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <div
      onPointerDown={onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 12000,
        display: 'flex', alignItems: 'flex-start', justifyContent: 'center',
        paddingTop: '14vh',
        background: 'rgba(0,0,0,0.45)',
        backdropFilter: 'blur(2px)',
      }}
    >
      <div
        onPointerDown={e => e.stopPropagation()}
        style={{
          width: 'min(560px, 92vw)',
          maxHeight: '64vh',
          display: 'flex', flexDirection: 'column',
          background: 'var(--bg-panel)',
          border: '1px solid var(--border-subtle)',
          borderRadius: '12px',
          boxShadow: 'var(--shadow-widget, 0 24px 64px rgba(0,0,0,0.5))',
          overflow: 'hidden',
        }}
      >
        {/* Search field */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '12px 14px', borderBottom: '1px solid var(--border-subtle)' }}>
          <span style={{ color: 'var(--text-muted)', fontSize: '14px' }}>⌕</span>
          <input
            ref={inputRef}
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={placeholder}
            style={{
              flex: 1,
              background: 'transparent',
              border: 'none',
              outline: 'none',
              color: 'var(--text-primary)',
              fontSize: '14px',
            }}
          />
        </div>

        {/* Results */}
        <div ref={listRef} style={{ overflowY: 'auto', padding: '6px' }}>
          {filtered.length === 0 ? (
            <div style={{ padding: '24px 12px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '12px' }}>
              {emptyText}
            </div>
          ) : (
            filtered.map((entry, idx) => {
              const isSel = idx === selected;
              const isRecording = recordingId === entry.id;
              const pending = taken?.id === entry.id ? taken : null;
              const keycap: CSSProperties = {
                fontSize: '10px', color: 'var(--text-muted)',
                background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
                borderRadius: '5px', padding: '2px 6px', fontFamily: 'var(--font-family, inherit)',
                whiteSpace: 'nowrap',
              };
              return (
                <div key={entry.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div
                  data-idx={idx}
                  onPointerEnter={() => setSelected(idx)}
                  onClick={() => runAt(idx)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '12px',
                    padding: '9px 12px', borderRadius: '8px', cursor: 'pointer',
                    background: isSel ? 'var(--bg-surface-hover)' : 'transparent',
                    border: `1px solid ${isSel ? 'var(--border-focus)' : 'transparent'}`,
                  }}
                >
                  <span style={{ fontSize: '15px', width: '20px', textAlign: 'center', color: 'var(--text-secondary)' }}>{entry.icon}</span>
                  <span style={{ flex: 1, fontSize: '13px', color: 'var(--text-primary)' }}>{entry.label}</span>
                  {entry.active && (
                    <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--accent-green, #00e676)', flexShrink: 0 }} />
                  )}
                  {entry.bindable ? (
                    <button
                      type="button"
                      data-testid={`palette-shortcut-${entry.id}`}
                      title={t('shortcuts.paletteEdit')}
                      // Focus stays in the search field: the recorder listens on the window.
                      onMouseDown={e => e.preventDefault()}
                      onClick={e => {
                        e.stopPropagation();
                        if (isRecording) recorder.stop(); else recorder.start(entry.id);
                      }}
                      style={{
                        ...keycap,
                        cursor: 'pointer',
                        ...(isRecording
                          ? { background: 'var(--accent)', border: '1px solid var(--accent)', color: 'var(--text-on-accent)' }
                          : {}),
                        // An empty slot shows only on the row under the pointer or the arrows.
                        ...(!isRecording && !entry.shortcut ? { opacity: isSel ? 1 : 0, borderStyle: 'dashed' } : {}),
                      }}
                    >
                      {isRecording ? t('shortcuts.recording') : (entry.shortcut ?? '+')}
                    </button>
                  ) : entry.shortcut && (
                    <kbd style={keycap}>{entry.shortcut}</kbd>
                  )}
                </div>

                {/* Under the row that records: the rule, or the bare key it refused. */}
                {isRecording && (
                  <div
                    role="status"
                    style={{ padding: '0 12px 4px 44px', fontSize: 11.5, lineHeight: 1.5, color: bareKey ? 'var(--accent-warning-text)' : 'var(--text-secondary)' }}
                  >
                    {bareKey
                      ? <><span aria-hidden>⚠ </span>{t('shortcuts.bareKey', { key: formatCombo(bareKey, IS_MAC) })}</>
                      : t('shortcuts.recordingHint')}
                  </div>
                )}

                {/* A combo another action holds: named, taken only on « Replace ». */}
                {pending && (
                  <div
                    role="status"
                    style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '0 12px 4px 44px', fontSize: 11.5, lineHeight: 1.5, color: 'var(--accent-warning-text)' }}
                  >
                    <span style={{ flex: '1 1 200px' }}>
                      {t('shortcuts.takenBy', {
                        combo: formatCombo(pending.combo, IS_MAC),
                        action: actionLabel?.(pending.otherId) ?? entries.find(e => e.id === pending.otherId)?.label ?? pending.otherId,
                      })}
                    </span>
                    <button
                      type="button"
                      onMouseDown={e => e.preventDefault()}
                      onClick={recorder.replaceTaken}
                      style={{ ...lineButton, background: 'var(--accent-soft)', border: '1px solid var(--accent)', color: 'var(--text-primary)' }}
                    >
                      {t('shortcuts.replace')}
                    </button>
                    <button type="button" onMouseDown={e => e.preventDefault()} onClick={recorder.cancelTaken} style={lineButton}>
                      {t('common.cancel')}
                    </button>
                  </div>
                )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
