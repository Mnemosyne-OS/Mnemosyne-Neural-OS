// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * studioDocs.test.ts — several plans, and nobody's work disappearing.
 *
 * The dangerous moment is the FIRST load after this shipped: someone has a
 * board under the old key, the new key holds nothing, and an empty studio would
 * read as "my work is gone". That case is the first test here.
 */
import { describe, it, expect } from 'vitest';
import {
  MAX_DOCS, looksLikeTranslationKey, activeDoc, addDoc, archiveDoc, archivedDocs,
  deleteDoc, makeDoc, openDocs, parseDocs, patchActive, renameDoc, restoreDoc,
  serializeDocs, type DocsState,
} from './studioDocs';
import { makeBoard, serializeBoards } from './studioBoardStore';
import { FREE_FORMAT_ID } from './boardFormats';
import { ZOOM_MAX, ZOOM_MIN } from './boardView';

const plane = (id: string) => makeBoard({ id, prompt: id, route: 'gemini', at: 1, x: 0, y: 0 });
const legacy = serializeBoards([plane('a'), plane('b')]);

describe('the first load after this shipped', () => {
  it('adopts the board that was there rather than showing an empty studio', () => {
    // 🚨 Their work is one key away. An empty board here reads as deletion.
    const state = parseDocs(null, legacy, 'My plan', 1);
    expect(state.docs).toHaveLength(1);
    expect(state.docs[0]!.name).toBe('My plan');
    expect(state.docs[0]!.boards.map(b => b.id)).toEqual(['a', 'b']);
  });

  it('adopts it even when the document list itself is rotten', () => {
    const state = parseDocs('{not json', legacy, 'My plan', 1);
    expect(state.docs[0]!.boards).toHaveLength(2);
  });

  it('opens one empty plan when there was nothing at all', () => {
    const state = parseDocs(null, null, 'My plan', 1);
    expect(state.docs).toHaveLength(1);
    expect(state.docs[0]!.boards).toEqual([]);
    expect(state.activeId).toBe(state.docs[0]!.id);
  });
});

describe('what survives a reload', () => {
  it('round-trips plans, their camera and their format', () => {
    const a = { ...makeDoc('One', 1, [plane('a')]), view: { x: 10, y: -20, zoom: 0.5 }, formatId: 'a4' };
    const state: DocsState = { docs: [a, makeDoc('Two', 2)], activeId: a.id };
    const back = parseDocs(serializeDocs(state), null, 'unused', 3);
    expect(back.activeId).toBe(a.id);
    expect(back.docs.map(d => d.name)).toEqual(['One', 'Two']);
    // `rot` rides with the camera: a plan you left turned comes back turned.
    expect(back.docs[0]!.view).toEqual({ x: 10, y: -20, zoom: 0.5, rot: 0 });
    expect(back.docs[0]!.formatId).toBe('a4');
    expect(back.docs[0]!.boards.map(b => b.id)).toEqual(['a']);
  });

  it('never restores a zoom that would render an invisible board', () => {
    // A stored 0 or NaN would look like a lost document.
    const raw = JSON.stringify({ activeId: 'd', docs: [{ id: 'd', name: 'D', boards: [], view: { zoom: 0 } }] });
    expect(parseDocs(raw, null, 'x', 1).docs[0]!.view.zoom).toBeGreaterThan(0);
  });

  it('falls back to the free plane for a format id it does not know', () => {
    const raw = JSON.stringify({ activeId: 'd', docs: [{ id: 'd', name: 'D', boards: [], formatId: '' }] });
    expect(parseDocs(raw, null, 'x', 1).docs[0]!.formatId).toBe(FREE_FORMAT_ID);
  });

  it('points at the first plan when the stored active one is gone', () => {
    const raw = JSON.stringify({ activeId: 'vanished', docs: [{ id: 'd', name: 'D', boards: [] }] });
    // Pointing at nothing would render an empty studio holding two plans.
    expect(parseDocs(raw, null, 'x', 1).activeId).toBe('d');
  });
});

