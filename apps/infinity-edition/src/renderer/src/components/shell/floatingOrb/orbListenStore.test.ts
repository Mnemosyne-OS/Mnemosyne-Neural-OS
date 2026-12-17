// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  LISTEN_STARTING_CEILING_MS, failOrbListen, orbListenState, reportOrbListen, requestOrbListen, resetOrbListenForTests, setOrbListenSource, stopOrbListen, toggleOrbListen,
} from './orbListenStore';
import { freeListenNotePath, listenNoteBody, listenNoteLine, listenNoteStamp, sourceTag } from './orbListenNote';

describe('orbListenStore', () => {
  beforeEach(() => { resetOrbListenForTests(); });

  it('the icon: off → asked for → off', () => {
    toggleOrbListen();
    expect(orbListenState().phase).toBe('starting');
    toggleOrbListen();
    expect(orbListenState().phase).toBe('off');
  });

  it('a failed listen: the press puts the error away, the next one tries again', () => {
    requestOrbListen();
    failOrbListen({ key: 'micDenied' });
    expect(orbListenState()).toMatchObject({ phase: 'failed', error: { key: 'micDenied' } });
    toggleOrbListen();
    expect(orbListenState()).toMatchObject({ phase: 'off', error: null });
    toggleOrbListen();
    expect(orbListenState().phase).toBe('starting');
  });

  it('the microphone live turns « starting » into « listening »', () => {
    requestOrbListen();
    reportOrbListen({ notePath: '/n.md', lines: 0 });
    expect(orbListenState().phase).toBe('starting');
    reportOrbListen({ live: true });
    expect(orbListenState()).toMatchObject({ phase: 'listening', notePath: '/n.md' });
  });

  it('a report or an error landing after a stop never turns it back on', () => {
    requestOrbListen();
    stopOrbListen('person');
    reportOrbListen({ live: true, lines: 3 });
    failOrbListen({ key: 'lost' });
    expect(orbListenState()).toMatchObject({ phase: 'off', lines: 0, error: null });
  });

  it('every start, stop and stop on its own reaches the journal of main, with its reason', () => {
    const note = vi.mocked(window.mnemo.logs.note);
    note.mockClear();
    requestOrbListen();
    stopOrbListen('micCut');
    requestOrbListen();
    failOrbListen({ key: 'lost' });
    toggleOrbListen();
    const lines = note.mock.calls.map(c => String(c[0]));
    expect(lines[0]).toBe('[orb-listen] asked for');
    expect(lines[1]).toMatch(/^\[orb-listen\] stopped \(micCut\)/);
    expect(lines[3]).toMatch(/^\[orb-listen\] stopped on its own: lost/);
    expect(lines[4]).toMatch(/^\[orb-listen\] error put away \(person\): lost/);
  });

  it('a source travels with the request, and another one can be picked while it runs', () => {
    requestOrbListen({ name: 'YouTube', icon: 'youtube' });
    expect(orbListenState().source).toEqual({ name: 'YouTube', icon: 'youtube' });
    setOrbListenSource({ name: 'Meet', icon: 'video' });
    expect(orbListenState().source?.name).toBe('Meet');
    setOrbListenSource(null);
    expect(orbListenState().source).toBeNull();
  });

  it('picking a source while off changes nothing (it waits for the next start)', () => {
    setOrbListenSource({ name: 'Meet', icon: 'video' });
    expect(orbListenState()).toMatchObject({ phase: 'off', source: null });
  });

  it('asking again while it runs changes nothing (the note being written stays)', () => {
    requestOrbListen();
    reportOrbListen({ live: true, notePath: '/n.md', lines: 2 });
    requestOrbListen();
    expect(orbListenState()).toMatchObject({ phase: 'listening', notePath: '/n.md', lines: 2 });
  });
});

describe('orbListenNote', () => {
  const d = new Date(2026, 9, 5, 9, 7, 3);

  it('a stamp every file system takes, to the minute', () => {
    expect(listenNoteStamp(d)).toBe('2026-10-05 09h07');
  });

  it('a line carries its local time, and its words on one line', () => {
    expect(listenNoteLine(d, '  Bonjour\n  le monde ')).toBe('**09:07:03** Bonjour le monde');
  });

  it('the body: the Notes front matter, the title, then one paragraph per sentence, in order', () => {
    expect(listenNoteBody({ title: 'Écoute X', source: null }, [])).toBe('---\ntitle: Écoute X\ntags: []\n---\n# Écoute X\n\n');
    expect(listenNoteBody({ title: 'Écoute X', source: null }, ['a', 'b'])).toBe('---\ntitle: Écoute X\ntags: []\n---\n# Écoute X\n\na\n\nb\n\n');
  });

  it('a source rides the front matter, a tag the Notes editor keeps, and a line of text', () => {
    const body = listenNoteBody({ title: 'Écoute X', source: { name: 'Cours: maths', icon: 'graduation' }, sourceLine: 'Source : Cours: maths' }, ['a']);
    expect(body).toBe('---\ntitle: Écoute X\nsource: "Cours: maths"\nsource_icon: graduation\ntags: [cours:-maths]\n---\n# Écoute X\n\nSource : Cours: maths\n\na\n\n');
  });

  it('a tag has no space, comma, bracket, quote or apostrophe (the Notes parser drops them)', () => {
    expect(sourceTag('Réunion d’équipe, lundi [A]')).toBe('réunion-déquipe-lundi-a');
    expect(sourceTag("Réunion d'équipe")).toBe('réunion-déquipe');
  });

  it('a free name: the first, else « 2 », « 3 »…', async () => {
    const taken = new Set(['/n/Écoute.md', '/n/Écoute 2.md']);
    expect(await freeListenNotePath('/n', 'Écoute', async p => taken.has(p))).toBe('/n/Écoute 3.md');
    expect(await freeListenNotePath('/n', 'Autre', async p => taken.has(p))).toBe('/n/Autre.md');
  });

  it('gives up with a reason rather than write over a file', async () => {
    await expect(freeListenNotePath('/n', 'X', async () => true)).rejects.toThrow(/no free name/);
  });
});

describe('« starting » has a ceiling (doc 31 §14.11)', () => {
  beforeEach(() => { resetOrbListenForTests(); });
  afterEach(() => { vi.useRealTimers(); });

  it('an engine that never reports is said lost, not « starting » for ever', () => {
    vi.useFakeTimers();
    requestOrbListen();
    vi.advanceTimersByTime(LISTEN_STARTING_CEILING_MS - 1);
    expect(orbListenState().phase).toBe('starting');
    vi.advanceTimersByTime(1);
    expect(orbListenState()).toMatchObject({ phase: 'failed', error: { key: 'lost' } });
  });

  it('a microphone live in time clears it', () => {
    vi.useFakeTimers();
    requestOrbListen();
    reportOrbListen({ live: true });
    vi.advanceTimersByTime(LISTEN_STARTING_CEILING_MS * 2);
    expect(orbListenState().phase).toBe('listening');
  });
});
