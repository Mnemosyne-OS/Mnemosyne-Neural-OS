// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoListsPanel — the lists themselves: name them, colour them, order them,
 * add one, remove one.
 *
 * It replaces the task list inside the widget rather than floating over it: at
 * 350px wide there is no room for a dialog, and a panel that takes the body
 * keeps the tab strip above it visible — the thing being edited stays on screen
 * while it is edited.
 *
 * 🚨 A LIST IS NEVER DELETED WITH TASKS IN IT. The button is disabled and says
 * how many are inside; emptying it stays a gesture the person makes. The three
 * original lists cannot be removed at all — their tasks are the fields that
 * make the file readable — and the button says that too instead of vanishing.
 *
 * 🚨 A CLEARED NAME IS NOT AN EMPTY NAME. Blanking one of the three originals
 * gives it back its localised default (so a French install shows the French
 * word); blanking a custom list is refused, because a tab with no name is not a
 * state worth being able to reach.
 *
 * It also holds the standing choice about pinned cards, because this is where a
 * person comes to change how the widget behaves — a choice made once in a
 * dialog and reachable nowhere else is a choice that cannot be undone.
 */
import { useState, useRef, useEffect } from 'react';
import { Plus, Trash2, ChevronLeft, ChevronRight, GripVertical, X } from 'lucide-react';
import {
  CAT_COLORS, catColorAt, catLabel, isBuiltinKey, type TodoCategory, type TabKey,
} from './todoShared';
import { useDropZone, anchorAt, startRowDrag, type DropAnchor } from './todoDragDrop';
import type { DeleteCategoryResult } from './todoActions';
import type { PinOnDone } from './todoPinOffer';
import { useConfirmDonePref, writeConfirmDone } from './todoUndo';

export interface TodoListsPanelProps {
  categories: readonly TodoCategory[];
  /** How many tasks each list holds, by key. A key with no entry holds none. */
  counts: Record<string, number>;
  pinOnDone: PinOnDone;
  onSetPinOnDone: (value: PinOnDone) => void;
  /** Whether the widget keeps a readable copy of the backlog in its own vault. */
  vaultMirror: boolean;
  onSetVaultMirror: (on: boolean) => void;
  /** Cards on the board whose task is already finished. */
  doneOnBoard: number;
  /** Take those off the board now. */
  onUnpinCompleted: () => void;
  onAdd: (label: string, color: string) => void;
  onEdit: (key: TabKey, fields: { label?: string; color?: string }) => void;
  onDelete: (key: TabKey) => Promise<DeleteCategoryResult>;
  onReorder: (key: TabKey, dir: -1 | 1) => void;
  /** Dropped in the gap next to `anchorKey` — the grip's gesture. */
  onMoveNear: (key: TabKey, anchorKey: TabKey, before: boolean) => void;
  onClose: () => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

const ROW: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 6,
};

const INPUT: React.CSSProperties = {
  flex: 1, minWidth: 0,
  background: 'var(--bg-surface)',
  border: '1px solid var(--border-subtle)',
  borderRadius: 6,
  padding: '5px 8px',
  fontSize: 11,
  color: 'var(--text-primary)',
  outline: 'none',
};

const ICON_BTN: React.CSSProperties = {
  background: 'transparent', border: 'none', padding: 3,
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  color: 'var(--text-muted)', cursor: 'pointer',
};

function Swatches({ value, onPick }: { value: string; onPick: (c: string) => void }) {
  return (
    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', padding: '2px 0 4px' }}>
      {CAT_COLORS.map(c => (
        <button
          key={c}
          type="button"
          onClick={() => onPick(c)}
          title={c}
          aria-label={c}
          style={{
            width: 13, height: 13, borderRadius: '50%', padding: 0,
            background: c,
            border: value === c ? '2px solid var(--text-primary)' : '1px solid var(--border-active)',
            boxSizing: 'border-box', cursor: 'pointer',
            transform: value === c ? 'scale(1.15)' : 'none',
          }}
        />
      ))}
    </div>
  );
}

