// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The My Day screen's modules (doc 282 lots 2-8), mounted on the real client
 * store with main mocked: the grid and its menu, « + Module », the watch with
 * « new », ♡ and ★ (the vault asked once), a past day read back, today frozen,
 * the verdicts with their exact quote, « Ce qu'il faut retenir » with
 * « → Pour toi », the films and the newsletter, and the dock's badge.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, act, waitFor, within } from '@testing-library/react';
import en from '../../../../i18n/locales/en.json';
import { emptyTodoData } from '../../todo/todoShared';
import { resetDailyPrefs, writeDailyPrefs } from '../dailyPrefs';
import { resetBriefingStatusForTests } from '../briefingStatus';
import { readMyDayBadge, setMyDayBadge } from '../../../../lib/plannerDeepLink';
import { resetMyDayClientForTests } from './myDayClient';
import { resetWatchDayForTests } from './watchDay';
import { resetFeedImagesForTests } from './feedImages';
import { resetCatalogPreviewForTests } from './CatalogPreview';
import { filmsToPublish } from './LocalModules';
import type { MyDayModule, MyDayState } from '../../../../../../shared/myDay/myDayTypes';

const h = vi.hoisted(() => ({
  agenda: { status: 'ready', data: { events: [] as unknown[] } } as { status: string; data: { events: unknown[] } },
  todo: { status: 'ready', data: null as unknown },
}));
vi.mock('../agendaStore', () => ({ useAgendaStore: () => ({ ...h.agenda, reload: async () => {} }) }));
vi.mock('../../todo/todoStore', () => ({ useTodoStore: () => ({ ...h.todo, reload: async () => {} }), readTodoState: () => h.todo }));
vi.mock('../briefingPublish', () => ({
  readBoard: () => ({ agents: [], clima: null }),
  readMail: async () => null,
  retireBriefingCards: () => 0,
}));

import MyDayScreen from './MyDayScreen';
import MyDayHost from './MyDayHost';

/** Tuesday 1 December 2026, 09:00 local. */
const NOW = new Date(2026, 11, 1, 9, 0).getTime();
const now = () => NOW;
const iso = (hoursAgo: number) => new Date(NOW - hoursAgo * 3_600_000).toISOString();
const m = window.mnemo as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

const mod = (id: string, type: MyDayModule['type'], config: MyDayModule['config'] = {}, over: Partial<MyDayModule> = {}): MyDayModule =>
  ({ id, type, width: 'one', hidden: false, important: false, config, ...over });

function stateWith(modules: MyDayModule[], over: Partial<MyDayState['settings']> = {}, extra: Partial<MyDayState> = {}): MyDayState {
  return {
    modules,
    settings: { favVaultId: null, favVaultName: null, subjects: [], lastVisitAt: iso(3), ...over },
    likes: [], favorites: [], ...extra,
  };
}

const FEEDS = {
  sources: [
    { id: 's1', url: 'https://a.org/rss', format: 'rss', label: 'Blog A', enabled: true, addedAt: iso(48) },
    { id: 's2', url: 'https://b.org/rss', format: 'rss', label: 'Blog B', enabled: true, addedAt: iso(48) },
  ],
  items: {
    s1: [
      { id: 'a1', title: 'A model dubs video in thirty languages', link: 'https://e.com/dub', summary: 'It separates voices from effects.', image: 'https://i.e/a1.jpg', seenAt: iso(1) },
      { id: 'a2', title: 'Old known article from the first read', link: 'https://e.com/old', seenAt: iso(20), initial: true },
    ],
    s2: [{ id: 'b1', title: 'Dubbing model out', link: 'https://e.com/dub?utm_source=b', image: 'https://i.e/b1.jpg', seenAt: iso(2) }],
  },
  status: { s1: { lastRunAt: iso(1), lastOkAt: iso(1), lastError: null }, s2: { lastRunAt: iso(1), lastOkAt: iso(1), lastError: 'HTTP_500' } },
  intervalMin: 60,
};

function mainReturns(state: MyDayState, feeds: unknown = FEEDS) {
  m.myDay!.get!.mockResolvedValue({ success: true, data: state });
  m.myDay!.feeds!.mockResolvedValue({ success: true, data: feeds });
  m.myDay!.setModules!.mockImplementation(async (modules: unknown) => ({ success: true, data: modules }));
}

beforeEach(() => {
  localStorage.clear();
  resetDailyPrefs();
  resetBriefingStatusForTests();
  resetMyDayClientForTests();
  resetWatchDayForTests();
  resetFeedImagesForTests();
  resetCatalogPreviewForTests();
  setMyDayBadge(0);
  h.agenda = { status: 'ready', data: { events: [] } };
  h.todo = { status: 'ready', data: emptyTodoData() };
  vi.clearAllMocks();
  m.myDay!.listDays!.mockResolvedValue({ success: true, data: [] });
  m.myDay!.readDay!.mockResolvedValue({ success: true, data: null });
  m.myDay!.writeDay!.mockResolvedValue({ success: true, data: { cut: [] } });
  // Main merges a patch into the stored settings; a bare success keeps the client's copy as it is.
  m.myDay!.setSettings!.mockResolvedValue({ success: true });
});

