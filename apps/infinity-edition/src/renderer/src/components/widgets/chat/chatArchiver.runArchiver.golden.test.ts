// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * runArchiver, pinned before it is split (CONVENTIONS §4.3).
 *
 * Each scenario scripts a vault (its config, a folder tree, which files read
 * back, which writes fail or throw) and a storage (the last note, reads or
 * writes that throw), then archives one reply. The record is the report and
 * the journal of every effect in order: each `window.mnemo` call with its
 * arguments, each storage read, write and removal, each event dispatched, and
 * each console error. The clock is pinned (`document-<ts>` names).
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { join } from 'node:path';
import { runArchiver } from './chatArchiver';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

const LAST = 'mnemo:last-archived-note';
type Entry = { name: string; isDirectory: boolean; path: string };

interface Script {
  config?: unknown | { throws: string };
  tree?: Record<string, Entry[] | 'fail' | 'throw'>;
  readable?: string[];
  readThrows?: boolean;
  writeFails?: Record<string, string | null>;
  writeThrows?: string;
  last?: string;
  getThrows?: boolean;
  setThrows?: boolean;
  removeThrows?: boolean;
}

const journal: unknown[][] = [];
const rec = (...e: unknown[]) => { journal.push(e); };

function bridge(s: Script) {
  return {
    vault: {
      getConfig: async () => {
        rec('vault.getConfig');
        const c = s.config === undefined ? { rootPath: 'C:\\Vault\\Main' } : s.config;
        if (c && typeof c === 'object' && 'throws' in c) throw new Error((c as { throws: string }).throws);
        return c;
      },
    },
    dialog: {
      readDir: async (dir: string) => {
        rec('dialog.readDir', dir);
        const list = s.tree?.[dir];
        if (list === 'throw') throw new Error('EACCES');
        if (list === 'fail') return { success: false };
        return list ? { success: true, files: list } : { success: true, files: [] };
      },
      readFile: async (p: string) => {
        rec('dialog.readFile', p);
        if (s.readThrows) throw new Error('EIO');
        return (s.readable ?? []).includes(p) ? { success: true, content: 'old' } : { success: false, error: 'ENOENT' };
      },
      mkdir: async (p: string) => { rec('dialog.mkdir', p); return { success: true }; },
      writeFile: async (p: string, content: string) => {
        rec('dialog.writeFile', p, content);
        if (s.writeThrows && p.endsWith(s.writeThrows)) throw new Error('disk gone');
        if (s.writeFails && p in s.writeFails) {
          const error = s.writeFails[p];
          return error === null ? { success: false } : { success: false, error };
        }
        return { success: true };
      },
    },
  };
}

const t = (key: string, vars?: Record<string, string | number>) => (vars ? `${key}${JSON.stringify(vars)}` : key);
const dir = (name: string, path: string): Entry => ({ name, isDirectory: true, path });
const file = (name: string, path: string): Entry => ({ name, isDirectory: false, path });
const ROOT = 'C:/Vault/Main/notes';

interface Scenario { name: string; query: string; reply: string; script?: Script }

