// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  requestVoiceAction, voiceActionFromEvent, VOICE_ACTION_EVENT,
  requestWindowOp, windowOpFromEvent, WINDOW_OP_EVENT, windowOpRefusalKey,
  requestWidgetMode, widgetModeFromEvent, WIDGET_MODE_EVENT,
} from './keybindings';
import {
  eventToCombo,
  comboHasModifier,
  formatCombo,
  findConflicts,
  actionForCombo,
  loadKeybindings,
  saveKeybindings,
  resetKeybindings,
  DEFAULT_KEYBINDINGS,
  ALL_ACTIONS,
  KEYBINDINGS_CHANGED_EVENT,
  type Keybindings,
} from './keybindings';

describe('keybindings', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('eventToCombo', () => {
    it('builds a canonical combo with ordered modifiers', () => {
      expect(eventToCombo({ key: 'K', ctrlKey: true, shiftKey: true, altKey: false, metaKey: false }))
        .toBe('Ctrl+Shift+K');
    });

    it('upper-cases single-character keys', () => {
      expect(eventToCombo({ key: 'k', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false }))
        .toBe('Ctrl+K');
    });

    it('keeps digits and punctuation as-is', () => {
      expect(eventToCombo({ key: '1', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false }))
        .toBe('Ctrl+1');
      expect(eventToCombo({ key: ',', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false }))
        .toBe('Ctrl+,');
    });

    it('returns null for a pure modifier press', () => {
      expect(eventToCombo({ key: 'Control', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false }))
        .toBeNull();
    });

    it('normalizes Space', () => {
      expect(eventToCombo({ key: ' ', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false }))
        .toBe('Ctrl+Space');
    });
  });

  describe('comboHasModifier', () => {
    it('detects modifier combos', () => {
      expect(comboHasModifier('Ctrl+1')).toBe(true);
      expect(comboHasModifier('Alt+G')).toBe(true);
      expect(comboHasModifier('Meta+K')).toBe(true);
    });
    it('rejects plain and shift-only combos', () => {
      expect(comboHasModifier('A')).toBe(false);
      expect(comboHasModifier('Shift+A')).toBe(false);
    });
  });

  describe('formatCombo', () => {
    it('spaces the parts on non-mac', () => {
      expect(formatCombo('Ctrl+Shift+K')).toBe('Ctrl + Shift + K');
    });
    it('uses glyphs on mac', () => {
      expect(formatCombo('Ctrl+Shift+K', true)).toBe('⌃⇧K');
    });
    it('returns empty for unbound', () => {
      expect(formatCombo('')).toBe('');
    });
  });

  describe('findConflicts', () => {
    it('reports combos bound to more than one action', () => {
      const bindings: Keybindings = { a: 'Ctrl+1', b: 'Ctrl+1', c: 'Ctrl+2', d: '' };
      const conflicts = findConflicts(bindings);
      expect(conflicts.get('Ctrl+1')).toEqual(['a', 'b']);
      expect(conflicts.has('Ctrl+2')).toBe(false);
    });
    it('ignores unbound actions', () => {
      const conflicts = findConflicts({ a: '', b: '' });
      expect(conflicts.size).toBe(0);
    });
  });

  describe('actionForCombo', () => {
    it('resolves the action bound to a combo', () => {
      expect(actionForCombo(DEFAULT_KEYBINDINGS, 'Ctrl+1')).toBe('chat');
      expect(actionForCombo(DEFAULT_KEYBINDINGS, 'Ctrl+K')).toBe('cmd.palette');
    });
    it('returns null for an unbound combo', () => {
      // NOT Ctrl+0 any more: it frames the view home since the canvas actions
      // joined the catalogue. Picked deliberately far from anything bound.
      expect(actionForCombo(DEFAULT_KEYBINDINGS, 'Ctrl+Shift+Q')).toBeNull();
      expect(actionForCombo(DEFAULT_KEYBINDINGS, '')).toBeNull();
    });
  });

  describe('persistence', () => {
    it('returns defaults when nothing is stored', () => {
      expect(loadKeybindings()).toEqual(DEFAULT_KEYBINDINGS);
    });

    it('overlays stored overrides on top of defaults', () => {
      saveKeybindings({ ...DEFAULT_KEYBINDINGS, chat: 'Ctrl+Shift+C' });
      const loaded = loadKeybindings();
      expect(loaded.chat).toBe('Ctrl+Shift+C');
      // untouched defaults survive
      expect(loaded['cmd.palette']).toBe('Ctrl+K');
    });

    it('fires a change event on save', () => {
      const handler = vi.fn();
      window.addEventListener(KEYBINDINGS_CHANGED_EVENT, handler);
      saveKeybindings(DEFAULT_KEYBINDINGS);
      expect(handler).toHaveBeenCalledTimes(1);
      window.removeEventListener(KEYBINDINGS_CHANGED_EVENT, handler);
    });

    it('reset restores defaults', () => {
      saveKeybindings({ ...DEFAULT_KEYBINDINGS, chat: 'Ctrl+0' });
      const reset = resetKeybindings();
      expect(reset).toEqual(DEFAULT_KEYBINDINGS);
      expect(loadKeybindings()).toEqual(DEFAULT_KEYBINDINGS);
    });

    it('falls back to defaults on corrupted storage', () => {
      localStorage.setItem('mnemo:keybindings', '{not json');
      expect(loadKeybindings()).toEqual(DEFAULT_KEYBINDINGS);
    });
  });

  describe('catalogue', () => {
    it('exposes a system + widget action for every default binding', () => {
      for (const id of Object.keys(DEFAULT_KEYBINDINGS)) {
        expect(ALL_ACTIONS.some(a => a.id === id)).toBe(true);
      }
    });
    it('the called orb, the ask line and the voice assistant are all reachable, and all UNBOUND', () => {
      /*
       * The rail's leftmost button used to be the voice assistant's ONLY door
       * in the whole app; doc 113 §11 hands that button to the ask line. Both
       * live in the catalogue now, so neither depends on a single button again:
       * the palette lists them and Settings lets anyone bind them.
       *
       * Unbound on purpose — inventing two more default combos to answer a
       * problem nobody reported is how a default map starts colliding with the
       * keys people already use.
       *
       * Doc 159 (2026-10-15) gives the button to the called orb: the line keeps
       * its catalogue entry, which is now its only door.
       */
      for (const id of ['cmd.orb', 'cmd.ask', 'cmd.voice']) {
        expect(ALL_ACTIONS.some(a => a.id === id && a.group === 'system')).toBe(true);
        expect(DEFAULT_KEYBINDINGS[id]).toBeUndefined();
      }
    });

    it('has no duplicate combos in the defaults', () => {
      expect(findConflicts(DEFAULT_KEYBINDINGS).size).toBe(0);
    });

    it('carries the canvas VIEW actions, bound and remappable like the rest', () => {
      // They used to live in a private keydown listener inside the canvas:
      // invisible in the palette, absent from Settings, impossible to remap.
      for (const id of ['cmd.zoomIn', 'cmd.zoomOut', 'cmd.viewHome', 'cmd.fitAll']) {
        expect(ALL_ACTIONS.some(a => a.id === id && a.group === 'system')).toBe(true);
        expect(DEFAULT_KEYBINDINGS[id]).toBeTruthy();
        // A modifier-less default would swallow a keystroke while typing.
        expect(comboHasModifier(DEFAULT_KEYBINDINGS[id]!)).toBe(true);
      }
    });

    it('closes the front window from the keyboard: Ctrl+W by default, remappable (2026-10-26)', () => {
      const a = ALL_ACTIONS.find(x => x.id === 'cmd.closeWindow');
      expect(a?.group).toBe('system');
      expect(DEFAULT_KEYBINDINGS['cmd.closeWindow']).toBe('Ctrl+W');
      expect(actionForCombo(DEFAULT_KEYBINDINGS, 'Ctrl+W')).toBe('cmd.closeWindow');
    });

    it('every system action has a label key — no action shows its raw id', () => {
      for (const a of ALL_ACTIONS.filter(x => x.group === 'system')) {
        expect(a.labelKey ?? a.label).toBeTruthy();
      }
    });
  });
});

