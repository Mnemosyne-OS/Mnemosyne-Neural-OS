// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NotesAppWorkspace.renderNoteTab, pinned before it is split (CONVENTIONS §4.3).
 *
 * The workspace is rendered with a note tab open (NoteEditor replaced by a
 * stand-in that keeps its props). For each scenario the props are recorded
 * (values as they are, functions as present or absent), then every callback
 * is called in turn: a tabs updater is applied to the tabs and its result
 * recorded, and every other effect (save, close, delete, move, rename,
 * detach, the split setters, the tag input) lands in one ordered journal.
 * Scenarios: a note with a path and tags, without a path, with nothing set,
 * the split allowed or not and on or off, the map empty, loading or ready,
 * backlinks, a tag already there, a new tag, an empty tag input, a note
 * deleted or kept, the right pane.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi } from 'vitest';
import { join } from 'node:path';
import { render, cleanup } from '@testing-library/react';
import type React from 'react';
import type { NoteTab } from './NotesAppTypes';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

const journal: unknown[][] = [];
let editorProps: Record<string, unknown> | null = null;

vi.mock('./NoteEditor', () => ({ default: (p: Record<string, unknown>) => { editorProps = p; return null; } }));
vi.mock('./NoteMindmapView', () => ({ default: () => null }));
vi.mock('./NoteNeuralMapView', () => ({ default: () => null }));
vi.mock('./NoteKanbanView', () => ({ default: () => null }));
vi.mock('./useNotesNotices', () => ({ useNotify: () => () => {} }));
vi.mock('./detachedNotes', () => ({
  stashNoteHandover: (...a: unknown[]) => { journal.push(['stashNoteHandover', ...a]); },
  requestDetachNote: (...a: unknown[]) => { journal.push(['requestDetachNote', ...a]); },
}));

import NotesAppWorkspace from './NotesAppWorkspace';

const TOPOLOGY = {
  nodes: [
    { id: 'a', filePath: 'C:/notes/lyon.md', title: 'Lyon', spineType: 'IDEATIONAL' },
    { id: 'b', filePath: 'C:/notes/paris.md', title: 'Paris', spineType: 'IDEATIONAL' },
  ],
  links: [{ source: 'a', target: 'b', value: 0.82 }],
};

interface Scenario {
  name: string;
  tab: NoteTab;
  pane?: 'right';
  tagInput?: string;
  splitAllowed?: boolean;
  isSplitActive?: boolean;
  mapState?: 'empty' | 'loading' | 'ready';
  explorer?: 'full' | 'deleteOnly';
  deleted?: boolean;
  backlinks?: Record<string, string[]>;
}

const LYON: NoteTab = { id: 'C:/notes/lyon.md', type: 'note', title: 'Lyon', path: 'C:/notes/lyon.md', spine: 'EPISODIC', tags: ['voyage', 'été'], markdown: '# Lyon\nLe vieux Lyon.', isEditing: true };

const SCENARIOS: Scenario[] = [
  { name: 'a note with a path and tags, a new tag, split allowed and off, map ready', tab: LYON, tagInput: '  Bouchon ', splitAllowed: true, isSplitActive: false, mapState: 'ready', explorer: 'full', deleted: true, backlinks: { lyon: ['C:/notes/paris.md'] } },
  { name: 'a tag already there, split on, map empty, kept on delete', tab: LYON, tagInput: 'VOYAGE', splitAllowed: true, isSplitActive: true, mapState: 'empty', explorer: 'full', deleted: false },
  { name: 'an empty tag input, split not allowed, map loading, no move nor rename', tab: LYON, tagInput: '   ', splitAllowed: false, isSplitActive: true, mapState: 'loading', explorer: 'deleteOnly', deleted: true },
  { name: 'a note without a path', tab: { id: 'draft:1', type: 'note', title: 'Brouillon', tags: ['idée'], markdown: 'Une idée.' }, tagInput: 'neuf', splitAllowed: true, explorer: 'full' },
  { name: 'a note with nothing set, in the right pane', tab: { id: 'C:/notes/vide.md', type: 'note', title: 'Vide', path: 'C:/notes/vide.md' }, pane: 'right', tagInput: 'tag', splitAllowed: true, isSplitActive: true, explorer: 'full', deleted: true },
];

const log = (name: string) => (...a: unknown[]) => { journal.push([name, ...a]); };