describe('working with several', () => {
  const two = (): DocsState => {
    const a = makeDoc('One', 1, [plane('a')]);
    const b = makeDoc('Two', 2);
    return { docs: [a, b], activeId: a.id };
  };

  it('edits the active plan and leaves the others untouched', () => {
    const state = two();
    const next = patchActive(state, { boards: [plane('z')] });
    expect(next.docs[0]!.boards.map(b => b.id)).toEqual(['z']);
    expect(next.docs[1]).toBe(state.docs[1]);
  });

  it('opens a new plan and switches to it', () => {
    const next = addDoc(two(), 'Three', 3);
    expect(next.docs).toHaveLength(3);
    expect(activeDoc(next).name).toBe('Three');
  });

  it('refuses past the cap rather than closing someone\'s oldest plan', () => {
    let state = two();
    for (let i = 0; i < MAX_DOCS + 5; i += 1) state = addDoc(state, `d${i}`, 10 + i);
    expect(state.docs.length).toBeLessThanOrEqual(MAX_DOCS);
  });

  it('moves the selection when the active plan is put away', () => {
    const state = two();
    const next = archiveDoc(state, state.activeId);
    // Put away, NOT thrown away: it is still in the store, out of the bench.
    expect(next.docs).toHaveLength(2);
    expect(openDocs(next)).toHaveLength(1);
    expect(activeDoc(next).name).toBe('Two');
  });

  it('never puts the last one away, which would leave nothing to draw into', () => {
    const one: DocsState = { docs: [makeDoc('Only', 1)], activeId: 'x' };
    expect(openDocs(archiveDoc(one, one.docs[0]!.id))).toHaveLength(1);
  });

  it('renames without touching anything else', () => {
    const state = two();
    const next = renameDoc(state, state.docs[1]!.id, 'Renamed');
    expect(next.docs[1]!.name).toBe('Renamed');
    expect(next.docs[0]).toBe(state.docs[0]);
  });

  it('answers with the first plan when the active id points nowhere', () => {
    const state = { ...two(), activeId: 'gone' };
    expect(activeDoc(state).name).toBe('One');
  });
});

describe('a name that is not a name', () => {
  it('repairs a stored translation key on the next load', async () => {
    // 🪤 Field 2026-08-29: the first plan came out named after its own
    // translation key. t() answers with the key when the bundle is not loaded
    // yet, and the wrong value was then persisted and outlived the reload.
    const raw = JSON.stringify({
      activeId: 'd', docs: [{ id: 'd', name: 'imageStudio.doc.first', boards: [] }],
    });
    expect(parseDocs(raw, null, 'My plan', 1).docs[0]!.name).toBe('My plan');
  });

  it('leaves a real name alone, dots and all', async () => {
    const named = (n: string) => parseDocs(
      JSON.stringify({ activeId: 'd', docs: [{ id: 'd', name: n, boards: [] }] }), null, 'My plan', 1,
    ).docs[0]!.name;
    // A name someone typed must never be replaced by a default.
    expect(named('Campagne v2')).toBe('Campagne v2');
    expect(named('post.instagram v2')).toBe('post.instagram v2');
    expect(named('v1.2')).toBe('v1.2');
  });

  it('matches the keys this module writes, and nothing else', async () => {
    // ⛔ NOT by shape: "lowercase word, dots, no spaces" also describes v1.2,
    // and replacing a name someone typed would be the worse bug.
    expect(looksLikeTranslationKey('imageStudio.doc.first')).toBe(true);
    expect(looksLikeTranslationKey('imageStudio.doc.newName')).toBe(true);
    expect(looksLikeTranslationKey('v1.2')).toBe(false);
    expect(looksLikeTranslationKey('a.b')).toBe(false);
    expect(looksLikeTranslationKey('imageStudio.kit.title')).toBe(false);
    expect(looksLikeTranslationKey('Campagne')).toBe(false);
  });
});

describe('the angle the plane is left at', () => {
  it('comes back with the plan, normalised', () => {
    const raw = JSON.stringify({ activeId: 'd', docs: [{ id: 'd', name: 'D', boards: [], view: { rot: 450 } }] });
    // Stored user data: 1080 degrees must not reach a transform.
    expect(parseDocs(raw, null, 'x', 1).docs[0]!.view.rot).toBe(90);
  });

  it('reads a view stored before angles existed as straight', () => {
    const raw = JSON.stringify({ activeId: 'd', docs: [{ id: 'd', name: 'D', boards: [], view: { x: 1, y: 2, zoom: 1 } }] });
    expect(parseDocs(raw, null, 'x', 1).docs[0]!.view.rot).toBe(0);
  });
});