describe('the grid', () => {
  it('shows the modules in their order; the menu moves, hides and removes them', async () => {
    mainReturns(stateWith([mod('briefing', 'briefing'), mod('h', 'headlines'), mod('f', 'favorites')]));
    render(<MyDayScreen onClose={() => {}} now={now} />);
    await screen.findByTestId('my-day-module-h');
    fireEvent.click(screen.getByTestId('my-day-menu-h'));
    fireEvent.click(screen.getByTestId('my-day-up-h'));
    await waitFor(() => expect(m.myDay!.setModules!).toHaveBeenCalled());
    expect((m.myDay!.setModules!.mock.calls[0]![0] as MyDayModule[]).map((x) => x.id)).toEqual(['h', 'briefing', 'f']);
    fireEvent.click(screen.getByTestId('my-day-menu-f'));
    fireEvent.click(screen.getByTestId('my-day-hide-f'));
    await waitFor(() => expect(screen.getByTestId('my-day-hidden')).toBeTruthy());
    expect(screen.queryByTestId('my-day-module-f')).toBeNull();
  });

  it('« + Module » adds a Hugging Face author: the source first, then the module pointing at it', async () => {
    mainReturns(stateWith([mod('briefing', 'briefing')]));
    m.myDay!.feedAdd!.mockResolvedValue({ success: true, data: { id: 'src-hf', url: 'https://huggingface.co/api/models?author=LiquidAI', format: 'hf-author', label: 'Hugging Face · LiquidAI', enabled: true, addedAt: iso(0) } });
    render(<MyDayScreen onClose={() => {}} now={now} />);
    fireEvent.click(await screen.findByTestId('my-day-add-open'));
    expect(screen.getByTestId('my-day-tile-briefing')).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByTestId('my-day-tile-hf'));
    fireEvent.change(screen.getByTestId('my-day-add-value'), { target: { value: 'LiquidAI' } });
    fireEvent.click(screen.getByTestId('my-day-add-confirm'));
    await waitFor(() => expect(m.myDay!.setModules!).toHaveBeenCalled());
    expect(m.myDay!.feedAdd!).toHaveBeenCalledWith({ hfAuthor: 'LiquidAI' });
    const saved = m.myDay!.setModules!.mock.calls[0]![0] as MyDayModule[];
    expect(saved[1]).toMatchObject({ type: 'hf', config: { sourceId: 'src-hf', author: 'LiquidAI' } });
  });

  it('a refused source is said in words', async () => {
    mainReturns(stateWith([mod('briefing', 'briefing')]));
    m.myDay!.feedAdd!.mockResolvedValue({ success: false, error: 'ONLY_HTTPS' });
    render(<MyDayScreen onClose={() => {}} now={now} />);
    fireEvent.click(await screen.findByTestId('my-day-add-open'));
    fireEvent.click(screen.getByTestId('my-day-tile-feed'));
    fireEvent.change(screen.getByTestId('my-day-add-value'), { target: { value: 'http://e.org/rss' } });
    fireEvent.click(screen.getByTestId('my-day-add-confirm'));
    expect((await screen.findByTestId('my-day-add-error')).textContent).toBe(en.myDay.add.error.onlyHttps);
    expect(m.myDay!.setModules!).not.toHaveBeenCalled();
  });
});

describe('the watch', () => {
  it('one feed: new since the last visit, never a first-read article; its error is said, the articles stay', async () => {
    mainReturns(stateWith([mod('f1', 'feed', { sourceId: 's1' }), mod('f2', 'feed', { sourceId: 's2' })]));
    render(<MyDayScreen onClose={() => {}} now={now} />);
    const f1 = await screen.findByTestId('my-day-module-f1');
    const rows = within(f1).getAllByTestId('my-day-row');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).queryByTestId('my-day-new')).toBeTruthy();
    expect(within(rows[1]!).queryByTestId('my-day-new')).toBeNull();
    // The source's summary shows under its title; an article without one shows none (doc 282 §19).
    expect(within(rows[0]!).getByTestId('my-day-row-summary').textContent).toBe('It separates voices from effects.');
    expect(within(rows[1]!).queryByTestId('my-day-row-summary')).toBeNull();
    const f2 = screen.getByTestId('my-day-module-f2');
    expect(within(f2).getByTestId('my-day-source-error').textContent).toContain('HTTP_500');
    expect(within(f2).getAllByTestId('my-day-row')).toHaveLength(1);
  });

  it('« À la une »: the same article from two sources is one subject with two sources', async () => {
    mainReturns(stateWith([mod('h', 'headlines')]));
    render(<MyDayScreen onClose={() => {}} now={now} />);
    const hl = await screen.findByTestId('my-day-module-h');
    await waitFor(() => expect(within(hl).getAllByTestId('my-day-row').length).toBeGreaterThan(0));
    expect(within(hl).getAllByTestId('my-day-row')[0]!.textContent).toContain('2 sources');
  });

  it('♡ writes the like to main; ★ asks the vault once, files the note, records it', async () => {
    mainReturns(stateWith([mod('f1', 'feed', { sourceId: 's1' })]));
    m.capture!.destinations!.mockResolvedValue({ success: true, data: { vaults: [{ workspaceId: 'v1', name: 'Veille', extensions: ['.md'], protection: 'NORMAL' }] } });
    m.capture!.toVault!.mockResolvedValue({ success: true, data: { saved: 1, failed: [] } });
    m.myDay!.favorite!.mockResolvedValue({ success: true, data: 1 });
    render(<MyDayScreen onClose={() => {}} now={now} />);
    const f1 = await screen.findByTestId('my-day-module-f1');
    const row = within(f1).getAllByTestId('my-day-row')[0]!;
    fireEvent.click(within(row).getByTestId('my-day-like'));
    await waitFor(() => expect(m.myDay!.like!).toHaveBeenCalled());
    expect(m.myDay!.like!.mock.calls[0]![0]).toMatchObject({ on: true, item: { key: 's1|a1', title: 'A model dubs video in thirty languages', source: 'Blog A' } });
    fireEvent.click(within(row).getByTestId('my-day-star'));
    fireEvent.click((await screen.findAllByTestId('my-day-vault'))[0]!);
    await waitFor(() => expect(m.myDay!.favorite!).toHaveBeenCalled());
    expect(m.myDay!.setSettings!).toHaveBeenCalledWith({ favVaultId: 'v1', favVaultName: 'Veille' });
    const filed = m.capture!.toVault!.mock.calls[0]![0] as { workspaceId: string; items: Array<{ suggestedName: string }> };
    expect(filed.workspaceId).toBe('v1');
    expect(filed.items[0]!.suggestedName).toMatch(/^ma-journee-2026-12-01-a-model-dubs-video/);
    expect(m.myDay!.favorite!.mock.calls[0]![0]).toMatchObject({ on: true, vaultId: 'v1', item: { key: 's1|a1' } });
  });

  it('★ with a vault already chosen files at once, no question', async () => {
    mainReturns(stateWith([mod('f1', 'feed', { sourceId: 's1' })], { favVaultId: 'v1', favVaultName: 'Veille' }));
    m.capture!.toVault!.mockResolvedValue({ success: true, data: { saved: 1, failed: [] } });
    m.myDay!.favorite!.mockResolvedValue({ success: true, data: 1 });
    render(<MyDayScreen onClose={() => {}} now={now} />);
    const f1 = await screen.findByTestId('my-day-module-f1');
    fireEvent.click(within(within(f1).getAllByTestId('my-day-row')[0]!).getByTestId('my-day-star'));
    await waitFor(() => expect(m.myDay!.favorite!).toHaveBeenCalled());
    expect(screen.queryByTestId('my-day-vault-pick')).toBeNull();
  });

  it('a note not filed is said, and nothing is recorded', async () => {
    mainReturns(stateWith([mod('f1', 'feed', { sourceId: 's1' })], { favVaultId: 'v1', favVaultName: 'Veille' }));
    m.capture!.toVault!.mockResolvedValue({ success: true, data: { saved: 0, failed: [{ name: 'x.md', error: 'DISK_FULL' }] } });
    render(<MyDayScreen onClose={() => {}} now={now} />);
    const f1 = await screen.findByTestId('my-day-module-f1');
    fireEvent.click(within(within(f1).getAllByTestId('my-day-row')[0]!).getByTestId('my-day-star'));
    expect((await screen.findByTestId('my-day-gesture-error')).textContent).toContain('DISK_FULL');
    expect(m.myDay!.favorite!).not.toHaveBeenCalled();
  });
});

