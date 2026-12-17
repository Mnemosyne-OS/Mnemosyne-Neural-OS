// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * noteDeepLink.test.ts — handing a document to the Notes app.
 *
 * Two things here are load-bearing and neither is obvious from reading the
 * three functions: the extension floor (without it, "read it in Mnemosyne"
 * quietly becomes an Explorer launch) and the fact that the pending path is
 * taken exactly once (without that, every later Notes mount reopens a document
 * nobody asked for).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  OPEN_NOTE_EVENT, NOTE_TARGET_EVENT,
  openNoteInApp, takePendingNote, isOpenableInNotes, resetPendingNoteForTests, planNoteOpen, registerNotesApp,
} from './noteDeepLink';
import { DETACH_NOTE_EVENT } from './noteDeepLink';

let fired: string[];
const record = (e: Event) => fired.push(e.type);

beforeEach(() => {
  resetPendingNoteForTests();
  // Most of this file is the hand-over to a Notes app on the board; the case
  // with none has its own block below.
  registerNotesApp();
  fired = [];
  window.addEventListener(OPEN_NOTE_EVENT, record);
  window.addEventListener(NOTE_TARGET_EVENT, record);
  window.addEventListener(DETACH_NOTE_EVENT, record);
});

afterEach(() => {
  window.removeEventListener(OPEN_NOTE_EVENT, record);
  window.removeEventListener(NOTE_TARGET_EVENT, record);
  window.removeEventListener(DETACH_NOTE_EVENT, record);
});

describe('what Notes can be asked to open', () => {
  it('accepts the extensions its editor renders', () => {
    for (const ok of ['a.md', 'a.MD', 'a.mdx', 'a.txt', 'a.rst', 'a.adoc', 'C:/x/conversation.md']) {
      expect(isOpenableInNotes(ok), ok).toBe(true);
    }
  });

  it('refuses everything else, so nothing is handed to the OS behind the request', () => {
    /**
     * 🚨 The floor that makes this feature what it is. The Notes app, given a
     * `.pdf`, calls the OS default application — so without this check
     * "open it in Mnemosyne" would launch Windows on exactly the files it was
     * asked to keep out of it.
     */
    for (const no of ['a.pdf', 'a.docx', 'a.xlsx', 'a.png', 'a.jsonl', 'a', 'a.md.exe', '']) {
      expect(isOpenableInNotes(no), no).toBe(false);
    }
  });
});

describe('openNoteInApp', () => {
  it('leaves the path waiting for the Notes app, without fronting it for a window of its own', () => {
    // Tony (2026-10-10): « que le widget de la note, sovereign en arrière plan ».
    expect(openNoteInApp('  C:/t/a/conversation.md  ')).toBe(true);
    expect(fired).toEqual([NOTE_TARGET_EVENT]);
    // Trimmed on the way in, so the tab id matches what the tree holds.
    expect(takePendingNote()).toEqual({ path: 'C:/t/a/conversation.md', title: undefined, detached: true });
  });

  it('fronts the Notes app when a tab is asked for', () => {
    openNoteInApp('C:/t/a.md', { detached: false });
    expect(fired).toEqual([OPEN_NOTE_EVENT, NOTE_TARGET_EVENT]);
  });

  it('answers false and raises NOTHING for a file Notes cannot render', () => {
    // 🎭 A caller that gets `false` can say why. Raising the events anyway
    // would reveal the Notes window over the person's work for no reason.
    expect(openNoteInApp('C:/t/report.pdf')).toBe(false);
    expect(openNoteInApp('   ')).toBe(false);
    expect(fired).toEqual([]);
    expect(takePendingNote()).toBeNull();
  });

  it('hands the path over exactly ONCE', () => {
    /**
     * 🚨 The second read must be null. A pending path left set would be picked
     * up by the next Notes mount — a second window, a remount after an edit —
     * and reopen a document nobody asked for, minutes later, out of nowhere.
     */
    openNoteInApp('C:/t/a.md');
    expect(takePendingNote()?.path).toBe('C:/t/a.md');
    expect(takePendingNote()).toBeNull();
    expect(takePendingNote()).toBeNull();
  });

  it('keeps the LAST request when two arrive before anyone reads', () => {
    // Two presses in a row: the person meant the second one.
    openNoteInApp('C:/t/first.md');
    openNoteInApp('C:/t/second.md');
    expect(takePendingNote()?.path).toBe('C:/t/second.md');
  });

  it('answers a mounted listener with the path it is waiting for', () => {
    // The ordering an already-open Notes app sees: the event arrives, and the
    // path is already there to be taken.
    const seen: (string | null)[] = [];
    const consume = () => seen.push(takePendingNote()?.path ?? null);
    window.addEventListener(NOTE_TARGET_EVENT, consume);
    try {
      openNoteInApp('C:/t/a.md');
      expect(seen).toEqual(['C:/t/a.md']);
    } finally {
      window.removeEventListener(NOTE_TARGET_EVENT, consume);
    }
  });

  it('does not throw where there is no window', () => {
    // The pure half is imported by tests and by the bridge; a module that
    // needs a DOM to be imported at all is a module that breaks a suite.
    const real = globalThis.window;
    try {
      // @ts-expect-error — deliberately removing it for this one assertion.
      delete globalThis.window;
      expect(() => openNoteInApp('a.md')).not.toThrow();
      expect(takePendingNote()?.path).toBe('a.md');
    } finally {
      globalThis.window = real;
    }
  });
});

