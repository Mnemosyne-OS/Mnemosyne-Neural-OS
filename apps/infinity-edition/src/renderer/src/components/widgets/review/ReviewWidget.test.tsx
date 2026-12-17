// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import ReviewWidget from '../ReviewWidget';

vi.mock('../WidgetShell', () => ({
  default: ({ children, title, hasFarView }: { children: React.ReactNode; title: string; hasFarView?: boolean }) => (
    <div data-testid="shell" data-title={title} data-has-far={hasFarView ? 'yes' : 'no'}>{children}</div>
  ),
}));
// The distance is driven by the test (doc 196 §22): near unless a test says far.
const farState = vi.hoisted(() => ({ far: false }));
vi.mock('../../../hooks/useFarView', () => ({ useFarView: () => farState.far }));
vi.mock('../../canvas/canvasPan', async (orig) => ({ ...(await orig<typeof import('../../canvas/canvasPan')>()), requestWidgetFocus: vi.fn() }));
vi.mock('../chat/micDevice', async (orig) => ({ ...(await orig<typeof import('../chat/micDevice')>()), openMic: vi.fn() }));
import { openMic } from '../chat/micDevice';
vi.mock('../studio/brandKitResolve', async (orig) => ({ ...(await orig<typeof import('../studio/brandKitResolve')>()), resolveKitRefs: vi.fn() }));
import { KitResolveError, resolveKitRefs } from '../studio/brandKitResolve';
import { KIT_STORAGE_KEY, serializeKits } from '../studio/brandKit';
vi.mock('./thumbPng', async (orig) => ({ ...(await orig<typeof import('./thumbPng')>()), pngIfWebp: vi.fn(async () => null) }));
import { pngIfWebp } from './thumbPng';
import { mediaUrl } from '../explorer/explorerView';
const props = {} as ComponentProps<typeof ReviewWidget>;
import { requestWidgetFocus } from '../../canvas/canvasPan';
import {
  addNote, familyKey, filmFiles, filmLang, formatFrame, formatMoment, frameAt, groupVersions, isPortrait, noteAt, seekTimeOfFrame,
  upsertReview, withDeadline, type PanelReview,
} from './reviewPanelModel';

const r = (over: Partial<PanelReview>): PanelReview => ({
  id: 'rv_0000000000000001', file: 'C:\\g\\a.mp4', title: 'A', askedBy: { appId: 'm', label: 'Cursor' },
  createdAt: 1, state: 'waiting', version: 1, answers: [], ...over,
});

type Fn = ReturnType<typeof vi.fn>;
const api = window.mnemo.review as unknown as Record<
  'list' | 'answer' | 'wakeAgent' | 'onChanged' | 'host' | 'delete' | 'wake' | 'showFile' | 'flags' | 'categories' | 'copyFile' | 'dragOut' | 'thumb' | 'thumbForget' | 'thumbStats' | 'bufferChannels', Fn>;

/** jsdom has no DataTransfer: a small one that keeps what was set and lists its types. */
const transfer = () => {
  const data: Record<string, string> = {};
  return {
    setData: (k: string, v: string) => { data[k] = v; },
    getData: (k: string) => data[k] ?? '',
    get types() { return Object.keys(data); },
    effectAllowed: 'all', dropEffect: 'none',
  };
};

/** A film card once the list is read, by its film key (querySelector never throws, so it is checked). */
const findCard = (key: string) => waitFor(() => {
  const el = document.querySelector(`[data-film="${key}"]`);
  if (!el) throw new Error(`no card ${key}`);
  return el as HTMLElement;
});

/** The window, its list read, the film called `name` opened from its card. */
async function openFilm(list: PanelReview[], name: string) {
  api.list.mockResolvedValueOnce({ success: true, data: list });
  const view = render(<ReviewWidget {...props} />);
  fireEvent.click(await screen.findByRole('button', { name: `Open “${name}”` }));
  return view;
}

beforeEach(() => {
  farState.far = false;
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.mnemo.explorer.mediaKey = vi.fn().mockResolvedValue({ success: true, data: { key: 'k' } });
  api.list.mockReset().mockResolvedValue({ success: true, data: [] });
  api.answer.mockReset().mockResolvedValue({ success: true, data: r({}) });
  api.onChanged.mockReset().mockImplementation(() => () => {});
  api.flags.mockReset().mockResolvedValue({ success: false, error: 'UNKNOWN_REVIEW' });
  api.categories.mockReset().mockResolvedValue({ success: true, data: [] });
  api.thumb.mockReset().mockResolvedValue({ success: false, error: 'UNKNOWN_REVIEW' });
});

describe('reviewPanelModel', () => {
  it('a call main never answers ends in TIMEOUT; one that answers passes through', async () => {
    await expect(withDeadline(new Promise(() => {}), 5)).rejects.toThrow('TIMEOUT');
    await expect(withDeadline(Promise.resolve(3), 50)).resolves.toBe(3);
  });

  it('versions group under their first one; moments read as m:ss; an event replaces or adds', () => {
    const v1 = r({ id: 'a' });
    const v2 = r({ id: 'b', parentId: 'a', version: 2 });
    expect(groupVersions([v2, v1, r({ id: 'c' })]).map((g) => [g.root, g.versions.map((v) => v.id)])).toEqual([['a', ['a', 'b']], ['c', ['c']]]);
    expect(formatMoment(65.9)).toBe('1:05');
    expect(upsertReview([v1], { ...v1, title: 'X' })[0]?.title).toBe('X');
    expect(upsertReview([v1], v2).map((x) => x.id)).toEqual(['b', 'a']);
    expect(isPortrait(1080, 1920)).toBe(true);
    expect(isPortrait(0, 0)).toBe(false);
  });

  it('a frame starts at n / fps, is shown from its middle, and notes keep frame order', () => {
    expect(frameAt(1.08, 25)).toBe(27);
    expect(seekTimeOfFrame(27, 25)).toBeCloseTo(1.1, 5);
    expect(formatFrame(7)).toBe('f007');
    const a = noteAt(30, 30, 'b');
    expect(addNote([noteAt(40, 30, 'c')], a).map((n) => n.text)).toEqual(['b', 'c']);
  });

  it('a film\u2019s files include the copies the queue made', () => {
    const copy = { file: 'C:\\g\\a-8mb.mp4', bytes: 1, targetMB: 8, encoder: 'x', at: 1, jobId: 'ej_1' };
    expect(filmFiles([r({ copies: [copy] }), r({ id: 'b' })])).toEqual(['C:\\g\\a.mp4', copy.file]);
  });

  it('reads the language where the films say it, and the family a film\u2019s translations share', () => {
    expect(filmLang('C:\\f\\core-engine-masterclass-fr-v2-share.mp4', 'Formation Core Engine')).toBe('fr');
    expect(filmLang('C:\\f\\empresa-master.mp4', 'Empresa ES, scène serveur')).toBe('es');
    expect(filmLang('C:\\f\\voyage-en-italie.mp4', 'Voyage')).toBeNull();
    expect(filmLang('C:\\f\\a.mp4', 'Teaser (IT, 1m)')).toBe('it');
    expect(familyKey('C:\\f\\core-engine-masterclass-fr-v2-share.mp4')).toBe(familyKey('/f/core-engine-masterclass-es-share.mp4'));
  });
});

