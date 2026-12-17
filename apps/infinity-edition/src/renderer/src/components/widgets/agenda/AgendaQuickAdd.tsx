// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaQuickAdd — a new appointment, from anywhere on the board.
 *
 * Opened from the distance view (field 2026-09-26: « une icône + pour ajouter
 * un rdv »), where the composer at the foot of the widget is three screen
 * pixels tall. So the composer is not shrunk, it is brought OUT: a dialog
 * portalled to the body, at screen size however far the board is — the same
 * trick as TodoQuickAdd and the vault creation dialog.
 *
 * ⛔ Not a second form. The composer inside is `AgendaAddForm` itself, with
 * the day preset — every field it knows (end, all day, place, note, repeat,
 * reminder) is here too, and a rule added to the form later holds here without
 * a second copy to forget.
 *
 * 🚨 Nothing is written from here. It hands the finished fields up and the
 * widget calls the store, so the rule that a mutation before the first read
 * writes nothing stays in one place. It closes only when the parent reports
 * the write happened: a dialog that vanished on a failed save would be the
 * failure with an animation.
 *
 * ## Also the EDIT dialog (field 2026-09-26, « modifier marche pas »)
 *
 * « Modifier » on a chip's card used to load the appointment into the
 * composer at the FOOT of the window. On a maximized grid that composer is a
 * screen away from the card, and nothing near the press changed — so the
 * button read as dead, though every line of it ran. An act must happen where
 * the eye is: with `editing` set, this same dialog opens preloaded with the
 * appointment, and the form inside it saves through `onSave`.
 */
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import AgendaAddForm, { type AgendaDraftFields } from './AgendaAddForm';
import type { AgendaEvent } from './agendaShared';

/** Same layer as the vault creation dialog: over the app, under nothing. */
const DIALOG_Z = 9999;

export interface AgendaQuickAddProps {
  /** The day the new appointment is for (YYYY-MM-DD). */
  dayKey: string;
  /** The day, already worded for the title (« samedi 26 septembre »). */
  dayLabel: string;
  defaultAlarmMinutes?: number | null;
  /** Returns whether the appointment was written; the dialog closes only on `true`. */
  onAdd: (fields: AgendaDraftFields) => Promise<boolean>;
  /** A slot pressed on the week/day grid: the new appointment's start and end. */
  presetSlot?: { startAt: number; endAt: number } | null;
  /** The appointment to EDIT, when this is the edit dialog rather than the add one. */
  editing?: AgendaEvent | null;
  /** Returns whether the edit was written; the dialog closes only on `true`. */
  onSave?: (eventId: string, fields: AgendaDraftFields) => Promise<boolean>;
  onClose: () => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

export default function AgendaQuickAdd({
  dayKey, dayLabel, defaultAlarmMinutes, presetSlot = null, onAdd, editing = null, onSave, onClose, t,
}: AgendaQuickAddProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  // The note opens as a pane beside the fields: the dialog widens for it.
  const [noteOpen, setNoteOpen] = useState(false);

  // Pointerdown on the backdrop, or Escape — the house rule, not a copy of it.
  useDismissOnOutside(true, onClose, [panelRef]);

  const handleAdd = async (fields: AgendaDraftFields) => {
    const ok = await onAdd(fields);
    if (ok) onClose();
    return ok;
  };
  const handleSave = async (eventId: string, fields: AgendaDraftFields) => {
    // 🎭 No saver = the edit cannot be written; say so (false) rather than
    // closing over an appointment that did not change.
    const ok = onSave ? await onSave(eventId, fields) : false;
    if (ok) onClose();
    return ok;
  };
  const heading = editing ? t('agenda.edit') : t('agenda.far.add');

  // PORTALED to body: on the canvas plane, a transformed ancestor turns
  // `position: fixed` into plane-relative placement, and the whole point is to
  // come up at screen size however far away the board is.
  return createPortal(
    <div
      data-testid="agenda-quick-add-backdrop"
      // The canvas pan would otherwise take this press as the start of a drag.
      onPointerDown={e => e.stopPropagation()}
      style={{
        position: 'fixed', inset: 0, zIndex: DIALOG_Z,
        background: 'rgba(0, 0, 0, 0.5)', backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-label={heading}
        data-testid="agenda-quick-add"
        data-note-open={noteOpen ? 'true' : 'false'}
        style={{
          // Wide enough for two columns; the form folds to one on its own
          // when the viewport does not allow it. With the note open, wide
          // enough for the fields AND the note side by side.
          width: noteOpen ? 'min(1180px, calc(100vw - 48px))' : 'min(820px, calc(100vw - 48px))',
          // Field 2026-10-23, « optimise l'ajout »: the dialog is as tall as
          // what it shows, and an open note widens it rather than lengthening
          // it. Taller than the viewport, it scrolls.
          // 🪤 The dock sits over the board on one of its edges: 72 px kept
          // above and below the dialog so its foot never slides under it
          // (field 2026-10-23, the buttons were half behind the dock).
          maxHeight: 'calc(100vh - 144px)', overflowY: 'auto',
          boxSizing: 'border-box',
          display: 'flex', flexDirection: 'column',
          background: 'var(--bg-panel)',
          border: '1px solid var(--border-subtle)',
          borderRadius: 14,
          boxShadow: 'var(--shadow-widget)',
          fontFamily: 'var(--font-family)',
          color: 'var(--text-primary)',
          // 🪤 Not `overflow: hidden` — it came AFTER `overflowY: auto` in
          // this object and won, so a dialog taller than the viewport could
          // not scroll (found in a test's received value, not on screen).
          overflowX: 'hidden',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '16px 20px 10px' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div data-testid="agenda-quick-add-heading" style={{ fontSize: 14, fontWeight: 600 }}>{heading}</div>
            <div data-testid="agenda-quick-add-day" style={{
              fontSize: 11, color: 'var(--text-muted)', marginTop: 2,
              textTransform: 'capitalize',
            }}>
              {dayLabel}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            title={t('agenda.far.close')}
            aria-label={t('agenda.far.close')}
            style={{
              background: 'transparent', border: 'none', padding: 2,
              color: 'var(--text-muted)', cursor: 'pointer', display: 'flex',
            }}
          >
            <X size={16} />
          </button>
        </div>

        <AgendaAddForm
          editing={editing}
          presetDateKey={dayKey}
          presetSlot={presetSlot}
          defaultAlarmMinutes={defaultAlarmMinutes}
          onAdd={handleAdd}
          onSave={handleSave}
          onCancelEdit={onClose}
          onNoteOpenChange={setNoteOpen}
          wide
        />
      </div>
    </div>,
    document.body,
  );
}