describe('with no Notes app on the board', () => {
  beforeEach(() => resetPendingNoteForTests());

  it('opens the note in a window of its own and leaves the workspace closed', () => {
    const asked: unknown[] = [];
    const take = (e: Event) => asked.push((e as CustomEvent).detail);
    window.addEventListener(DETACH_NOTE_EVENT, take);
    try {
      expect(openNoteInApp('C:/b/test-de-blog.md', { title: 'test de blog' })).toBe(true);
    } finally {
      window.removeEventListener(DETACH_NOTE_EVENT, take);
    }
    expect(fired).toEqual([DETACH_NOTE_EVENT]);
    expect(asked).toEqual([{ path: 'C:/b/test-de-blog.md', title: 'test de blog' }]);
    // 🚨 Nothing left waiting: a Notes app opened later must not reopen it.
    expect(takePendingNote()).toBeNull();
  });

  it('still goes through the Notes app for a tab', () => {
    openNoteInApp('C:/b/a.md', { detached: false });
    expect(fired).toEqual([OPEN_NOTE_EVENT, NOTE_TARGET_EVENT]);
    expect(takePendingNote()?.path).toBe('C:/b/a.md');
  });

  it('counts a Notes app that left as gone, once', () => {
    const leave = registerNotesApp();
    leave();
    leave();
    openNoteInApp('C:/b/a.md');
    expect(fired).toEqual([DETACH_NOTE_EVENT]);
  });
});

describe('the constants', () => {
  it('are the names the canvas and the app actually listen for', () => {
    // 🪤 A mistyped event name is a control that silently does nothing, which
    // is why these are constants and not strings typed twice. `mnemo:open-note`
    // is the one the canvas already listens for — it is not ours to rename.
    expect(OPEN_NOTE_EVENT).toBe('mnemo:open-note');
    expect(NOTE_TARGET_EVENT).toBe('mnemo:open-note-target');
    expect(vi.isMockFunction(record)).toBe(false);
  });
});

describe('the window it asks for', () => {
  it('is a window of its OWN unless a tab is asked for explicitly', () => {
    /**
     * The shape Tony asked for (« affiche la vue détachée »): the document's
     * name on the title bar, its own place on the board. Detached is the
     * DEFAULT, because a default that has to be passed at every call site is
     * a default one call site will forget.
     */
    openNoteInApp('a.md');
    expect(takePendingNote()?.detached).toBe(true);

    openNoteInApp('a.md', {});
    expect(takePendingNote()?.detached).toBe(true);

    // Only an explicit `false` embeds it.
    openNoteInApp('a.md', { detached: false });
    expect(takePendingNote()?.detached).toBe(false);
  });

  it('carries a title, and never an empty one', () => {
    // 🎭 A blank title would put an empty title bar on the window. Absent is
    // absent, and the consumer falls back to the file's own name.
    openNoteInApp('a.md', { title: '  Session 696e7489  ' });
    expect(takePendingNote()?.title).toBe('Session 696e7489');

    openNoteInApp('a.md', { title: '   ' });
    expect(takePendingNote()?.title).toBeUndefined();
  });
});