describe('the days', () => {
  it('today is written as it is shown', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      mainReturns(stateWith([mod('briefing', 'briefing'), mod('f1', 'feed', { sourceId: 's1' })]));
      render(<MyDayScreen onClose={() => {}} now={now} />);
      await screen.findByTestId('my-day-module-f1');
      await act(async () => { vi.advanceTimersByTime(3_000); });
      await waitFor(() => expect(m.myDay!.writeDay!).toHaveBeenCalled());
      const req = m.myDay!.writeDay!.mock.calls.at(-1)![0] as { day: string; snapshot: { modules: Array<{ id: string; lines: unknown[] }> } };
      expect(req.day).toBe('2026-12-01');
      expect(req.snapshot.modules.map((x) => x.id)).toEqual(['briefing', 'f1']);
      expect(req.snapshot.modules[1]!.lines).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('‹ reads the day before from its file, « as seen at », without the buttons of today', async () => {
    mainReturns(stateWith([mod('briefing', 'briefing')]));
    m.myDay!.listDays!.mockResolvedValue({ success: true, data: ['2026-11-30'] });
    m.myDay!.readDay!.mockImplementation(async (day: string) => ({ success: true, data: day === '2026-11-30'
      ? { day, writtenAt: new Date(2026, 10, 30, 18, 42).toISOString(), modules: [{ id: 'briefing', type: 'briefing', title: 'My day', lines: [{ text: '10:00 Dentist' }] }] }
      : null }));
    render(<MyDayScreen onClose={() => {}} now={now} />);
    const prev = await screen.findByTestId('my-day-prev');
    await waitFor(() => expect(prev).toHaveProperty('disabled', false));
    fireEvent.click(prev);
    expect((await screen.findByTestId('my-day-frozen')).textContent).toContain('10:00 Dentist');
    expect(screen.getByTestId('my-day-seen-at').textContent).toMatch(/0?6:42|18:42/);
    expect(screen.queryByTestId('my-day-add-open')).toBeNull();
    fireEvent.click(screen.getByTestId('my-day-next'));
    expect(await screen.findByTestId('my-day-add-open')).toBeTruthy();
  });
});

describe('the model passes', () => {
  it('the verdicts: a known topic with an exact quote touches; a quote not found is « non vérifié »', async () => {
    mainReturns(stateWith([mod('h', 'headlines')], { subjects: ['doublage vidéo'] }));
    m.model!.infer!.mockResolvedValue({ success: true, text: '{"verdicts":[{"i":0,"topic":"doublage vidéo","quote":"dubs video in thirty languages"}]}' });
    render(<MyDayScreen onClose={() => {}} now={now} />);
    const hl = await screen.findByTestId('my-day-module-h');
    await waitFor(() => expect(within(hl).getByTestId('my-day-judge')).toHaveProperty('disabled', false));
    fireEvent.click(within(hl).getByTestId('my-day-judge'));
    // Asked first, with what it will call (cold review: the sparkle spent credits with no word).
    const confirm = await screen.findByTestId('my-day-confirm');
    expect(confirm.textContent).toContain('1 call');
    expect(m.model!.infer!).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('my-day-confirm-run'));
    expect((await within(hl).findByTestId('my-day-verdict')).textContent).toContain('dubs video in thirty languages');
    const call = m.model!.infer!.mock.calls[0]![0] as { disableRAG: boolean; prompt: string };
    expect(call.disableRAG).toBe(true);
    expect(call.prompt).toContain('<topic>doublage vidéo</topic>');
  });

  it('without a topic the button says so and does nothing', async () => {
    mainReturns(stateWith([mod('h', 'headlines')]));
    render(<MyDayScreen onClose={() => {}} now={now} />);
    const hl = await screen.findByTestId('my-day-module-h');
    const btn = within(hl).getByTestId('my-day-judge');
    expect(btn).toHaveProperty('disabled', true);
    expect(btn.getAttribute('title')).toBe(en.myDay.judge.noTopics);
  });

  it('« Ce qu\'il faut retenir »: points tied to real subjects, « → Pour toi » from the memory', async () => {
    mainReturns(stateWith([mod('h', 'headlines'), mod('r', 'retain')]));
    m.model!.infer!.mockResolvedValue({ success: true, text: '{"points":[{"text":"A model now dubs video.","items":[0]},{"text":"Floating claim.","items":[9]}]}' });
    m.memory!.recallLocal!.mockResolvedValue({ success: true, data: { lines: [{ vault: 'NOTES', excerpt: 'Doublage: the dub studio plan.' }], withheld: 1 } });
    render(<MyDayScreen onClose={() => {}} now={now} />);
    const r = await screen.findByTestId('my-day-module-r');
    await waitFor(() => expect(within(r).getByTestId('my-day-retain-write')).toHaveProperty('disabled', false));
    fireEvent.click(within(r).getByTestId('my-day-retain-write'));
    fireEvent.click(await screen.findByTestId('my-day-confirm-run'));
    const points = await within(r).findByTestId('my-day-retain-points');
    expect(within(points).getAllByRole('listitem')).toHaveLength(1);
    expect(within(r).getByTestId('my-day-for-you').textContent).toContain('NOTES');
    expect(m.memory!.recallLocal!).toHaveBeenCalledWith({ kind: 'topic', text: 'A model now dubs video.', limit: 2 });
  });
});