export default function TodoListsPanel({
  categories, counts, pinOnDone, onSetPinOnDone, vaultMirror, onSetVaultMirror,
  doneOnBoard, onUnpinCompleted,
  onAdd, onEdit, onDelete, onReorder, onMoveNear, onClose, t,
}: TodoListsPanelProps) {
  // One open swatch row at a time; '' = none, 'new' = the composer's.
  const [paletteFor, setPaletteFor] = useState<string>('');
  const [newLabel, setNewLabel] = useState('');
  const [newColor, setNewColor] = useState<string>(catColorAt(0));
  const [notice, setNotice] = useState<string | null>(null);
  const confirmDone = useConfirmDonePref();

  // ── Dragging a row ─────────────────────────────────────────────────────────
  //
  // 🪤 Only the GRIP starts the drag, and a row is `draggable` only while the
  // grip is held: a permanently draggable row makes its name field unselectable
  // — Chromium hands the gesture to the drag instead of the caret, and renaming
  // a list becomes impossible to do with the mouse.
  const [armed, setArmed] = useState<string>('');
  const dragRef = useRef<string | null>(null);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [dropGap, setDropGap] = useState<DropAnchor | null>(null);
  const [zoneEl, setZoneEl] = useState<HTMLDivElement | null>(null);

  const endDrag = () => {
    dragRef.current = null;
    setArmed('');
    setDragKey(null);
    setDropGap(null);
  };

  // 🚨 `onMouseUp` on the grip alone only disarms a press that is RELEASED ON
  // THE GRIP. Plain mouse events get no implicit capture: a press that starts
  // there and is released even a few pixels away (the icon is 12px) lands its
  // mouseup on a NEIGHBOUR instead, and that neighbour has no listener — armed
  // stays true with no drag ever having started. The row then stays
  // `draggable` outside any gesture the grip comment above is guarding
  // against, which is the exact failure this file exists to prevent: the next
  // plain click-drag on the rename input starts an HTML5 drag instead of
  // placing a caret. A window-level listener sees every release regardless of
  // where it lands, the same fix `endDrag` already gives a REAL drag via
  // `dragend`; this is its counterpart for a press that never became one.
  useEffect(function disarmOnMouseUp() {
    if (!armed) return;
    const disarm = () => setArmed('');
    window.addEventListener('mouseup', disarm);
    return () => window.removeEventListener('mouseup', disarm);
  }, [armed]);

  useDropZone(zoneEl, {
    enabled: () => dragRef.current !== null,
    autoScroll: true,
    onOver: e => setDropGap(anchorAt(e, 'data-cat-key')),
    onLeave: () => setDropGap(null),
    onDrop: e => {
      const key = dragRef.current;
      const anchor = anchorAt(e, 'data-cat-key');
      endDrag();
      if (key && anchor && anchor.id !== key) onMoveNear(key, anchor.id, anchor.before);
    },
  });

  const submitNew = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newLabel.trim();
    if (!label) return;
    onAdd(label, newColor);
    setNewLabel('');
    setPaletteFor('');
  };

  const remove = async (key: TabKey) => {
    const result = await onDelete(key);
    if (result === 'ok') { setNotice(null); return; }
    setNotice(t(`todo.lists.delete_${result}`));
  };

  const prefBtn = (value: PinOnDone, label: string) => (
    <button
      key={value}
      type="button"
      onClick={() => onSetPinOnDone(value)}
      aria-pressed={pinOnDone === value}
      style={{
        flex: 1,
        background: pinOnDone === value ? 'color-mix(in srgb, var(--accent) 14%, transparent)' : 'transparent',
        border: `1px solid ${pinOnDone === value ? 'var(--accent)' : 'var(--border-subtle)'}`,
        color: pinOnDone === value ? 'var(--accent)' : 'var(--text-muted)',
        fontSize: 9, fontFamily: 'var(--font-mono)', letterSpacing: '0.06em',
        padding: '5px 6px', borderRadius: 6, cursor: 'pointer',
      }}
    >
      {label.toUpperCase()}
    </button>
  );

  return (
    <div ref={setZoneEl} style={{
      flex: 1, overflowY: 'auto', padding: 12,
      display: 'flex', flexDirection: 'column', gap: 10,
    }}>
      <div style={{ ...ROW, justifyContent: 'space-between' }}>
        <span style={{
          fontSize: 9, fontFamily: 'var(--font-mono)', letterSpacing: '0.14em',
          textTransform: 'uppercase', color: 'var(--text-muted)',
        }}>
          {t('todo.lists.title')}
        </span>
        <button type="button" onClick={onClose} style={ICON_BTN}
          title={t('todo.lists.back')} aria-label={t('todo.lists.back')}>
          <X size={13} />
        </button>
      </div>

      {categories.map((cat, i) => (
        <ListRow key={cat.key} cat={cat} i={i} categories={categories} counts={counts} dropGap={dropGap} dragKey={dragKey}
          armed={armed} setArmed={setArmed} dragRef={dragRef} setDragKey={setDragKey} endDrag={endDrag}
          paletteFor={paletteFor} setPaletteFor={setPaletteFor} remove={remove} onEdit={onEdit} onReorder={onReorder} t={t} />
      ))}

      {notice && (
        <div style={{ fontSize: 9, fontFamily: 'var(--font-mono)', color: 'var(--accent-danger)' }}>
          {notice}
        </div>
      )}

      <form onSubmit={submitNew} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <div style={ROW}>
          <button
            type="button"
            onClick={() => setPaletteFor(paletteFor === 'new' ? '' : 'new')}
            title={t('todo.lists.color')}
            aria-label={t('todo.lists.color')}
            style={{
              width: 14, height: 14, borderRadius: '50%', padding: 0, flexShrink: 0,
              background: newColor, border: '1px solid var(--border-active)', cursor: 'pointer',
            }}
          />
          <input
            type="text"
            value={newLabel}
            onChange={e => setNewLabel(e.target.value)}
            placeholder={t('todo.lists.namePlaceholder')}
            aria-label={t('todo.lists.add')}
            style={INPUT}
          />
          <button
            type="submit"
            disabled={!newLabel.trim()}
            title={t('todo.lists.add')}
            aria-label={t('todo.lists.add')}
            style={{
              ...ICON_BTN,
              color: newLabel.trim() ? 'var(--accent)' : 'var(--text-muted)',
              cursor: newLabel.trim() ? 'pointer' : 'default',
            }}
          >
            <Plus size={13} />
          </button>
        </div>
        {paletteFor === 'new' && (
          <div style={{ paddingLeft: 20 }}>
            <Swatches value={newColor} onPick={c => { setNewColor(c); setPaletteFor(''); }} />
          </div>
        )}
      </form>

      <div style={{ height: 1, background: 'var(--border-subtle)', margin: '2px 0' }} />

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span style={{
          fontSize: 9, fontFamily: 'var(--font-mono)', letterSpacing: '0.14em',
          textTransform: 'uppercase', color: 'var(--text-muted)',
        }}>
          {t('todo.lists.onDone.title')}
        </span>
        <div style={{ display: 'flex', gap: 5 }}>
          {prefBtn('ask', t('todo.lists.onDone.ask'))}
          {prefBtn('always', t('todo.lists.onDone.always'))}
          {prefBtn('never', t('todo.lists.onDone.never'))}
        </div>
        {/* 🚨 The choice above only ever spoke about the NEXT completion. The
            cards a person is looking at were finished before they set it, so
            the board itself is offered here — with its real count, and nothing
            when there is nothing to sweep. */}
        {doneOnBoard > 0 && (
          <button
            type="button"
            onClick={onUnpinCompleted}
            style={{
              background: 'transparent',
              border: '1px solid var(--border-subtle)',
              color: 'var(--text-secondary)',
              fontSize: 9, fontFamily: 'var(--font-mono)', letterSpacing: '0.06em',
              padding: '6px 8px', borderRadius: 6, cursor: 'pointer', textAlign: 'left',
            }}
            onMouseEnter={e => { e.currentTarget.style.color = 'var(--text-primary)'; }}
            onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-secondary)'; }}
          >
            {t('todo.lists.onDone.applyNow', { count: doneOnBoard }).toUpperCase()}
          </button>
        )}
        <span style={{ fontSize: 9, lineHeight: 1.4, color: 'var(--text-muted)' }}>
          {t('todo.lists.onDone.hint')}
        </span>
      </div>

      <div style={{ height: 1, background: 'var(--border-subtle)', margin: '2px 0' }} />

      {/* The « ask before ticking » choice. Its « don't ask again » box lives in
          a dialog seen once, so the way back is HERE (todoUndo). */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span style={{
          fontSize: 9, fontFamily: 'var(--font-mono)', letterSpacing: '0.14em',
          textTransform: 'uppercase', color: 'var(--text-muted)',
        }}>
          {t('todo.confirmDone.settingTitle')}
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={confirmDone}
          data-testid="todo-confirm-done-switch"
          onClick={() => writeConfirmDone(!confirmDone)}
          style={{
            background: confirmDone ? 'color-mix(in srgb, var(--accent) 14%, transparent)' : 'transparent',
            border: `1px solid ${confirmDone ? 'var(--accent)' : 'var(--border-subtle)'}`,
            color: confirmDone ? 'var(--accent)' : 'var(--text-muted)',
            fontSize: 9, fontFamily: 'var(--font-mono)', letterSpacing: '0.06em',
            padding: '6px 8px', borderRadius: 6, cursor: 'pointer', textAlign: 'left',
          }}
        >
          {t(confirmDone ? 'todo.confirmDone.settingOn' : 'todo.confirmDone.settingOff').toUpperCase()}
        </button>
        <span style={{ fontSize: 9, lineHeight: 1.4, color: 'var(--text-muted)' }}>
          {t('todo.confirmDone.settingHint')}
        </span>
      </div>

      <div style={{ height: 1, background: 'var(--border-subtle)', margin: '2px 0' }} />

      {/* The widget's own vault. 🚨 OFF by default and switched HERE rather than
          buried in a dialog: it writes a real file into the person's vault and
          registers a folder for watching, and turning on a To-do does not say
          "and index my backlog into my memory" (the doc 86 §19 rule). The hint
          says what it costs and what it buys, because a switch whose effect
          nobody can predict is a switch nobody touches. */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span style={{
          fontSize: 9, fontFamily: 'var(--font-mono)', letterSpacing: '0.14em',
          textTransform: 'uppercase', color: 'var(--text-muted)',
        }}>
          {t('todo.lists.mirror.title')}
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={vaultMirror}
          onClick={() => onSetVaultMirror(!vaultMirror)}
          style={{
            background: vaultMirror ? 'color-mix(in srgb, var(--accent) 14%, transparent)' : 'transparent',
            border: `1px solid ${vaultMirror ? 'var(--accent)' : 'var(--border-subtle)'}`,
            color: vaultMirror ? 'var(--accent)' : 'var(--text-muted)',
            fontSize: 9, fontFamily: 'var(--font-mono)', letterSpacing: '0.06em',
            padding: '6px 8px', borderRadius: 6, cursor: 'pointer', textAlign: 'left',
          }}
        >
          {t(vaultMirror ? 'todo.lists.mirror.on' : 'todo.lists.mirror.off').toUpperCase()}
        </button>
        <span style={{ fontSize: 9, lineHeight: 1.4, color: 'var(--text-muted)' }}>
          {t('todo.lists.mirror.hint')}
        </span>
      </div>
    </div>
  );
}

