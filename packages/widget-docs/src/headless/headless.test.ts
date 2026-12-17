// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The app-closed path, against a real directory, with the root handed in.
 *
 * What it must get right, and what would be silent if it did not:
 *  - a `null` root is NO_VAULT, never a path invented from anywhere else;
 *  - readable JSON that is not a widget file is LEFT UNTOUCHED (that guard is
 *    the reason a mis-resolved path cannot eat a document, and here it runs
 *    with nobody watching);
 *  - a write is atomic and leaves no temp file behind;
 *  - the after-write hook runs AFTER the bytes are down, and only then.
 *
 * The app's own `main/widgets/*.test.ts` cover the wrappers (root resolution,
 * the window notification); this file covers the package's contract alone.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  headlessTodoAdd, headlessTodoOps, headlessTodoRead,
  headlessAgendaAdd, headlessAgendaOps, headlessAgendaRead,
  readWidgetFile, writeWidgetFile, headlessErrorCode, resolveWidgetFileRoot, TODO_FILE, AGENDA_FILE,
} from '../node';

let root = '';
const DAY = 86_400_000;

beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'widget-docs-')); });
afterEach(() => { try { rmSync(root, { recursive: true, force: true }); } catch { /* the OS will */ } });

function todoFile(): Record<string, unknown> {
  return JSON.parse(readFileSync(join(root, TODO_FILE), 'utf-8')) as Record<string, unknown>;
}
function tomorrow(): string { return new Date(Date.now() + DAY).toISOString(); }

describe('readWidgetFile', () => {
  it('a null root is NO_VAULT, never an invented path', () => {
    expect(readWidgetFile(null, TODO_FILE, () => ({}), () => ({}))).toEqual({ ok: false, error: 'NO_VAULT' });
  });

  it('an absent file is the empty value, and nothing is created', () => {
    const res = readWidgetFile(root, 'x.json', () => ({ n: 1 }), () => ({ n: 0 }));
    expect(res).toMatchObject({ ok: true, data: { n: 0 } });
    expect(existsSync(join(root, 'x.json'))).toBe(false);
  });

  it('normalises a Windows root to forward slashes so the path matches the app', () => {
    const res = readWidgetFile('C:\\vault\\here', 'x.json', () => ({}), () => ({}));
    expect(res).toMatchObject({ ok: true, path: 'C:/vault/here/x.json' });
  });

  it('PARSE and SHAPE are two different words, and neither one writes', () => {
    writeFileSync(join(root, TODO_FILE), '{ not json');
    expect(headlessTodoAdd(root, { tasks: [{ text: 'x' }] }, 'en')).toMatchObject({ ok: false, error: 'FILE_PARSE' });
    expect(readFileSync(join(root, TODO_FILE), 'utf-8')).toBe('{ not json');

    const foreign = JSON.stringify({ title: 'my novel', chapters: [1, 2, 3] }, null, 2);
    writeFileSync(join(root, TODO_FILE), foreign);
    expect(headlessTodoAdd(root, { tasks: [{ text: 'x' }] }, 'en')).toMatchObject({ ok: false, error: 'FILE_SHAPE' });
    expect(readFileSync(join(root, TODO_FILE), 'utf-8')).toBe(foreign);
  });

  it('names the codes the SDK answer carries', () => {
    expect(headlessErrorCode('NO_VAULT')).toBe('NO_VAULT');
    expect(headlessErrorCode('WRITE_FAILED')).toBe('WRITE_FAILED');
    expect(headlessErrorCode('PARSE')).toBe('FILE_PARSE');
    expect(headlessErrorCode('SHAPE')).toBe('FILE_SHAPE');
  });
});