describe('a pass refused for want of credit', () => {
  const PACKS = { success: true, data: { enabled: true, packs: [{ id: 'p5', usdMicro: 5_000_000, url: 'https://checkout.example/p5' }], license: null } };
  const NO_PACKS = { success: true, data: { enabled: false, packs: [], license: null } };

  async function judgeRefused(errorCode: string) {
    mainReturns(stateWith([mod('h', 'headlines')], { subjects: ['doublage vidéo'] }));
    m.model!.infer!.mockResolvedValue({ success: false, error: 'refused', errorCode });
    render(<MyDayScreen onClose={() => {}} now={now} />);
    const hl = await screen.findByTestId('my-day-module-h');
    await waitFor(() => expect(within(hl).getByTestId('my-day-judge')).toHaveProperty('disabled', false));
    fireEvent.click(within(hl).getByTestId('my-day-judge'));
    fireEvent.click(await screen.findByTestId('my-day-confirm-run'));
    await within(hl).findAllByTestId('my-day-unverified');
    return hl;
  }

  it('the verdicts: no account shows the packs once, under the module', async () => {
    m.credits!.purchaseOptions!.mockResolvedValue(PACKS);
    try {
      const hl = await judgeRefused('no_account');
      expect(await within(hl).findByRole('button', { name: '$5' })).toBeTruthy();
      expect(within(hl).getAllByTestId('my-day-credit-packs')).toHaveLength(1);
    } finally {
      m.credits!.purchaseOptions!.mockResolvedValue(NO_PACKS);
    }
  });

  it('the verdicts: another refusal shows no packs', async () => {
    const hl = await judgeRefused('CLOUD_AUTH_FAILED');
    expect(within(hl).queryByTestId('my-day-credit-packs')).toBeNull();
  });

  it('« Ce qu\'il faut retenir »: a spent balance shows the packs under the error; another refusal does not', async () => {
    m.credits!.purchaseOptions!.mockResolvedValue(PACKS);
    try {
      mainReturns(stateWith([mod('h', 'headlines'), mod('r', 'retain')]));
      m.model!.infer!.mockResolvedValue({ success: false, error: 'spent', errorCode: 'CLOUD_CREDITS_EXHAUSTED' });
      render(<MyDayScreen onClose={() => {}} now={now} />);
      const r = await screen.findByTestId('my-day-module-r');
      await waitFor(() => expect(within(r).getByTestId('my-day-retain-write')).toHaveProperty('disabled', false));
      fireEvent.click(within(r).getByTestId('my-day-retain-write'));
      fireEvent.click(await screen.findByTestId('my-day-confirm-run'));
      expect(await within(r).findByRole('button', { name: '$5' })).toBeTruthy();
      // The headlines module beside it shows the same error line, not a second set of packs.
      expect(within(screen.getByTestId('my-day-module-h')).queryByTestId('my-day-credit-packs')).toBeNull();

      m.model!.infer!.mockResolvedValue({ success: false, error: 'bad key', errorCode: 'CLOUD_AUTH_FAILED' });
      fireEvent.click(within(r).getByTestId('my-day-retain-write'));
      fireEvent.click(await screen.findByTestId('my-day-confirm-run'));
      expect(await within(r).findByText(/bad key/)).toBeTruthy();
      expect(within(r).queryByTestId('my-day-credit-packs')).toBeNull();
    } finally {
      m.credits!.purchaseOptions!.mockResolvedValue(NO_PACKS);
    }
  });
});