describe('the library: one card per film (doc 244 §6)', () => {
  const fr = r({ id: 'rv_000000000000vfr1', file: 'C:\\o\\vectorization-768d-fr-share.mp4', title: 'Vectorisation 768D (FR, 2m56s)', createdAt: 10 });
  const en = r({ id: 'rv_000000000000ven1', file: 'C:\\o\\vectorization-768d-en-share.mp4', title: 'Vectorization 768D (EN, 2m56s)', createdAt: 11 });
  const es = r({ id: 'rv_000000000000ves1', file: 'C:\\o\\vectorization-768d-es-share.mp4', title: 'Vectorization 768D (ES, 3m00s)', createdAt: 12 });
  const t1 = r({ id: 'rv_00000000000tr001', file: 'C:\\o\\apres-troll-fr-youtube.mp4', title: 'Service après-troll v1', createdAt: 2 });
  const t2 = r({ id: 'rv_00000000000tr002', file: 'C:\\o\\apres-troll-fr-v2-youtube.mp4', title: 'Service après-troll v2', createdAt: 3, version: 2, parentId: t1.id, state: 'approved' });
  const shown = () => [...document.querySelectorAll('[data-film]')].map((e) => e.getAttribute('data-film'));

  it('says it is reading, then that there is none; an unreadable list is said, and retried', async () => {
    api.list.mockReset().mockResolvedValueOnce({ success: false, error: 'EACCES' }).mockResolvedValueOnce({ success: true, data: [] });
    render(<ReviewWidget {...props} />);
    expect(screen.getByText('Reading…')).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Could not read the reviews: EACCES'));
    fireEvent.click(screen.getByText('Retry'));
    await waitFor(() => expect(screen.getByText(/^No review yet/)).toBeTruthy());
  });

  it('three languages of one film are ONE card with a pill each; the window opens on what waits', async () => {
    api.list.mockResolvedValue({ success: true, data: [fr, en, es, t1, t2] });
    render(<ReviewWidget {...props} />);
    const card = await findCard('f:vectorization-768d');
    expect(within(card).getByRole('button', { name: 'Open “Vectorisation 768D”' })).toBeTruthy();
    expect(within(card).getAllByRole('button', { name: /· V1 · Waiting$/ }).map((b) => b.getAttribute('aria-label')))
      .toEqual(['French · V1 · Waiting', 'English · V1 · Waiting', 'Spanish · V1 · Waiting']);
    // A flag clicked shows that language on the card: its file is the one the share buttons give (Tony, 2026-11-17).
    api.showFile.mockReset().mockResolvedValue({ success: true, data: null });
    const english = within(card).getByRole('button', { name: 'English · V1 · Waiting' });
    fireEvent.click(english);
    expect(english.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(card).getByRole('button', { name: 'Opens the folder that holds this video, the file selected' }));
    await waitFor(() => expect(api.showFile).toHaveBeenCalledWith({ id: en.id }));
    // The approved retake hides its waiting v1: the troll film is not "to review".
    expect(shown()).toEqual(['f:vectorization-768d']);
    const piles = screen.getByRole('group', { name: 'What to show' });
    expect(within(piles).getByRole('button', { name: 'To review 1' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(piles).getByRole('button', { name: 'Ready to publish 1' }));
    expect(shown()).toEqual(['f:apres-troll']);
    expect(window.localStorage.getItem('mnemo:review_pile')).toBe('ready');
    fireEvent.click(within(piles).getByRole('button', { name: 'All 2' }));
    expect(shown()).toHaveLength(2);
    // The title counts the films waiting, never the versions.
    expect(screen.getByTestId('shell').getAttribute('data-title')).toBe('REVIEW · 1');
  });

  it('opens on what waits whatever pile was chosen last time; a pile clicked now holds through a rebuild; an empty one is no choice (doc 244 §5)', async () => {
    window.localStorage.setItem('mnemo:review_pile', 'ready');
    api.list.mockResolvedValue({ success: true, data: [fr, t1, t2] });
    const first = render(<ReviewWidget {...props} />);
    const piles = await screen.findByRole('group', { name: 'What to show' });
    await waitFor(() => expect(within(piles).getByRole('button', { name: 'To review 1' }).getAttribute('aria-pressed')).toBe('true'));
    expect(within(piles).getByRole('button', { name: 'Sent 0' }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(within(piles).getByRole('button', { name: 'Ready to publish 1' }));
    expect(shown()).toEqual(['f:apres-troll']);
    first.unmount();
    // The window rebuilt in the same run (a desktop switch) keeps the pile clicked.
    render(<ReviewWidget {...props} />);
    await waitFor(() => expect(within(screen.getByRole('group', { name: 'What to show' })).getByRole('button', { name: 'Ready to publish 1' }).getAttribute('aria-pressed')).toBe('true'));
  });

  it('a card shows its video\u2019s thumbnail, and the system\u2019s picture when that file is gone', async () => {
    const thumb = { file: 'C:\\Users\\t\\.mnemosyne\\reviews\\rv_000000000000vfr1\\thumb-9.png', at: 9, source: 'frame' as const, width: 1280, height: 720 };
    api.list.mockResolvedValue({ success: true, data: [{ ...fr, thumb }] });
    render(<ReviewWidget {...props} />);
    const card = await findCard('f:vectorization-768d');
    const img = () => card.querySelector('.rv-thumb-in img') as HTMLImageElement;
    await waitFor(() => expect(img()?.getAttribute('src')).toMatch(/^mnemo-media:\/\/f\//));
    fireEvent.error(img());
    expect(img().getAttribute('src')).toMatch(/^mnemo-media:\/\/t\//);
  });

  it('a kept pile that holds no film any more gives the films that wait', async () => {
    window.localStorage.setItem('mnemo:review_pile', 'sent');
    api.list.mockResolvedValue({ success: true, data: [fr] });
    render(<ReviewWidget {...props} />);
    await waitFor(() => expect(shown()).toEqual(['f:vectorization-768d']));
    expect(within(screen.getByRole('group', { name: 'What to show' })).getByRole('button', { name: 'To review 1' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('the search finds a film by any version\u2019s title, accents and dashes aside; the counts do not move', async () => {
    api.list.mockResolvedValue({ success: true, data: [fr, en, t1, t2] });
    render(<ReviewWidget {...props} />);
    fireEvent.click(await screen.findByRole('button', { name: 'All 2' }));
    fireEvent.change(screen.getByLabelText('Search a title'), { target: { value: 'apres troll' } });
    expect(shown()).toEqual(['f:apres-troll']);
    fireEvent.change(screen.getByLabelText('Search a title'), { target: { value: 'embedding zzz' } });
    expect(screen.getByText('Nothing matches.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'All 2' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(shown()).toHaveLength(2);
  });

  it('the language chips keep the films in a language, and the ones missing a translation', async () => {
    const solo = r({ id: 'rv_00000000000solo1', file: 'C:\\o\\mnemosyne-os-recherche-fr-v1.mp4', title: 'Film chercheurs v1 (9:16)', createdAt: 20 });
    api.list.mockResolvedValue({ success: true, data: [fr, en, es, solo] });
    render(<ReviewWidget {...props} />);
    const chips = await screen.findByRole('group', { name: 'Language' });
    fireEvent.click(within(chips).getByRole('button', { name: 'English 1' }));
    expect(shown()).toEqual(['f:vectorization-768d']);
    fireEvent.click(within(chips).getByRole('button', { name: 'Translation missing 1' }));
    expect(shown()).toEqual(['f:mnemosyne-os-recherche']);
    expect(window.localStorage.getItem('mnemo:review_library_lang')).toBe('missing');
    const card = document.querySelector('[data-film="f:mnemosyne-os-recherche"]') as HTMLElement;
    expect(within(card).getByRole('img', { name: 'English: not translated yet' })).toBeTruthy();
  });

  it('"Put aside" marks every video of the film at once; the film leaves the piles and comes back from its own', async () => {
    api.list.mockReset()
      .mockResolvedValueOnce({ success: true, data: [fr, en] })
      // Put aside after the videos arrived, as a click always is.
      .mockResolvedValueOnce({ success: true, data: [{ ...fr, asideAt: 50 }, { ...en, asideAt: 50 }] })
      .mockResolvedValueOnce({ success: true, data: [fr, en] });
    api.flags.mockResolvedValue({ success: true, data: { ...fr, asideAt: 50 } });
    render(<ReviewWidget {...props} />);
    // An icon on the card's line, pressed once set (Tony, 2026-11-17: icons rather than words in the menu).
    fireEvent.click(within(await findCard('f:vectorization-768d')).getByRole('button', { name: 'Put aside' }));
    await waitFor(() => expect(api.flags).toHaveBeenCalledWith({ ids: [fr.id, en.id], aside: true }));
    await waitFor(() => expect(shown()).toEqual([]));
    fireEvent.click(screen.getByRole('button', { name: 'Put aside · 1' }));
    expect(shown()).toEqual(['f:vectorization-768d']);
    const back = within(await findCard('f:vectorization-768d')).getByRole('button', { name: 'Bring back' });
    expect(back.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(back);
    await waitFor(() => expect(api.flags).toHaveBeenLastCalledWith({ ids: [fr.id, en.id], aside: false }));
  });

  it('a refused mark is said in words, and nothing moves', async () => {
    api.list.mockResolvedValue({ success: true, data: [fr] });
    api.flags.mockResolvedValue({ success: false, error: 'EPERM' });
    render(<ReviewWidget {...props} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Pin “Vectorisation 768D” on top' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Not saved: EPERM'));
    expect(shown()).toEqual(['f:vectorization-768d']);
  });

  it('the marks are icons on the card line, pressed when set; the ⋯ menu keeps the collection only', async () => {
    api.list.mockReset()
      .mockResolvedValueOnce({ success: true, data: [fr, en] })
      .mockResolvedValue({ success: true, data: [{ ...fr, favourite: true }, { ...en, favourite: true }] });
    api.flags.mockResolvedValue({ success: true, data: { ...fr, favourite: true } });
    render(<ReviewWidget {...props} />);
    const card = await findCard('f:vectorization-768d');
    const star = within(card).getByRole('button', { name: 'Add “Vectorisation 768D” to favourites' });
    expect(star.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(star);
    await waitFor(() => expect(api.flags).toHaveBeenCalledWith({ ids: [fr.id, en.id], favourite: true }));
    await waitFor(() => expect(within(card).getByRole('button', { name: /favourites/ }).getAttribute('aria-pressed')).toBe('true'));
    // A mark never opens the menu, and the menu no longer repeats them.
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(within(card).getByRole('button', { name: 'Menu of “Vectorisation 768D”' }));
    const menu = screen.getByRole('menu');
    expect(within(menu).queryByRole('menuitem', { name: /Pin|Put aside|Delete/ })).toBeNull();
    expect(within(menu).getByRole('textbox', { name: 'New collection' })).toBeTruthy();
  });

  it('the card line is under the main menu’s lens: every icon of it swells under the pointer (Tony, 2026-11-17)', async () => {
    api.list.mockResolvedValue({ success: true, data: [fr] });
    render(<ReviewWidget {...props} />);
    const card = await findCard('f:vectorization-768d');
    const foot = card.querySelector('.rv-film-foot') as HTMLElement;
    const icons = [...foot.querySelectorAll<HTMLElement>('.rv-icon')];
    // Folder, copy, drag, pin, favourite, aside, delete, menu: all of them under the lens.
    expect(icons).toHaveLength(8);
    expect(icons.every((i) => i.hasAttribute('data-dock-lens'))).toBe(true);
    // jsdom lays nothing out: every icon sits at 0,0, so a pointer there swells the first one.
    fireEvent.pointerMove(foot, { clientX: 0, clientY: 0 });
    await waitFor(() => expect(icons[0]!.style.transform).toMatch(/scale\(1\.\d+\)/));
  });

  it('collections: a section per collection used; a card dropped on one is sorted by main; a new collection takes the film', async () => {
    const SHORTS = { id: 'cat_aaaaaaaaaa', name: 'Shorts' };
    const inShorts = { ...t1, state: 'waiting' as const, category: SHORTS.id };
    api.categories.mockResolvedValue({ success: true, data: [SHORTS] });
    api.list.mockResolvedValue({ success: true, data: [fr, inShorts] });
    api.flags.mockResolvedValue({ success: true, data: { ...fr, category: SHORTS.id } });
    render(<ReviewWidget {...props} />);
    await waitFor(() => expect([...document.querySelectorAll('[data-shelf]')].map((s) => s.getAttribute('data-shelf'))).toEqual([SHORTS.id, 'none']));
    expect(screen.getByRole('heading', { name: /^Shorts/ })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /^No collection/ })).toBeTruthy();
    const dt = transfer();
    fireEvent.dragStart(document.querySelector('[data-film="f:vectorization-768d"]')!, { dataTransfer: dt });
    const shelf = document.querySelector(`[data-shelf="${SHORTS.id}"]`)!;
    fireEvent.dragOver(shelf, { dataTransfer: dt });
    expect(shelf.className).toContain('drop');
    fireEvent.drop(shelf, { dataTransfer: dt });
    await waitFor(() => expect(api.flags).toHaveBeenCalledWith({ ids: [fr.id], category: SHORTS.id }));
    // A drag that is no film card is refused by a section.
    fireEvent.dragOver(shelf, { dataTransfer: { getData: () => '', types: ['Files'], dropEffect: 'none' } });
    // The menu makes a collection and puts the film in it.
    api.categories.mockResolvedValueOnce({ success: true, data: [SHORTS, { id: 'cat_dddddddddd', name: 'Démos' }] });
    fireEvent.click(screen.getByRole('button', { name: 'Menu of “Service après-troll”' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'New collection' }), { target: { value: 'Démos' } });
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'New collection' }), { key: 'Enter' });
    await waitFor(() => expect(api.categories).toHaveBeenCalledWith({ action: 'add', name: 'Démos' }));
    await waitFor(() => expect(api.flags).toHaveBeenLastCalledWith({ ids: [t1.id], category: 'cat_dddddddddd' }));
  });

  it('a refused collection name is said in words', async () => {
    api.list.mockResolvedValue({ success: true, data: [fr] });
    render(<ReviewWidget {...props} />);
    api.categories.mockResolvedValueOnce({ success: false, error: 'DUPLICATE' });
    fireEvent.click(await screen.findByRole('button', { name: 'Menu of “Vectorisation 768D”' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'New collection' }), { target: { value: 'shorts' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Category not saved: this name already exists'));
  });

  it('D12: a category list that cannot be read is said, never every film silently "without collection"', async () => {
    api.categories.mockResolvedValue({ success: false, error: 'UNREADABLE' });
    render(<ReviewWidget {...props} />);
    expect(await screen.findByText('Categories unreadable: UNREADABLE')).toBeTruthy();
  });

  it('deleting a film from its card sends every version of every video, after asking; the script stays', async () => {
    api.list.mockResolvedValue({ success: true, data: [fr, en] });
    api.delete.mockReset().mockResolvedValueOnce({ success: true, data: { removed: [fr.id, en.id], failed: [], trashedVideos: [], keptVideos: [] } });
    render(<ReviewWidget {...props} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete “Vectorisation 768D”' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete “Vectorisation 768D”?' });
    expect(within(dialog).getByText("The film's script is never deleted: it stays in the film's folder.")).toBeTruthy();
    expect(dialog.textContent).toContain('Versions going to the trash, with their voice notes: 2.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith({ ids: [fr.id, en.id], withVideos: false }));
    await waitFor(() => expect(shown()).toEqual([]));
  });

  it('the ⋯ menu is drawn over the app, inside its window: never cut at the window’s edge; a scroll of the list closes it', async () => {
    api.list.mockResolvedValue({ success: true, data: [fr] });
    render(<ReviewWidget {...props} />);
    const more = await screen.findByRole('button', { name: 'Menu of “Vectorisation 768D”' });
    // A card at the left edge, low in the window (Tony's capture): the menu would leave by the left and the bottom.
    vi.spyOn(more, 'getBoundingClientRect').mockReturnValue({ left: 40, right: 76, top: 700, bottom: 736, width: 36, height: 36, x: 40, y: 700, toJSON: () => ({}) } as DOMRect);
    const tall = vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(320);
    try {
      fireEvent.click(more);
      const menu = await screen.findByRole('menu');
      expect(menu.parentElement).toBe(document.body);
      await waitFor(() => expect(menu.style.visibility).toBe('visible'));
      // jsdom's window is 1024 × 768: pushed back inside on the left, and above the button for want of room under it.
      expect(menu.style.left).toBe('12px');
      expect(menu.style.top).toBe(`${700 - 6 - 320}px`);
      fireEvent.scroll(menu);
      expect(screen.getByRole('menu')).toBeTruthy();
      fireEvent.scroll(document.querySelector('.rv-lib') as HTMLElement);
      expect(screen.queryByRole('menu')).toBeNull();
    } finally {
      tall.mockRestore();
    }
  });

  it('a card shares the video it shows: its folder, a copy, a drag into a conversation (Tony, 2026-11-17)', async () => {
    api.list.mockResolvedValue({ success: true, data: [fr] });
    api.showFile.mockReset().mockResolvedValue({ success: true, data: null });
    api.copyFile.mockReset().mockResolvedValue({ success: true, data: 'file' });
    api.dragOut.mockReset().mockResolvedValue({ success: true, data: null });
    render(<ReviewWidget {...props} />);
    const card = await findCard('f:vectorization-768d');
    fireEvent.click(within(card).getByRole('button', { name: 'Opens the folder that holds this video, the file selected' }));
    await waitFor(() => expect(api.showFile).toHaveBeenCalledWith({ id: fr.id }));
    fireEvent.click(within(card).getByRole('button', { name: /^Copy the video/ }));
    await waitFor(() => expect(api.copyFile).toHaveBeenCalledWith({ id: fr.id }));
    expect(await screen.findByText('Video copied: Ctrl+V pastes it')).toBeTruthy();
    fireEvent.dragStart(within(card).getByRole('img', { name: 'Drag the video to another app' }));
    await waitFor(() => expect(api.dragOut).toHaveBeenCalledWith({ id: fr.id }));
  });

  it('deleting a film takes its thumbnail proposals with it: none comes back as a film of its own', async () => {
    const pic = r({ id: 'rv_000000000thumb01', file: 'C:\\o\\vectorization-thumb.png', title: 'Miniature', thumbnailOf: fr.id, createdAt: 13 });
    api.list.mockResolvedValue({ success: true, data: [fr, en, pic] });
    api.delete.mockReset().mockResolvedValueOnce({ success: true, data: { removed: [fr.id, pic.id, en.id], failed: [], trashedVideos: [], keptVideos: [] } });
    render(<ReviewWidget {...props} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete “Vectorisation 768D”' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete “Vectorisation 768D”?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith({ ids: [fr.id, pic.id, en.id], withVideos: false }));
  });

  it('resting on a picture plays the film after 350 ms; leaving stops it', async () => {
    api.list.mockResolvedValue({ success: true, data: [fr] });
    render(<ReviewWidget {...props} />);
    const pic = (await findCard('f:vectorization-768d')).querySelector('.rv-thumb-in') as HTMLElement;
    vi.useFakeTimers();
    try {
      fireEvent.mouseEnter(pic);
      act(() => { vi.advanceTimersByTime(349); });
      expect(pic.querySelector('video')).toBeNull();
      act(() => { vi.advanceTimersByTime(1); });
      expect(pic.querySelector('video')).not.toBeNull();
      fireEvent.mouseLeave(pic);
      expect(pic.querySelector('video')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a film\u2019s page (doc 244 §7)', () => {
  it('opens on the video that waits, a tab per video, three steps; Escape and the arrow go back', async () => {
    const fr = r({ id: 'rv_000000000000xf01', file: 'C:\\o\\explainer-fr-master.mp4', title: 'Explainer FR', state: 'approved' });
    const es = r({ id: 'rv_000000000000xs01', file: 'C:\\o\\explainer-es-master.mp4', title: 'Explainer ES', createdAt: 2 });
    await openFilm([fr, es], 'Explainer');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Explainer');
    const tabs = screen.getByRole('tablist', { name: 'Videos of the film' });
    expect(within(tabs).getAllByRole('tab').map((x) => [x.getAttribute('aria-label'), x.getAttribute('aria-selected')]))
      .toEqual([['French · V1 · Approved', 'false'], ['Spanish · V1 · Waiting', 'true']]);
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('Explainer ES');
    expect(screen.getByRole('button', { name: '1 · Review' }).getAttribute('aria-pressed')).toBe('true');
    // The approved video opens on Prepare.
    fireEvent.click(within(tabs).getByRole('tab', { name: 'French · V1 · Approved' }));
    expect(screen.getByRole('button', { name: '2 · Prepare' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.keyDown(screen.getByRole('heading', { level: 2 }), { key: 'Escape' });
    expect(await screen.findByRole('group', { name: 'What to show' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open “Explainer”' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Back to the library' }));
    expect(await screen.findByRole('group', { name: 'What to show' })).toBeTruthy();
  });

  it('seen from afar on a video under review, the window is that video and its language tabs; elsewhere, the usual far view (Tony, 2026-11-17)', async () => {
    farState.far = true;
    const fr = r({ id: 'rv_000000000000ofr1', file: 'C:\\o\\opus-fr.mp4', title: 'Opus FR', createdAt: 2 });
    const en = r({ id: 'rv_000000000000oen1', file: 'C:\\o\\opus-en.mp4', title: 'Opus EN', createdAt: 3, state: 'approved' });
    await openFilm([fr, en], 'Opus');
    await waitFor(() => expect(document.querySelector('.rv-root.rv-far-watch')).not.toBeNull());
    expect(screen.queryByTestId('review-far')).toBeNull();
    // The tabs stay at hand: another language from afar.
    fireEvent.click(screen.getByRole('tab', { name: /^English/ }));
    // The approved English video opens on Prepare: no video to watch there, the usual far view comes back.
    await waitFor(() => expect(screen.getByTestId('review-far')).toBeTruthy());
    expect(document.querySelector('.rv-root.rv-far-watch')).toBeNull();
  });

  it('a tab to another language takes it at the same moment, playing if it played', async () => {
    const fr = r({ id: 'rv_000000000000pfr1', file: 'C:\\o\\pulse-fr.mp4', title: 'Pulse FR', createdAt: 2 });
    const en = r({ id: 'rv_000000000000pen1', file: 'C:\\o\\pulse-en.mp4', title: 'Pulse EN', createdAt: 3 });
    await openFilm([fr, en], 'Pulse');
    const first = await waitFor(() => {
      const v = document.querySelector('video.rv-media') as HTMLVideoElement | null;
      if (!v) throw new Error('no video');
      return v;
    });
    Object.defineProperty(first, 'currentTime', { configurable: true, get: () => 42 });
    fireEvent.play(first);
    fireEvent.timeUpdate(first);
    fireEvent.click(screen.getByRole('tab', { name: /^English/ }));
    const next = await waitFor(() => {
      const v = document.querySelector('video.rv-media') as HTMLVideoElement | null;
      if (!v || v === first) throw new Error('same video');
      return v;
    });
    let at = 0;
    Object.defineProperty(next, 'currentTime', { configurable: true, get: () => at, set: (s: number) => { at = s; } });
    Object.defineProperty(next, 'duration', { configurable: true, get: () => 100 });
    const play = vi.fn().mockResolvedValue(undefined);
    next.play = play;
    fireEvent.loadedMetadata(next);
    expect(at).toBe(42);
    expect(play).toHaveBeenCalled();
  });

  it('the film page\u2019s header shares the video shown from Review on, and says a refusal', async () => {
    api.showFile.mockReset().mockResolvedValue({ success: false, error: 'MISSING' });
    await openFilm([r({ title: 'Film v1' })], 'Film');
    expect(screen.getByRole('button', { name: '1 · Review' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Opens the folder that holds this video, the file selected' }));
    await waitFor(() => expect(api.showFile).toHaveBeenCalledWith({ id: 'rv_0000000000000001' }));
    expect(await screen.findByText('Folder not opened: MISSING')).toBeTruthy();
  });

  it('Prepare stays shown when a retake arrives: a thumbnail being made is never dropped', async () => {
    let push: ((e: { kind: string; review: PanelReview }) => void) | null = null;
    api.onChanged.mockImplementation((cb: typeof push) => { push = cb; return () => {}; });
    const v1 = r({ title: 'Film v1', state: 'approved' });
    await openFilm([v1], 'Film');
    await waitFor(() => expect(screen.getByRole('button', { name: '2 · Prepare' }).getAttribute('aria-pressed')).toBe('true'));
    act(() => push?.({ kind: 'opened', review: r({ id: 'rv_00000000000000v2', parentId: v1.id, version: 2, title: 'Film v2', createdAt: 5 }) }));
    await waitFor(() => expect(screen.getAllByRole('tab')[0]?.getAttribute('aria-label')).toMatch(/V2/));
    expect(screen.getByRole('button', { name: '2 · Prepare' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('Prepare shown beside the Review step kept mounted: React meets no two children with one key (field 2026-11-17)', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      // One video, so one tab: a key met twice can only be the steps' own panels.
      await openFilm([r({ title: 'Film v1', state: 'approved' })], 'Film');
      await screen.findByRole('group', { name: 'Platforms' });
      expect(error.mock.calls.filter((c) => String(c[0]).includes('same key')).map((c) => c[1])).toEqual([]);
    } finally {
      error.mockRestore();
    }
  });

  it('a tab to another language from Prepare leaves ONE Review step in the page, the one of the new video', async () => {
    const fr = r({ id: 'rv_000000000000qfr1', file: 'C:\\o\\quartz-fr.mp4', title: 'Quartz FR', state: 'approved', createdAt: 2 });
    const en = r({ id: 'rv_000000000000qen1', file: 'C:\\o\\quartz-en.mp4', title: 'Quartz EN', state: 'approved', createdAt: 3 });
    await openFilm([fr, en], 'Quartz');
    await screen.findByRole('group', { name: 'Platforms' });
    expect([...document.querySelectorAll('.rv-detail-wrap h3')].map((h) => h.textContent)).toEqual(['Quartz FR']);
    fireEvent.click(screen.getByRole('tab', { name: /^English/ }));
    await waitFor(() => expect(screen.getByRole('tab', { name: /^English/ }).getAttribute('aria-selected')).toBe('true'));
    // Under one key for both steps, React kept the French video's Review step in the page, hidden, with its video element.
    expect([...document.querySelectorAll('.rv-detail-wrap h3')].map((h) => h.textContent)).toEqual(['Quartz EN']);
  });

  it('the ⋯ menu closes on a press outside and on Escape, which closes the menu only', async () => {
    await openFilm([r({ title: 'Film A' })], 'Film A');
    const more = screen.getByRole('button', { name: 'Menu of “Film A”' });
    fireEvent.click(more);
    expect(screen.getByRole('menu')).toBeTruthy();
    // The board's plane swallows mousedown: a press outside arrives as a pointerdown.
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(more);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    // Still the film's page: the page's own Escape never heard it.
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Film A');
  });

  it('sends a typed change, and follows main\u2019s events; a comment typed survives a look at another step', async () => {
    let push: ((e: { kind: string; review: PanelReview }) => void) | null = null;
    api.onChanged.mockImplementation((cb: typeof push) => { push = cb; return () => {}; });
    await openFilm([r({ title: 'Film v1' })], 'Film');
    fireEvent.change(screen.getByLabelText('What should change?'), { target: { value: 'plus court' } });
    fireEvent.click(screen.getByRole('button', { name: '2 · Prepare' }));
    fireEvent.click(screen.getByRole('button', { name: '1 · Review' }));
    expect((screen.getByLabelText('What should change?') as HTMLTextAreaElement).value).toBe('plus court');
    fireEvent.click(screen.getByText('Change'));
    await waitFor(() => expect(api.answer).toHaveBeenCalledWith({ id: 'rv_0000000000000001', verdict: 'changes', text: 'plus court' }));
    act(() => push?.({ kind: 'answered', review: r({ title: 'Film v1', state: 'approved', answers: [{ at: 2, from: 'telegram', verdict: 'approve' }] }) }));
    await waitFor(() => expect(screen.getByRole('tab', { name: 'V1 · Approved' })).toBeTruthy());
    expect(api.host).not.toHaveBeenCalled();
  });

  it('a voice note being recorded ends and leaves when another step shows: the mic never stays open unseen', async () => {
    const track = { stop: vi.fn() };
    vi.mocked(openMic).mockResolvedValueOnce({ getTracks: () => [track] } as unknown as MediaStream);
    const made: Array<{ state: string; stop: () => void }> = [];
    class FakeRecorder {
      state = 'inactive';
      mimeType = 'audio/webm';
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      // A real MediaRecorder always keeps the stream it records: the unmount stops its tracks through it.
      stream: MediaStream;
      constructor(stream: MediaStream) { this.stream = stream; made.push(this); }
      start() { this.state = 'recording'; }
      stop() { this.state = 'inactive'; this.ondataavailable?.({ data: new Blob(['voice']) }); this.onstop?.(); }
    }
    vi.stubGlobal('MediaRecorder', FakeRecorder);
    // jsdom's Blob has no arrayBuffer(); Chromium's has. Read it the way jsdom can, for this test only.
    const proto = Blob.prototype as unknown as { arrayBuffer?: () => Promise<ArrayBuffer> };
    const had = proto.arrayBuffer;
    if (!had) {
      proto.arrayBuffer = function (this: Blob) {
        return new Promise<ArrayBuffer>((ok, ko) => {
          const fr = new FileReader();
          fr.onload = () => ok(fr.result as ArrayBuffer);
          fr.onerror = () => ko(fr.error);
          fr.readAsArrayBuffer(this);
        });
      };
    }
    const voice = (window.mnemo.review as unknown as { answerVoice: Fn }).answerVoice;
    voice.mockReset().mockResolvedValue({ success: true, data: r({}) });
    try {
      await openFilm([r({ title: 'Film v1' })], 'Film');
      fireEvent.click(screen.getByRole('button', { name: 'Voice note' }));
      await waitFor(() => expect(made[0]?.state).toBe('recording'));
      fireEvent.click(screen.getByRole('button', { name: '2 · Prepare' }));
      await waitFor(() => expect(voice).toHaveBeenCalledWith(expect.objectContaining({ id: 'rv_0000000000000001', verdict: null })));
      expect(made[0]?.state).toBe('inactive');
      expect(track.stop).toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      if (!had) delete proto.arrayBuffer;
    }
  });

  it('Change with an empty field asks for changes, it is not refused', async () => {
    await openFilm([r({ title: 'Film A' })], 'Film A');
    fireEvent.click(screen.getByText('Change'));
    await waitFor(() => expect(api.answer).toHaveBeenCalledWith({ id: 'rv_0000000000000001', verdict: 'changes' }));
  });

  it('a retake becomes the video\u2019s last version; V1/V2 switch, the typed text stays; a rewritten file says so', async () => {
    let push: ((e: { kind: string; review: PanelReview }) => void) | null = null;
    api.onChanged.mockImplementation((cb: typeof push) => { push = cb; return () => {}; });
    await openFilm([r({ id: 'rv_00000000000000v1', title: 'Irina v1', state: 'changes' })], 'Irina');
    fireEvent.change(screen.getByLabelText('What should change?'), { target: { value: 'en cours' } });
    act(() => push?.({ kind: 'opened', review: r({ id: 'rv_00000000000000v2', parentId: 'rv_00000000000000v1', version: 2, title: 'Irina v2', createdAt: 5 }) }));
    await waitFor(() => expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('Irina v2'));
    expect(screen.getAllByRole('tab')).toHaveLength(1);
    expect((screen.getByLabelText('What should change?') as HTMLTextAreaElement).value).toBe('en cours');
    fireEvent.click(screen.getByRole('button', { name: 'V1' }));
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('Irina v1');
    // v1 and v2 point at the same file (a.mp4): what plays is v2.
    expect(screen.getByRole('note').textContent).toContain('v2');
  });

  it('steps frame by frame, pins notes on exact frames, and sends each note at once, alone', async () => {
    const proto = window.HTMLMediaElement.prototype;
    let time = 0;
    const desc = Object.getOwnPropertyDescriptor(proto, 'currentTime');
    const pause = vi.spyOn(proto, 'pause').mockImplementation(() => {});
    Object.defineProperty(proto, 'currentTime', { configurable: true, get: () => time, set: (v: number) => { time = v; } });
    try {
      await openFilm([r({ title: 'Film', fps: 25 })], 'Film');
      await waitFor(() => expect(screen.getByText('+1 frame')).toBeTruthy());
      for (let i = 0; i < 3; i++) fireEvent.click(screen.getByText('+1 frame'));
      expect(screen.getByText('0:00 · f003')).toBeTruthy();
      fireEvent.click(screen.getByText('+1 s'));
      expect(screen.getByText('0:01 · f028')).toBeTruthy();
      fireEvent.keyDown(screen.getByText('+1 s'), { key: 'ArrowLeft' });
      expect(screen.getByText('0:01 · f027')).toBeTruthy();
      const field = screen.getByLabelText('Your note on this frame… (Enter to add)');
      fireEvent.change(field, { target: { value: 'les yeux clignent' } });
      fireEvent.keyDown(field, { key: 'Enter' });
      await waitFor(() => expect(api.answer).toHaveBeenCalledWith({
        id: 'rv_0000000000000001', verdict: null, fps: 25,
        notes: [{ atFrame: 27, atSecond: 1.08, text: 'les yeux clignent' }],
      }));
      await waitFor(() => expect(window.localStorage.getItem('mnemo.review.frameNotes.rv_0000000000000001')).toBeNull());
      expect(pause).toHaveBeenCalled();
    } finally {
      pause.mockRestore();
      if (desc) Object.defineProperty(proto, 'currentTime', desc);
      else delete (proto as { currentTime?: number }).currentTime;
    }
  });

  it('a note whose send failed stays, and Send to the agent sends it again; the page says who listens', async () => {
    let push: ((e: { kind: string; review: PanelReview }) => void) | null = null;
    api.onChanged.mockImplementation((cb: typeof push) => { push = cb; return () => {}; });
    api.answer.mockReset().mockResolvedValueOnce({ success: false, error: 'UNKNOWN_REVIEW' }).mockResolvedValueOnce({ success: true, data: r({}) });
    await openFilm([r({ title: 'Film', fps: 30 })], 'Film');
    expect(await screen.findByText(/^No agent is listening right now/)).toBeTruthy();
    const send = screen.getByRole('button', { name: 'Send to the agent' }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    const field = screen.getByLabelText('Your note on this frame… (Enter to add)');
    fireEvent.change(field, { target: { value: 'deux clins' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('UNKNOWN_REVIEW'));
    act(() => push?.({ kind: 'updated', review: r({ title: 'Film', fps: 30, listening: true }) }));
    await waitFor(() => expect(screen.getByText(/^An agent is listening/)).toBeTruthy());
    await waitFor(() => expect(send.disabled).toBe(false));
    fireEvent.click(send);
    await waitFor(() => expect(api.answer).toHaveBeenLastCalledWith({
      id: 'rv_0000000000000001', verdict: null, fps: 30, notes: [{ atFrame: 0, atSecond: 0, text: 'deux clins' }],
    }));
  });

  it('a held packet counts down; Cancel wake holds it, Wake now sends it', async () => {
    let push: ((e: { kind: string; review: PanelReview }) => void) | null = null;
    api.onChanged.mockImplementation((cb: typeof push) => { push = cb; return () => {}; });
    api.wake.mockReset().mockResolvedValue({ success: true });
    await openFilm([r({ title: 'Film', wakeAt: Date.now() + 20_000 })], 'Film');
    await waitFor(() => expect(screen.getByText(/^The agent wakes in (19|20) s with your notes/)).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Cancel wake' }));
    await waitFor(() => expect(api.wake).toHaveBeenCalledWith({ id: 'rv_0000000000000001', action: 'hold' }));
    act(() => push?.({ kind: 'updated', review: r({ title: 'Film', wakeHeld: true }) }));
    await waitFor(() => expect(screen.getByText(/^Wake cancelled/)).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Wake the agent now' }));
    await waitFor(() => expect(api.wake).toHaveBeenLastCalledWith({ id: 'rv_0000000000000001', action: 'now' }));
  });

  it('Approve asks first: Cancel sends nothing, Confirm sends ONE approval', async () => {
    await openFilm([r({ title: 'Film' })], 'Film');
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(screen.getByText('Approve this version? The agent is told it is approved.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Approve' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.answer).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(api.answer).toHaveBeenCalledWith({ id: 'rv_0000000000000001', verdict: 'approve' }));
    expect(api.answer).toHaveBeenCalledTimes(1);
  });

  it('a question asked on one version is closed when another version is shown: it never approves the other', async () => {
    await openFilm([
      r({ id: 'rv_00000000000000v1', title: 'Irina v1', state: 'changes' }),
      r({ id: 'rv_00000000000000v2', parentId: 'rv_00000000000000v1', version: 2, title: 'Irina v2', createdAt: 5 }),
    ], 'Irina');
    await waitFor(() => expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('Irina v2'));
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    fireEvent.click(screen.getByRole('button', { name: 'V1' }));
    await waitFor(() => expect(screen.queryByText(/^Approve this version\?/)).toBeNull());
  });

  it('the wake button mails even with an empty draft; a mail not written still clears the draft', async () => {
    const agent = { session: 'sess-1', tree: 'C:\\wt' };
    api.wakeAgent.mockReset()
      .mockResolvedValueOnce({ success: true, data: { review: r({ agent }), mail: 'SENT' } })
      .mockResolvedValueOnce({ success: true, data: { review: r({ agent }), mail: 'NOT_A_WORKING_TREE' } });
    await openFilm([r({ title: 'Film', fps: 30, agent })], 'Film');
    const wake = await screen.findByRole('button', { name: 'Send and tell the agent' }) as HTMLButtonElement;
    fireEvent.click(wake);
    await waitFor(() => expect(api.wakeAgent).toHaveBeenCalledWith({ id: 'rv_0000000000000001' }));
    await waitFor(() => expect(screen.getByText(/^Left in the agent's mailbox/)).toBeTruthy());
    const field = screen.getByLabelText('What should change?') as HTMLTextAreaElement;
    fireEvent.change(field, { target: { value: 'plus court' } });
    fireEvent.click(wake);
    await waitFor(() => expect(api.wakeAgent).toHaveBeenLastCalledWith({ id: 'rv_0000000000000001', text: 'plus court' }));
    await waitFor(() => expect(screen.getByText("Sent, but the agent's mailbox could not be written: NOT_A_WORKING_TREE")).toBeTruthy());
    expect(field.value).toBe('');
  });

  it.each([
    ['without a session', {}],
    ['with a session and no tree to write into', { agent: { session: 's' } }],
  ])('no wake button %s', async (_label, over) => {
    await openFilm([r({ title: 'Film', ...over })], 'Film');
    await screen.findByRole('button', { name: 'Send to the agent' });
    expect(screen.queryByRole('button', { name: 'Send and tell the agent' })).toBeNull();
  });

  it('a note sent once fixes the rate', async () => {
    await openFilm([r({ title: 'Film', fps: 25, answers: [
      { at: 2, from: 'desktop', verdict: null, fps: 25, notes: [{ atFrame: 3, atSecond: 0.12, text: 'x' }] },
    ] })], 'Film');
    await waitFor(() => expect(screen.getByText('+1 frame')).toBeTruthy());
    expect((screen.getByRole('spinbutton') as HTMLInputElement).disabled).toBe(true);
  });

  it('the menu joins the film with another: both carry one film key, written by main', async () => {
    const argon = r({ id: 'rv_0000000000argon1', file: 'C:\\o\\argon-entreprise-fr-share.mp4', title: 'Argon — Entreprise v1' });
    const empresa = r({ id: 'rv_000000000empresa', file: 'C:\\o\\empresa-master.mp4', title: 'Empresa ES, scène serveur', createdAt: 2 });
    api.list.mockResolvedValue({ success: true, data: [argon, empresa] });
    api.flags.mockResolvedValue({ success: true, data: { ...empresa, film: 'argon-entreprise' } });
    render(<ReviewWidget {...props} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open “Empresa ES, scène serveur”' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Menu of “Empresa ES, scène serveur”' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Join with another film…' }));
    const dialog = screen.getByRole('dialog', { name: 'Join “Empresa ES, scène serveur” with:' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Argon — Entreprise' }));
    // The target had no key of its own: it gets one first, then the film joins it.
    await waitFor(() => expect(api.flags).toHaveBeenNthCalledWith(1, { ids: [argon.id], film: 'argon-entreprise' }));
    await waitFor(() => expect(api.flags).toHaveBeenNthCalledWith(2, { ids: [empresa.id], film: 'argon-entreprise' }));
  });
});

describe('preparing and publishing a video (doc 244 §7-§8)', () => {
  it('platforms toggle on the video, in their logos and names; the language is corrected the same way', async () => {
    const v = r({ title: 'Film FR', file: 'C:\\o\\film-fr.mp4', state: 'approved' });
    api.flags.mockResolvedValueOnce({ success: true, data: { ...v, platforms: ['youtube'] } })
      .mockResolvedValueOnce({ success: true, data: { ...v, platforms: ['youtube'], lang: 'es' } });
    await openFilm([v], 'Film');
    const group = await screen.findByRole('group', { name: 'Platforms' });
    fireEvent.click(within(group).getByRole('button', { name: 'YouTube' }));
    await waitFor(() => expect(api.flags).toHaveBeenCalledWith({ ids: [v.id], platforms: ['youtube'] }));
    await waitFor(() => expect(within(group).getByRole('button', { name: 'YouTube' }).getAttribute('aria-pressed')).toBe('true'));
    fireEvent.change(screen.getByRole('combobox', { name: 'Language of this video' }), { target: { value: 'es' } });
    await waitFor(() => expect(api.flags).toHaveBeenLastCalledWith({ ids: [v.id], lang: 'es' }));
  });

  it('the file: folder, copy (saying when only the path went), and the lighter copies', async () => {
    api.showFile.mockReset().mockResolvedValue({ success: false, error: 'MISSING' });
    api.copyFile.mockReset().mockResolvedValueOnce({ success: true, data: 'file' }).mockResolvedValueOnce({ success: true, data: 'path' });
    const copy = { file: 'C:\\g\\a-8mb.mp4', bytes: 7 * 1_048_576, targetMB: 8, height: 540, encoder: 'h264_nvenc', at: 2, jobId: 'ej_1' };
    await openFilm([r({ title: 'Film', state: 'approved', copies: [copy] })], 'Film');
    fireEvent.click(await screen.findByRole('button', { name: 'Folder' }));
    await waitFor(() => expect(api.showFile).toHaveBeenCalledWith({ id: 'rv_0000000000000001' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Folder not opened: MISSING'));
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(screen.getByText('Video copied: Ctrl+V pastes it')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(screen.getByText('Path copied: the video itself could not be')).toBeTruthy());
    const group = screen.getByRole('group', { name: 'Lighter copies' });
    expect(within(group).getByText(/\(asked: under 8 MB\) · 540p$/)).toBeTruthy();
  });

  it('a lighter copy is asked from Prepare; once queued, the window says so and leads to the queue', async () => {
    const q = window.mnemo.encodeQueue as unknown as { list: Fn; plan: Fn; add: Fn };
    q.list.mockReset().mockResolvedValue({ success: true, data: { ffmpeg: 'ready', jobs: [] } });
    q.plan.mockReset().mockResolvedValue({ success: true, data: { seconds: 60, width: 1920, height: 1080, sourceBytes: 90 * 1_048_576, plan: { videoKbps: 2000, audioKbps: 96, height: null } } });
    q.add.mockReset().mockResolvedValue({ success: true, data: { job: { id: 'ej_1' }, reused: false } });
    await openFilm([r({ title: 'Film A', state: 'approved' })], 'Film A');
    fireEvent.click(await screen.findByRole('button', { name: 'Make a smaller copy' }));
    const dialog = await screen.findByRole('dialog', { name: 'Lighter copy of “Film A”' });
    await within(dialog).findByText(/Copy: 1080p/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add to the queue' }));
    await waitFor(() => expect(q.add).toHaveBeenCalledWith({ reviewId: 'rv_0000000000000001', targetMB: 16, maxHeight: null }));
    fireEvent.click(await screen.findByRole('button', { name: 'See the queue' }));
    expect(await screen.findByRole('region', { name: 'Encoding queue' })).toBeTruthy();
  });

  it('D2: a picture offers no lighter copy', async () => {
    await openFilm([r({ title: 'Cover', file: 'C:\\g\\cover.png', state: 'approved' })], 'Cover');
    await screen.findByRole('group', { name: 'Platforms' });
    expect(screen.queryByRole('button', { name: /Make a smaller copy/ })).toBeNull();
  });

  it('Publish: a version not approved says so; an approved one picks the channels of its platforms', async () => {
    api.bufferChannels.mockReset().mockResolvedValue({ success: true, data: [
      { id: 'c1', name: 'Mnemo', service: 'youtube', organization: 'o' },
      { id: 'c2', name: 'Mnemo', service: 'tiktok', organization: 'o' },
    ] });
    const hosted = { step: 'hosted' as const, url: 'https://res.cloudinary.com/x.mp4', publicId: 'x', at: 1 };
    const first = await openFilm([r({ title: 'Film', state: 'approved', platforms: ['youtube'], publish: hosted })], 'Film');
    fireEvent.click(await screen.findByRole('button', { name: '3 · Publish' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Choose channels' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'youtube · Mnemo' }).getAttribute('aria-pressed')).toBe('true'));
    expect(screen.getByRole('button', { name: 'tiktok · Mnemo' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Create 1 draft(s)' })).toBeTruthy();
    first.unmount();
    await openFilm([r({ title: 'Film' })], 'Film');
    fireEvent.click(screen.getByRole('button', { name: '3 · Publish' }));
    expect(screen.getByText('This version is not approved yet.')).toBeTruthy();
  });
});

describe('Publish: the post text and the drafts already made (Tony, 2026-11-17)', () => {
  it('with no post text yet, the field starts on the public title, never on the review title (doc 244 §16.4)', async () => {
    api.bufferChannels.mockReset().mockResolvedValue({ success: true, data: [{ id: 'c1', name: 'Mnemo', service: 'youtube', organization: 'o' }] });
    const queued = { step: 'queued' as const, url: 'https://res.cloudinary.com/x.mp4', publicId: 'x', at: 1, posts: [] };
    const film = r({ title: 'Film', state: 'approved', publish: queued, postTitle: 'Votre mémoire reste chez vous' });
    await openFilm([film], 'Film');
    fireEvent.click(await screen.findByRole('button', { name: '3 · Publish' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Choose channels' }));
    const field = await screen.findByRole('textbox', { name: 'Post text' }) as HTMLTextAreaElement;
    expect(field.value).toBe('Votre mémoire reste chez vous');
  });

  it('the text is the video\u2019s own, kept when the field is left; a channel already in Buffer says so, starts unticked, and ticked gets a new draft', async () => {
    api.bufferChannels.mockReset().mockResolvedValue({ success: true, data: [
      { id: 'c1', name: 'Mnemo', service: 'youtube', organization: 'o' },
      { id: 'c2', name: 'Mnemo', service: 'facebook', organization: 'o' },
    ] });
    api.flags.mockReset().mockResolvedValue({ success: true, data: r({ title: 'Film' }) });
    const queue = (window.mnemo.review as unknown as { queue: Fn }).queue;
    queue.mockReset().mockResolvedValue({ success: true, data: r({ title: 'Film' }) });
    const queued = { step: 'queued' as const, url: 'https://res.cloudinary.com/x.mp4', publicId: 'x', at: 1, posts: [{ channelId: 'c1', postId: 'p1' }] };
    const film = r({ title: 'Film', state: 'approved', platforms: ['youtube', 'facebook'], publish: queued, caption: 'How the memory engine works' });
    await openFilm([film], 'Film');
    fireEvent.click(await screen.findByRole('button', { name: '3 · Publish' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Choose channels' }));
    const youtube = await screen.findByRole('button', { name: /^youtube · Mnemo\s*·\s*already in Buffer$/ });
    expect(youtube.getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'facebook · Mnemo' }).getAttribute('aria-pressed')).toBe('true');
    const field = screen.getByRole('textbox', { name: 'Post text' }) as HTMLTextAreaElement;
    expect(field.value).toBe('How the memory engine works');
    fireEvent.change(field, { target: { value: 'New description' } });
    fireEvent.blur(field);
    await waitFor(() => expect(api.flags).toHaveBeenCalledWith({ id: film.id, caption: 'New description' }));
    fireEvent.click(youtube);
    fireEvent.click(screen.getByRole('button', { name: 'Create 2 draft(s)' }));
    await waitFor(() => expect(queue).toHaveBeenCalledWith({
      id: film.id, text: 'New description', channels: [{ id: 'c1', service: 'youtube' }, { id: 'c2', service: 'facebook' }], again: ['c1'], youtubePrivacy: 'private',
    }));
    expect(await screen.findByText('2 draft(s) made in Buffer.')).toBeTruthy();
    // The text was already kept: no second write.
    expect(api.flags).toHaveBeenCalledTimes(1);
  });
});

describe('Publish: who sees the YouTube video (Tony, 2026-11-17)', () => {
  it('YouTube picked: private by default, the choice rides with the drafts; no YouTube, no choice and nothing sent', async () => {
    api.bufferChannels.mockReset().mockResolvedValue({ success: true, data: [
      { id: 'c1', name: 'Mnemo', service: 'youtube', organization: 'o' },
      { id: 'c2', name: 'Mnemo', service: 'tiktok', organization: 'o' },
    ] });
    const queue = (window.mnemo.review as unknown as { queue: Fn }).queue;
    queue.mockReset().mockResolvedValue({ success: true, data: r({ title: 'Film' }) });
    const hosted = { step: 'hosted' as const, url: 'https://res.cloudinary.com/x.mp4', publicId: 'x', at: 1 };
    const film = r({ title: 'Film', state: 'approved', platforms: ['youtube'], publish: hosted });
    await openFilm([film], 'Film');
    fireEvent.click(await screen.findByRole('button', { name: '3 · Publish' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Choose channels' }));
    const choice = await screen.findByRole('radiogroup', { name: 'YouTube visibility' });
    expect(within(choice).getByRole('radio', { name: 'Private' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(within(choice).getByRole('radio', { name: 'Unlisted' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create 1 draft(s)' }));
    await waitFor(() => expect(queue).toHaveBeenCalledWith(expect.objectContaining({ channels: [{ id: 'c1', service: 'youtube' }], youtubePrivacy: 'unlisted' })));
    // TikTok alone: no visibility choice, none sent.
    fireEvent.click(screen.getByRole('button', { name: 'tiktok · Mnemo' }));
    expect(screen.queryByRole('radiogroup', { name: 'YouTube visibility' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Create 1 draft(s)' }));
    await waitFor(() => expect(queue).toHaveBeenCalledTimes(2));
    expect(queue.mock.calls[1]![0].youtubePrivacy).toBeUndefined();
  });
});

describe('the thumbnail of a video (doc 244 §9)', () => {
  const thumbFile = 'C:\\Users\\t\\.mnemosyne\\reviews\\rv_0000000000000001\\thumb-5.png';

  it('shows the thumbnail kept, where it came from, and takes it off', async () => {
    api.thumb.mockResolvedValueOnce({ success: true, data: r({ title: 'Film', state: 'approved' }) });
    await openFilm([r({ title: 'Film', state: 'approved', thumb: { file: thumbFile, at: 5, source: 'frame', width: 1280, height: 720 } })], 'Film');
    const card = await screen.findByRole('region', { name: 'Thumbnail' });
    expect(within(card).getByText('From the film · 1280 × 720')).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: 'Remove the thumbnail' }));
    await waitFor(() => expect(api.thumb).toHaveBeenCalledWith({ id: 'rv_0000000000000001', clear: true }));
    await waitFor(() => expect(within(card).getByText('No thumbnail yet.')).toBeTruthy());
  });

  it('a picture the agent proposed is used in one click; it is no video of the film', async () => {
    const film = r({ title: 'Film', state: 'approved' });
    const proposal = r({ id: 'rv_000000000thumb01', file: 'C:\\o\\film-thumb.png', title: 'Miniature', thumbnailOf: film.id, createdAt: 3 });
    api.thumb.mockResolvedValueOnce({ success: true, data: { ...film, thumb: { file: proposal.file, at: 6, source: 'agent', width: 1280, height: 720 } } });
    await openFilm([film, proposal], 'Film');
    expect(screen.getAllByRole('tab')).toHaveLength(1);
    const group = await screen.findByRole('group', { name: 'Proposed by the agent' });
    fireEvent.click(within(group).getByRole('button', { name: 'Use this thumbnail' }));
    await waitFor(() => expect(api.thumb).toHaveBeenCalledWith({ id: film.id, fromReview: proposal.id }));
    await waitFor(() => expect(screen.getByText('Made by the agent · 1280 × 720')).toBeTruthy());
  });

  /** jsdom loads no media: the test says what the video's frames measure, as the hidden probe would read them. */
  const videoSays = (w: number, h: number) => {
    const probe = document.querySelector('video[hidden]') as HTMLVideoElement | null;
    if (!probe) throw new Error('no shape probe');
    Object.defineProperty(probe, 'videoWidth', { configurable: true, value: w });
    Object.defineProperty(probe, 'videoHeight', { configurable: true, value: h });
    fireEvent.loadedMetadata(probe);
  };

  it('asks the agent: a comment that names the video in its own shape, as mail when the review knows its session', async () => {
    const agent = { session: 's', tree: 'C:\\wt' };
    api.wakeAgent.mockReset().mockResolvedValueOnce({ success: true, data: { review: r({ agent }), mail: 'SENT' } });
    const first = await openFilm([r({ title: 'Film FR', file: 'C:\\o\\film-fr.mp4', state: 'approved' })], 'Film');
    fireEvent.click(await screen.findByRole('button', { name: 'Ask the agent' }));
    // Neither the name nor the agent says the shape: the request waits for the video's own frames.
    expect(screen.queryByRole('button', { name: 'Send the request' })).toBeNull();
    act(() => videoSays(1080, 1920));
    fireEvent.click(await screen.findByRole('button', { name: 'Send the request' }));
    await waitFor(() => expect(api.answer).toHaveBeenCalledWith({ id: 'rv_0000000000000001', verdict: null, text: expect.stringContaining('thumbnailOf: "rv_0000000000000001"') }));
    const text = (api.answer.mock.calls[0]?.[0] as { text: string }).text;
    expect(text).toContain('1080 × 1920');
    expect(text).toContain('any text in French');
    expect(await screen.findByText('Request sent: the agent reads it on its next call.')).toBeTruthy();
    first.unmount();
    await openFilm([r({ title: 'Film', state: 'approved', agent })], 'Film');
    fireEvent.click(await screen.findByRole('button', { name: 'Ask the agent' }));
    act(() => videoSays(1280, 720));
    fireEvent.click(await screen.findByRole('button', { name: 'Send the request' }));
    await waitFor(() => expect(api.wakeAgent).toHaveBeenCalledWith({ id: 'rv_0000000000000001', text: expect.stringContaining('thumbnailOf') }));
    // No language known: the request names none, never "—".
    expect((api.wakeAgent.mock.calls[0]?.[0] as { text: string }).text).not.toContain('any text in');
    expect(await screen.findByText('Request sent and left in the agent\'s mailbox.')).toBeTruthy();
  });

  it('a retake with another file reads its own shape: no request goes out in the previous file\u2019s', async () => {
    let push: ((e: { kind: string; review: PanelReview }) => void) | null = null;
    api.onChanged.mockImplementation((cb: typeof push) => { push = cb; return () => {}; });
    const v1 = r({ title: 'Film', file: 'C:\\o\\film-a.mp4', state: 'approved' });
    await openFilm([v1], 'Film');
    fireEvent.click(await screen.findByRole('button', { name: 'Ask the agent' }));
    act(() => videoSays(1280, 720));
    expect(await screen.findByRole('button', { name: 'Send the request' })).toBeTruthy();
    act(() => push?.({ kind: 'opened', review: r({ id: 'rv_00000000000000v2', parentId: v1.id, version: 2, title: 'Film v2', file: 'C:\\o\\film-a-v2.mp4', createdAt: 5 }) }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Send the request' })).toBeNull());
    act(() => videoSays(1080, 1920));
    fireEvent.click(await screen.findByRole('button', { name: 'Send the request' }));
    await waitFor(() => expect(api.answer).toHaveBeenCalledWith(expect.objectContaining({ id: 'rv_00000000000000v2', text: expect.stringContaining('1080 × 1920') })));
  });

  it('a proposal can be declined: its agent hears it and can send another', async () => {
    const film = r({ title: 'Film', state: 'approved' });
    const proposal = r({ id: 'rv_000000000thumb01', file: 'C:\\o\\film-thumb.png', title: 'Miniature', thumbnailOf: film.id, createdAt: 3 });
    await openFilm([film, proposal], 'Film');
    const group = await screen.findByRole('group', { name: 'Proposed by the agent' });
    fireEvent.click(within(group).getByRole('button', { name: 'Decline' }));
    await waitFor(() => expect(api.answer).toHaveBeenCalledWith({ id: proposal.id, verdict: 'reject' }));
    expect(await screen.findByText('Declined: the agent hears it and can send another picture.')).toBeTruthy();
  });

  /** The doors Settings › Images offers: credits, OpenRouter with two models, this machine not ready. */
  const imageDoors = () => {
    const m = (id: string, route: string, refsMax = 0) => ({ id, label: id, method: 'generateContent' as const, route, supportsMask: false, refsMax });
    (window.mnemo.theia as unknown as { imageRoutes: Fn }).imageRoutes.mockResolvedValue({ success: true, data: { routes: [
      { route: 'mnemo', available: true, models: [m('mnemo-image', 'mnemo')] },
      { route: 'openrouter', available: true, models: [m('google/gemini-image', 'openrouter', 4), m('openai/gpt-image', 'openrouter')] },
      { route: 'local', available: false, reason: 'NO_MODEL', models: [] },
    ] } });
  };

  it('with no door ready to draw, the generator says where to set one and buys nothing', async () => {
    await openFilm([r({ title: 'Short v1 (9:16)', state: 'approved' })], 'Short');
    fireEvent.click(await screen.findByRole('button', { name: 'Generate (AI)' }));
    expect(await screen.findByText('No way to draw is ready: download a local model or add a key in Settings › Images.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Generate and use' }) as HTMLButtonElement).disabled).toBe(true);
  });

  /** A brand kit of Image Studio, riding: a logo and a palette board. */
  const brandKit = () => {
    window.localStorage.setItem(KIT_STORAGE_KEY, serializeKits({
      kits: [{ id: 'kit1', name: 'Mnemosyne', browse: { workspaceId: '', spine: '', pinnedOnly: false }, picks: [
        { filePath: 'C:/brand/logo.png', name: 'logo.png' }, { filePath: 'C:/brand/palette.png', name: 'palette.png' },
      ] }],
      activeId: 'kit1', enabled: true,
    }));
    (window.mnemo.stickers as unknown as { fileThumb: Fn }).fileThumb.mockResolvedValue({ success: true, data: 'data:image/png;base64,AA' });
  };
  const openGenerator = async () => {
    await openFilm([r({ title: 'Short v1 (9:16)', state: 'approved' })], 'Short');
    fireEvent.click(await screen.findByRole('button', { name: 'Generate (AI)' }));
    return screen.findByRole('radiogroup', { name: 'How to draw' });
  };

  it('the brand kit of Image Studio rides with the generated thumbnail: its pictures shown, then sent (Tony, 2026-11-17)', async () => {
    imageDoors();
    brandKit();
    window.localStorage.setItem('mnemo:image_default', JSON.stringify({ route: 'openrouter', modelId: 'google/gemini-image' }));
    (resolveKitRefs as unknown as Fn).mockReset().mockResolvedValue([
      { data: 'TE9HTw==', mimeType: 'image/png', filePath: 'C:/brand/logo.png' }, { data: 'UEFM', mimeType: 'image/jpeg', filePath: 'C:/brand/palette.png' },
    ]);
    const gen = (window.mnemo.theia as unknown as { generateImage: Fn }).generateImage;
    gen.mockReset().mockResolvedValueOnce({ success: true, data: { path: 'C:/g/gen-3.png', model: 'm', savedTo: null } });
    await openGenerator();
    const kits = screen.getByRole('group', { name: 'Brand kit' });
    expect(within(kits).getByRole('button', { name: 'Mnemosyne' }).getAttribute('aria-pressed')).toBe('true');
    expect(await within(kits).findByRole('img', { name: 'logo.png' })).toBeTruthy();
    expect(within(kits).getByRole('img', { name: 'palette.png' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Generate and use' }));
    await waitFor(() => expect(gen).toHaveBeenCalledWith(expect.objectContaining({
      route: 'openrouter', refs: [{ data: 'TE9HTw==', mimeType: 'image/png' }, { data: 'UEFM', mimeType: 'image/jpeg' }],
    })));
    // The sentence says what the pictures are and what to do with the logo: sent bare,
    // the model took the kit's colours and left the logo out (Tony, 2026-11-19). It is shown too.
    const kitLine = 'The attached pictures are the brand kit (logo.png, palette.png). Put the logo on the thumbnail exactly as it is';
    expect(gen.mock.calls[0]![0].prompt).toContain(kitLine);
    expect(screen.getByText(new RegExp(kitLine.replace(/[().]/g, '\\$&')))).toBeTruthy();
    // The kit never reached the model: said, the picture is not passed as branded.
    expect(screen.queryByText(/drawn WITHOUT your references/)).toBeNull();
    gen.mockResolvedValueOnce({ success: true, data: { path: 'C:/g/gen-5.png', model: 'm', savedTo: null, refsApplied: false } });
    await waitFor(() => expect((screen.getByRole('button', { name: 'Generate and use' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Generate and use' }));
    expect(await screen.findByText(/drawn WITHOUT your references/)).toBeTruthy();
    gen.mockClear();
    // "None" sends no picture, and no word about a kit.
    gen.mockResolvedValueOnce({ success: true, data: { path: 'C:/g/gen-4.png', model: 'm', savedTo: null } });
    fireEvent.click(within(kits).getByRole('button', { name: 'None' }));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Generate and use' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Generate and use' }));
    await waitFor(() => expect(gen).toHaveBeenCalledTimes(1));
    expect(gen.mock.calls[0]![0].refs).toBeUndefined();
    expect(gen.mock.calls[0]![0].prompt).not.toContain('brand kit');
  });

  it('what the model drew is the thumbnail, and the generator stays; the picture is also offered behind a template (doc 244 §18)', async () => {
    imageDoors();
    window.localStorage.setItem('mnemo:image_default', JSON.stringify({ route: 'openrouter', modelId: 'google/gemini-image' }));
    const gen = (window.mnemo.theia as unknown as { generateImage: Fn }).generateImage;
    gen.mockReset().mockResolvedValueOnce({ success: true, data: { path: 'C:/g/gen-9.png', model: 'm', savedTo: null } });
    const film = r({ title: 'Short v1 (9:16)', state: 'approved' });
    api.thumb.mockResolvedValueOnce({ success: true, data: { ...film, thumb: { file: 'C:/r/thumb-9.png', at: 9, source: 'generated', width: 1376, height: 768 } } });
    await openGenerator();
    await waitFor(() => expect((screen.getByRole('button', { name: 'Generate and use' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Generate and use' }));
    expect(await screen.findByText('Thumbnail saved.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Generate (AI)' }).getAttribute('aria-pressed')).toBe('true');
    // In the template, the picture just drawn stands behind the words without a pick.
    fireEvent.click(screen.getByRole('button', { name: 'Template: picture and words' }));
    await waitFor(() => expect([...document.querySelectorAll('img.rv-thumb-source')].map((el) => el.getAttribute('src'))).toContain(mediaUrl('C:/r/thumb-9.png', 'k')));
  });

  it('an idea rides to the end: the generator gets its picture and its words to write, says the cost, and the template keeps its words, layout and accent (doc 244 §18)', async () => {
    imageDoors();
    window.localStorage.setItem('mnemo:image_default', JSON.stringify({ route: 'openrouter', modelId: 'google/gemini-image' }));
    const gen = (window.mnemo.theia as unknown as { generateImage: Fn }).generateImage;
    gen.mockReset().mockResolvedValueOnce({ success: true, data: { path: 'C:/g/gen-9.png', model: 'm', savedTo: null, costUsd: 0.04 } });
    const film = r({ title: 'Short v1 (9:16)', state: 'approved' });
    api.thumb.mockResolvedValueOnce({ success: true, data: { ...film, thumb: { file: 'C:/r/thumb-9.png', at: 9, source: 'generated', width: 1376, height: 768 } } });
    const review = window.mnemo.review as unknown as { transcript: Fn };
    const before = review.transcript;
    review.transcript = vi.fn().mockResolvedValue({ success: true, data: {
      state: 'ready', transcript: { source: 'agent', lang: 'fr', text: 'Bonjour.', file: film.file, size: 1, mtimeMs: 1, at: 2 },
      assist: { titles: ['Sans cloud'], description: 'Une mémoire locale.', thumbs: [], model: '', transcriptAt: 2, at: 3,
        ideas: [{ picture: 'A cut network cable on a dark desk, lower third empty.', words: 'Câble *coupé*', template: 'band', accent: 'red' }] },
    } });
    // A brand kit is the active one: an idea says nothing of it, so it must stay chosen.
    brandKit();
    (resolveKitRefs as unknown as Fn).mockReset().mockResolvedValue([{ data: 'TE9HTw==', mimeType: 'image/png', filePath: 'C:/brand/logo.png' }]);
    try {
      await openFilm([film], 'Short');
      fireEvent.click(await screen.findByRole('button', { name: 'Into the generator' }));
      expect(within(await screen.findByRole('group', { name: 'Brand kit' })).getByRole('button', { name: 'Mnemosyne' }).getAttribute('aria-pressed')).toBe('true');
      const sentence = await screen.findByDisplayValue(/A cut network cable on a dark desk, lower third empty\. Video thumbnail\. The words “Câble coupé” are written large on it/);
      expect((sentence as HTMLTextAreaElement).value).not.toMatch(/No text|no letters|\*/);
      await waitFor(() => expect((screen.getByRole('button', { name: 'Generate and use' }) as HTMLButtonElement).disabled).toBe(false));
      fireEvent.click(screen.getByRole('button', { name: 'Generate and use' }));
      await waitFor(() => expect(gen).toHaveBeenCalledWith(expect.objectContaining({ prompt: expect.stringContaining('The words “Câble coupé” are written') })));
      // The kit rode with the idea: its picture, and the sentence that says where the logo goes.
      expect(gen.mock.calls[0]![0].refs).toEqual([{ data: 'TE9HTw==', mimeType: 'image/png' }]);
      expect(gen.mock.calls[0]![0].prompt).toContain('The attached pictures are the brand kit');
      expect(await screen.findByText(/Done: .*0[.,]04/)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Template: picture and words' }));
      expect(screen.getByRole('button', { name: 'Band' }).getAttribute('aria-pressed')).toBe('true');
      expect(screen.getByRole('button', { name: 'Red' }).getAttribute('aria-pressed')).toBe('true');
      expect(screen.getByDisplayValue('Câble *coupé*')).toBeTruthy();
    } finally {
      review.transcript = before;
    }
  });

  it('a model that takes fewer pictures than the kit is said, the generate button waits, and the model that can is one click away', async () => {
    imageDoors();
    brandKit();
    await openGenerator();
    // Credits come first and take no picture.
    expect(screen.getByText('This model takes 0 brand picture(s), the kit has 2.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Generate and use' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Switch to google/gemini-image' }));
    expect(screen.queryByText(/brand picture\(s\), the kit has/)).toBeNull();
    expect(within(screen.getByRole('radiogroup', { name: 'How to draw' })).getByRole('radio', { name: 'OpenRouter (your key)' }).getAttribute('aria-checked')).toBe('true');
    expect((screen.getByRole('button', { name: 'Generate and use' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('"Manage kits" opens Image Studio on its kits, and a kit made there shows here without reopening anything', async () => {
    imageDoors();
    await openGenerator();
    const kits = screen.getByRole('group', { name: 'Brand kit' });
    expect(within(kits).getByText('No brand kit yet (logo, palette).')).toBeTruthy();
    const opened = vi.fn();
    const shown = vi.fn();
    window.addEventListener('mnemo:open-image-studio', opened);
    window.addEventListener('mnemo:image-studio-show-kits', shown);
    try {
      fireEvent.click(within(kits).getByRole('button', { name: 'Manage kits' }));
      expect(opened).toHaveBeenCalledTimes(1);
      expect(shown).toHaveBeenCalledTimes(1);
      // A studio this click mounts opens with the kit panel out.
      expect(window.localStorage.getItem('mnemo_studio_kit_floating')).toBe('1');
    } finally {
      window.removeEventListener('mnemo:open-image-studio', opened);
      window.removeEventListener('mnemo:image-studio-show-kits', shown);
    }
    // The studio saves a kit and says so.
    act(() => { brandKit(); window.dispatchEvent(new Event('mnemo:brand-kits-changed')); });
    expect(await within(kits).findByRole('button', { name: 'Mnemosyne' })).toBeTruthy();
  });

  it('a kit an agent pushed is offered with who pushed it, never preselected; a new push shows without reopening', async () => {
    imageDoors();
    const theia = window.mnemo.theia as unknown as { pushedKits: Fn; onKitsPushed: Fn };
    let pushedNow: (() => void) | null = null;
    theia.onKitsPushed.mockImplementation((cb: () => void) => { pushedNow = cb; return () => { pushedNow = null; }; });
    theia.pushedKits.mockResolvedValue({ success: true, data: [] });
    try {
      await openGenerator();
      const kits = screen.getByRole('group', { name: 'Brand kit' });
      expect(within(kits).getByText('No brand kit yet (logo, palette).')).toBeTruthy();
      theia.pushedKits.mockResolvedValue({ success: true, data: [
        { id: 'agent-brand', name: 'Brand', by: 'Cursor', at: 10, picks: [{ filePath: 'C:/k/agent-brand/1.png', name: 'logo.png' }] },
      ] });
      act(() => { pushedNow?.(); });
      const chip = await within(kits).findByRole('button', { name: /^Brand\s*·\s*Cursor$/ });
      expect(chip.getAttribute('title')).toBe('Pushed by Cursor');
      // The person picks the kit that rides: "None" stays chosen.
      expect(within(kits).getByRole('button', { name: 'None' }).getAttribute('aria-pressed')).toBe('true');
      // Nothing was written by this window: the studio is the one that saves kits.
      expect(window.localStorage.getItem('mnemo:studio_brand_kits')).toBeNull();
    } finally {
      theia.onKitsPushed.mockImplementation(() => () => {});
      theia.pushedKits.mockResolvedValue({ success: true, data: [] });
    }
  });

  it('a pushed list that cannot be read is said, never shown as "no brand kit"', async () => {
    imageDoors();
    const theia = window.mnemo.theia as unknown as { pushedKits: Fn };
    theia.pushedKits.mockResolvedValue({ success: false, error: 'PUSHED_KITS_UNREADABLE' });
    try {
      await openGenerator();
      const kits = screen.getByRole('group', { name: 'Brand kit' });
      expect(await within(kits).findByText('The kits sent by agents cannot be read: PUSHED_KITS_UNREADABLE')).toBeTruthy();
      expect(within(kits).queryByText('No brand kit yet (logo, palette).')).toBeNull();
    } finally {
      theia.pushedKits.mockResolvedValue({ success: true, data: [] });
    }
  });

  it('a kit picture that cannot be read stops the call, and names the file', async () => {
    imageDoors();
    brandKit();
    window.localStorage.setItem('mnemo:image_default', JSON.stringify({ route: 'openrouter', modelId: 'google/gemini-image' }));
    (resolveKitRefs as unknown as Fn).mockReset().mockRejectedValue(new KitResolveError('C:/brand/logo.png', 'REFERENCE_UNREADABLE'));
    const gen = (window.mnemo.theia as unknown as { generateImage: Fn }).generateImage;
    gen.mockReset();
    await openGenerator();
    fireEvent.click(screen.getByRole('button', { name: 'Generate and use' }));
    expect(await screen.findByText('Not drawn: A brand picture cannot be read: logo.png. Fix the kit in Image Studio.')).toBeTruthy();
    expect(gen).not.toHaveBeenCalled();
  });

  it('the thumbnails a video replaced are kept: one click takes one back (Tony, 2026-11-17)', async () => {
    const thumb = { file: 'C:/r/thumb-3.png', at: 3, source: 'frame' as const, width: 1280, height: 720 };
    const older = { file: 'C:/r/thumb-2.png', at: 2, source: 'generated' as const, width: 1344, height: 768 };
    const film = r({ title: 'Film', state: 'approved', thumb, thumbs: [older] });
    api.thumb.mockResolvedValueOnce({ success: true, data: { ...film, thumb: older, thumbs: [thumb] } });
    await openFilm([film], 'Film');
    const group = await screen.findByRole('group', { name: 'Earlier thumbnails' });
    fireEvent.click(within(group).getByRole('button', { name: 'Take back this thumbnail (Generated)' }));
    await waitFor(() => expect(api.thumb).toHaveBeenCalledWith({ id: film.id, fromVersion: 'C:/r/thumb-2.png' }));
    // The one set before is now among the earlier ones.
    expect(await within(group).findByRole('button', { name: 'Take back this thumbnail (From the film)' })).toBeTruthy();
  });

  it('a version shows the model that drew it, goes to the trash on its button, and the stats say which model pleases', async () => {
    const thumb = { file: 'C:/r/thumb-3.png', at: 3, source: 'generated' as const, width: 1344, height: 768, model: 'google/gemini-3.1-flash-image' };
    const older = { file: 'C:/r/thumb-2.png', at: 2, source: 'generated' as const, width: 1344, height: 768, model: 'openai/gpt-image-2' };
    const film = r({ title: 'Film', state: 'approved', thumb, thumbs: [older] });
    api.thumbForget.mockReset().mockResolvedValueOnce({ success: true, data: { ...film, thumbs: undefined } });
    api.thumbStats.mockReset().mockResolvedValue({ success: true, data: [
      { model: 'google/gemini-3.1-flash-image', kept: 3, setAside: 1, deleted: 1 },
      { model: 'openai/gpt-image-2', kept: 0, setAside: 1, deleted: 2 },
    ] });
    await openFilm([film], 'Film');
    const card = await screen.findByRole('region', { name: 'Thumbnail' });
    expect(within(card).getAllByText('gemini-3.1-flash-image')[0]!.getAttribute('title')).toBe('google/gemini-3.1-flash-image');
    const group = within(card).getByRole('group', { name: 'Earlier thumbnails' });
    expect(within(group).getByText('gpt-image-2')).toBeTruthy();
    fireEvent.click(within(group).getByRole('button', { name: 'Delete this earlier thumbnail (to the trash)' }));
    await waitFor(() => expect(api.thumbForget).toHaveBeenCalledWith({ id: film.id, file: 'C:/r/thumb-2.png' }));
    expect(await screen.findByText('Thumbnail moved to the trash.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Generate (AI)' }));
    const stats = await screen.findByRole('group', { name: 'Which model pleases' });
    expect(within(stats).getByText('3 kept of 5')).toBeTruthy();
    expect(within(stats).getByText('0 kept of 3')).toBeTruthy();
    api.thumbStats.mockResolvedValue({ success: true, data: [] });
  });

  it('a thumbnail keeps the sentence it was drawn from: "Reuse" puts it back in the generator, with its kit (Tony, 2026-11-17)', async () => {
    imageDoors();
    brandKit();
    // The studio's kits switched off: "None" would be chosen, the reuse chooses the kit itself.
    const kitsOff = JSON.parse(window.localStorage.getItem('mnemo:studio_brand_kits')!);
    window.localStorage.setItem('mnemo:studio_brand_kits', JSON.stringify({ ...kitsOff, enabled: false }));
    window.localStorage.setItem('mnemo:image_default', JSON.stringify({ route: 'openrouter', modelId: 'google/gemini-image' }));
    const thumb = { file: 'C:/r/thumb-3.png', at: 3, source: 'frame' as const, width: 1280, height: 720 };
    const older = { file: 'C:/r/thumb-2.png', at: 2, source: 'generated' as const, width: 1344, height: 768, model: 'qwen/qwen-image-3-pro', prompt: 'Neon CORE ENGINE title over a ruined city', kit: 'Mnemosyne' };
    const film = r({ title: 'Short v1 (9:16)', state: 'approved', thumb, thumbs: [older] });
    (resolveKitRefs as unknown as Fn).mockReset().mockResolvedValue([{ data: 'TE9HTw==', mimeType: 'image/png', filePath: 'C:/brand/logo.png' }]);
    const gen = (window.mnemo.theia as unknown as { generateImage: Fn }).generateImage;
    gen.mockReset().mockResolvedValueOnce({ success: true, data: { path: 'C:/g/gen-9.png', model: 'google/gemini-image', savedTo: null } });
    api.thumb.mockResolvedValueOnce({ success: true, data: film });
    await openFilm([film], 'Short');
    const group = await screen.findByRole('group', { name: 'Earlier thumbnails' });
    fireEvent.click(within(group).getByRole('button', { name: 'Reuse its sentence to draw again' }));
    const field = await screen.findByLabelText('What to draw') as HTMLTextAreaElement;
    await waitFor(() => expect(field.value).toBe('Neon CORE ENGINE title over a ruined city'));
    const kits = screen.getByRole('group', { name: 'Brand kit' });
    expect(within(kits).getByRole('button', { name: 'Mnemosyne' }).getAttribute('aria-pressed')).toBe('true');
    await screen.findByRole('radiogroup', { name: 'How to draw' });
    fireEvent.click(screen.getByRole('button', { name: 'Generate and use' }));
    // The new one keeps its own sentence, model and kit.
    await waitFor(() => expect(api.thumb).toHaveBeenCalledWith({
      id: film.id, generated: 'C:/g/gen-9.png', model: 'google/gemini-image', prompt: 'Neon CORE ENGINE title over a ruined city', kit: 'Mnemosyne',
    }));
  });

  it('a generated picture that came as WebP is set as a PNG: the PNG bytes ride with it (YouTube refuses WebP)', async () => {
    imageDoors();
    window.localStorage.setItem('mnemo:image_default', JSON.stringify({ route: 'openrouter', modelId: 'google/gemini-image' }));
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    (pngIfWebp as unknown as Fn).mockResolvedValueOnce(pngBytes);
    const gen = (window.mnemo.theia as unknown as { generateImage: Fn }).generateImage;
    gen.mockReset().mockResolvedValueOnce({ success: true, data: { path: 'C:/g/gen-w.png', model: 'google/gemini-image', savedTo: null } });
    api.thumb.mockResolvedValueOnce({ success: true, data: r({ title: 'Short v1 (9:16)', state: 'approved' }) });
    await openGenerator();
    fireEvent.click(screen.getByRole('button', { name: 'Generate and use' }));
    await waitFor(() => expect(api.thumb).toHaveBeenCalledWith(expect.objectContaining({ generated: 'C:/g/gen-w.png', png: pngBytes })));
  });

  it('a WebP that cannot be redrawn is said, and no thumbnail YouTube would refuse is set', async () => {
    imageDoors();
    window.localStorage.setItem('mnemo:image_default', JSON.stringify({ route: 'openrouter', modelId: 'google/gemini-image' }));
    (pngIfWebp as unknown as Fn).mockRejectedValueOnce(new Error('PNG_FAILED'));
    const gen = (window.mnemo.theia as unknown as { generateImage: Fn }).generateImage;
    gen.mockReset().mockResolvedValueOnce({ success: true, data: { path: 'C:/g/gen-x.png', model: 'm', savedTo: null } });
    api.thumb.mockClear();
    await openGenerator();
    fireEvent.click(screen.getByRole('button', { name: 'Generate and use' }));
    expect(await screen.findByText(/could not be turned into a PNG \(YouTube refuses WebP\): PNG_FAILED/)).toBeTruthy();
    expect(api.thumb).not.toHaveBeenCalled();
  });

  it('a paid picture that cannot be set says where it is kept; a shape the service ignored is said', async () => {
    imageDoors();
    const gen = (window.mnemo.theia as unknown as { generateImage: Fn }).generateImage;
    const path = 'C:\\Users\\t\\.mnemosyne\\generations\\gen-2.png';
    gen.mockReset().mockResolvedValueOnce({ success: true, data: { path, model: 'm', savedTo: null, costUsd: 0.045, ratioApplied: false } });
    api.thumb.mockResolvedValueOnce({ success: false, error: 'TOO_BIG' });
    await openFilm([r({ title: 'Short v1 (9:16)', state: 'approved' })], 'Short');
    fireEvent.click(await screen.findByRole('button', { name: 'Generate (AI)' }));
    // The button waits for a door to draw on.
    expect((screen.getByRole('button', { name: 'Generate and use' }) as HTMLButtonElement).disabled).toBe(true);
    await screen.findByRole('radiogroup', { name: 'How to draw' });
    fireEvent.click(screen.getByRole('button', { name: 'Generate and use' }));
    expect(await screen.findByText(`The paid picture is kept in your generations: ${path}`)).toBeTruthy();
    expect(screen.getByText("The picture service did not keep the video's shape: check the picture before you publish.")).toBeTruthy();
    expect(screen.getByText('Thumbnail not saved: over 10 MB')).toBeTruthy();
  });

  it('the language choice says what the empty choice gives: the file name\u2019s language, never "no language"', async () => {
    await openFilm([r({ title: 'Film', file: 'C:\\o\\zeta-fr-share.mp4', state: 'approved' })], 'Film');
    const select = await screen.findByLabelText('Language of this video') as HTMLSelectElement;
    expect(select.value).toBe('');
    expect(within(select).getByRole('option', { name: 'Automatic (French)' })).toBeTruthy();
    expect(within(select).queryByRole('option', { name: 'No language' })).toBeNull();
  });

  it('a generated picture is drawn on the door and model chosen, its bill said before the click, kept from the staging folder', async () => {
    imageDoors();
    const gen = (window.mnemo.theia as unknown as { generateImage: Fn }).generateImage;
    gen.mockReset().mockResolvedValueOnce({ success: true, data: { path: 'C:\\Users\\t\\.mnemosyne\\generations\\gen-1.png', model: 'm', savedTo: null, costUsd: 0.045 } });
    api.thumb.mockResolvedValueOnce({ success: true, data: r({ title: 'Short v1 (9:16)', state: 'approved' }) });
    await openFilm([r({ title: 'Short v1 (9:16)', state: 'approved' })], 'Short');
    fireEvent.click(await screen.findByRole('button', { name: 'Generate (AI)' }));
    // The doors of Settings › Images; one that cannot draw is not offered. Credits come first.
    const doors = await screen.findByRole('radiogroup', { name: 'How to draw' });
    expect(within(doors).getAllByRole('radio').map((b) => b.textContent)).toEqual(['Mnemosyne credits', 'OpenRouter (your key)']);
    expect(screen.getByText('Paid with Mnemosyne credits')).toBeTruthy();
    fireEvent.click(within(doors).getByRole('radio', { name: 'OpenRouter (your key)' }));
    expect(screen.getByText('Billed on your own key')).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox', { name: 'Model' }), { target: { value: 'openai/gpt-image' } });
    fireEvent.click(screen.getByRole('button', { name: 'Generate and use' }));
    await waitFor(() => expect(gen).toHaveBeenCalledWith({
      prompt: expect.stringContaining('Short'), aspectRatio: '9:16', route: 'openrouter', model: { id: 'openai/gpt-image', method: 'generateContent' },
    }));
    // The model that drew it rides with the thumbnail, for its badge and the stats.
    await waitFor(() => expect(api.thumb).toHaveBeenCalledWith(expect.objectContaining({ id: 'rv_0000000000000001', generated: 'C:\\Users\\t\\.mnemosyne\\generations\\gen-1.png', model: 'm', prompt: expect.stringContaining('Short') })));
    // The same default as the chat's pictures: the next one preselects it.
    expect(JSON.parse(window.localStorage.getItem('mnemo:image_default') ?? 'null')).toEqual({ route: 'openrouter', modelId: 'openai/gpt-image' });
    expect(await screen.findByText(/^Done: \$0\.045/)).toBeTruthy();
  });

  it('the film\u2019s picture and its title: drawn on a canvas from a CORS video, saved as a PNG by main', async () => {
    const ctx = {
      drawImage: vi.fn(), fillRect: vi.fn(), fillText: vi.fn(), strokeText: vi.fn(), save: vi.fn(), restore: vi.fn(),
      measureText: (s: string) => ({ width: s.length * 10 }), font: '', fillStyle: '', strokeStyle: '', lineWidth: 1, lineJoin: 'round', textAlign: 'left', textBaseline: 'alphabetic',
    };
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as unknown as CanvasRenderingContext2D);
    const toBlob = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback) { cb(new Blob([png], { type: 'image/png' })); });
    try {
      api.thumb.mockResolvedValueOnce({ success: true, data: r({ title: 'Film v1', state: 'approved' }) });
      await openFilm([r({ title: 'Film v1', state: 'approved' })], 'Film');
      const card = await screen.findByRole('region', { name: 'Thumbnail' });
      // The classic title over the frame stays one of the looks (doc 244 §17).
      fireEvent.click(within(card).getByRole('button', { name: 'Classic' }));
      const video = card.querySelector('video.rv-thumb-source') as HTMLVideoElement;
      expect(video.getAttribute('crossorigin')).toBe('anonymous');
      let time = 0;
      Object.defineProperty(video, 'currentTime', { configurable: true, get: () => time, set: (v: number) => { time = v; } });
      Object.defineProperty(video, 'duration', { configurable: true, value: 20 });
      Object.defineProperty(video, 'videoWidth', { configurable: true, value: 1920 });
      Object.defineProperty(video, 'videoHeight', { configurable: true, value: 1080 });
      fireEvent.loadedMetadata(video);
      // A tenth in, past the black of the first frames.
      expect(time).toBe(2);
      fireEvent.seeked(video);
      await waitFor(() => expect(ctx.drawImage).toHaveBeenCalled());
      expect(ctx.fillText).toHaveBeenCalledWith('Film', 640, expect.any(Number));
      fireEvent.change(within(card).getByLabelText('Title on the picture'), { target: { value: 'Mon titre' } });
      await waitFor(() => expect(ctx.fillText).toHaveBeenLastCalledWith('Mon titre', 640, expect.any(Number)));
      fireEvent.click(within(card).getByRole('button', { name: 'Save the thumbnail' }));
      await waitFor(() => expect(api.thumb).toHaveBeenCalledWith({ id: 'rv_0000000000000001', bytes: expect.any(Uint8Array) }));
      expect([...(api.thumb.mock.calls[0]?.[0] as { bytes: Uint8Array }).bytes]).toEqual([...png]);
    } finally {
      getContext.mockRestore();
      toBlob.mockRestore();
    }
  });
});

describe('the house templates in the card (doc 244 §17)', () => {
  it('a house template is the default: the words in capitals, the marked part in the accent, the film frame softened', async () => {
    const texts: { text: string; color: string }[] = [];
    const filters: string[] = [];
    const ctx: Record<string, unknown> = {
      fillRect: vi.fn(), strokeText: vi.fn(), save: vi.fn(), restore: vi.fn(),
      drawImage: vi.fn(() => { filters.push(String(ctx['filter'])); }),
      fillText: vi.fn((s: string) => { texts.push({ text: s, color: String(ctx['fillStyle']) }); }),
      measureText: (s: string) => ({ width: s.length * 10 }), createLinearGradient: () => ({ addColorStop: vi.fn() }),
      beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), arcTo: vi.fn(), closePath: vi.fn(), fill: vi.fn(),
      font: '', fillStyle: '', textAlign: 'left', textBaseline: 'alphabetic', globalAlpha: 1, filter: 'none',
      shadowColor: '', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0,
    };
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as unknown as CanvasRenderingContext2D);
    try {
      await openFilm([r({ title: 'Film v1', state: 'approved' })], 'Film');
      const card = await screen.findByRole('region', { name: 'Thumbnail' });
      const video = card.querySelector('video.rv-thumb-source') as HTMLVideoElement;
      Object.defineProperty(video, 'duration', { configurable: true, value: 20 });
      Object.defineProperty(video, 'videoWidth', { configurable: true, value: 1920 });
      Object.defineProperty(video, 'videoHeight', { configurable: true, value: 1080 });
      fireEvent.loadedMetadata(video);
      fireEvent.seeked(video);
      fireEvent.change(within(card).getByLabelText(/^Words on the picture/), { target: { value: 'Vos données *chez vous*' } });
      await waitFor(() => expect(texts.some((x) => x.text === 'CHEZ')).toBe(true));
      const last = texts.slice(-6);
      expect(last.find((x) => x.text === 'VOS')?.color).toBe('#d8dee9');
      expect(last.find((x) => x.text === 'CHEZ')?.color).toBe('#e5b567');
      expect(filters.some((f) => f.includes('blur') && f.includes('brightness'))).toBe(true);
    } finally {
      getContext.mockRestore();
    }
  });
});

describe('the library\u2019s player and the far view (doc 196 §22)', () => {
  const mfr = r({ id: 'rv_00000000000000f1', file: 'C:\\f\\core-engine-masterclass-fr-share.mp4', title: 'Masterclass FR', createdAt: 4 });
  const men = r({ id: 'rv_00000000000000e1', file: 'C:\\f\\core-engine-masterclass-en-share.mp4', title: 'Masterclass EN', createdAt: 3 });
  const demo = r({ id: 'rv_0000000000000d01', file: 'C:\\f\\irina-test-share.mp4', title: 'Irina', createdAt: 1 });
  const withId = { ...props, id: 'w-review' } as ComponentProps<typeof ReviewWidget>;
  const card = (key: string) => document.querySelector(`[data-film="${key}"]`) as HTMLElement;

  beforeEach(() => {
    api.list.mockReset().mockResolvedValue({ success: true, data: [mfr, men, demo] });
    (requestWidgetFocus as unknown as Fn).mockReset();
  });

  it('a card plays its film in the library, which stays; it enlarges, comes back, and closes', async () => {
    render(<ReviewWidget {...withId} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Play “Masterclass” here' }));
    const player = screen.getByRole('region', { name: 'Player' });
    expect(player.querySelector('video')?.getAttribute('src')).toMatch(/^mnemo-media:\/\/f\/.+\?k=k$/);
    expect(card('f:core-engine-masterclass').classList.contains('playing')).toBe(true);
    fireEvent.click(within(player).getByRole('button', { name: 'Enlarge' }));
    expect(player.getAttribute('data-player')).toBe('large');
    fireEvent.click(player);
    expect(player.getAttribute('data-player')).toBe('dock');
    fireEvent.click(within(player).getByRole('button', { name: 'Close the player' }));
    expect(screen.queryByRole('region', { name: 'Player' })).toBeNull();
    // A flag clicked: the play button plays THAT language (Tony, 2026-11-17: the French one played).
    fireEvent.click(within(card('f:core-engine-masterclass')).getByRole('button', { name: /^English/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Play “Masterclass” here' }));
    const src = screen.getByRole('region', { name: 'Player' }).querySelector('video')?.getAttribute('src') ?? '';
    expect(decodeURIComponent(atob(src.split('/f/')[1]!.split('?')[0]!.replace(/-/g, '+').replace(/_/g, '/')))).toContain('masterclass-en');
  });

  it('from afar the film goes on in the same video element, and the window says how many films wait', async () => {
    const view = render(<ReviewWidget {...withId} />);
    await screen.findByRole('button', { name: 'Play “Masterclass” here' });
    farState.far = true;
    view.rerender(<ReviewWidget {...withId} />);
    const face = screen.getByTestId('review-far');
    // Two films wait (the masterclass in two languages is ONE film), three videos in the sheet.
    expect(face.querySelector('.rv-far-count')?.textContent).toBe('2waiting for a review');
    expect(face.querySelectorAll('.rv-far-sheet img')).toHaveLength(3);
    fireEvent.click(within(face).getByRole('button', { name: 'Bring the review window closer' }));
    expect(requestWidgetFocus).toHaveBeenCalledWith('w-review');
    farState.far = false;
    view.rerender(<ReviewWidget {...withId} />);
    fireEvent.click(screen.getByRole('button', { name: 'Play “Masterclass” here' }));
    const video = screen.getByRole('region', { name: 'Player' }).querySelector('video');
    farState.far = true;
    view.rerender(<ReviewWidget {...withId} />);
    expect(screen.getByRole('region', { name: 'Player' }).getAttribute('data-player')).toBe('far');
    expect(screen.getByRole('region', { name: 'Player' }).querySelector('video')).toBe(video);
    farState.far = false;
    view.rerender(<ReviewWidget {...withId} />);
    expect(screen.getByRole('region', { name: 'Player' }).querySelector('video')).toBe(video);
  });

  it('the player opens its film\u2019s page, and leaving the library closes it: two films never play at once', async () => {
    render(<ReviewWidget {...withId} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Play “Masterclass” here' }));
    fireEvent.click(within(screen.getByRole('region', { name: 'Player' })).getByRole('button', { name: 'Open its review' }));
    expect(await screen.findByRole('heading', { name: 'Masterclass', level: 2 })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Player' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back to the library' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Play “Masterclass” here' }));
    fireEvent.click(screen.getByRole('button', { name: 'Encoding' }));
    expect(screen.queryByRole('region', { name: 'Player' })).toBeNull();
  });

  it('the film in the player is not previewed a second time on its card', async () => {
    render(<ReviewWidget {...withId} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Play “Masterclass” here' }));
    const pic = card('f:core-engine-masterclass').querySelector('.rv-thumb-in') as HTMLElement;
    const other = card('f:irina-test').querySelector('.rv-thumb-in') as HTMLElement;
    vi.useFakeTimers();
    try {
      fireEvent.mouseEnter(pic);
      fireEvent.mouseEnter(other);
      act(() => { vi.advanceTimersByTime(400); });
      expect(pic.querySelector('video')).toBeNull();
      expect(other.querySelector('video')).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a video the player cannot read is said in words', async () => {
    render(<ReviewWidget {...withId} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Play “Masterclass” here' }));
    const player = screen.getByRole('region', { name: 'Player' });
    fireEvent.error(player.querySelector('video') as HTMLVideoElement);
    expect(within(player).getByRole('alert').textContent).toBe('This video could not be read');
  });

  it('from afar, a list not read yet says so instead of a count, and the window draws its own far view', async () => {
    api.list.mockReset().mockReturnValue(new Promise(() => {}));
    farState.far = true;
    render(<ReviewWidget {...withId} />);
    const face = await screen.findByTestId('review-far');
    expect(face.querySelector('.rv-far-count')?.textContent).toBe('Reading…');
    expect(screen.getByTestId('shell').getAttribute('data-has-far')).toBe('yes');
  });
});