async function play(s: Scenario): Promise<unknown> {
  journal.length = 0;
  editorProps = null;
  let tabs: NoteTab[] = [s.tab, { id: 'other', type: 'note', title: 'Autre', tags: ['x'] }];
  const setTabs = (u: React.SetStateAction<NoteTab[]>) => {
    tabs = typeof u === 'function' ? u(tabs) : u;
    journal.push(['setTabs', tabs]);
  };
  const explorer = {
    deleteNote: async (p: string) => { journal.push(['deleteNote', p]); return s.deleted ?? false; },
    ...(s.explorer === 'full' ? {
      moveInto: async (src: string, dest: string) => { journal.push(['moveInto', src, dest]); return `${dest}/moved.md`; },
      renameToTitle: async (p: string, title: string) => { journal.push(['renameToTitle', p, title]); },
    } : {}),
  };
  const right = s.pane === 'right';
  render(
    <NotesAppWorkspace
      inspectorAllowed
      splitAllowed={s.splitAllowed ?? true}
      editorPad={24}
      tabs={tabs}
      setTabs={setTabs}
      activeLeftTabId={right ? 'other' : s.tab.id}
      setActiveLeftTabId={log('setActiveLeftTabId')}
      activeRightTabId={right ? s.tab.id : null}
      setActiveRightTabId={log('setActiveRightTabId')}
      isSplitActive={s.isSplitActive ?? false}
      setIsSplitActive={log('setIsSplitActive')}
      isEditing={false}
      setIsEditing={log('setIsEditing')}
      saveStatus="saved"
      tagInput={s.tagInput ?? ''}
      setTagInput={log('setTagInput')}
      backlinksMap={s.backlinks ?? {}}
      semanticTopology={TOPOLOGY as never}
      semanticMapState={(s.mapState ?? 'ready') as never}
      notesDir="C:/notes"
      files={[]}
      subFolderFiles={{}}
      openNote={async (p, pane) => { journal.push(['openNote', p, pane]); }}
      closeTab={async (id) => { journal.push(['closeTab', id]); }}
      closeAllTabs={async () => { journal.push(['closeAllTabs']); }}
      saveNote={async (id, c) => { journal.push(['saveNote', id, c]); }}
      handleTabCheckboxClick={log('handleTabCheckboxClick')}
      handleTabLinkClick={async (n, pane) => { journal.push(['handleTabLinkClick', n, pane]); }}
      setSelectedPath={log('setSelectedPath')}
      showPrompt={async () => null}
      explorer={explorer}
    />,
  );
  // The right pane's editor is the last one rendered: the tab under test either way.
  const p = editorProps as Record<string, unknown> | null;
  if (!p) throw new Error('no editor rendered');
  const props: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(p)) props[k] = typeof v === 'function' ? 'fn' : v === undefined ? 'undefined' : v;
  const call = async (name: string, ...args: unknown[]) => {
    const f = p[name];
    journal.push([`→ ${name}`]);
    if (typeof f === 'function') await (f as (...a: unknown[]) => unknown)(...args);
    else journal.push(['absent']);
    await new Promise((r) => setTimeout(r, 0));
  };
  await call('setTitle', 'Lyon 2');
  await call('setMarkdown', '# neuf');
  await call('setSpine', 'SEMANTIC');
  await call('setTags', ['a', 'b']);
  await call('addTag');
  await call('removeTag', 'voyage');
  await call('removeTag', 'absent');
  await call('setIsEditing', false);
  await call('onSave', 'contenu');
  await call('onSave');
  await call('onCheckboxToggle', 2, '- [ ] pain', true);
  await call('onLinkClick', 'Paris');
  await call('saveNote', 'override');
  await call('onToggleSplit');
  await call('openNote', 'C:/notes/paris.md');
  await call('onDetach', 'texte vivant');
  await call('onDeleteNote');
  const moved = typeof p['onMoveToFolder'] === 'function' ? await (p['onMoveToFolder'] as (d: string, l: string) => Promise<unknown>)('C:/notes/voyages', 'live') : 'absent';
  await call('onTitleCommit', 'Nouveau titre', 'live 2');
  cleanup();
  return { props, moved, journal: JSON.parse(JSON.stringify(journal)) };
}

describe('NotesAppWorkspace.renderNoteTab, pinned (golden)', () => {
  it('the note editor gets exactly the same props and callbacks as before the split', async () => {
    checkGolden(join(__dirname, 'NotesAppWorkspace.renderNoteTab.golden.json'), await playTwice(SCENARIOS, play));
  });
});