const DOC = '# Architecture of the API\n\nBody.';
const SCENARIOS: Scenario[] = [
  { name: 'prose only: nothing to archive', query: 'create a markdown file', reply: 'I made it.\n\n---\n\n# not at the start' },
  { name: 'an empty fence: nothing to archive', query: 'create a markdown file', reply: '```markdown\n   \n```' },
  { name: 'the whole reply is a document (H1)', query: 'create a markdown file about the code', reply: `  ${DOC}  ` },
  { name: 'the whole reply is a document (frontmatter)', query: 'write an md doc', reply: '---\ntitle: x\n---\nText' },
  {
    name: 'two fenced blocks, one with no title, routed by keyword',
    query: 'fais des fichiers md du compte-rendu de la réunion',
    reply: 'Here:\n```markdown\n# Résumé de réunion\nA\n```\nand\n```md\nNo title here\n```\nand\n```\n# Guide utilisateur\nB\n```',
  },
  { name: 'no config', query: 'create a markdown file', reply: DOC, script: { config: null } },
  { name: 'a config with no root', query: 'create a markdown file', reply: DOC, script: { config: { rootPath: '' } } },
  { name: 'the config read throws', query: 'create a markdown file', reply: DOC, script: { config: { throws: 'bridge down' } } },
  {
    name: 'update: the last note still exists, it is overwritten',
    query: 'mets à jour le fichier md',
    reply: '```markdown\n# New title\nUpdated\n```',
    script: { last: 'C:/Vault/Main/notes/sessions/old.md', readable: ['C:/Vault/Main/notes/sessions/old.md'] },
  },
  {
    name: 'update: the last note is gone, it is forgotten and a new one made',
    query: 'update the markdown doc',
    reply: '```markdown\n# Research study\nUpdated\n```',
    script: { last: 'C:/Vault/Main/notes/gone.md' },
  },
  {
    name: 'update: reading the last note throws, and forgetting it throws too',
    query: 'update the markdown doc',
    reply: '```markdown\n# Plain\nUpdated\n```',
    script: { last: 'C:/Vault/Main/notes/x.md', readThrows: true, removeThrows: true },
  },
  {
    name: 'update of two blocks: the last note is checked but not reused',
    query: 'update the markdown docs',
    reply: '```markdown\n# One\n```\n```markdown\n# Two\n```',
    script: { last: 'C:/Vault/Main/notes/one.md', readable: ['C:/Vault/Main/notes/one.md'] },
  },
  {
    name: 'update with nothing stored',
    query: 'update the markdown doc',
    reply: '```markdown\n# Fresh\n```',
  },
  {
    name: 'a named file found two folders down',
    query: 'met à jour raa-10-protocole.md avec X',
    reply: '```markdown\n# Whatever\nNew\n```',
    script: {
      last: 'C:/Vault/Main/notes/ignored.md',
      tree: {
        [ROOT]: [file('other.md', `${ROOT}/other.md`), dir('a', `${ROOT}/a`), dir('b', `${ROOT}/b`)],
        [`${ROOT}/a`]: [dir('deep', `${ROOT}/a/deep`)],
        [`${ROOT}/a/deep`]: 'fail',
        [`${ROOT}/b`]: [file('RAA-10-Protocole.MD', 'C:\\Vault\\Main\\notes\\b\\RAA-10-Protocole.MD')],
      },
    },
  },
  {
    name: 'a named file not found: created under an explicit folder',
    query: 'crée notes.md dans le dossier: Agriculture, merci',
    reply: '```markdown\n# Champs\n```',
    script: { tree: { [ROOT]: 'throw' } },
  },
  {
    name: 'a named file too deep to be found',
    query: 'update deep.md please',
    reply: '```markdown\n# Deep\n```',
    script: {
      tree: Object.fromEntries(Array.from({ length: 9 }, (_, i) => {
        const here = `${ROOT}${'/d'.repeat(i)}`;
        return [here, i === 8 ? [file('deep.md', `${here}/deep.md`)] : [dir('d', `${here}/d`)]];
      })),
    },
  },
  {
    name: 'a named file with two blocks is not a target',
    query: 'create notes.md as markdown',
    reply: '```markdown\n# A\n```\n```markdown\n# B\n```',
  },
  {
    name: 'writes fail, with and without a reason',
    query: 'create the markdown files',
    reply: '```markdown\n# First\n```\n```markdown\n# Second\n```\n```markdown\n# Third\n```',
    script: { writeFails: { 'C:/Vault/Main/notes/first.md': 'EACCES', 'C:/Vault/Main/notes/second.md': null } },
  },
  {
    name: 'every write fails: still a report and the meta event',
    query: 'create the markdown file',
    reply: '```markdown\n# Only\n```',
    script: { writeFails: { 'C:/Vault/Main/notes/only.md': 'EROFS' } },
  },
  {
    name: 'a write throws: the error is logged and nothing is returned',
    query: 'create the markdown files',
    reply: '```markdown\n# Good\n```\n```markdown\n# Bad\n```',
    script: { writeThrows: 'bad.md' },
  },
  {
    name: 'storage that throws on read and on write',
    query: 'update the markdown doc',
    reply: '```markdown\n# Stored\n```',
    script: { getThrows: true, setThrows: true },
  },
  {
    name: 'a root with backslashes and doubled slashes',
    query: 'create a markdown file',
    reply: '```markdown\n# Slashes\n```',
    script: { config: { rootPath: 'D:\\\\Vaults\\Two\\' } },
  },
];

async function play(s: Scenario): Promise<unknown> {
  const script = s.script ?? {};
  journal.length = 0;
  localStorage.clear();
  if (script.last) localStorage.setItem(LAST, script.last);
  const m = window.mnemo as unknown as Record<string, unknown>;
  const saved = { vault: m['vault'], dialog: m['dialog'] };
  const b = bridge(script);
  m['vault'] = b.vault;
  m['dialog'] = b.dialog;
  const store = window.localStorage;
  const getItem = store.getItem.bind(store);
  const setItem = store.setItem.bind(store);
  const removeItem = store.removeItem.bind(store);
  vi.spyOn(store, 'getItem').mockImplementation((k: string) => {
    rec('localStorage.getItem', k);
    if (script.getThrows) throw new Error('denied');
    return getItem(k);
  });
  vi.spyOn(store, 'setItem').mockImplementation((k: string, v: string) => {
    rec('localStorage.setItem', k, v);
    if (script.setThrows) throw new Error('quota');
    setItem(k, v);
  });
  vi.spyOn(store, 'removeItem').mockImplementation((k: string) => {
    rec('localStorage.removeItem', k);
    if (script.removeThrows) throw new Error('denied');
    removeItem(k);
  });
  vi.spyOn(window, 'dispatchEvent').mockImplementation((e: Event) => {
    rec('dispatchEvent', e.type, (e as CustomEvent).detail ?? null);
    return true;
  });
  vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => {
    rec('console.error', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x)));
  });
  try {
    const report = await runArchiver(s.query, s.reply, t);
    return { report, journal: [...journal] };
  } finally {
    vi.restoreAllMocks();
    m['vault'] = saved.vault;
    m['dialog'] = saved.dialog;
  }
}

const GOLDEN = join(__dirname, 'chatArchiver.runArchiver.golden.json');

describe('runArchiver, pinned (golden)', () => {
  beforeEach(() => { vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 11, 9, 0, 0)); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('every scripted reply is archived exactly as it was before the split', async () => {
    const record = await playTwice(SCENARIOS, async (s) => {
      vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 11, 9, 0, 0));
      return play(s);
    });
    checkGolden(GOLDEN, record);
  });
});
