// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useShortcutRecorder — records a new key combo for one bindable action.
 *
 * Shared by Settings › Shortcuts and the command palette, so the two can never
 * disagree on the rules: a combo needs Ctrl or Alt (a bare key would block
 * typing), Esc cancels, Backspace/Delete clears, and a combo another action
 * already holds is NEVER taken silently: the holder is named and loses its
 * combo only on « Replace » (at use, the first action of the list would win
 * and the other would go dead).
 *
 * @module lib/useShortcutRecorder
 */
import { useEffect, useState } from 'react';
import { ALL_ACTIONS, comboHasModifier, eventToCombo, type Keybindings } from './keybindings';

/** A combination another action already holds, waiting for « Replace » or « Cancel ». */
export interface TakenCombo { id: string; combo: string; otherId: string }

export interface ShortcutRecorder {
  /** The action whose combo is being recorded, or null. */
  recordingId: string | null;
  /** The bare key last pressed while recording, to say under the row. */
  bareKey: string | null;
  /** The pending « already used by » question, or null. */
  taken: TakenCombo | null;
  start: (id: string) => void;
  stop: () => void;
  /** Gives the combo to the recorded action and unbinds its former holder. */
  replaceTaken: () => void;
  cancelTaken: () => void;
}

/**
 * @param bindings The effective bindings the new combo is checked against.
 * @param apply    Persists a full new binding map.
 */
export function useShortcutRecorder(bindings: Keybindings, apply: (next: Keybindings) => void): ShortcutRecorder {
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [bareKey, setBareKey] = useState<string | null>(null);
  const [taken, setTaken] = useState<TakenCombo | null>(null);

  // Capture-phase listener while recording: it runs before the global shortcut
  // hook (and before any focused field), so the combo being recorded is never
  // also triggered. Gone while « Replace / Cancel » is asked, so those two
  // buttons answer the keyboard.
  useEffect(() => {
    if (!recordingId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') { setBareKey(null); setRecordingId(null); return; }
      if (e.key === 'Backspace' || e.key === 'Delete') {
        apply({ ...bindings, [recordingId]: '' });
        setBareKey(null);
        setRecordingId(null);
        return;
      }
      const combo = eventToCombo(e);
      // A modifier pressed alone: the key is still to come.
      if (!combo) return;
      if (!comboHasModifier(combo)) { setBareKey(combo); return; }
      const other = ALL_ACTIONS.find(a => a.id !== recordingId && bindings[a.id] === combo);
      if (other) {
        setTaken({ id: recordingId, combo, otherId: other.id });
        setBareKey(null);
        setRecordingId(null);
        return;
      }
      apply({ ...bindings, [recordingId]: combo });
      setBareKey(null);
      setRecordingId(null);
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [recordingId, bindings, apply]);

  return {
    recordingId,
    bareKey,
    taken,
    start: (id) => { setTaken(null); setBareKey(null); setRecordingId(id); },
    stop: () => { setBareKey(null); setRecordingId(null); },
    replaceTaken: () => {
      if (!taken) return;
      apply({ ...bindings, [taken.otherId]: '', [taken.id]: taken.combo });
      setTaken(null);
    },
    cancelTaken: () => setTaken(null),
  };
}
