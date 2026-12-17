// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useNotesNotices — what the notes app says when something goes wrong.
 *
 * Every failure here used to arrive as `alert()`: a modal that stops the app,
 * steals the focus mid-sentence, and can only be read one at a time. It was
 * still better than the alternative it replaced — silence — but it punishes the
 * user for the app's problem.
 *
 * The rules this encodes:
 *   - an ERROR stays until it is dismissed. An error that fades is an error the
 *     user did not read, and we are back to the silence;
 *   - anything else fades on its own — a receipt does not need acknowledging;
 *   - nothing blocks. The note stays editable while the notice is on screen.
 *
 * @module components/widgets/notes/useNotesNotices
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

export type NoticeKind = 'error' | 'info';

export interface NotesNotice {
  id: number;
  kind: NoticeKind;
  message: string;
}

/** How long a non-error notice stays before it fades. */
export const NOTICE_TTL_MS = 6000;

/**
 * The most notices shown at once. Older ones drop off the top rather than
 * pushing the note off the screen; the console keeps the full history.
 */
export const NOTICE_MAX = 4;

export interface NotesNoticesApi {
  notices: NotesNotice[];
  /** Shows a notice. Errors stay until dismissed; the rest fade. */
  notify: (kind: NoticeKind, message: string) => void;
  dismiss: (id: number) => void;
}

/**
 * Holds the notices the notes app is currently showing.
 *
 * @returns The list, and the two ways it changes
 */
export function useNotesNotices(): NotesNoticesApi {
  const [notices, setNotices] = useState<NotesNotice[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
    setNotices(prev => prev.filter(n => n.id !== id));
  }, []);

  const notify = useCallback((kind: NoticeKind, message: string) => {
    if (!message) return;
    const id = nextId.current++;
    setNotices(prev => [...prev, { id, kind, message }].slice(-NOTICE_MAX));
    if (kind !== 'error') {
      timers.current.set(id, setTimeout(() => {
        timers.current.delete(id);
        setNotices(prev => prev.filter(n => n.id !== id));
      }, NOTICE_TTL_MS));
    }
  }, []);

  // Timers outlive the widget otherwise, and fire into a dead component.
  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending.values()) clearTimeout(timer);
      pending.clear();
    };
  }, []);

  return { notices, notify, dismiss };
}

/**
 * The notifier, for the components too deep to be handed one.
 *
 * The tree rows, the inspector and the spine panel all report failures and sit
 * four or five levels down; threading a prop through every one of them would be
 * the kind of noise that eventually makes someone reach for `alert()` again.
 */
const NotifyContext = createContext<NotesNoticesApi['notify'] | null>(null);

export const NotesNoticeProvider = NotifyContext.Provider;

/**
 * The app's notifier.
 *
 * @returns notify(kind, message) — falls back to the console when a component
 *          is mounted outside the provider, which is a wiring mistake rather
 *          than a user-facing failure, but must still not vanish
 */
export function useNotify(): NotesNoticesApi['notify'] {
  const notify = useContext(NotifyContext);
  return notify ?? ((kind, message) => {
    if (kind === 'error') console.error(`[NotesApp] (no notice bar) ${message}`);
    else console.info(`[NotesApp] (no notice bar) ${message}`);
  });
}