describe('requestVoiceAction — the open flag (2026-09-17)', () => {
  function capture(run: () => void): Event | null {
    let seen: Event | null = null;
    const on = (e: Event) => { seen = e; };
    window.addEventListener(VOICE_ACTION_EVENT, on);
    try { run(); } finally { window.removeEventListener(VOICE_ACTION_EVENT, on); }
    return seen;
  }

  it('a plain request is a toggle: open is false, never absent', () => {
    const e = capture(() => requestVoiceAction('agenda'));
    expect(e && voiceActionFromEvent(e)).toEqual({ actionId: 'agenda', open: false });
  });

  it('{ open: true } rides the event', () => {
    const e = capture(() => requestVoiceAction('agenda', { open: true }));
    expect(e && voiceActionFromEvent(e)).toEqual({ actionId: 'agenda', open: true });
  });

  it('{ besideOrb: true } rides the event, and only a literal true (doc 159 §7)', () => {
    const e = capture(() => requestVoiceAction('agenda', { open: true, besideOrb: true }));
    expect(e && voiceActionFromEvent(e)).toEqual({ actionId: 'agenda', open: true, besideOrb: true });
    const stray = new CustomEvent(VOICE_ACTION_EVENT, { detail: { actionId: 'agenda', open: true, besideOrb: 'yes' } });
    expect(voiceActionFromEvent(stray)).toEqual({ actionId: 'agenda', open: true });
  });

  it('only a literal true opens — a truthy string from a stray sender does not', () => {
    const e = new CustomEvent(VOICE_ACTION_EVENT, { detail: { actionId: 'agenda', open: 'yes' } });
    expect(voiceActionFromEvent(e)).toEqual({ actionId: 'agenda', open: false });
  });

  it('an event with no action id is null, not an action named "undefined"', () => {
    expect(voiceActionFromEvent(new CustomEvent(VOICE_ACTION_EVENT, { detail: {} }))).toBeNull();
    expect(voiceActionFromEvent(new CustomEvent(VOICE_ACTION_EVENT))).toBeNull();
  });
});