describe('put away, not thrown away', () => {
  const two = (): DocsState => {
    const a = makeDoc('One', 1, [plane('a')]);
    const b = makeDoc('Two', 2);
    return { docs: [a, b], activeId: a.id };
  };

  it('keeps every plane of a plan it puts away', () => {
    // 🚨 The control said "close" and DELETED. Close promises a way back
    // everywhere else it is written, and there was none.
    const state = two();
    const next = archiveDoc(state, state.docs[0]!.id);
    const away = archivedDocs(next);
    expect(away).toHaveLength(1);
    expect(away[0]!.boards.map(b => b.id)).toEqual(['a']);
  });

  it('brings one back, with what was on it', () => {
    const state = two();
    const away = archiveDoc(state, state.docs[0]!.id);
    const back = restoreDoc(away, state.docs[0]!.id);
    expect(openDocs(back)).toHaveLength(2);
    expect(activeDoc(back).boards.map(b => b.id)).toEqual(['a']);
  });

  it('survives a reload as put away', () => {
    const state = two();
    const away = archiveDoc(state, state.docs[0]!.id);
    const read = parseDocs(serializeDocs(away), null, 'x', 1);
    expect(archivedDocs(read)).toHaveLength(1);
    expect(archivedDocs(read)[0]!.boards).toHaveLength(1);
  });

  it('never leaves a studio with nothing open, whatever the file says', () => {
    // A stored state where everything is away has no plan to draw into.
    const raw = JSON.stringify({
      activeId: 'a', docs: [{ id: 'a', name: 'A', boards: [], archived: true }],
    });
    const read = parseDocs(raw, null, 'x', 1);
    expect(openDocs(read)).toHaveLength(1);
    expect(read.activeId).toBe('a');
  });

  it('does not let a plan put away hold a slot on the bench', () => {
    let state = two();
    state = archiveDoc(state, state.docs[0]!.id);
    // The cap counts what is OPEN, so putting one away makes room.
    for (let i = 0; i < MAX_DOCS; i += 1) state = addDoc(state, 'd' + i, 100 + i);
    expect(openDocs(state)).toHaveLength(MAX_DOCS);
    expect(archivedDocs(state)).toHaveLength(1);
  });

  it('deletes for good only what was already put away', () => {
    const state = two();
    const away = archiveDoc(state, state.docs[0]!.id);
    const gone = deleteDoc(away, state.docs[0]!.id);
    expect(gone.docs).toHaveLength(1);
    expect(archivedDocs(gone)).toHaveLength(0);
  });

  it('refuses a delete that would empty the bench', () => {
    const one: DocsState = { docs: [makeDoc('Only', 1)], activeId: 'x' };
    expect(deleteDoc(one, one.docs[0]!.id).docs).toHaveLength(1);
  });
});

describe('layers folders (doc 92 §17)', () => {
  it('survive a save and a reload, eye and fold included', () => {
    const doc = { ...makeDoc('Plan', 1, [makeBoard({ id: 'b', prompt: 'p', route: 'gemini', at: 1, groupId: 'f', hidden: true })]) };
    const state: DocsState = {
      activeId: doc.id,
      docs: [{ ...doc, groups: [{ id: 'f', name: 'Layers · poster', parentId: null, hidden: true, collapsed: true }] }],
    };
    const back = parseDocs(serializeDocs(state), null, 'x', 2);
    expect(back.docs[0]!.groups).toEqual([{ id: 'f', name: 'Layers · poster', parentId: null, hidden: true, collapsed: true }]);
    expect(back.docs[0]!.boards[0]).toMatchObject({ groupId: 'f', hidden: true });
  });

  it('reads a plan saved before folders existed as having none', () => {
    const state: DocsState = { activeId: 'd', docs: [{ ...makeDoc('Old', 1), id: 'd' }] };
    expect(parseDocs(serializeDocs(state), null, 'x', 2).docs[0]!.groups).toEqual([]);
  });
});

describe('studioDocs — a deep zoom survives a reload (field 2026-09-30)', () => {
  it('keeps a zoom anywhere in the board\'s own range, and clamps outside it', () => {
    const at = (zoom: number) => parseDocs(
      JSON.stringify({ activeId: 'd', docs: [{ id: 'd', name: 'D', boards: [], view: { x: 0, y: 0, zoom } }] }), null, 'x', 1,
    ).docs[0]!.view.zoom;
    expect(at(12)).toBe(12);
    expect(at(0.03)).toBe(0.03);
    expect(at(500)).toBe(ZOOM_MAX);
    expect(at(0.0001)).toBe(ZOOM_MIN);
  });
});