describe('local modules', () => {
  it('films: only those with a day and not published, soonest first', () => {
    expect(filmsToPublish([
      { id: 'a', title: 'A', publishAt: '2026-12-09', stage: 'render', present: true },
      { id: 'b', title: 'B', stage: 'review', present: true },
      { id: 'c', title: 'C', publishAt: '2026-12-03', stage: 'voice', present: true },
      { id: 'd', title: 'D', publishAt: '2026-12-02', stage: 'published', present: true },
    ]).map((f) => f.id)).toEqual(['c', 'a']);
  });

  it('newsletter: the letters of the sender; no mail account is said as such', async () => {
    mainReturns(stateWith([mod('n', 'newsletter', { from: 'news@letter.co' })]));
    m.mail!.newsletterPeek!.mockResolvedValueOnce({ success: true, data: [{ uid: 9, subject: 'Issue 42', date: iso(5) }] });
    const { unmount } = render(<MyDayScreen onClose={() => {}} now={now} />);
    const n = await screen.findByTestId('my-day-module-n');
    expect((await within(n).findAllByTestId('my-day-row'))[0]!.textContent).toContain('Issue 42');
    expect(m.mail!.newsletterPeek!).toHaveBeenCalledWith({ from: 'news@letter.co' });
    unmount();
    m.mail!.newsletterPeek!.mockResolvedValueOnce({ success: false, error: 'NOT_CONFIGURED' });
    render(<MyDayScreen onClose={() => {}} now={now} />);
    expect((await screen.findByTestId('my-day-letters-error')).textContent).toBe(en.myDay.letters.noMail);
  });
});

describe('the badge', () => {
  it('counts the new articles of an important module while the screen is closed', async () => {
    writeDailyPrefs({ myDayAutoOpen: false });
    mainReturns(stateWith([mod('f1', 'feed', { sourceId: 's1' }, { important: true })]));
    render(<MyDayHost now={now} />);
    await waitFor(() => expect(readMyDayBadge()).toBe(1));
  });

  it('a module not marked important does not count', async () => {
    writeDailyPrefs({ myDayAutoOpen: false });
    mainReturns(stateWith([mod('f1', 'feed', { sourceId: 's1' })]));
    render(<MyDayHost now={now} />);
    await act(async () => {});
    await waitFor(() => expect(m.myDay!.feeds!).toHaveBeenCalled());
    expect(readMyDayBadge()).toBe(0);
  });
});

// ── Found by the cold review of 2026-12-01 ──────────────────────────────────