describe('requestWindowOp — answered in the event, synchronously (2026-09-18)', () => {
  it('with no canvas listening, the answer is a named refusal, never a silent "done"', () => {
    expect(requestWindowOp('close', 'agenda')).toEqual({ done: false, reason: 'no-listener' });
  });

  it('the listener writes into the SAME detail and the sender reads it on return', () => {
    const on = (e: Event) => {
      const req = windowOpFromEvent(e);
      if (req) req.result = { done: true, label: 'Agenda' };
    };
    window.addEventListener(WINDOW_OP_EVENT, on);
    try {
      expect(requestWindowOp('fullscreen', 'agenda')).toEqual({ done: true, label: 'Agenda' });
      // No id = the front window: null rides the event, never undefined or ''.
      let seen: unknown = 'unset';
      const spy = (e: Event) => { seen = windowOpFromEvent(e)?.actionId; };
      window.addEventListener(WINDOW_OP_EVENT, spy);
      requestWindowOp('close');
      window.removeEventListener(WINDOW_OP_EVENT, spy);
      expect(seen).toBeNull();
    } finally {
      window.removeEventListener(WINDOW_OP_EVENT, on);
    }
  });

  it('an unknown op or a malformed target is not a request', () => {
    expect(windowOpFromEvent(new CustomEvent(WINDOW_OP_EVENT, { detail: { op: 'explode', actionId: null, result: null } }))).toBeNull();
    expect(windowOpFromEvent(new CustomEvent(WINDOW_OP_EVENT, { detail: { op: 'close', actionId: 42, result: null } }))).toBeNull();
    expect(windowOpFromEvent(new CustomEvent(WINDOW_OP_EVENT))).toBeNull();
  });

  it('requestWidgetMode carries id and mode, and only the two modes a shell can take', () => {
    let seen: unknown = null;
    const on = (e: Event) => { seen = widgetModeFromEvent(e); };
    window.addEventListener(WIDGET_MODE_EVENT, on);
    try {
      requestWidgetMode('notes', 'max');
      expect(seen).toEqual({ id: 'notes', mode: 'max' });
    } finally {
      window.removeEventListener(WIDGET_MODE_EVENT, on);
    }
    expect(widgetModeFromEvent(new CustomEvent(WIDGET_MODE_EVENT, { detail: { id: 'notes', mode: 'mini' } }))).toBeNull();
  });
});

describe('windowOpRefusalKey — one sentence per reason a window op was refused', () => {
  it('nothing in front, a named window not open, no board answering: three sentences', () => {
    expect(windowOpRefusalKey('no-target')).toBe('chat.windowNoTarget');
    expect(windowOpRefusalKey('not-open')).toBe('chat.windowNotOpen');
    expect(windowOpRefusalKey('no-listener')).toBe('chat.windowNoAnswer');
  });
  it('🎭 an unreported reason is "nobody answered", never a window by a name nobody said', () => {
    expect(windowOpRefusalKey(undefined)).toBe('chat.windowNoAnswer');
  });
});
