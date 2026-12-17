// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PlaneLayers.test.tsx — the list and the board must never disagree.
 *
 * A layers panel reads front-to-back, and the board's array reads back-to-front
 * (later is drawn later, so later is on top). Getting that inversion wrong is
 * the one bug a layers panel can have that makes every control lie. Since
 * doc 92 §17 the list is a TREE: folders, eyes, drops into a folder.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, createEvent, cleanup, within } from '@testing-library/react';
import PlaneLayers, { type PlaneLayersProps } from './PlaneLayers';
import { makeBoard, type Artboard } from './studioBoardStore';
import type { LayerGroup } from './layerTree';

const plane = (id: string, prompt: string, path?: string, groupId: string | null = null): Artboard => ({
  ...makeBoard({ id, prompt, route: 'gemini', at: 1, groupId }),
  ...(path ? { path, status: 'ready' as const } : {}),
});

/** Back to front, the way the board stores them. */
const BOARDS = [plane('a', 'the back one', 'C:/a.png'), plane('b', 'the middle one'), plane('c', 'the front one', 'C:/c.png')];
const URLS = { 'C:/a.png': 'data:image/png;base64,AAA', 'C:/c.png': 'data:image/png;base64,CCC' };

function show(boards = BOARDS, groups: LayerGroup[] = [], extra: Partial<PlaneLayersProps> = {}) {
  const h = {
    onSelect: vi.fn(), onFocusGroup: vi.fn(), onMove: vi.fn(), onStep: vi.fn(), onToggleEye: vi.fn(),
    onToggleFold: vi.fn(), onRenameGroup: vi.fn(), onClose: vi.fn(),
  };
  render(<PlaneLayers boards={boards} groups={groups} urls={URLS} selectedId={null} {...h} {...extra} />);
  return h;
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
});
afterEach(cleanup);

describe('the order it reads in', () => {
  it('puts the front plane at the top, like every layers panel since Photoshop', () => {
    show();
    const text = screen.getByTestId('plane-layers').textContent ?? '';
    expect(text.indexOf('the front one')).toBeLessThan(text.indexOf('the back one'));
  });

  it('cannot send the top row further forward, nor the bottom one further back', () => {
    // A control that does nothing must LOOK like it does nothing.
    show();
    expect(within(screen.getByTestId('layer-c')).getByLabelText('Bring forward')).toBeDisabled();
    expect(within(screen.getByTestId('layer-a')).getByLabelText('Send backward')).toBeDisabled();
  });

  it('steps the item the row belongs to, not the row above it', () => {
    const h = show();
    fireEvent.click(within(screen.getByTestId('layer-b')).getByLabelText('Bring forward'));
    expect(h.onStep).toHaveBeenCalledWith({ kind: 'plane', id: 'b' }, -1);
    fireEvent.click(within(screen.getByTestId('layer-b')).getByLabelText('Send backward'));
    expect(h.onStep).toHaveBeenCalledWith({ kind: 'plane', id: 'b' }, 1);
  });
});

describe('what a row shows', () => {
  it('selects the plane it names', () => {
    const h = show();
    fireEvent.click(screen.getByTitle('the middle one'));
    expect(h.onSelect).toHaveBeenCalledWith('b');
  });

  it('shows the picture when the board has it', () => {
    show();
    expect(screen.getByTestId('layer-c').querySelector('img')?.getAttribute('src')).toBe('data:image/png;base64,CCC');
  });

  it('shows the words when the picture has not come back', () => {
    show();
    const middle = screen.getByTestId('layer-b');
    expect(middle.querySelector('img')).toBeNull();
    expect(within(middle).getByText('the middle one')).toBeInTheDocument();
  });

  it('says the board is empty rather than showing an empty list', () => {
    show([]);
    expect(screen.getByText('Nothing on the board yet')).toBeInTheDocument();
  });
});