describe('the cold review', () => {
  it('a screen left open past midnight writes the new day to its own file, after the old one', async () => {
    let t = new Date(2026, 11, 1, 23, 58).getTime();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      mainReturns(stateWith([mod('briefing', 'briefing')]));
      render(<MyDayScreen onClose={() => {}} now={() => t} />);
      await screen.findByTestId('my-day-module-briefing');
      t = new Date(2026, 11, 2, 7, 30).getTime();
      await act(async () => { vi.advanceTimersByTime(60_000); });
      await act(async () => { vi.advanceTimersByTime(3_000); });
      await waitFor(() => expect(m.myDay!.writeDay!.mock.calls.map((c) => (c[0] as { day: string }).day)).toContain('2026-12-02'));
      const days = m.myDay!.writeDay!.mock.calls.map((c) => (c[0] as { day: string }).day);
      expect(days.indexOf('2026-12-01')).toBeLessThan(days.indexOf('2026-12-02'));
      expect(days.lastIndexOf('2026-12-01')).toBeLessThan(days.indexOf('2026-12-02'));
    } finally {
      vi.useRealTimers();
    }
  });

  it('closing before the freeze delay still writes the day', async () => {
    mainReturns(stateWith([mod('briefing', 'briefing')]));
    const { unmount } = render(<MyDayScreen onClose={() => {}} now={now} />);
    await screen.findByTestId('my-day-module-briefing');
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(m.myDay!.writeDay!).not.toHaveBeenCalled();
    unmount();
    await waitFor(() => expect(m.myDay!.writeDay!).toHaveBeenCalledTimes(1));
  });

  it('removing a watch module removes its source when no other module reads it; the panel removes any source and sets the interval', async () => {
    mainReturns(stateWith([mod('f1', 'feed', { sourceId: 's1' }), mod('f2', 'feed', { sourceId: 's2' }), mod('f3', 'feed', { sourceId: 's2' })]));
    m.myDay!.feedRemove!.mockResolvedValue({ success: true });
    m.myDay!.feedInterval!.mockResolvedValue({ success: true, data: 180 });
    render(<MyDayScreen onClose={() => {}} now={now} />);
    await screen.findByTestId('my-day-module-f1');
    fireEvent.click(screen.getByTestId('my-day-menu-f1'));
    fireEvent.click(screen.getByTestId('my-day-remove-f1'));
    await waitFor(() => expect(m.myDay!.feedRemove!).toHaveBeenCalledWith('s1'));
    fireEvent.click(screen.getByTestId('my-day-menu-f2'));
    fireEvent.click(screen.getByTestId('my-day-remove-f2'));
    await waitFor(() => expect(m.myDay!.setModules!).toHaveBeenCalledTimes(2));
    expect(m.myDay!.feedRemove!).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('my-day-sources-open'));
    const panel = await screen.findByTestId('my-day-sources');
    fireEvent.click(within(panel).getAllByTestId('my-day-source-remove')[1]!);
    await waitFor(() => expect(m.myDay!.feedRemove!).toHaveBeenCalledWith('s2'));
    fireEvent.click(within(panel).getByTestId('my-day-interval-180'));
    await waitFor(() => expect(m.myDay!.feedInterval!).toHaveBeenCalledWith(180));
  });

  it('modules the main refused to save are said', async () => {
    mainReturns(stateWith([mod('briefing', 'briefing'), mod('f', 'favorites')]));
    m.myDay!.setModules!.mockResolvedValue({ success: false, error: 'EPERM' });
    render(<MyDayScreen onClose={() => {}} now={now} />);
    await screen.findByTestId('my-day-module-f');
    fireEvent.click(screen.getByTestId('my-day-menu-f'));
    fireEvent.click(screen.getByTestId('my-day-hide-f'));
    expect((await screen.findByTestId('my-day-notice')).textContent).toContain('EPERM');
  });

  it('a past day whose file is broken is said as broken, never as « not opened »', async () => {
    mainReturns(stateWith([mod('briefing', 'briefing')]));
    m.myDay!.listDays!.mockResolvedValue({ success: true, data: ['2026-11-28'] });
    m.myDay!.readDay!.mockImplementation(async (day: string) => (day === '2026-11-28' ? { success: false, error: 'DAY_UNREADABLE' } : { success: true, data: null }));
    render(<MyDayScreen onClose={() => {}} now={now} />);
    const prev = await screen.findByTestId('my-day-prev');
    await waitFor(() => expect(prev).toHaveProperty('disabled', false));
    fireEvent.click(prev);
    expect((await screen.findByTestId('my-day-day-error')).textContent).toContain('DAY_UNREADABLE');
  });

  it('the arrow says the days it jumped', async () => {
    mainReturns(stateWith([mod('briefing', 'briefing')]));
    m.myDay!.listDays!.mockResolvedValue({ success: true, data: ['2026-11-28'] });
    m.myDay!.readDay!.mockImplementation(async (day: string) => ({ success: true, data: day === '2026-11-28'
      ? { day, writtenAt: new Date(2026, 10, 28, 9).toISOString(), modules: [{ id: 'briefing', type: 'briefing', title: 'My day', lines: [{ text: 'x' }] }] } : null }));
    render(<MyDayScreen onClose={() => {}} now={now} />);
    const prev = await screen.findByTestId('my-day-prev');
    await waitFor(() => expect(prev).toHaveProperty('disabled', false));
    fireEvent.click(prev);
    // 28 → 1 December: the 29th and the 30th had no opening.
    expect((await screen.findByTestId('my-day-skipped')).textContent).toContain('2');
  });

  it('after a sort, the subjects it did not read are folded and counted; « aucun » folds too', async () => {
    const many = { ...FEEDS, items: { s1: Array.from({ length: 95 }, (_, i) => ({ id: `n${i}`, title: `Alpha${i} beta${i} gamma${i} zeta`, link: `https://e.com/${i}`, seenAt: iso(1) })), s2: [] } };
    mainReturns(stateWith([mod('h', 'headlines')], { subjects: ['zeta'] }), many);
    m.model!.infer!.mockResolvedValue({ success: true, text: '{"verdicts":[{"i":0,"topic":null,"quote":null}]}' });
    render(<MyDayScreen onClose={() => {}} now={now} />);
    const hl = await screen.findByTestId('my-day-module-h');
    await waitFor(() => expect(within(hl).getByTestId('my-day-judge')).toHaveProperty('disabled', false));
    fireEvent.click(within(hl).getByTestId('my-day-judge'));
    expect((await screen.findByTestId('my-day-confirm')).textContent).toContain('90');
    fireEvent.click(screen.getByTestId('my-day-confirm-run'));
    expect((await within(hl).findByTestId('my-day-unjudged')).textContent).toContain('5');
    // The same answer comes back for each of the 6 calls: one « aucun » per batch.
    expect(within(hl).getByTestId('my-day-folded').textContent).toMatch(/^6 /);
  });

  it('Échap closes the open dialog first, then the screen', async () => {
    mainReturns(stateWith([mod('briefing', 'briefing')]));
    const onClose = vi.fn();
    render(<MyDayScreen onClose={onClose} now={now} />);
    fireEvent.click(await screen.findByTestId('my-day-add-open'));
    await screen.findByTestId('my-day-add');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('my-day-add')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('the favourites\' vault can be changed from « Mes favoris »; a sandbox vault is never offered', async () => {
    mainReturns(stateWith([mod('f', 'favorites')], { favVaultId: 'v1', favVaultName: 'Veille' }));
    m.capture!.destinations!.mockResolvedValue({ success: true, data: { vaults: [
      { workspaceId: 'v2', name: 'Notes', extensions: ['.md'], protection: 'NORMAL' },
      { workspaceId: 'sb', name: 'APP-sandbox', extensions: ['.md'], protection: 'NORMAL', sandbox: true },
    ] } });
    render(<MyDayScreen onClose={() => {}} now={now} />);
    expect((await screen.findByTestId('my-day-fav-vault')).textContent).toContain('Veille');
    fireEvent.click(screen.getByTestId('my-day-fav-change'));
    const vaults = await screen.findAllByTestId('my-day-vault');
    expect(vaults.map((v) => v.textContent)).toEqual(['Notes']);
    fireEvent.click(vaults[0]!);
    await waitFor(() => expect(m.myDay!.setSettings!).toHaveBeenCalledWith({ favVaultId: 'v2', favVaultName: 'Notes' }));
  });

  it('« count in the badge » is offered only where it counts', async () => {
    mainReturns(stateWith([mod('briefing', 'briefing'), mod('f1', 'feed', { sourceId: 's1' })]));
    render(<MyDayScreen onClose={() => {}} now={now} />);
    await screen.findByTestId('my-day-module-f1');
    fireEvent.click(screen.getByTestId('my-day-menu-briefing'));
    expect(screen.queryByTestId('my-day-important-briefing')).toBeNull();
    fireEvent.click(screen.getByTestId('my-day-menu-f1'));
    expect(screen.getByTestId('my-day-important-f1')).toBeTruthy();
  });

  it('the badge: a hidden module is not counted; appointments count until seen today; open, it is 0', async () => {
    writeDailyPrefs({ myDayAutoOpen: false });
    h.agenda = { status: 'ready', data: { events: [{ id: 'a', title: 'Call', startAt: NOW + 3_600_000 }] } };
    mainReturns(stateWith([mod('f1', 'feed', { sourceId: 's1' }, { important: true, hidden: true })], { lastVisitAt: iso(30) }));
    render(<MyDayHost now={now} />);
    await waitFor(() => expect(readMyDayBadge()).toBe(1));
    act(() => { window.dispatchEvent(new CustomEvent('mnemo:open-my-day')); });
    await screen.findByTestId('my-day');
    await waitFor(() => expect(readMyDayBadge()).toBe(0));
  });

  it('an unread call journal shows « — », never « 0 $ »', async () => {
    mainReturns(stateWith([mod('h', 'headlines')], { subjects: ['doublage vidéo'] }));
    m.model!.infer!.mockResolvedValue({ success: true, text: '{"verdicts":[]}' });
    m.model!.getCallLog!.mockResolvedValueOnce({ success: false, error: 'EIO' });
    render(<MyDayScreen onClose={() => {}} now={now} />);
    const hl = await screen.findByTestId('my-day-module-h');
    await waitFor(() => expect(within(hl).getByTestId('my-day-judge')).toHaveProperty('disabled', false));
    fireEvent.click(within(hl).getByTestId('my-day-judge'));
    fireEvent.click(await screen.findByTestId('my-day-confirm-run'));
    const cost = await within(hl).findByTestId('my-day-judge-cost');
    expect(cost.textContent).not.toMatch(/\b0(\.0+)? ?\$|\$ ?0(\.0+)?\b/);
  });

  it('today\'s verdicts come back from today\'s file when the screen reopens', async () => {
    mainReturns(stateWith([mod('h', 'headlines')]));
    m.myDay!.readDay!.mockImplementation(async (day: string) => ({ success: true, data: day === '2026-12-01'
      ? { day, writtenAt: iso(1), modules: [{ id: 'h', type: 'headlines', title: 'Top', lines: [{ text: 'A model dubs video in thirty languages', key: 's1|a1', verdict: 'touche', topic: 'doublage', quote: 'dubs video' }] }] }
      : null }));
    render(<MyDayScreen onClose={() => {}} now={now} />);
    const hl = await screen.findByTestId('my-day-module-h');
    expect((await within(hl).findByTestId('my-day-verdict')).textContent).toContain('dubs video');
  });
});