describe('planNoteOpen', () => {
  const req = (over: Partial<Parameters<typeof planNoteOpen>[0]> = {}) => ({
    path: 'C:/t/a/conversation.md', title: undefined, detached: true, ...over,
  });

  it('REVEALS a file already open as a tab instead of detaching it', () => {
    /**
     * 🚨 THE guard of this path, and the one a component test could not reach.
     * Two editors over one file both autosave, and the one that saves last
     * overwrites the other's paragraph with no merge and no warning — which is
     * why the Notes app's own detach button closes the tab first. From here,
     * "it is already open in this window" is the honest answer.
     */
    expect(planNoteOpen(req(), ['C:/t/a/conversation.md'])).toEqual({ kind: 'tab' });
    // …and a DIFFERENT tab being open changes nothing.
    expect(planNoteOpen(req(), ['C:/t/other.md']).kind).toBe('detach');
    expect(planNoteOpen(req(), []).kind).toBe('detach');
  });

  it('honours an explicit request for a tab', () => {
    expect(planNoteOpen(req({ detached: false }), [])).toEqual({ kind: 'tab' });
  });

  it('names the window with the file when no title was given', () => {
    // A window that opens saying "Note" and renames itself a beat later is
    // worse than one that opens with the name already on it.
    expect(planNoteOpen(req(), [])).toEqual({ kind: 'detach', title: 'conversation.md' });
    // Windows separators too: a transcript path arrives with backslashes.
    expect(planNoteOpen(req({ path: String.raw`C:\t\a\notes.md` }), []))
      .toEqual({ kind: 'detach', title: 'notes.md' });
    // A title, when there is one, wins.
    expect(planNoteOpen(req({ title: 'Session 696e7489' }), []))
      .toEqual({ kind: 'detach', title: 'Session 696e7489' });
  });

  it('never hands an empty title to the window', () => {
    // 🎭 A trailing separator would make `pop()` an empty string, and the
    // window would open with a blank title bar.
    expect(planNoteOpen(req({ path: 'C:/t/a/' }), []).kind).toBe('detach');
    expect((planNoteOpen(req({ path: 'C:/t/a/' }), []) as { title: string }).title).toBe('a');
    expect((planNoteOpen(req({ path: '/' }), []) as { title: string }).title).toBe('Note');
  });
});

describe('the journal line', () => {
  /**
   * 🚨 This chain is four hops across three files (the card, this module, the
   * Notes app, the canvas). Without a line per request, "ça s'affiche pas" is
   * unanswerable without guessing — which is exactly what happened.
   */
  function withLogs(): string[] {
    const lines: string[] = [];
    (window as unknown as { mnemo: unknown }).mnemo = {
      logs: { note: (t: string) => lines.push(t) },
    };
    return lines;
  }

  afterEach(() => { delete (window as unknown as { mnemo?: unknown }).mnemo; });

  it('says what was asked, and says a refusal too', () => {
    const lines = withLogs();
    openNoteInApp('C:/t/a/conversation.md');
    openNoteInApp('C:/t/report.pdf');
    expect(lines[0]).toContain('asked detached=true');
    expect(lines[0]).toContain('conversation.md');
    // A refusal is the branch most likely to look like nothing happening.
    expect(lines[1]).toContain('refused');
    expect(lines[1]).toContain('report.pdf');
  });

  it('opens the document even when the journal itself is broken', () => {
    // The preload's own contract: a note must never delay or break the thing
    // it describes. A throwing journal must not take the document with it.
    (window as unknown as { mnemo: unknown }).mnemo = {
      logs: { note: () => { throw new Error('journal down'); } },
    };
    expect(() => openNoteInApp('a.md')).not.toThrow();
    expect(takePendingNote()?.path).toBe('a.md');
  });

  it('needs no journal at all', () => {
    // No `mnemo` on the window (a test, the standalone host): silent, working.
    delete (window as unknown as { mnemo?: unknown }).mnemo;
    expect(openNoteInApp('a.md')).toBe(true);
  });
});