describe('folders and eyes', () => {
  const FOLDER: LayerGroup = { id: 'f', name: 'Layers · poster', parentId: null };
  const INSIDE = [plane('a', 'loose'), plane('b', 'layer one', undefined, 'f'), plane('c', 'layer two', undefined, 'f')];
  const HINT = 'Click: frame the folder. Double-click: rename.';

  it('shows a folder with its name and how many planes it holds, its planes indented under it', () => {
    show(INSIDE, [FOLDER]);
    const row = screen.getByTestId('layer-group-f');
    expect(within(row).getByText('Layers · poster')).toBeInTheDocument();
    expect(within(row).getByText('2')).toBeInTheDocument();
    expect(Number.parseInt(screen.getByTestId('layer-b').style.marginLeft, 10)).toBeGreaterThan(0);
  });

  it('turns the eye of a plane and of a folder', () => {
    const h = show(INSIDE, [FOLDER]);
    fireEvent.click(within(screen.getByTestId('layer-a')).getByLabelText('Hide'));
    expect(h.onToggleEye).toHaveBeenCalledWith({ kind: 'plane', id: 'a' });
    fireEvent.click(within(screen.getByTestId('layer-group-f')).getByLabelText('Hide'));
    expect(h.onToggleEye).toHaveBeenCalledWith({ kind: 'group', id: 'f' });
  });

  it('offers to SHOW what is hidden, and dims the rows under a hidden folder', () => {
    show(INSIDE, [{ ...FOLDER, hidden: true }]);
    expect(within(screen.getByTestId('layer-group-f')).getByLabelText('Show')).toBeInTheDocument();
    expect(Number(screen.getByTestId('layer-b').style.opacity)).toBeLessThan(1);
  });

  it('folds a folder, and a folded folder hides its rows', () => {
    const h = show(INSIDE, [FOLDER]);
    fireEvent.click(within(screen.getByTestId('layer-group-f')).getByLabelText('Fold'));
    expect(h.onToggleFold).toHaveBeenCalledWith('f');
    cleanup();
    show(INSIDE, [{ ...FOLDER, collapsed: true }]);
    expect(screen.queryByTestId('layer-b')).not.toBeInTheDocument();
  });

  it('frames the folder on a click, and renames it on a double click', () => {
    const h = show(INSIDE, [FOLDER]);
    fireEvent.click(screen.getByTitle(HINT));
    expect(h.onFocusGroup).toHaveBeenCalledWith('f');
    fireEvent.doubleClick(screen.getByTitle(HINT));
    const input = screen.getByLabelText('Folder name');
    fireEvent.change(input, { target: { value: 'Background' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(h.onRenameGroup).toHaveBeenCalledWith('f', 'Background');
  });

  it('stops being draggable while its name is edited, so the text can be selected', () => {
    show(INSIDE, [FOLDER]);
    expect(screen.getByTestId('layer-group-f').getAttribute('draggable')).toBe('true');
    fireEvent.doubleClick(screen.getByTitle(HINT));
    expect(screen.getByTestId('layer-group-f').getAttribute('draggable')).toBe('false');
  });

  it('keeps the old name when the new one is empty', () => {
    const h = show(INSIDE, [FOLDER]);
    fireEvent.doubleClick(screen.getByTitle(HINT));
    const input = screen.getByLabelText('Folder name');
    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(h.onRenameGroup).not.toHaveBeenCalled();
  });
});

describe('dragging a row', () => {
  /** jsdom implements no DragEvent, so the payload has to be handed in. */
  const DT = () => ({ effectAllowed: '', dropEffect: '', setData: vi.fn(), getData: vi.fn() });

  /**
   * Aims at a row's band and completes the gesture there. 🪤 jsdom builds a
   * plain Event and drops `clientY` on the floor, so it is defined by hand.
   */
  function dropOn(row: HTMLElement, at: number) {
    row.getBoundingClientRect = () => ({
      top: 0, bottom: 30, height: 30, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({}),
    });
    for (const type of ['dragOver', 'drop'] as const) {
      const event = createEvent[type](row, { dataTransfer: DT() } as unknown as EventInit);
      Object.defineProperty(event, 'clientY', { value: at });
      fireEvent(row, event);
    }
  }

  it('moves a row to the gap it was dropped in', () => {
    const h = show();
    // Rows read front-first: c (front), b, a (back). Drag the back one to the top.
    fireEvent.dragStart(screen.getByTestId('layer-a'), { dataTransfer: DT() });
    dropOn(screen.getByTestId('layer-c'), 3);
    expect(h.onMove).toHaveBeenCalledWith({ kind: 'plane', id: 'a' }, { parentId: null, index: 0 });
  });

  it('does nothing when a row is dropped where it already is', () => {
    const h = show();
    fireEvent.dragStart(screen.getByTestId('layer-b'), { dataTransfer: DT() });
    dropOn(screen.getByTestId('layer-b'), 3);
    expect(h.onMove).not.toHaveBeenCalled();
  });

  it('drops INTO a folder through the middle of its row, beside it through its edges', () => {
    const groups: LayerGroup[] = [{ id: 'f', name: 'F', parentId: null }];
    const boards = [plane('a', 'loose'), plane('b', 'inside', undefined, 'f')];
    const h = show(boards, groups);
    fireEvent.dragStart(screen.getByTestId('layer-a'), { dataTransfer: DT() });
    dropOn(screen.getByTestId('layer-group-f'), 15);
    expect(h.onMove).toHaveBeenLastCalledWith({ kind: 'plane', id: 'a' }, { parentId: 'f', index: 0 });
    fireEvent.dragStart(screen.getByTestId('layer-a'), { dataTransfer: DT() });
    dropOn(screen.getByTestId('layer-group-f'), 2);
    expect(h.onMove).toHaveBeenLastCalledWith({ kind: 'plane', id: 'a' }, { parentId: null, index: 0 });
  });

  it('drags a folder as a whole', () => {
    const groups: LayerGroup[] = [{ id: 'f', name: 'F', parentId: null }];
    const boards = [plane('b', 'inside', undefined, 'f'), plane('a', 'loose')];
    const h = show(boards, groups);
    fireEvent.dragStart(screen.getByTestId('layer-group-f'), { dataTransfer: DT() });
    dropOn(screen.getByTestId('layer-a'), 2);
    expect(h.onMove).toHaveBeenCalledWith({ kind: 'group', id: 'f' }, { parentId: null, index: 0 });
  });

  it('keeps the drag away from the canvas file-drop handler', () => {
    // 🚨 The canvas root listens for dragover/drop to import files: a row drag
    // that bubbled would open the capture flow over a gesture about ordering.
    const h = show();
    const onCanvasDrop = vi.fn();
    screen.getByTestId('plane-layers').parentElement?.addEventListener('drop', onCanvasDrop);
    fireEvent.dragStart(screen.getByTestId('layer-a'), { dataTransfer: DT() });
    dropOn(screen.getByTestId('layer-c'), 3);
    expect(h.onMove).toHaveBeenCalled();
    expect(onCanvasDrop).not.toHaveBeenCalled();
  });
});

describe('splitting a picture into layers, offered where layers are looked for', () => {
  it('runs when nothing blocks it', () => {
    const onRun = vi.fn();
    show(BOARDS, [], { split: { blocked: '', onRun } });
    fireEvent.click(screen.getByTestId('layers-split'));
    expect(onRun).toHaveBeenCalledTimes(1);
  });

  it('says WHY it cannot run, in the panel, and does not run', () => {
    const onRun = vi.fn();
    show(BOARDS, [], { split: { blocked: 'Needs an OpenRouter key (Settings).', onRun } });
    expect(screen.getByText('Needs an OpenRouter key (Settings).')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('layers-split'));
    expect(onRun).not.toHaveBeenCalled();
  });

  it('offers the key fixes where the key refusal is read', () => {
    const fix = { onAddKey: vi.fn(), onRecheck: vi.fn() };
    show(BOARDS, [], { split: { blocked: 'Needs an OpenRouter key (Settings).', onRun: vi.fn(), fix } });
    fireEvent.click(screen.getByText('Add my key'));
    fireEvent.click(screen.getByText('Check again'));
    expect(fix.onAddKey).toHaveBeenCalledTimes(1);
    expect(fix.onRecheck).toHaveBeenCalledTimes(1);
  });

  it('does not offer them when nothing blocks the split', () => {
    show(BOARDS, [], { split: { blocked: '', onRun: vi.fn(), fix: { onAddKey: vi.fn(), onRecheck: vi.fn() } } });
    expect(screen.queryByText('Add my key')).not.toBeInTheDocument();
  });

  it('shows the loader INSTEAD of the button while a split runs', () => {
    show(BOARDS, [], { split: { blocked: '', onRun: vi.fn(), runningSince: Date.now() } });
    expect(screen.getByTestId('infinity-loader')).toBeInTheDocument();
    expect(screen.queryByTestId('layers-split')).not.toBeInTheDocument();
  });

  it('is absent when the host offers no split', () => {
    show();
    expect(screen.queryByTestId('layers-split')).not.toBeInTheDocument();
  });
});

describe('making and removing folders (doc 92 §17.3)', () => {
  const inFolder = [plane('a', 'loose'), plane('x', 'layer one', undefined, 'g1'), plane('y', 'layer two', undefined, 'g1')];
  const G: LayerGroup[] = [{ id: 'g1', name: 'Split', parentId: null }];

  it('a new folder opens its name for typing at once', () => {
    const onNewFolder = vi.fn(() => 'g-new');
    // The new folder is on the board once the parent re-renders with it.
    const { rerender } = render(
      <PlaneLayers boards={inFolder} groups={G} urls={URLS} selectedId={null}
        onSelect={vi.fn()} onFocusGroup={vi.fn()} onMove={vi.fn()} onStep={vi.fn()} onToggleEye={vi.fn()}
        onToggleFold={vi.fn()} onRenameGroup={vi.fn()} onClose={vi.fn()} onNewFolder={onNewFolder} />,
    );
    fireEvent.click(screen.getByTestId('layers-new-folder'));
    expect(onNewFolder).toHaveBeenCalledTimes(1);
    rerender(
      <PlaneLayers boards={inFolder} groups={[...G, { id: 'g-new', name: 'New folder', parentId: null }]} urls={URLS} selectedId={null}
        onSelect={vi.fn()} onFocusGroup={vi.fn()} onMove={vi.fn()} onStep={vi.fn()} onToggleEye={vi.fn()}
        onToggleFold={vi.fn()} onRenameGroup={vi.fn()} onClose={vi.fn()} onNewFolder={onNewFolder} />,
    );
    const box = within(screen.getByTestId('layer-group-g-new')).getByLabelText('Folder name') as HTMLInputElement;
    expect(box.value).toBe('New folder');
  });

  it('a refused new folder opens nothing', () => {
    show(inFolder, G, { onNewFolder: () => null });
    fireEvent.click(screen.getByTestId('layers-new-folder'));
    expect(screen.queryByLabelText('Folder name')).toBeNull();
  });

  it('ungroup and delete act on the folder of their row, and delete says how many layers go', () => {
    const onUngroup = vi.fn();
    const onDeleteFolder = vi.fn();
    show(inFolder, G, { onUngroup, onDeleteFolder });
    fireEvent.click(screen.getByTestId('folder-ungroup-g1'));
    expect(onUngroup).toHaveBeenCalledWith('g1');
    const del = screen.getByTestId('folder-delete-g1');
    expect(del.getAttribute('aria-label')).toContain('2');
    fireEvent.click(del);
    expect(onDeleteFolder).toHaveBeenCalledWith('g1');
  });

  it('without the handlers, no dead buttons', () => {
    show(inFolder, G);
    expect(screen.queryByTestId('layers-new-folder')).toBeNull();
    expect(screen.queryByTestId('folder-ungroup-g1')).toBeNull();
    expect(screen.queryByTestId('folder-delete-g1')).toBeNull();
  });
});

describe('reversing a folder (doc 92 §25)', () => {
  it('offers « reverse » on a folder of two or more, and it acts on that folder', () => {
    const onReverseFolder = vi.fn();
    const boards = [plane('x', 'one', undefined, 'g1'), plane('y', 'two', undefined, 'g1'), plane('z', 'alone', undefined, 'g2')];
    const groups: LayerGroup[] = [{ id: 'g1', name: 'Split', parentId: null }, { id: 'g2', name: 'One', parentId: null }];
    show(boards, groups, { onReverseFolder });
    fireEvent.click(screen.getByTestId('folder-reverse-g1'));
    expect(onReverseFolder).toHaveBeenCalledWith('g1');
    // One layer has no order to turn: no button that does nothing.
    expect(screen.queryByTestId('folder-reverse-g2')).toBeNull();
  });
});