describe('the known feeds and the drag (doc 282 §18)', () => {
  const LE_MONDE = 'https://www.lemonde.fr/rss/une.xml';
  const BBC = 'https://feeds.bbci.co.uk/news/rss.xml';

  it('ticking known feeds adds them in one OPML import, then « À la une »; one already there is ticked and locked', async () => {
    const feeds = { ...FEEDS, sources: [...FEEDS.sources, { id: 's3', url: LE_MONDE, format: 'rss', label: 'Le Monde', enabled: true, addedAt: iso(48) }] };
    mainReturns(stateWith([mod('briefing', 'briefing')]), feeds);
    m.myDay!.feedImportOpml!.mockResolvedValue({ success: true, data: { added: 1, refused: [] } });
    render(<MyDayScreen onClose={() => {}} now={now} />);
    fireEvent.click(await screen.findByTestId('my-day-add-open'));
    fireEvent.click(screen.getByTestId('my-day-tile-feed'));
    const tile = (url: string) => screen.getAllByTestId('my-day-catalog-feed').find((b) => b.getAttribute('data-url') === url)!;
    expect(tile(LE_MONDE).getAttribute('aria-checked')).toBe('true');
    expect(tile(LE_MONDE)).toHaveProperty('disabled', true);
    expect(screen.getByTestId('my-day-add-confirm')).toHaveProperty('disabled', true);
    fireEvent.click(tile(BBC));
    expect(tile(BBC).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('my-day-catalog-target').textContent).toContain(en.myDay.mod.headlines);
    fireEvent.click(screen.getByTestId('my-day-add-confirm'));
    await waitFor(() => expect(m.myDay!.setModules!).toHaveBeenCalled());
    const opml = m.myDay!.feedImportOpml!.mock.calls[0]![0] as string;
    expect(opml).toContain(`xmlUrl="${BBC}"`);
    expect(opml).not.toContain(LE_MONDE);
    expect(m.myDay!.feedAdd!).not.toHaveBeenCalled();
    expect((m.myDay!.setModules!.mock.calls[0]![0] as MyDayModule[]).map((x) => x.type)).toEqual(['briefing', 'headlines']);
    await waitFor(() => expect(screen.queryByTestId('my-day-add')).toBeNull());
  });

  it('a known feed main refuses is named, and the dialog stays open', async () => {
    mainReturns(stateWith([mod('briefing', 'briefing'), mod('h', 'headlines')]));
    m.myDay!.feedImportOpml!.mockResolvedValue({ success: true, data: { added: 0, refused: [{ url: BBC, error: 'TOO_MANY_SOURCES' }] } });
    render(<MyDayScreen onClose={() => {}} now={now} />);
    fireEvent.click(await screen.findByTestId('my-day-add-open'));
    fireEvent.click(screen.getByTestId('my-day-tile-feed'));
    fireEvent.click(screen.getAllByTestId('my-day-catalog-feed').find((b) => b.getAttribute('data-url') === BBC)!);
    fireEvent.click(screen.getByTestId('my-day-add-confirm'));
    expect((await screen.findByTestId('my-day-add-error')).textContent).toBe(en.myDay.catalog.refused.replace('{{names}}', 'BBC News'));
    expect(screen.getByTestId('my-day-add')).toBeTruthy();
    // « À la une » was already there: no second one.
    expect(m.myDay!.setModules!).not.toHaveBeenCalled();
  });

  it('a module dragged by its grip onto another takes its place; a drag without the module type is ignored', async () => {
    mainReturns(stateWith([mod('briefing', 'briefing'), mod('h', 'headlines'), mod('f', 'favorites')]));
    render(<MyDayScreen onClose={() => {}} now={now} />);
    await screen.findByTestId('my-day-module-f');
    const store = new Map<string, string>();
    const dt = {
      setData: (k: string, v: string) => { store.set(k, v); },
      getData: (k: string) => store.get(k) ?? '',
      get types() { return [...store.keys()]; },
      effectAllowed: '', dropEffect: '',
    };
    // A link dragged over a card carries no module: the card does not accept it, nothing moves.
    const foreign = { getData: () => 'https://e.com', types: ['text/uri-list'], dropEffect: '' };
    expect(fireEvent.dragOver(screen.getByTestId('my-day-module-briefing'), { dataTransfer: foreign })).toBe(true);
    fireEvent.drop(screen.getByTestId('my-day-module-briefing'), { dataTransfer: foreign });
    fireEvent.dragStart(screen.getByTestId('my-day-grip-f'), { dataTransfer: dt });
    // fireEvent answers false when the handler called preventDefault: the card accepts the module.
    expect(fireEvent.dragOver(screen.getByTestId('my-day-module-briefing'), { dataTransfer: dt })).toBe(false);
    fireEvent.drop(screen.getByTestId('my-day-module-briefing'), { dataTransfer: dt });
    await waitFor(() => expect(m.myDay!.setModules!).toHaveBeenCalledTimes(1));
    expect((m.myDay!.setModules!.mock.calls[0]![0] as MyDayModule[]).map((x) => x.id)).toEqual(['f', 'briefing', 'h']);
  });
});

