// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * summaryStore.test — what survives, and what a broken record is allowed to
 * produce.
 *
 * 🚨 The two rules pinned here are the ones a reading of the code does not
 * give you: a save MERGES (the context and the note are written by two
 * different gestures, minutes apart), and a record that cannot be read
 * produces NOTHING rather than a note with a fabricated date on it.
 */
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { draftKey, parseDraft, readDraft, saveDraft } from './summaryStore';

beforeEach(() => { window.localStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); });

describe('keeping a draft', () => {
  it('gives back what was written, for that recording only', () => {
    saveDraft('a', { context: 'Point équipe' });
    expect(readDraft('a')?.context).toBe('Point équipe');
    // 🚨 The background of one conversation reaching another would put
    // somebody's name in a note about a meeting they were not in.
    expect(readDraft('b')).toBeNull();
  });

  it('merges rather than replaces', () => {
    saveDraft('a', { note: '# Note', noteAt: 1_000 });
    saveDraft('a', { context: 'later' });
    const draft = readDraft('a');
    expect(draft?.note).toBe('# Note');
    expect(draft?.noteAt).toBe(1_000);
    expect(draft?.context).toBe('later');
  });

  it('reports a refusal instead of pretending the note is safe', () => {
    vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => { throw new Error('nope'); });
    expect(saveDraft('a', { note: '# Note' })).toBe(false);
  });

  it('reads nothing rather than throwing on a machine where storage throws', () => {
    vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => { throw new Error('nope'); });
    expect(readDraft('a')).toBeNull();
  });
});

describe('a record that is not one', () => {
  it('is nothing at all', () => {
    expect(parseDraft(null)).toBeNull();
    expect(parseDraft('not json')).toBeNull();
    expect(parseDraft('"a string"')).toBeNull();
    expect(parseDraft('42')).toBeNull();
  });

  it('keeps the fields it can read and drops the ones it cannot', () => {
    const draft = parseDraft(JSON.stringify({ context: 'ok', note: 12, extra: true }));
    expect(draft).toEqual({ context: 'ok' });
  });

  it('never dates a note by the moment it was read back', () => {
    // 🎭 A note stamped "now" on the way out of storage claims to be fresh.
    const draft = parseDraft(JSON.stringify({ note: '# N', noteAt: 'yesterday' }));
    expect(draft?.note).toBe('# N');
    expect(draft?.noteAt).toBeUndefined();
  });

  it('treats a blank note as no note', () => {
    expect(parseDraft(JSON.stringify({ note: '   ' }))?.note).toBeUndefined();
  });
});

describe('the key', () => {
  it('is namespaced, so it cannot collide with another feature', () => {
    expect(draftKey('abc')).toContain('abc');
    expect(draftKey('abc').startsWith('mnemo:')).toBe(true);
  });
});