interface ListRowProps {
  cat: TodoCategory;
  i: number;
  categories: readonly TodoCategory[];
  counts: Record<string, number>;
  dropGap: DropAnchor | null;
  dragKey: string | null;
  armed: string;
  setArmed: (key: string) => void;
  dragRef: React.MutableRefObject<string | null>;
  setDragKey: (key: string | null) => void;
  endDrag: () => void;
  paletteFor: string;
  setPaletteFor: (key: string) => void;
  remove: (key: TabKey) => Promise<void>;
  onEdit: TodoListsPanelProps['onEdit'];
  onReorder: TodoListsPanelProps['onReorder'];
  t: TodoListsPanelProps['t'];
}

/**
 * One list: its grip, colour, name, count, order arrows and delete, then its
 * swatches when open. A built-in list or one with tasks says why it cannot go.
 */
function ListRow({
  cat, i, categories, counts, dropGap, dragKey, armed, setArmed, dragRef, setDragKey, endDrag,
  paletteFor, setPaletteFor, remove, onEdit, onReorder, t,
}: ListRowProps) {
  const count = counts[cat.key] ?? 0;
  const builtin = isBuiltinKey(cat.key);
  const canDelete = !builtin && count === 0;
  const why = builtin
    ? t('todo.lists.delete_builtin')
    : count > 0 ? t('todo.lists.delete_notEmpty', { count }) : t('todo.lists.delete');
  const edge = dropGap && dropGap.id === cat.key && dragKey !== cat.key
    ? (dropGap.before
      ? { boxShadow: 'inset 0 2px 0 var(--accent)' }
      : { boxShadow: 'inset 0 -2px 0 var(--accent)' })
    : {};
  return (
    <div
      key={cat.key}
      data-cat-key={cat.key}
      draggable={armed === cat.key}
      onDragStart={e => {
        dragRef.current = cat.key;
        setDragKey(cat.key);
        startRowDrag(e, cat.key);
      }}
      onDragEnd={endDrag}
      style={{
        display: 'flex', flexDirection: 'column', gap: 2,
        opacity: dragKey === cat.key ? 0.4 : 1,
        ...edge,
      }}
    >
      <div style={ROW}>
        <span
          onMouseDown={() => setArmed(cat.key)}
          onMouseUp={() => setArmed('')}
          title={t('todo.lists.dragToOrder')}
          aria-hidden="true"
          style={{ display: 'flex', color: 'var(--text-muted)', cursor: 'grab', flexShrink: 0 }}
        >
          <GripVertical size={12} />
        </span>
        <button
          type="button"
          onClick={() => setPaletteFor(paletteFor === cat.key ? '' : cat.key)}
          title={t('todo.lists.color')}
          aria-label={t('todo.lists.color')}
          style={{
            width: 14, height: 14, borderRadius: '50%', padding: 0, flexShrink: 0,
            background: cat.color, border: '1px solid var(--border-active)',
            cursor: 'pointer',
          }}
        />
        <input
          type="text"
          defaultValue={cat.label ?? ''}
          placeholder={catLabel(cat, t)}
          aria-label={t('todo.lists.rename')}
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
          onBlur={e => {
            const value = e.currentTarget.value.trim();
            if (value === (cat.label ?? '')) return;
            onEdit(cat.key, { label: value });
            // A refused blank (a custom list) must not leave the field
            // empty while the tab still shows the old name.
            if (!value && !builtin) e.currentTarget.value = cat.label ?? '';
          }}
          style={INPUT}
        />
        <span style={{
          fontSize: 9, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)',
          fontVariantNumeric: 'tabular-nums', minWidth: 16, textAlign: 'right',
        }}>
          {count}
        </span>
        <button type="button" style={{ ...ICON_BTN, opacity: i === 0 ? 0.3 : 1 }}
          disabled={i === 0}
          onClick={() => onReorder(cat.key, -1)}
          title={t('todo.lists.moveLeft')} aria-label={t('todo.lists.moveLeft')}>
          <ChevronLeft size={12} />
        </button>
        <button type="button"
          style={{ ...ICON_BTN, opacity: i === categories.length - 1 ? 0.3 : 1 }}
          disabled={i === categories.length - 1}
          onClick={() => onReorder(cat.key, 1)}
          title={t('todo.lists.moveRight')} aria-label={t('todo.lists.moveRight')}>
          <ChevronRight size={12} />
        </button>
        <button
          type="button"
          disabled={!canDelete}
          onClick={() => { void remove(cat.key); }}
          title={why}
          aria-label={why}
          style={{
            ...ICON_BTN,
            color: canDelete ? 'var(--text-muted)' : 'var(--text-muted)',
            opacity: canDelete ? 1 : 0.3,
            cursor: canDelete ? 'pointer' : 'default',
          }}
          onMouseEnter={e => { if (canDelete) e.currentTarget.style.color = 'var(--accent-danger)'; }}
          onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-muted)'; }}
        >
          <Trash2 size={12} />
        </button>
      </div>
      {paletteFor === cat.key && (
        <div style={{ paddingLeft: 20 }}>
          <Swatches value={cat.color} onPick={c => { onEdit(cat.key, { color: c }); setPaletteFor(''); }} />
        </div>
      )}
    </div>
  );
}