describe('headless todo', () => {
  it('read → add → read → remove → read, on one file', () => {
    expect(headlessTodoRead(root, {}, 'en')).toMatchObject({ ok: true, view: { tasks: [] } });
    expect(existsSync(join(root, TODO_FILE))).toBe(false);

    const added = headlessTodoAdd(root, { tasks: [{ text: 'Ship it' }, { text: 'Call the bank' }] }, 'en');
    expect(added).toMatchObject({ ok: true, added: 2, listKey: 'wip' });
    const view = headlessTodoRead(root, {}, 'en').view;
    expect(view?.tasks.map(t => t.text)).toEqual(['Ship it', 'Call the bank']);

    const id = view?.tasks[0]?.id ?? '';
    const ops = headlessTodoOps(root, [{ op: 'remove', task: id }], 'en');
    expect(ops).toMatchObject({ ok: true, applied: 1, truncated: 0 });
    expect(headlessTodoRead(root, {}, 'en').view?.tasks.map(t => t.text)).toEqual(['Call the bank']);
    // Archived, not deleted.
    expect(todoFile().archive as unknown[]).toHaveLength(1);
  });

  it('a null root is NO_VAULT on all three doors', () => {
    expect(headlessTodoRead(null, {}, 'en')).toMatchObject({ ok: false, error: 'NO_VAULT' });
    expect(headlessTodoAdd(null, { tasks: [{ text: 'x' }] }, 'en')).toMatchObject({ ok: false, error: 'NO_VAULT' });
    expect(headlessTodoOps(null, [{ op: 'remove', task: 'x' }], 'en')).toMatchObject({ ok: false, error: 'NO_VAULT' });
  });

  it('finds a list by its FRENCH name on a French install, and misses it in English', () => {
    expect(headlessTodoAdd(root, { tasks: [{ text: 'x' }], list: 'En cours' }, 'fr')).toMatchObject({ ok: true, listKey: 'wip' });
    const miss = headlessTodoAdd(root, { tasks: [{ text: 'x' }], list: 'En cours' }, 'en');
    expect(miss).toMatchObject({ ok: false, error: 'LIST_NOT_FOUND' });
    expect(miss.lists).toContain('WIP');
  });

  it('runs the after-write hook once the bytes are down, and never on a refused or empty batch', () => {
    const seen: boolean[] = [];
    headlessTodoAdd(root, { tasks: [{ text: 'x' }] }, 'en', () => seen.push(existsSync(join(root, TODO_FILE))));
    expect(seen).toEqual([true]);

    headlessTodoAdd(root, { tasks: [{ text: 'x' }], list: 'Nowhere' }, 'en', () => seen.push(false));
    headlessTodoOps(root, [{ op: 'remove', task: 'ghost' }], 'en', () => seen.push(false));
    expect(seen).toEqual([true]);
  });

  it('a batch that changed nothing is served, not failed, and writes no file', () => {
    headlessTodoAdd(root, { tasks: [{ text: 'x' }] }, 'en');
    const before = readFileSync(join(root, TODO_FILE), 'utf-8');
    const res = headlessTodoOps(root, [{ op: 'remove', task: 'ghost' }], 'en');
    expect(res).toMatchObject({ ok: true, applied: 0 });
    expect(res.results?.[0]).toMatchObject({ ok: false, error: 'TASK_NOT_FOUND' });
    expect(readFileSync(join(root, TODO_FILE), 'utf-8')).toBe(before);
  });

  it('leaves no temp file behind', () => {
    headlessTodoAdd(root, { tasks: [{ text: 'x' }] }, 'en');
    expect(readdirSync(root).filter(f => f.includes('.tmp'))).toEqual([]);
  });

  it('leaves no temp file behind when the RENAME is what failed', () => {
    // The rename is the half that fails in the field — a scanner or an editor
    // holding the destination — and it fails with the whole backlog already
    // written beside the real file, inside the vault root DocWatch watches.
    // A `todo_widget.json.tmp-9184` left there is ingested as a document of its
    // own, once per failed write, and nothing ever removes it.
    const blocked = join(root, 'blocked.json');
    mkdirSync(blocked);                       // a directory where a file should go
    expect(writeWidgetFile(blocked, { a: 1 })).toBe(false);
    expect(readdirSync(root).filter(f => f.includes('.tmp'))).toEqual([]);
  });
});