describe('the article previews (doc 282 §19)', () => {
  const PIXEL = 'data:image/png;base64,iVBORw0KGgo=';

  it('a row shows its picture, asked of main in one call; a picture that did not come takes its box away', async () => {
    mainReturns(stateWith([mod('f1', 'feed', { sourceId: 's1' }), mod('f2', 'feed', { sourceId: 's2' })]));
    m.myDay!.feedImages!.mockResolvedValue({ success: true, data: { images: { 'https://i.e/a1.jpg': PIXEL }, failed: 1 } });
    render(<MyDayScreen onClose={() => {}} now={now} />);
    const f1 = await screen.findByTestId('my-day-module-f1');
    await waitFor(() => expect(within(f1).getByTestId('my-day-thumb').querySelector('img')?.getAttribute('src')).toBe(PIXEL));
    const f2 = screen.getByTestId('my-day-module-f2');
    await waitFor(() => expect(within(f2).queryByTestId('my-day-thumb')).toBeNull());
    expect(m.myDay!.feedImages!).toHaveBeenCalledTimes(1);
    expect([...(m.myDay!.feedImages!.mock.calls[0]![0] as string[])].sort()).toEqual(['https://i.e/a1.jpg', 'https://i.e/b1.jpg']);
    // The row without a picture has no box at all.
    expect(within(within(f1).getAllByTestId('my-day-row')[1]!).queryByTestId('my-day-thumb')).toBeNull();
  });

  it('a click on a known feed shows its last articles; a feed that cannot be read says why', async () => {
    mainReturns(stateWith([mod('briefing', 'briefing')]));
    const BBC = 'https://feeds.bbci.co.uk/news/rss.xml';
    const NPR = 'https://feeds.npr.org/1001/rss.xml';
    m.myDay!.feedPreview!.mockImplementation(async (url: string) => (url === BBC
      ? { success: true, data: { items: [{ id: '1', title: 'Storm closes the port', link: 'https://bbc.co.uk/1', summary: 'Ships wait offshore.' }], stored: false } }
      : { success: false, error: 'HTTP_404' }));
    render(<MyDayScreen onClose={() => {}} now={now} />);
    fireEvent.click(await screen.findByTestId('my-day-add-open'));
    fireEvent.click(screen.getByTestId('my-day-tile-feed'));
    const tile = (url: string) => screen.getAllByTestId('my-day-catalog-feed').find((b) => b.getAttribute('data-url') === url)!;
    fireEvent.click(tile(BBC));
    const rows = await screen.findAllByTestId('my-day-preview-row');
    expect(rows[0]!.textContent).toContain('Storm closes the port');
    expect(rows[0]!.textContent).toContain('Ships wait offshore.');
    expect(screen.getByTestId('my-day-catalog-preview').textContent).toContain('BBC News');
    fireEvent.click(tile(NPR));
    expect((await screen.findByTestId('my-day-preview-error')).textContent).toContain('HTTP_404');
    // Back to the first: answered from this session's memory, no second request.
    fireEvent.click(tile(BBC));
    await screen.findAllByTestId('my-day-preview-row');
    expect(m.myDay!.feedPreview!.mock.calls.filter((c) => c[0] === BBC)).toHaveLength(1);
  });
});