describe('headless agenda', () => {
  it('read → add → read → remove → read, on one file', () => {
    expect(headlessAgendaRead(root, {})).toMatchObject({ ok: true, view: { events: [] } });
    expect(existsSync(join(root, AGENDA_FILE))).toBe(false);

    expect(headlessAgendaAdd(root, [{ title: 'Dentist', start: tomorrow() }])).toMatchObject({ ok: true, added: 1, skipped: 0 });
    const view = headlessAgendaRead(root, {}).view;
    expect(view?.events[0]?.title).toBe('Dentist');

    const id = view?.events[0]?.id ?? '';
    const ops = headlessAgendaOps(root, [{ op: 'remove', event: id }]);
    expect(ops).toMatchObject({ ok: true, applied: 1 });
    expect(ops.results?.[0]).toMatchObject({ ok: true, title: 'Dentist' });
    expect(headlessAgendaRead(root, {}).view?.events).toEqual([]);
  });

  it('a null root is NO_VAULT on all three doors', () => {
    expect(headlessAgendaRead(null, {})).toMatchObject({ ok: false, error: 'NO_VAULT' });
    expect(headlessAgendaAdd(null, [{ title: 'x', start: tomorrow() }])).toMatchObject({ ok: false, error: 'NO_VAULT' });
    expect(headlessAgendaOps(null, [{ op: 'remove', event: 'x' }])).toMatchObject({ ok: false, error: 'NO_VAULT' });
  });

  it('writes nothing when every event was refused, and says EMPTY_PLAN', () => {
    expect(headlessAgendaAdd(root, [{ title: '', start: 'nonsense' }])).toMatchObject({ ok: false, error: 'EMPTY_PLAN' });
    expect(existsSync(join(root, AGENDA_FILE))).toBe(false);
  });

  it('LEAVES a readable JSON document that is not an agenda file exactly as it was', () => {
    const foreign = JSON.stringify({ title: 'my novel' }, null, 2);
    writeFileSync(join(root, AGENDA_FILE), foreign);
    expect(headlessAgendaAdd(root, [{ title: 'x', start: tomorrow() }])).toMatchObject({ ok: false, error: 'FILE_SHAPE' });
    expect(readFileSync(join(root, AGENDA_FILE), 'utf-8')).toBe(foreign);
  });
});

// The ONE implementation of "where does the backlog live", called by the app's
// main process and by the headless daemon. profile → vaultRootPath → the root
// config's rootPath, and NO fallback: the renderer calls a missing config
// `noVault`, so a fallback here would file tasks into a folder the app says
// holds no workspace.
describe('resolveWidgetFileRoot', () => {
  const answersItself = (r: string): { rootPath: string } => ({ rootPath: r });

  it('follows the profile to the root config and forward-slashes the answer', () => {
    const profile = join(root, 'profile.json');
    writeFileSync(profile, JSON.stringify({ vaultRootPath: 'C:\\vault\\here' }));
    expect(resolveWidgetFileRoot(profile, answersItself)).toBe('C:/vault/here');
    // The config may point somewhere ELSE than the profile; the config wins.
    expect(resolveWidgetFileRoot(profile, () => ({ rootPath: '/elsewhere' }))).toBe('/elsewhere');
  });

  it('is null — never the profile\'s own path — when the root config has no rootPath', () => {
    const profile = join(root, 'profile.json');
    writeFileSync(profile, JSON.stringify({ vaultRootPath: root }));
    expect(resolveWidgetFileRoot(profile, () => null)).toBeNull();
    expect(resolveWidgetFileRoot(profile, () => ({}))).toBeNull();
    expect(resolveWidgetFileRoot(profile, () => ({ rootPath: '' }))).toBeNull();
  });

  it('is null for a missing, unreadable or shapeless profile, and never throws', () => {
    const profile = join(root, 'profile.json');
    expect(resolveWidgetFileRoot(profile, answersItself)).toBeNull();
    writeFileSync(profile, '{ not json');
    expect(resolveWidgetFileRoot(profile, answersItself)).toBeNull();
    writeFileSync(profile, JSON.stringify({ vaultRootPath: 42 }));
    expect(resolveWidgetFileRoot(profile, answersItself)).toBeNull();
    writeFileSync(profile, JSON.stringify({}));
    expect(resolveWidgetFileRoot(profile, answersItself)).toBeNull();
  });
});

// Doc 170 §4: with no window, what an agent files waits in « À trier » with
// who filed it, exactly as the window path files it.
describe('headlessTodoAdd — triage and origin (doc 170)', () => {
  it('files the tasks in triage, with the caller as origin; a note waits for nobody', () => {
    const res = headlessTodoAdd(root, {
      tasks: [{ text: 'Write the doc' }, { text: 'A rule to keep', kind: 'note' }],
      source: 'mnemosyne-mcp',
      sourceName: 'Claude Code',
    }, 'en');
    expect(res.ok).toBe(true);
    const wip = todoFile().wip as Array<Record<string, unknown>>;
    expect(wip[0]).toMatchObject({ triage: true, origin: { by: 'agent', name: 'Claude Code', source: 'mnemosyne-mcp' } });
    expect(wip[1]).toMatchObject({ kind: 'note' });
    expect(wip[1]?.triage).toBeUndefined();
  });
});
