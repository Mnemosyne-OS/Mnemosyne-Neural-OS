// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CreationStudio.test.tsx — the Création screen (doc 270 §5.3) on a live
 * snapshot: the plan, the code as it streams, the checks, the app framed, a
 * stop that names the job; a request it was opened with starts at once; a
 * build that ends green stays on its result and opens on the board on the
 * click, linked first; the app pane follows each section that passes live.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CreationRecord } from '../../../../shared/types/creation/creationEngine';
import type { LiveEvent, LiveSnapshot } from '../../../../shared/types/creation/creationLive';
import CreationStudio from './CreationStudio';
import { SAVED_KEY } from './memoryDeckDashboardModel';
import { PRO_MODE_KEY } from './creationBriefModel';

const launch = vi.hoisted(() => vi.fn());
vi.mock('../widgets/launchApp', () => ({ launchAppById: launch }));

type Fn = ReturnType<typeof vi.fn>;
const api = () => window.mnemo.creation as unknown as Record<string, Fn>;

function record(over: Partial<CreationRecord> = {}): CreationRecord {
  return {
    version: 1, slug: 'ma-liste', request: 'une liste de courses', createdAt: 0, updatedAt: 0,
    plan: { name: 'Ma liste', layout: 'page', summary: '', state: [], tables: [], sections: [
      { name: 'AddItem', label: 'Ajouter', role: 'ajoute', reads: [], writes: ['items'] },
      { name: 'ItemList', label: 'La liste', role: 'montre', reads: ['items'], writes: [] },
    ] } as unknown as CreationRecord['plan'],
    planAttempts: [], phases: [],
    sections: {
      AddItem: {
        name: 'AddItem', status: 'green', green: { jsx: '', css: '' }, history: [],
        attempts: [{ at: 0, role: 'section', model: 'q', route: 'local', ms: 51_000, costUsd: null, code: null, note: null, ok: true, reasons: [] }],
      },
      ItemList: { name: 'ItemList', status: 'todo', attempts: [], green: null, history: [] },
    } as unknown as CreationRecord['sections'],
    status: 'building', blocked: null, appDir: null, pageChecks: [], ...over,
  };
}

function running(): LiveSnapshot {
  return {
    seq: 20,
    job: { id: 'ma-liste', kind: 'build', request: 'une liste de courses', startedAt: Date.now() - 65_000, endedAt: null },
    step: { what: 'writing', since: Date.now(), call: 2 },
    calls: [
      { n: 1, role: 'section', section: 'AddItem', model: 'Qwen3.6-35B-A3B', attempt: 1, startedAt: 0, endedAt: 10, chars: 10, pieces: 4, error: null },
      { n: 2, role: 'section', section: 'ItemList', model: 'Qwen3.6-35B-A3B', attempt: 1, startedAt: 0, endedAt: null, chars: 10, pieces: 4, error: null },
    ],
    checks: [{ n: 1, section: 'AddItem', startedAt: 0, ms: 1_200, ok: true, reasons: [], page: 'checks/mx4yi6oj-001-AddItem.html' }],
    stream: { call: 2, text: '<think>une liste</think>```jsx\nfunction ItemList', dropped: 0 },
    received: { call: 2, system: 'Write the component ItemList. RULES.', prompt: 'THE PLAN AND THE REQUEST' },
    record: record(), log: [], preview: 2,
  };
}

let push: (e: LiveEvent) => void = () => {};

beforeEach(() => {
  // These tests start the engine at once, as the pro mode does; the brief chat has its own below (doc 283).
  window.localStorage.setItem(PRO_MODE_KEY, '1');
  // Each deck test starts from the dashboard's default, never the settings a previous test kept.
  window.localStorage.removeItem(SAVED_KEY);
  launch.mockReset();
  for (const fn of Object.values(api())) fn.mockReset();
  api().onEvent!.mockImplementation((cb: (e: LiveEvent) => void) => { push = cb; return () => {}; });
  api().advice!.mockResolvedValue({ success: true, data: { lines: [{ role: 'plan', id: 'q', label: 'Qwen3.6-35B-A3B', ready: true, why: '' }], missing: [] } });
  api().stop!.mockResolvedValue({ success: true, data: { stopped: true } });
  api().start!.mockResolvedValue({ success: true, data: { id: 'une-liste' } });
  api().list!.mockResolvedValue({ success: true, data: { creations: [], running: null } });
  api().memoryDeckVaults!.mockResolvedValue({ success: true, data: { vaults: [] } });
  (window.mnemo.metrics.get as unknown as Fn).mockResolvedValue?.({ cpuLoad: 64, memUsed: 70, memTotal: 32, memUsedBytes: 21 * 1024 ** 3, memFreeBytes: 0, tempCpu: null, cpuCores: [10, 90] });
});

describe('CreationStudio', () => {
  it('shows the plan, the code being written, the checks and the app, and stops the job by its id', async () => {
    api().live!.mockResolvedValue({ success: true, data: running() });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    expect((await screen.findAllByText('Ajouter')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('La liste').length).toBeGreaterThan(0);
    expect(document.querySelector('.cs-code')!.textContent).toContain('function ItemList');
    expect(document.querySelector('.cs-thought')!.textContent).toContain('une liste');
    expect(document.querySelector('iframe')!.getAttribute('src')).toBe('mnemo-creation://c-ma-liste/preview/index.html?v=2');
    // Model-written code: scripts and its own storage, nothing else (no top navigation, no popup, no form).
    expect(document.querySelector('iframe')!.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin');
    expect(document.querySelector('.cs-sec.is-writing')).toBeTruthy();
    // AddItem's green try, named by the machine's label for its model once the models are read.
    await waitFor(() => expect(document.querySelector('.cs-sec[data-section="AddItem"] .cs-att.is-ok')!.textContent).toContain('Qwen3.6-35B-A3B'));
    fireEvent.click(document.querySelector('.cs-btn.is-danger')!);
    await waitFor(() => expect(api().stop).toHaveBeenCalledWith({ id: 'ma-liste' }));
  });

  it('follows the stream as it comes, and asks the snapshot again after a missed event', async () => {
    api().live!.mockResolvedValue({ success: true, data: running() });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    await screen.findAllByText('Ajouter');
    act(() => { push({ seq: 21, id: 'ma-liste', type: 'stream', call: 2, text: '({ state }) {', pieces: 3 }); });
    expect(document.querySelector('.cs-code')!.textContent).toContain('function ItemList({ state }) {');
    expect(api().live).toHaveBeenCalledTimes(1);
    act(() => { push({ seq: 30, id: 'ma-liste', type: 'log', line: 'far ahead' }); });
    await waitFor(() => expect(api().live).toHaveBeenCalledTimes(2));
  });

  it('follows each section that passes live into the app pane, until the person picks a page of their own', async () => {
    api().live!.mockResolvedValue({ success: true, data: running() });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    await screen.findAllByText('Ajouter');
    // AddItem passed before the screen opened: the app shows first.
    expect(document.querySelector('.cs-preview iframe')!.getAttribute('src')).toBe('mnemo-creation://c-ma-liste/preview/index.html?v=2');
    const page = 'checks/mx4yi6ok-002-ItemList.html';
    act(() => { push({ seq: 21, id: 'ma-liste', type: 'check', check: { n: 2, section: 'ItemList', startedAt: 0, ms: 900, ok: true, reasons: [], page } }); });
    await waitFor(() => expect(document.querySelector('.cs-preview iframe')!.getAttribute('src')).toBe(`mnemo-creation://kmx4yi6ok002-ma-liste/${page}`));
    // The person goes back to the app: a later pass no longer moves the pane.
    fireEvent.click(screen.getByRole('button', { name: 'Back to the app' }));
    act(() => { push({ seq: 22, id: 'ma-liste', type: 'check', check: { n: 3, section: 'AddItem', startedAt: 0, ms: 900, ok: true, reasons: [], page: 'checks/mx4yi6ol-003-AddItem.html' } }); });
    await new Promise((r) => setTimeout(r, 30));
    expect(document.querySelectorAll('.cs-preview iframe')).toHaveLength(1);
  });

  it('frames the page a section was checked on, on a host of its own, and goes back to the app (doc 270 §14.8)', async () => {
    api().live!.mockResolvedValue({ success: true, data: running() });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    await screen.findAllByText('Ajouter');
    // ItemList has no checked page yet: only AddItem offers its own.
    expect(document.querySelectorAll('.cs-page-btn')).toHaveLength(1);
    const app = document.querySelector('.cs-preview iframe')!;
    fireEvent.click(document.querySelector('.cs-sec[data-section="AddItem"] .cs-page-btn')!);
    expect(document.querySelector('.cs-preview iframe')!.getAttribute('src')).toBe('mnemo-creation://kmx4yi6oj001-ma-liste/checks/mx4yi6oj-001-AddItem.html');
    expect(document.querySelector('.cs-preview .cs-panel-head')!.textContent).toContain('Checked page · Ajouter');
    // A section's page sits above the app, which stays loaded below it (doc 270 §14.14).
    const frames = [...document.querySelectorAll<HTMLIFrameElement>('.cs-preview iframe')];
    expect(frames.map((f) => f.getAttribute('src'))).toEqual([
      'mnemo-creation://kmx4yi6oj001-ma-liste/checks/mx4yi6oj-001-AddItem.html', 'mnemo-creation://c-ma-liste/preview/index.html?v=2',
    ]);
    expect(frames[1]).toBe(app);
    // The page is framed at the height it tells; a smaller one later, or another frame's word, changes nothing.
    const tell = (source: Window | null, height: number) => act(() => {
      window.dispatchEvent(new MessageEvent('message', { data: { type: 'MNEMO_PAGE_HEIGHT', height }, source }));
    });
    tell(frames[0]!.contentWindow, 180);
    expect(frames[0]!.style.height).toBe('180px');
    tell(frames[0]!.contentWindow, 90);
    tell(frames[1]!.contentWindow, 400);
    expect(frames[0]!.style.height).toBe('180px');
    fireEvent.click(screen.getByRole('button', { name: 'Back to the app' }));
    expect(document.querySelectorAll('.cs-preview iframe')).toHaveLength(1);
    expect(document.querySelector('.cs-preview iframe')!.getAttribute('src')).toBe('mnemo-creation://c-ma-liste/preview/index.html?v=2');
  });

  it('sends the app\'s theme to the app as the board does, on load and at each change, and none to a checked page (doc 270 §14.10)', async () => {
    api().live!.mockResolvedValue({ success: true, data: running() });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    await screen.findAllByText('Ajouter');
    const frame = document.querySelector<HTMLIFrameElement>('.cs-preview iframe')!;
    const sent = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {});
    fireEvent.load(frame);
    await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
    expect(sent.mock.calls[0]![0]).toMatchObject({ type: 'MNEMO_CONFIG_UPDATE', theme: 'dark', lang: expect.any(String), tokens: expect.any(Object) });
    expect(sent.mock.calls[0]![1]).toBe('mnemo-creation://c-ma-liste');
    // At each change: the observer PluginWidget keeps (cartridgeSdkDrift pins it there). The test
    // setup's MutationObserver never calls back, so its contract is read in the source, as the drift test does.
    const source = readFileSync(join(__dirname, 'CreationStudio.tsx'), 'utf8');
    expect(source).toMatch(/new MutationObserver\(send\);\s*observer\.observe\(document\.documentElement, \{ attributes: true, attributeFilter: \['data-theme', 'style'\] \}\)/);
    expect(source).toContain('tokens: collectDesignTokens()');
    expect(source).toContain('theme: paintedThemeBase()');
    // A checked page stays as the check saw it.
    fireEvent.click(document.querySelector('.cs-sec[data-section="AddItem"] .cs-page-btn')!);
    const checked = document.querySelector<HTMLIFrameElement>('.cs-preview iframe')!;
    const toChecked = vi.spyOn(checked.contentWindow!, 'postMessage').mockImplementation(() => {});
    fireEvent.load(checked);
    await new Promise((r) => setTimeout(r, 30));
    expect(toChecked).not.toHaveBeenCalled();
  });

  it('makes the deck of the memory from the ticked vaults only; nothing starts ticked; a protected vault is never tickable (doc 280 §17.11)', async () => {
    api().live!.mockResolvedValue({ success: true, data: { ...running(), job: null, step: { what: 'idle', since: 0 }, record: null } });
    api().memoryDeckVaults!.mockResolvedValue({ success: true, data: { vaults: [
      { id: 'NOTES', name: 'Notes', leftOut: null, kind: 'notes', hasImages: false },
      { id: 'CODE', name: 'Code', leftOut: null, kind: 'code', hasImages: false },
      { id: 'JOURNAL', name: 'Journal', leftOut: 'protected', kind: 'notes', hasImages: false },
    ] } });
    api().memoryDeck!.mockResolvedValue({ success: true, data: { id: 'ma-memoire', empty: false, leftOut: { protected: 1 } } });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    // Folded to its one button until clicked: no vault is read before.
    const unfold = await screen.findByRole('button', { name: 'My memory as slides' });
    expect(unfold.getAttribute('aria-expanded')).toBe('false');
    expect(api().memoryDeckVaults).not.toHaveBeenCalled();
    fireEvent.click(unfold);
    const code = await screen.findByRole('button', { name: 'Code' });
    expect(code.getAttribute('aria-pressed')).toBe('false');
    const make = screen.getByRole('button', { name: 'Make the slides' }) as HTMLButtonElement;
    expect(make.disabled).toBe(true);
    // The vault that stays out is in the folded line only, with its reason, and never a button.
    expect(screen.queryByText('Journal')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Unavailable vaults: 1' }));
    expect(screen.getByText('Journal').textContent).toBe('Journalprotected');
    expect(screen.queryByRole('button', { name: /Journal/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Notes' }));
    expect(make.disabled).toBe(false);
    fireEvent.click(make);
    await waitFor(() => expect(api().memoryDeck).toHaveBeenCalled());
    // Passages are on unless the person turns them off.
    expect(api().memoryDeck!.mock.calls[0]![0]).toMatchObject({ period: 'last12', vaults: ['NOTES'], passages: true });
    expect(await screen.findByText('Protected vaults left out: 1')).toBeTruthy();
  });

  it('files the deck\'s vaults by kind: All / None, only this one, a group folds and toggles, the search hides and never unticks, pictures are marked', async () => {
    api().live!.mockResolvedValue({ success: true, data: { ...running(), job: null, step: { what: 'idle', since: 0 }, record: null } });
    api().memoryDeckVaults!.mockResolvedValue({ success: true, data: { vaults: [
      { id: 'FLEURS', name: 'Fleurs', leftOut: null, kind: 'images', hasImages: true },
      { id: 'GIT', name: 'Git', leftOut: null, kind: 'code', hasImages: false },
      { id: 'CODE', name: 'Code', leftOut: null, kind: 'code', hasImages: false },
      { id: 'PSY', name: 'Psy', leftOut: null, kind: 'notes', hasImages: true },
    ] } });
    api().memoryDeck!.mockResolvedValue({ success: true, data: { id: 'ma-memoire', empty: false, leftOut: {} } });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'My memory as slides' }));
    await screen.findByRole('button', { name: 'Fleurs' });
    // Groups in their fixed order, pictures first; no line for unavailable vaults when there is none.
    expect([...document.querySelectorAll('.cs-group')].map((g) => g.getAttribute('data-kind'))).toEqual(['images', 'notes', 'code']);
    expect(screen.queryByRole('button', { name: /Unavailable/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Fleurs' }).querySelector('.cs-vault-img')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Psy' }).querySelector('.cs-vault-img')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Git' }).querySelector('.cs-vault-img')).toBeNull();
    expect(screen.getByText('Chosen vaults: 0')).toBeTruthy();

    // All, then a group's toggle unticks what it shows; folding hides its vaults, they stay unticked.
    fireEvent.click(screen.getByRole('button', { name: 'Choose every vault shown' }));
    expect(screen.getByText('Chosen vaults: 4')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Choose no vault of Code and git history' }));
    expect(screen.getByText('Chosen vaults: 2')).toBeTruthy();
    const head = screen.getByRole('button', { name: /^Code and git history/ });
    fireEvent.click(head);
    expect(head.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('button', { name: 'Git' })).toBeNull();

    // The search hides: a hidden vault keeps its tick and counts; a search opens folded groups.
    const search = screen.getByRole('searchbox', { name: 'Search a vault' });
    fireEvent.change(search, { target: { value: 'GI' } });
    expect(screen.queryByRole('button', { name: 'Fleurs' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Git' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByText('Chosen vaults: 2')).toBeTruthy();
    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(screen.getByText('No vault by that name')).toBeTruthy();
    fireEvent.change(search, { target: { value: '' } });

    // None unticks everything shown.
    fireEvent.click(screen.getByRole('button', { name: 'Choose no vault shown' }));
    expect(screen.getByText('Chosen vaults: 0')).toBeTruthy();
    // Only this one: its button, or Alt+click on the vault, unticks every other vault in one gesture.
    fireEvent.click(screen.getByRole('button', { name: 'Only Psy' }));
    expect(screen.getByText('Chosen vaults: 1')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Psy' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Fleurs' }), { altKey: true });
    expect(screen.getByText('Chosen vaults: 1')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Psy' }).getAttribute('aria-pressed')).toBe('false');

    // The dashboard's level « Numbers »: the deck asks for counts and topics only, and says so in its settings.
    const passages = screen.getByRole('button', { name: 'Passages' });
    expect(passages.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Numbers' }));
    expect(passages.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(screen.getByRole('button', { name: 'Make the slides' }));
    await waitFor(() => expect(api().memoryDeck).toHaveBeenCalled());
    expect(api().memoryDeck!.mock.calls[0]![0]).toMatchObject({ vaults: ['FLEURS'], passages: false, settings: { level: 'counts' } });
  });

  it('lists the creations on disk when no job is shown: one is resumed, a finished one opens on the board (doc 270 §14.11)', async () => {
    api().live!.mockResolvedValue({ success: true, data: { ...running(), job: null, step: { what: 'idle', since: 0 }, record: null } });
    api().list!.mockResolvedValue({ success: true, data: { running: null, creations: [
      { slug: 'cree-un-minuteur', name: "Cuisin'Timer", status: 'stopped', updatedAt: Date.now(), appDir: null },
      { slug: 'ma-liste', name: 'Ma liste', status: 'done', updatedAt: Date.now() - 86_400_000, appDir: '/creations/ma-liste/app' },
    ] } });
    api().build!.mockResolvedValue({ success: true, data: { id: 'cree-un-minuteur' } });
    launch.mockResolvedValueOnce({ success: false, error: 'NOT_INSTALLED' }).mockResolvedValueOnce({ success: true });
    (window.mnemo.plugins.linkDev as unknown as Fn).mockResolvedValue({ success: true, id: '@mnemosyne-creations/ma-liste' });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    await screen.findByText("Cuisin'Timer");
    const timer = document.querySelector('.cs-past-row[data-creation="cree-un-minuteur"]')!;
    expect(timer.querySelector('.cs-sec-chip')!.textContent).toBe('stopped');
    fireEvent.click(within(timer as HTMLElement).getByRole('button', { name: 'Resume' }));
    await waitFor(() => expect(api().build).toHaveBeenCalledWith({ id: 'cree-un-minuteur' }));
    const list = document.querySelector('.cs-past-row[data-creation="ma-liste"]')!;
    expect(list.querySelector('.cs-sec-chip')!.textContent).toBe('ready');
    fireEvent.click(within(list as HTMLElement).getByRole('button', { name: 'Open on the board' }));
    await waitFor(() => expect(window.mnemo.plugins.linkDev).toHaveBeenCalledWith('/creations/ma-liste/app'));
    await waitFor(() => expect(launch).toHaveBeenLastCalledWith('@mnemosyne-creations/ma-liste'));
  });

  it('every action of the list is an icon with its words; pin shows pinned, and a pinned app already installed goes in the dock', async () => {
    api().live!.mockResolvedValue({ success: true, data: { ...running(), job: null, step: { what: 'idle', since: 0 }, record: null } });
    const listed = (pinned: boolean) => ({ success: true, data: { running: null, creations: [
      { slug: 'ma-liste', name: 'Ma liste', status: 'done', updatedAt: 0, appDir: '/creations/ma-liste/app', pinned },
    ] } });
    api().list!.mockResolvedValue(listed(false));
    api().pin!.mockResolvedValue({ success: true, data: { pinned: true } });
    (window.mnemo.plugins.getInstalled as unknown as Fn).mockResolvedValue({ success: true, plugins: [{ id: '@mnemosyne-creations/ma-liste', name: 'Ma liste' }] });
    window.localStorage.removeItem('mnemo:dock-config');
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    await screen.findByText('Ma liste');
    const row = document.querySelector('.cs-past-row[data-creation="ma-liste"]') as HTMLElement;
    for (const b of within(row).getAllByRole('button')) {
      expect(b.textContent).toBe('');
      expect(b.getAttribute('aria-label')).toBe(b.getAttribute('title'));
    }
    api().list!.mockResolvedValue(listed(true));
    fireEvent.click(within(row).getByRole('button', { name: 'Pin to the top' }));
    await waitFor(() => expect(api().pin).toHaveBeenCalledWith({ id: 'ma-liste', pinned: true }));
    const unpin = await screen.findByRole('button', { name: 'Unpin' });
    expect(unpin.getAttribute('aria-pressed')).toBe('true');
    const dock = JSON.parse(window.localStorage.getItem('mnemo:dock-config') ?? '{"entries":[]}') as { entries: { kind: string; item?: { id: string } }[] };
    expect(dock.entries.some((e) => e.item?.id === 'plugin-@mnemosyne-creations/ma-liste')).toBe(true);
  });

  it('deletes a creation only after a yes that names it and says it cannot be undone; refused while it is being made', async () => {
    api().live!.mockResolvedValue({ success: true, data: { ...running(), job: null, step: { what: 'idle', since: 0 }, record: null } });
    api().list!.mockResolvedValue({ success: true, data: { running: null, creations: [
      { slug: 'ma-liste', name: 'Ma liste', status: 'done', updatedAt: 0, appDir: '/creations/ma-liste/app', pinned: false },
    ] } });
    api().remove!.mockResolvedValueOnce({ success: false, error: 'CREATION_BUSY:ma-liste' }).mockResolvedValueOnce({ success: true, data: { removed: true } });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    await screen.findByText('Ma liste');
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const ask = screen.getByRole('alertdialog');
    expect(ask.textContent).toContain('Delete “Ma liste” for good? This cannot be undone.');
    fireEvent.click(within(ask).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(api().remove).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete for good' }));
    expect((await screen.findByRole('alert')).textContent).toBe('“Ma liste” is being made: stop it first.');

    api().list!.mockResolvedValue({ success: true, data: { running: null, creations: [] } });
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete for good' }));
    await waitFor(() => expect(api().remove).toHaveBeenLastCalledWith({ id: 'ma-liste' }));
    await waitFor(() => expect(screen.queryByText('Ma liste')).toBeNull());
  });

  it('says when the creations cannot be read, and shows no list while a job is on screen', async () => {
    api().live!.mockResolvedValue({ success: true, data: { ...running(), job: null, step: { what: 'idle', since: 0 }, record: null } });
    api().list!.mockResolvedValue({ success: false, error: 'BOOM' });
    const view = render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    expect((await screen.findByRole('alert')).textContent).toBe('Creations unreadable: BOOM');
    view.unmount();
    api().live!.mockResolvedValue({ success: true, data: running() });
    api().list!.mockResolvedValue({ success: true, data: { running: null, creations: [
      { slug: 'x', name: 'Autre', status: 'stopped', updatedAt: 0, appDir: null },
    ] } });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    await screen.findAllByText('Ajouter');
    expect(document.querySelector('.cs-past')).toBeNull();
  });

  it('shows the whole thought in the shape local models reason in, drawn and nothing lost, then the whole answer (doc 270 §14.12, §14.13)', async () => {
    // The shape Qwen thinks in: numbered steps apart, nested bullets, bold labels, code in the prose.
    const thought = [
      'FIRST LINE: here is a thinking process.', '',
      '1.  **Analyze the request:**',
      '    *   **Role:** write ItemList',
      '    *   **Total:** `price * qty * 2`, and a template ${a}${b} or price * qty * 2', '',
      `2.  **Plan the component:** ${'keep it small, '.repeat(60)}`,
      '    *   one list', '',
      '## Last check', 'LAST LINE, still being written',
    ].join('\n');
    const live = running();
    live.stream = { call: 2, text: `<think>${thought}</think>\`\`\`jsx\nfunction ItemList`, dropped: 0 };
    api().live!.mockResolvedValue({ success: true, data: live });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    await screen.findAllByText('Ajouter');
    const box = document.querySelector('.cs-thought')!;
    const shown = box.textContent!;
    expect(thought.length).toBeGreaterThan(900);
    expect(shown).toContain('FIRST LINE: here is a thinking process.');
    expect(shown).toContain('LAST LINE, still being written');
    // The numbers as the model typed them, its nested bullets, its bold labels, its heading.
    expect([...box.querySelectorAll('.cs-tl-marker')].map((m) => m.textContent)).toEqual(['1.', '•', '•', '2.', '•']);
    expect([...box.querySelectorAll('strong')].map((s) => s.textContent)).toEqual(['Analyze the request:', 'Role:', 'Total:', 'Plan the component:']);
    expect(box.querySelector('.cs-tl.is-head')!.textContent).toBe('Last check');
    // A star that multiplies, a dollar that opens a template: kept as typed.
    expect(box.querySelector('code')!.textContent).toBe('price * qty * 2');
    expect(shown).toContain('a template ${a}${b} or price * qty * 2');
    expect(shown).not.toContain('**');
    // The answer follows the thought in the same scroll.
    const pane = document.querySelector('.cs-code')!;
    expect(pane.contains(box)).toBe(true);
    expect(pane.querySelector('.cs-answer')!.textContent).toContain('function ItemList');
  });

  it('shows the plan\'s variables, those the section reads standing out, and its code in the theme\'s colours (doc 270 §14.13)', async () => {
    const live = running();
    live.record = record({
      plan: {
        ...record().plan,
        tables: [{ name: 'shops', description: '', columns: [{ name: 'label', type: 'text' }], rows: [['a'], ['b']] }],
        state: [
          { name: 'items', type: 'list', fields: [{ name: 'label', type: 'text' }, { name: 'qty', type: 'number' }], initial: '[]', persist: true, description: '' },
          { name: 'filter', type: 'text', fields: [], initial: '""', persist: false, description: '' },
        ],
      } as unknown as CreationRecord['plan'],
    });
    api().live!.mockResolvedValue({ success: true, data: live });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    await screen.findAllByText('Ajouter');
    expect([...document.querySelectorAll('.cs-var')].map((v) => v.getAttribute('data-var'))).toEqual(['shops', 'items', 'filter']);
    // ItemList, being written, reads items: it stands out, the others step back.
    expect(document.querySelector('.cs-vars')!.classList.contains('is-focused')).toBe(true);
    const items = document.querySelector('.cs-var[data-var="items"]')!;
    expect(items.classList.contains('is-read')).toBe(true);
    expect(items.querySelector('.cs-var-badge')!.textContent).toBe('reads');
    expect(items.querySelector('.cs-var-type')!.textContent).toBe('list');
    expect(items.querySelector('.cs-var-fields')!.textContent).toBe('{label, qty}');
    expect(items.querySelector('[aria-label="kept across reloads"]')).toBeTruthy();
    expect(document.querySelector('.cs-var[data-var="filter"]')!.className).toBe('cs-var');
    expect(document.querySelector('.cs-var[data-var="shops"]')!.textContent).toContain('2 rows');
    // The code, coloured as it streams: its language named, the keyword apart, the component's name once it is called.
    expect(document.querySelector('.cs-codeblock .cs-lang')!.textContent).toBe('jsx');
    expect(document.querySelector('.cs-codeblock .cs-tok-kw')!.textContent).toBe('function');
    act(() => { push({ seq: 21, id: 'ma-liste', type: 'stream', call: 2, text: '({ state }) {\n  return <ul className="x" />;', pieces: 3 }); });
    expect(document.querySelector('.cs-codeblock .cs-tok-fn')!.textContent).toBe('ItemList');
    expect([...document.querySelectorAll('.cs-codeblock .cs-tok-tag')].map((e) => e.textContent)).toEqual(['<ul', '/>']);
    expect(document.querySelector('.cs-codeblock .cs-tok-str')!.textContent).toBe('"x"');
  });

  it('says what the step usually takes, from the same calls already done (doc 270 §14.13)', async () => {
    const live = running();
    live.calls = [{ ...live.calls[0]!, startedAt: 0, endedAt: 90_000 }, { ...live.calls[1]!, startedAt: Date.now() }];
    // AddItem's try was written in this job: counted once, through its call.
    (live.record!.sections.AddItem!.attempts[0] as unknown as { at: number }).at = live.job!.startedAt + 1;
    api().live!.mockResolvedValue({ success: true, data: live });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    await screen.findAllByText('Ajouter');
    const est = document.querySelector('.cs-step-est')!;
    expect(est.textContent).toBe('expected ≈ 1:30');
    expect(est.getAttribute('title')).toBe('Median of the 1 before');
    expect(est.classList.contains('is-over')).toBe(false);
  });

  it('turns a full memory and a full video memory to the theme\'s danger colour, with the total from the same bytes', async () => {
    (window.mnemo.metrics.get as unknown as Fn).mockResolvedValue({
      cpuLoad: 100, memUsed: 98, memTotal: 31, memUsedBytes: 31.2 * 1024 ** 3, memFreeBytes: 0.6 * 1024 ** 3, tempCpu: null, cpuCores: [100, 100],
      gpuInfo: { controllers: [{ model: 'RTX', utilizationGpu: 40, vramTotal: 8192, vramUsed: 7_900 }] },
    });
    api().live!.mockResolvedValue({ success: true, data: running() });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    await screen.findAllByText('Ajouter');
    await waitFor(() => expect(document.querySelectorAll('.cs-gauge')).toHaveLength(4));
    const [cpu, ram, gpu, vram] = [...document.querySelectorAll('.cs-gauge')];
    expect(ram!.classList.contains('is-bad')).toBe(true);
    expect(ram!.textContent).toContain('31.2 / 31.8 GB');
    expect(vram!.classList.contains('is-bad')).toBe(true);
    expect(vram!.textContent).toContain('Video memory');
    // A processor or a card that works hard is not an alarm.
    expect(cpu!.classList.contains('is-ok')).toBe(true);
    expect(gpu!.classList.contains('is-ok')).toBe(true);
    expect(gpu!.textContent).toContain('40 %');
  });

  it('shows what the model was told, then its answer again', async () => {
    api().live!.mockResolvedValue({ success: true, data: running() });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    await screen.findAllByText('Ajouter');
    fireEvent.click(screen.getByRole('button', { name: /^Told · / }));
    const told = document.querySelector('.cs-code.is-told')!.textContent!;
    expect(told).toContain('Write the component ItemList. RULES.');
    expect(told).toContain('THE PLAN AND THE REQUEST');
    expect(document.querySelector('.cs-thought')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Answer' }));
    expect(document.querySelector('.cs-code')!.textContent).toContain('function ItemList');
  });

  it('says how far the first download of the engine is, then the model by its name (doc 270 §14.7)', async () => {
    const loading = { what: 'loading' as const, since: Date.now(), model: 'Qwen3.6-35B-A3B' };
    api().live!.mockResolvedValue({ success: true, data: { ...running(), step: { ...loading, install: 40 } } });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    const text = () => document.querySelector('.cs-step-text')?.textContent;
    await waitFor(() => expect(text()).toMatch(/^Downloading the llama\.cpp engine · 40\s%$/));
    act(() => { push({ seq: 21, id: 'ma-liste', type: 'step', step: loading }); });
    await waitFor(() => expect(text()).toBe('Qwen3.6-35B-A3B is getting ready'));
  });

  it('reads the live state and starts its request under StrictMode too (the dev app mounts twice)', async () => {
    api().live!.mockResolvedValue({ success: true, data: { ...running(), job: null, step: { what: 'idle', since: 0 }, record: null } });
    render(<StrictMode><CreationStudio initialRequest="une liste de courses" onClose={() => {}} /></StrictMode>);
    await waitFor(() => expect(api().start).toHaveBeenCalledWith({ request: 'une liste de courses' }));
    expect(screen.queryByText('Reading where the creation stands…')).toBeNull();
  });

  it('starts nothing when opened with a request while a creation runs, and says one runs', async () => {
    api().live!.mockResolvedValue({ success: true, data: running() });
    render(<CreationStudio initialRequest="un minuteur" onClose={() => {}} />);
    await screen.findAllByText('Ajouter');
    expect(api().start).not.toHaveBeenCalled();
  });

  it('starts the request it was opened with, at once, when nothing runs', async () => {
    api().live!.mockResolvedValue({ success: true, data: { ...running(), job: null, step: { what: 'idle', since: 0 }, record: null } });
    render(<CreationStudio initialRequest="une liste de courses" onClose={() => {}} />);
    await waitFor(() => expect(api().start).toHaveBeenCalledWith({ request: 'une liste de courses' }));
  });

  it('sends the roles ticked for the cloud, and the model typed, says it is paid, and keeps the choice', async () => {
    window.localStorage.removeItem('mnemo.creation.cloudPick');
    api().advice!.mockResolvedValue({ success: true, data: { lines: [{ role: 'plan', id: 'q', label: 'Qwen3.6-35B-A3B', ready: true, why: '' }], missing: [], cloudProvider: 'openrouter' } });
    api().live!.mockResolvedValue({ success: true, data: { ...running(), job: null, step: { what: 'idle', since: 0 }, record: null } });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    const plan = await screen.findByRole('button', { name: 'plan' });
    await waitFor(() => expect((plan as HTMLButtonElement).disabled).toBe(false));
    expect(screen.queryByText('Paid · openrouter')).toBeNull();
    fireEvent.click(plan);
    fireEvent.click(screen.getByRole('button', { name: 'sections' }));
    expect(screen.getByText('Paid · openrouter')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Cloud model'), { target: { value: 'amazon/ergo-1.0' } });
    fireEvent.change(screen.getByLabelText('Describe the app to create'), { target: { value: 'a list' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(api().start).toHaveBeenCalledWith({ request: 'a list', cloud: { roles: ['plan', 'section'], model: 'amazon/ergo-1.0' } }));
    expect(JSON.parse(window.localStorage.getItem('mnemo.creation.cloudPick')!)).toEqual({ roles: ['plan', 'section'], model: 'amazon/ergo-1.0', provider: 'openrouter' });
    window.localStorage.removeItem('mnemo.creation.cloudPick');
  });

  it('a phase keeps its models, unless « Change models » is on: then the cloud choice goes with it (null = all local)', async () => {
    window.localStorage.removeItem('mnemo.creation.cloudPick');
    api().advice!.mockResolvedValue({ success: true, data: { lines: [{ role: 'plan', id: 'q', label: 'Qwen3.6-35B-A3B', ready: true, why: '' }], missing: [], cloudProvider: 'openrouter' } });
    api().live!.mockResolvedValue({ success: true, data: { ...running(), job: null, step: { what: 'idle', since: 0 }, record: null } });
    api().list!.mockResolvedValue({ success: true, data: { running: null, creations: [
      { slug: 'une-horloge', name: 'Horloges', status: 'done', updatedAt: Date.now(), appDir: '/creations/une-horloge/app' },
    ] } });
    api().change!.mockResolvedValue({ success: false, error: 'BOOM' });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    await screen.findByText('Horloges');
    fireEvent.click(document.querySelector('.cs-past-row[data-creation="une-horloge"] .cs-evolve')!);
    const prompt = await screen.findByLabelText('What should change in this app');
    expect(screen.queryByRole('button', { name: 'plan' })).toBeNull();
    fireEvent.change(prompt, { target: { value: 'add Tokyo' } });
    fireEvent.click(document.querySelector('.cs-composer .cs-btn.is-primary')!);
    await waitFor(() => expect(api().change).toHaveBeenLastCalledWith({ id: 'une-horloge', sentence: 'add Tokyo' }));
    // On: the choice shows; nothing ticked sends null (all local), a ticked role sends the cloud.
    fireEvent.click(screen.getByRole('button', { name: 'Change models' }));
    const plan = await screen.findByRole('button', { name: 'plan' });
    await waitFor(() => expect((plan as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(document.querySelector('.cs-composer .cs-btn.is-primary')!);
    await waitFor(() => expect(api().change).toHaveBeenLastCalledWith({ id: 'une-horloge', sentence: 'add Tokyo', models: null }));
    fireEvent.click(plan);
    fireEvent.click(document.querySelector('.cs-composer .cs-btn.is-primary')!);
    await waitFor(() => expect(api().change).toHaveBeenLastCalledWith({ id: 'une-horloge', sentence: 'add Tokyo', models: { roles: ['plan'] } }));
    window.localStorage.removeItem('mnemo.creation.cloudPick');
  });

  it('neither shows nor sends a model kept from another provider, and offers no model on Mnemosyne Cloud', async () => {
    window.localStorage.setItem('mnemo.creation.cloudPick', JSON.stringify({ roles: ['plan', 'section', 'escalate'], model: 'amazon/ergo-1.0', provider: 'openrouter' }));
    api().advice!.mockResolvedValue({ success: true, data: { lines: [{ role: 'plan', id: 'q', label: 'Qwen3.6-35B-A3B', ready: true, why: '' }], missing: [], cloudProvider: 'mnemo' } });
    api().live!.mockResolvedValue({ success: true, data: { ...running(), job: null, step: { what: 'idle', since: 0 }, record: null } });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    await screen.findByText('Paid · mnemo');
    expect(screen.queryByLabelText('Cloud model')).toBeNull();
    expect(screen.queryByText(/amazon\/ergo/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Describe the app to create'), { target: { value: 'a list' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(api().start).toHaveBeenCalledWith({ request: 'a list', cloud: { roles: ['plan', 'section', 'escalate'] } }));
    window.localStorage.removeItem('mnemo.creation.cloudPick');
  });

  it('says a model list that could not be read, by its code, and nothing for a provider that lists none', async () => {
    window.localStorage.setItem('mnemo.creation.cloudPick', JSON.stringify({ roles: ['plan'], model: '' }));
    const list = window.mnemo.model.listCloudModels as unknown as Fn;
    list.mockResolvedValue({ success: false, error: 'Request failed: 503', code: 'HTTP' });
    api().advice!.mockResolvedValue({ success: true, data: { lines: [], missing: [], cloudProvider: 'openrouter' } });
    api().live!.mockResolvedValue({ success: true, data: { ...running(), job: null, step: { what: 'idle', since: 0 }, record: null } });
    const { unmount } = render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    expect((await screen.findByText('Models not listed: HTTP')).getAttribute('role')).toBe('status');
    unmount();
    list.mockResolvedValue({ success: false, error: 'MiniMax publishes no models endpoint', code: 'UNSUPPORTED' });
    api().advice!.mockResolvedValue({ success: true, data: { lines: [], missing: [], cloudProvider: 'minimax' } });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    await screen.findByText('Paid · minimax');
    await waitFor(() => expect(list).toHaveBeenCalledWith('minimax'));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/Models not listed/)).toBeNull();
    expect(screen.getByLabelText('Cloud model')).toBeTruthy();
    list.mockResolvedValue({ success: true, models: [], cached: false });
    window.localStorage.removeItem('mnemo.creation.cloudPick');
  });

  it('lists text models with their price, stars one on top, and picks one on a click', async () => {
    window.localStorage.setItem('mnemo.creation.cloudPick', JSON.stringify({ roles: ['plan'], model: '', provider: 'openrouter' }));
    window.localStorage.removeItem('mnemo.creation.cloudFavorites');
    const list = window.mnemo.model.listCloudModels as unknown as Fn;
    list.mockResolvedValue({ success: true, cached: false, models: [
      { id: 'a/coder', priceInPerM: 3, priceOutPerM: 15, contextTokens: 200000, textOut: true },
      { id: 'b/painter', priceInPerM: 1, priceOutPerM: 1, textOut: false },
      { id: 'z/free', priceInPerM: 0, priceOutPerM: 0, textOut: true },
    ] });
    api().advice!.mockResolvedValue({ success: true, data: { lines: [], missing: [], cloudProvider: 'openrouter' } });
    api().live!.mockResolvedValue({ success: true, data: { ...running(), job: null, step: { what: 'idle', since: 0 }, record: null } });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    await screen.findByText('Paid · openrouter');
    await waitFor(() => expect(list).toHaveBeenCalledWith('openrouter'));
    fireEvent.focus(screen.getByLabelText('Cloud model'));
    const options = async () => (await screen.findAllByRole('option')).map((o) => o.querySelector('.cs-cloud-id')?.textContent);
    expect(await options()).toEqual(['a/coder', 'z/free']);
    expect(screen.getByText('3 / 15 $')).toBeTruthy();
    expect(screen.getByText('Free')).toBeTruthy();
    expect(screen.getByText('200k')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Star z/free' }));
    expect(await options()).toEqual(['z/free', 'a/coder']);
    expect(JSON.parse(window.localStorage.getItem('mnemo.creation.cloudFavorites')!)).toEqual({ openrouter: ['z/free'] });
    fireEvent.click(screen.getAllByRole('option')[1]!);
    expect((screen.getByLabelText('Cloud model') as HTMLInputElement).value).toBe('a/coder');
    expect(screen.queryByRole('listbox')).toBeNull();
    list.mockResolvedValue({ success: true, models: [], cached: false });
    window.localStorage.removeItem('mnemo.creation.cloudPick');
    window.localStorage.removeItem('mnemo.creation.cloudFavorites');
  });

  it('says both cloud refusals in the person\'s words', async () => {
    api().live!.mockResolvedValue({ success: true, data: { ...running(), job: null, step: { what: 'idle', since: 0 }, record: null } });
    api().start!.mockResolvedValue({ success: false, error: 'CREATION_NO_CLOUD' });
    const { unmount } = render(<CreationStudio initialRequest="une liste" onClose={() => {}} />);
    await waitFor(async () => expect((await screen.findByRole('alert')).textContent).toContain('No cloud model set: Settings › API'));
    unmount();
    api().start!.mockResolvedValue({ success: false, error: 'CREATION_CLOUD_PROVIDER_CHANGED:openrouter' });
    render(<CreationStudio initialRequest="une liste" onClose={() => {}} />);
    await waitFor(async () => expect((await screen.findByRole('alert')).textContent).toContain('This app was started on openrouter'));
  });

  it('says at the end what the cloud calls cost', async () => {
    const cloudTry = { at: 0, model: 'amazon/ergo-1.0', route: 'cloud', ms: 13_000, costUsd: 0.0123, ok: true, problems: [], notes: [], kind: 'plan' };
    const stopped = { ...running(), record: record({ planAttempts: [cloudTry] as unknown as CreationRecord['planAttempts'] }), calls: [], checks: [], stream: null, log: [], step: { what: 'finished', since: 5, outcome: { status: 'stopped', error: 'CREATION_STOPPED', refusal: null } } } as LiveSnapshot;
    stopped.job = { ...stopped.job!, endedAt: 9 };
    api().live!.mockResolvedValue({ success: true, data: stopped });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'See the last creation' }));
    expect(await screen.findByText('Cloud: $0.0123')).toBeTruthy();
  });

  it('says what a stopped plan cost, though no record keeps it', async () => {
    const stopped = { ...running(), record: null, calls: [], checks: [], stream: null, log: [], step: { what: 'finished', since: 5, outcome: { status: 'stopped', error: 'CREATION_STOPPED', refusal: null, spend: { usd: 0.02, calls: 2, unknown: 0 } } } } as unknown as LiveSnapshot;
    stopped.job = { ...stopped.job!, kind: 'plan', endedAt: 9 };
    api().live!.mockResolvedValue({ success: true, data: stopped });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'See the last creation' }));
    expect(await screen.findByText('Cloud: $0.02')).toBeTruthy();
  });

  it('says in words that a job reached its spend cap, with the cap', async () => {
    const failed = { ...running(), record: record({ status: 'failed', blocked: { section: null, reasons: ['CREATION_SPEND_CAP'] }, spendCapUsd: 2 }), calls: [], checks: [], stream: null, log: [], step: { what: 'finished', since: 5, outcome: { status: 'failed', error: null, refusal: null } } } as LiveSnapshot;
    failed.job = { ...failed.job!, endedAt: 9 };
    api().live!.mockResolvedValue({ success: true, data: failed });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'See the last creation' }));
    expect(await screen.findByText('Spend cap reached (2 $ per job): no more cloud calls')).toBeTruthy();
  });

  it('sends the cap of each job the person typed', async () => {
    window.localStorage.setItem('mnemo.creation.cloudPick', JSON.stringify({ roles: ['plan'], model: '' }));
    api().advice!.mockResolvedValue({ success: true, data: { lines: [], missing: [], cloudProvider: 'openrouter' } });
    api().live!.mockResolvedValue({ success: true, data: { ...running(), job: null, step: { what: 'idle', since: 0 }, record: null } });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    fireEvent.change(await screen.findByLabelText('Cap per job ($)'), { target: { value: '2.5' } });
    fireEvent.change(screen.getByLabelText('Describe the app to create'), { target: { value: 'a list' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(api().start).toHaveBeenCalledWith({ request: 'a list', cloud: { roles: ['plan'], capUsd: 2.5 } }));
    window.localStorage.removeItem('mnemo.creation.cloudPick');
  });

  it('says « paid » beside the Resume and the Change of a creation that bills, and nothing for a local one', async () => {
    api().live!.mockResolvedValue({ success: true, data: { ...running(), job: null, step: { what: 'idle', since: 0 }, record: null } });
    api().list!.mockResolvedValue({ success: true, data: { running: null, creations: [
      { slug: 'minuteur', name: 'Minuteur', status: 'stopped', updatedAt: Date.now(), appDir: null, cloud: 'openrouter' },
      { slug: 'horloge', name: 'Horloge', status: 'done', updatedAt: Date.now(), appDir: '/c/horloge/app', cloud: 'openrouter' },
      { slug: 'liste', name: 'Liste', status: 'stopped', updatedAt: Date.now(), appDir: null, cloud: null },
    ] } });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    await screen.findByText('Minuteur');
    const row = (slug: string) => document.querySelector(`.cs-past-row[data-creation="${slug}"]`)!;
    expect(row('minuteur').textContent).toContain('Paid · openrouter');
    expect(row('horloge').textContent).toContain('Paid · openrouter');
    expect(row('liste').textContent).not.toContain('Paid');
    // A phase of the cloud app says it too, and shows no models line of a new app.
    fireEvent.click(row('horloge').querySelector('.cs-evolve')!);
    await screen.findByLabelText('What should change in this app');
    expect(document.querySelector('.cs-composer')!.textContent).toContain('Paid · openrouter');
    expect(document.querySelector('.cs-composer .cs-models')).toBeNull();
  });

  it('shows a finished app enlarged, points it, and sends what to change about the part clicked as a phase, at once (doc 283 §12)', async () => {
    api().live!.mockResolvedValue({ success: true, data: { ...running(), job: null, step: { what: 'idle', since: 0 }, record: null } });
    api().list!.mockResolvedValue({ success: true, data: { running: null, creations: [
      { slug: 'horloge', name: 'Horloge', status: 'done', updatedAt: Date.now(), appDir: '/c/horloge/app', cloud: null },
    ] } });
    api().preview!.mockResolvedValue({ success: true, data: { slug: 'horloge' } });
    api().change!.mockResolvedValue({ success: true, data: { id: 'horloge' } });
    const onClose = vi.fn();
    render(<CreationStudio initialRequest={null} onClose={onClose} />);
    await screen.findByText('Horloge');
    fireEvent.click(document.querySelector('.cs-past-row[data-creation="horloge"] .cs-review-open')!);
    // The preview is written again first (an app finished before the « point » script has none).
    await waitFor(() => expect(api().preview).toHaveBeenCalledWith({ id: 'horloge' }));
    const view = await screen.findByTestId('creation-review');
    const frame = await waitFor(() => view.querySelector<HTMLIFrameElement>('iframe')!);
    expect(frame.getAttribute('src')).toMatch(/^mnemo-creation:\/\/c-horloge\/preview\/index\.html\?v=\d+$/);
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin');
    const sent = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {});
    fireEvent.load(frame);
    await waitFor(() => expect(sent).toHaveBeenCalledWith({ type: 'MNEMO_PICK', on: true }, 'mnemo-creation://c-horloge'));
    const point = within(view).getByRole('button', { name: 'Point' });
    expect(point.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(point);
    await waitFor(() => expect(sent).toHaveBeenLastCalledWith({ type: 'MNEMO_PICK', on: false }, 'mnemo-creation://c-horloge'));
    fireEvent.click(point);
    // A pick from another frame is not heard; this frame's is.
    const tell = (source: Window | null, data: unknown) => act(() => { window.dispatchEvent(new MessageEvent('message', { data, source })); });
    tell(window, { type: 'MNEMO_PICKED', section: 'Other', tag: 'p', text: '' });
    expect(view.querySelector('.cs-review-side')).toBeNull();
    tell(frame.contentWindow, { type: 'MNEMO_PICKED', section: 'Clock', tag: 'button', text: 'Démarrer' });
    expect(view.querySelector('.cs-review-side')!.textContent).toContain('Section Clock');
    fireEvent.change(within(view).getByLabelText('What to change here'), { target: { value: 'plus gros, rouge à la fin' } });
    fireEvent.click(within(view).getByRole('button', { name: 'Change' }));
    // No chat, no confirmation: the phase leaves with the section and the element named.
    await waitFor(() => expect(api().change).toHaveBeenCalledWith({ id: 'horloge', sentence: 'In the section Clock, the element button « Démarrer »: plus gros, rouge à la fin' }));
    expect(api().brief).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByTestId('creation-review')).toBeNull());
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes the enlarged view on Escape, and only the view; a refused phase is said inside it', async () => {
    api().live!.mockResolvedValue({ success: true, data: { ...running(), job: null, step: { what: 'idle', since: 0 }, record: null } });
    api().list!.mockResolvedValue({ success: true, data: { running: null, creations: [
      { slug: 'horloge', name: 'Horloge', status: 'done', updatedAt: Date.now(), appDir: '/c/horloge/app', cloud: null },
    ] } });
    api().preview!.mockResolvedValueOnce({ success: false, error: 'CREATION_UNKNOWN' }).mockResolvedValue({ success: true, data: { slug: 'horloge' } });
    api().change!.mockResolvedValue({ success: false, error: 'CREATION_BUSY:autre' });
    const onClose = vi.fn();
    render(<CreationStudio initialRequest={null} onClose={onClose} />);
    await screen.findByText('Horloge');
    const open = () => fireEvent.click(document.querySelector('.cs-past-row[data-creation="horloge"] .cs-review-open')!);
    open();
    expect((await screen.findByRole('alert')).textContent).toContain('CREATION_UNKNOWN');
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('creation-review')).toBeNull());
    expect(onClose).not.toHaveBeenCalled();
    open();
    const view = await screen.findByTestId('creation-review');
    const frame = await waitFor(() => view.querySelector<HTMLIFrameElement>('iframe')!);
    act(() => { window.dispatchEvent(new MessageEvent('message', { data: { type: 'MNEMO_PICKED', section: 'Clock', tag: 'div', text: '' }, source: frame.contentWindow })); });
    fireEvent.change(within(view).getByLabelText('What to change here'), { target: { value: 'en rouge' } });
    fireEvent.click(within(view).getByRole('button', { name: 'Change' }));
    await waitFor(() => expect(within(view).getByRole('alert')).toBeTruthy());
    expect(screen.getByTestId('creation-review')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('sends every role to the cloud in one click on « Cloud », and the models line says the cloud model', async () => {
    window.localStorage.removeItem('mnemo.creation.cloudPick');
    api().advice!.mockResolvedValue({ success: true, data: { lines: [
      { role: 'plan', id: 'q', label: 'Qwen3.6-35B-A3B', ready: true, why: '' },
      { role: 'section', id: 'q', label: 'Qwen3.6-35B-A3B', ready: true, why: '' },
      { role: 'escalate', id: 'q', label: 'Qwen3.6-35B-A3B', ready: true, why: '' },
    ], missing: [], cloudProvider: 'openrouter' } });
    api().live!.mockResolvedValue({ success: true, data: { ...running(), job: null, step: { what: 'idle', since: 0 }, record: null } });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    const all = await screen.findByRole('button', { name: 'Cloud' });
    await screen.findByText('Qwen3.6-35B-A3B · plan, sections, retries');
    await waitFor(() => expect((all as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(all);
    expect(all.getAttribute('aria-pressed')).toBe('true');
    fireEvent.change(screen.getByLabelText('Cloud model'), { target: { value: 'amazon/ergo-1.0' } });
    expect(screen.getByText('amazon/ergo-1.0 · plan, sections, retries')).toBeTruthy();
    expect(screen.queryByText(/Qwen3\.6-35B-A3B ·/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Describe the app to create'), { target: { value: 'a list' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(api().start).toHaveBeenCalledWith({ request: 'a list', cloud: { roles: ['plan', 'section', 'escalate'], model: 'amazon/ergo-1.0' } }));
    fireEvent.click(all);
    expect(all.getAttribute('aria-pressed')).toBe('false');
    window.localStorage.removeItem('mnemo.creation.cloudPick');
  });

  it('keeps the cloud tiles off when no cloud provider is set, and sends no cloud choice', async () => {
    window.localStorage.setItem('mnemo.creation.cloudPick', JSON.stringify({ roles: ['plan'], model: '' }));
    api().live!.mockResolvedValue({ success: true, data: { ...running(), job: null, step: { what: 'idle', since: 0 }, record: null } });
    render(<CreationStudio initialRequest="une liste" onClose={() => {}} />);
    await waitFor(() => expect(api().start).toHaveBeenCalledWith({ request: 'une liste', cloud: undefined }));
    const plan = screen.getByRole('button', { name: 'plan' }) as HTMLButtonElement;
    const all = screen.getByRole('button', { name: 'Cloud' }) as HTMLButtonElement;
    expect(plan.disabled).toBe(true);
    expect(all.disabled).toBe(true);
    // The kept pick shows no tile ticked: nothing will go to a cloud.
    expect(plan.getAttribute('aria-pressed')).toBe('false');
    window.localStorage.removeItem('mnemo.creation.cloudPick');
  });

  describe('a missing model', () => {
    type Progress = Parameters<Parameters<typeof window.mnemo.model.onDownloadProgress>[0]>[0];
    let progress: (p: Progress) => void = () => {};
    const idle = () => api().live!.mockResolvedValue({ success: true, data: { ...running(), job: null, step: { what: 'idle', since: 0 }, record: null } });
    beforeEach(() => {
      vi.spyOn(window.mnemo.model, 'onDownloadProgress').mockImplementation((cb) => { progress = cb; return () => {}; });
      api().start!.mockResolvedValue({ success: false, error: 'MODEL_NOT_DOWNLOADED:q' });
    });
    afterEach(() => { vi.restoreAllMocks(); });

    it('is named, and its button downloads that model, shows the percent, then clears the refusal', async () => {
      idle();
      let finish: (v: { success: boolean }) => void = () => {};
      const download = vi.spyOn(window.mnemo.model, 'download').mockReturnValue(new Promise((r) => { finish = r; }));
      render(<CreationStudio initialRequest="une liste" onClose={() => {}} />);
      const alert = await screen.findByRole('alert');
      await waitFor(() => expect(alert.textContent).toContain('Qwen3.6-35B-A3B is not downloaded.'));
      fireEvent.click(screen.getByRole('button', { name: 'Download Qwen3.6-35B-A3B' }));
      expect(download).toHaveBeenCalledWith('q');
      expect(screen.getByRole('button', { name: 'Starting the download…' })).toHaveProperty('disabled', true);
      // Another model's progress is not this one's.
      act(() => { progress({ modelId: 'other', status: 'downloading', bytesReceived: 9, bytesTotal: 10, speedBps: 1 }); });
      act(() => { progress({ modelId: 'q', status: 'downloading', bytesReceived: 42, bytesTotal: 100, speedBps: 1 }); });
      expect(screen.getByRole('button', { name: 'Downloading… 42 %' })).toBeTruthy();
      await act(async () => { finish({ success: true }); });
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.getByRole('status').textContent).toBe('Qwen3.6-35B-A3B is downloaded: the creation can start.');
    });

    it('says why a download failed, and the button is there again', async () => {
      idle();
      vi.spyOn(window.mnemo.model, 'download').mockResolvedValue({ success: false, error: 'disk full' });
      render(<CreationStudio initialRequest="une liste" onClose={() => {}} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Download Qwen3.6-35B-A3B' }));
      const alert = await screen.findByRole('alert');
      await waitFor(() => expect(alert.textContent).toContain('Download failed: disk full'));
      expect(screen.getByRole('button', { name: 'Download Qwen3.6-35B-A3B' })).toHaveProperty('disabled', false);
    });

    it('a download started in Settings shows here, and its end clears the refusal', async () => {
      idle();
      const download = vi.spyOn(window.mnemo.model, 'download');
      render(<CreationStudio initialRequest="une liste" onClose={() => {}} />);
      await screen.findByRole('button', { name: 'Download Qwen3.6-35B-A3B' });
      act(() => { progress({ modelId: 'q', status: 'downloading', bytesReceived: 1, bytesTotal: 4, speedBps: 1 }); });
      expect(screen.getByRole('button', { name: 'Downloading… 25 %' })).toHaveProperty('disabled', true);
      act(() => { progress({ modelId: 'q', status: 'ready', bytesReceived: 4, bytesTotal: 4, speedBps: 1 }); });
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.getByRole('status').textContent).toContain('is downloaded');
      expect(download).not.toHaveBeenCalled();
    });

    it('a cancelled download in Settings gives the button back', async () => {
      idle();
      render(<CreationStudio initialRequest="une liste" onClose={() => {}} />);
      await screen.findByRole('button', { name: 'Download Qwen3.6-35B-A3B' });
      act(() => { progress({ modelId: 'q', status: 'downloading', bytesReceived: 1, bytesTotal: 4, speedBps: 1 }); });
      act(() => { progress({ modelId: 'q', status: 'cancelled', bytesReceived: 1, bytesTotal: 4, speedBps: 1 }); });
      expect(screen.getByRole('button', { name: 'Download Qwen3.6-35B-A3B' })).toHaveProperty('disabled', false);
    });
  });

  it('a build that ends green stays on its result; the board opens it on the click: linked first, then launched, then closes', async () => {
    const live = running();
    api().live!.mockResolvedValue({ success: true, data: live });
    launch.mockResolvedValueOnce({ success: false, error: 'NOT_INSTALLED' }).mockResolvedValueOnce({ success: true });
    (window.mnemo.plugins.linkDev as unknown as Fn).mockResolvedValue({ success: true, id: '@mnemosyne-creations/ma-liste' });
    const onClose = vi.fn();
    render(<CreationStudio initialRequest={null} onClose={onClose} />);
    await screen.findAllByText('Ajouter');
    const done = record({ status: 'done', appDir: '/creations/ma-liste/app' });
    act(() => {
      push({ seq: 21, id: 'ma-liste', type: 'record', record: done });
      // The hub sends the job it started, ended: same start.
      push({ seq: 22, id: 'ma-liste', type: 'job', job: { ...live.job!, endedAt: Date.now() } });
      push({ seq: 23, id: 'ma-liste', type: 'step', step: { what: 'finished', since: 5, outcome: { status: 'done', error: null, refusal: null } } });
    });
    // The person is reading the result: nothing opens, nothing closes, on its own.
    await waitFor(() => expect(document.querySelector('.cs-result')).toBeTruthy());
    await new Promise((r) => setTimeout(r, 50));
    expect(launch).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole('button', { name: 'Open on the board' })[0]!);
    await waitFor(() => expect(window.mnemo.plugins.linkDev).toHaveBeenCalledWith('/creations/ma-liste/app'));
    await waitFor(() => expect(launch).toHaveBeenLastCalledWith('@mnemosyne-creations/ma-liste'));
    expect(launch).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(onClose).toHaveBeenCalled(), { timeout: 3_000 });
  });

  it('says why the app could not go on the board, as an error, the creation still ready', async () => {
    const live = running();
    api().live!.mockResolvedValue({ success: true, data: live });
    launch.mockResolvedValue({ success: false, error: 'NOT_INSTALLED' });
    (window.mnemo.plugins.linkDev as unknown as Fn).mockResolvedValue({ success: false, error: 'DEV_LINK_LICENSE_REQUIRED' });
    const onClose = vi.fn();
    render(<CreationStudio initialRequest={null} onClose={onClose} />);
    await screen.findAllByText('Ajouter');
    act(() => {
      push({ seq: 21, id: 'ma-liste', type: 'record', record: record({ status: 'done', appDir: '/creations/ma-liste/app' }) });
      push({ seq: 22, id: 'ma-liste', type: 'job', job: { ...live.job!, endedAt: Date.now() } });
      push({ seq: 23, id: 'ma-liste', type: 'step', step: { what: 'finished', since: 5, outcome: { status: 'done', error: null, refusal: null } } });
    });
    fireEvent.click((await screen.findAllByRole('button', { name: 'Open on the board' }))[0]!);
    await waitFor(() => expect(document.querySelector('.cs-outcome.is-open-failed')).toBeTruthy());
    expect(document.querySelector('.cs-outcome-text')!.textContent).toBe('Ready');
    expect(document.querySelector('.cs-outcome-why')!.textContent).toContain('Engramm');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('says it is reading until the live state comes, and says when the models cannot be read', async () => {
    let answer!: (v: unknown) => void;
    api().live!.mockReturnValue(new Promise((r) => { answer = r; }));
    api().advice!.mockResolvedValue({ success: false, error: 'NO_ENGINE' });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    expect(screen.getByText('Reading where the creation stands…')).toBeTruthy();
    expect(await screen.findByText('Models unreadable: NO_ENGINE')).toBeTruthy();
    await act(async () => { answer({ success: true, data: { ...running(), job: null, step: { what: 'idle', since: 0 }, record: null } }); });
    expect(screen.queryByText('Reading where the creation stands…')).toBeNull();
  });

  it('never closes after it was itself closed: the close that follows the opening is cancelled', async () => {
    const live = running();
    api().live!.mockResolvedValue({ success: true, data: live });
    launch.mockResolvedValue({ success: true });
    const onClose = vi.fn();
    const view = render(<CreationStudio initialRequest={null} onClose={onClose} />);
    await screen.findAllByText('Ajouter');
    act(() => {
      push({ seq: 21, id: 'ma-liste', type: 'record', record: record({ status: 'done', appDir: '/creations/ma-liste/app' }) });
      push({ seq: 22, id: 'ma-liste', type: 'job', job: { ...live.job!, endedAt: Date.now() } });
      push({ seq: 23, id: 'ma-liste', type: 'step', step: { what: 'finished', since: 5, outcome: { status: 'done', error: null, refusal: null } } });
    });
    fireEvent.click((await screen.findAllByRole('button', { name: 'Open on the board' }))[0]!);
    await waitFor(() => expect(launch).toHaveBeenCalled());
    await waitFor(() => expect(document.querySelector('.cs-outcome-text')!.textContent).toBe('Ready: opened on the board'));
    view.unmount();
    await new Promise((r) => setTimeout(r, 1_500));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('says what the bench viewer says: every try and reason, the whole app\'s send-back, the plan\'s tries, the request, the journal (doc 270 §14.8)', async () => {
    const pause = 'It does not render the element id "btn-pause" its contract promises.';
    const r300 = 'Clicking button "Terminer" raised: Minified React error #300';
    const r310 = 'Error (render): Minified React error #310';
    const attempt = (ok: boolean, reasons: string[], model = 'q') => ({ at: 0, role: 'section', model, route: 'local', ms: 406_000, costUsd: null, code: null, note: null, ok, reasons });
    const timer = record({
      request: 'créé un minuteur pour cuisiner',
      plan: {
        name: "Cuisin'Timer", layout: 'page', summary: 'Un minuteur de cuisine',
        state: [{ name: 'timers', type: 'list', fields: [{ name: 'id', type: 'text' }, { name: 'label', type: 'text' }], initial: '[]', persist: true, description: '' }],
        tables: [{ name: 'presets', description: '', columns: [], rows: [['a'], ['b']] }],
        sections: [{ name: 'ActiveTimers', label: 'Minuteur actif', role: 'montre le minuteur', reads: ['timers'], writes: ['timers'] }],
      } as unknown as CreationRecord['plan'],
      planAttempts: [{ at: 0, model: 'q', route: 'local', ms: 514_000, costUsd: null, ok: true, problems: [], notes: [], kind: 'plan' }],
      models: { routes: { plan: { route: 'local', localModelId: 'q' }, section: { route: 'local', localModelId: 'q' }, escalate: { route: 'local', localModelId: 'q' } }, why: { plan: '', section: '', escalate: '' } },
      sections: {
        ActiveTimers: {
          name: 'ActiveTimers', status: 'red', green: null, history: [],
          attempts: [attempt(false, [pause, r300]), attempt(true, []), attempt(false, [r310], 'page-check'), attempt(false, [pause])],
        },
      } as unknown as CreationRecord['sections'],
      pageChecks: [{ at: 0, ok: false, reasons: [`ActiveTimers: ${r310}`] }],
    });
    const stopped = { ...running(), record: timer, calls: [], checks: [], stream: null, log: ['[CREATION] ActiveTimers on q (section): red'], step: { what: 'finished', since: 5, outcome: { status: 'stopped', error: 'CREATION_STOPPED', refusal: null } } } as LiveSnapshot;
    stopped.job = { ...stopped.job!, endedAt: 9 };
    api().live!.mockResolvedValue({ success: true, data: stopped });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'See the last creation' }));
    await screen.findAllByText('Minuteur actif');
    const card = document.querySelector('.cs-sec[data-section="ActiveTimers"]')!;
    expect(card.querySelector('.cs-sec-chip')!.textContent).toBe('red');
    expect([...card.querySelectorAll('.cs-att b')].map((b) => b.textContent)).toEqual(['Try 1', 'Try 2', expect.stringMatching(/^Refused by the whole app at /), 'Try 3']);
    // Every reason, whole: the first try's two, the send-back's minified error.
    expect([...card.querySelectorAll('.cs-why li')].map((li) => li.textContent)).toEqual([pause, r300, r310, pause]);
    expect(card.querySelector('.cs-sec-io')!.textContent).toContain('reads timers');
    const plan = document.querySelector('.cs-context')!;
    expect(plan.textContent).toContain('créé un minuteur pour cuisiner');
    await waitFor(() => expect(plan.textContent).toContain('Models: plan Qwen3.6-35B-A3B · sections Qwen3.6-35B-A3B · retries Qwen3.6-35B-A3B'));
    expect(plan.textContent).toContain('Shared state: timers (list {id, label}, kept across reloads)');
    expect(plan.textContent).toContain('Tables: presets (2 rows)');
    expect(plan.textContent).toContain('Plan, try 1');
    expect(plan.textContent).toContain('accepted');
    expect(plan.querySelector('.cs-journal')!.textContent).toBe('[CREATION] ActiveTimers on q (section): red');
    expect(document.querySelector('.cs-sections')!.textContent).toContain(`ActiveTimers: ${r310}`);
  });

  it('shows one pane at a time when asked by its tab (a narrow window hides the others)', async () => {
    api().live!.mockResolvedValue({ success: true, data: running() });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    await screen.findAllByText('Ajouter');
    expect(document.querySelector('.cs-body')!.getAttribute('data-tab')).toBe('follow');
    fireEvent.click(screen.getByRole('tab', { name: 'Plan' }));
    expect(document.querySelector('.cs-body')!.getAttribute('data-tab')).toBe('plan');
    expect(screen.getByRole('tab', { name: 'Plan' }).getAttribute('aria-selected')).toBe('true');
  });

  it('does not reopen an app whose build ended before the screen was opened', async () => {
    const ended = running();
    ended.job = { ...ended.job!, endedAt: 5 };
    ended.step = { what: 'finished', since: 5, outcome: { status: 'done', error: null, refusal: null } };
    ended.record = record({ status: 'done', appDir: '/creations/ma-liste/app' });
    api().live!.mockResolvedValue({ success: true, data: ended });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    await screen.findByRole('button', { name: 'See the last creation' });
    await new Promise((r) => setTimeout(r, 50));
    expect(launch).not.toHaveBeenCalled();
  });

  it('three views: home when nothing runs, the work while it runs, a finished app large with its making folded; « Creations » goes home', async () => {
    const live = running();
    api().live!.mockResolvedValue({ success: true, data: live });
    launch.mockResolvedValue({ success: false, error: 'BOOM' });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    await screen.findAllByText('Ajouter');
    // The work: no prompt above it, the machine shown while it runs.
    expect(screen.queryByLabelText('Describe the app to create')).toBeNull();
    expect(document.querySelector('.cs-body')).toBeTruthy();
    const machineWhileRunning = document.querySelectorAll('.cs-right > *').length;
    act(() => {
      push({ seq: 21, id: 'ma-liste', type: 'record', record: record({ status: 'done', appDir: '/creations/ma-liste/app' }) });
      push({ seq: 22, id: 'ma-liste', type: 'job', job: { ...live.job!, endedAt: Date.now() } });
      push({ seq: 23, id: 'ma-liste', type: 'step', step: { what: 'finished', since: 5, outcome: { status: 'done', error: null, refusal: null } } });
    });
    // The result: the app alone, large; the panes are folded under one button.
    await waitFor(() => expect(document.querySelector('.cs-result')).toBeTruthy());
    expect(document.querySelector('.cs-body')).toBeNull();
    expect(document.querySelector('.cs-result .cs-preview iframe')!.getAttribute('src')).toBe('mnemo-creation://c-ma-liste/preview/index.html?v=2');
    expect(screen.getByRole('button', { name: 'New creation' })).toBeTruthy();
    // The width: the whole pane by default; a phone keeps the same frame (the app's state lives on) and is kept.
    window.localStorage.removeItem('mnemo.creation.resultView');
    const app = document.querySelector('.cs-result-app') as HTMLElement;
    const frame = app.querySelector('iframe');
    expect(app.classList.contains('is-fit')).toBe(true);
    expect(screen.getByRole('button', { name: 'Whole pane' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Phone' }));
    expect(app.classList.contains('is-phone')).toBe(true);
    expect(screen.getByRole('button', { name: 'Phone' }).getAttribute('aria-pressed')).toBe('true');
    expect(app.querySelector('iframe')).toBe(frame);
    expect(window.localStorage.getItem('mnemo.creation.resultView')).toBe('phone');
    fireEvent.click(screen.getByRole('button', { name: 'Whole pane' }));
    fireEvent.click(screen.getByRole('button', { name: 'See how it was made' }));
    expect(document.querySelector('.cs-body')).toBeTruthy();
    // The machine pane is gone once nothing runs.
    expect(document.querySelectorAll('.cs-right > *').length).toBe(machineWhileRunning - 1);
    fireEvent.click(screen.getByRole('button', { name: 'Back to the result' }));
    expect(document.querySelector('.cs-result')).toBeTruthy();
    // « Change » goes home with the app named on the prompt; « Creations » goes home too.
    fireEvent.click(within(document.querySelector('.cs-result-actions') as HTMLElement).getByRole('button', { name: 'Change' }));
    expect(await screen.findByLabelText('What should change in this app')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'See the last creation' }));
    expect(document.querySelector('.cs-result')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Creations' }));
    expect(await screen.findByLabelText('What should change in this app')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'See the last creation' }));
    fireEvent.click(screen.getByRole('button', { name: 'New creation' }));
    expect(await screen.findByLabelText('Describe the app to create')).toBeTruthy();
  });
});

describe('the brief chat before the engine (doc 283)', () => {
  const idle = (): LiveSnapshot => ({ ...running(), job: null, step: { what: 'idle', since: 0 }, record: null });
  const question = (q: string, choices: string[]) => ({ success: true, data: { reply: { type: 'question', question: q, choices }, costUsd: 0.0004 } });
  const final = (text: string, costUsd: number | null = 0.0006) => ({ success: true, data: { reply: { type: 'final', text }, costUsd } });

  beforeEach(() => {
    window.localStorage.removeItem(PRO_MODE_KEY);
  });

  it('asks before anything starts, and starts only the text the person validated', async () => {
    api().live!.mockResolvedValue({ success: true, data: idle() });
    api().brief!
      .mockResolvedValueOnce(question('Minutes or seconds?', ['Minutes', 'Seconds']))
      .mockResolvedValueOnce(final('A kitchen timer. Durations are typed in minutes, e.g. 9 min.'));
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    const prompt = await screen.findByLabelText('Describe the app to create');
    fireEvent.change(prompt, { target: { value: 'a kitchen timer' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Minutes' }));
    await waitFor(() => expect(api().brief).toHaveBeenLastCalledWith({
      kind: 'new', wish: 'a kitchen timer', lang: 'en',
      turns: [{ role: 'assistant', text: 'Minutes or seconds?' }, { role: 'person', text: 'Minutes' }],
    }));
    const text = await screen.findByLabelText('The request the app will be built from');
    expect((text as HTMLTextAreaElement).value).toBe('A kitchen timer. Durations are typed in minutes, e.g. 9 min.');
    expect(screen.getByTestId('creation-brief-cost').textContent).toContain('0.001');
    expect(api().start).not.toHaveBeenCalled();
    fireEvent.change(text, { target: { value: 'A kitchen timer, in minutes.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(api().start).toHaveBeenCalledWith({ request: 'A kitchen timer, in minutes.' }));
  });

  it('says an unknown cost, never 0', async () => {
    api().live!.mockResolvedValue({ success: true, data: idle() });
    api().brief!.mockResolvedValueOnce(final('A clock.', null));
    render(<CreationStudio initialRequest="a clock" onClose={() => {}} />);
    expect((await screen.findByTestId('creation-brief-cost')).textContent).toBe('Cost unknown');
  });

  it('asks the code\'s own questions when the cloud does not answer, and assembles the text', async () => {
    api().live!.mockResolvedValue({ success: true, data: idle() });
    api().brief!.mockResolvedValue({ success: false, error: 'NO_CLOUD_KEY' });
    render(<CreationStudio initialRequest="a world clock" onClose={() => {}} />);
    expect((await screen.findByText(/did not answer \(NO_CLOUD_KEY\)/)).textContent).toContain('need no model');
    // The units first (« No unit » adds nothing, like Skip), then the display, then one typed, two skipped.
    fireEvent.click(await screen.findByRole('button', { name: 'No unit' }));
    fireEvent.click(await screen.findByRole('button', { name: 'With their unit and sign (−6 h)' }));
    fireEvent.change(await screen.findByLabelText('Another answer'), { target: { value: 'add and remove cities' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    for (let i = 0; i < 2; i++) fireEvent.click(await screen.findByRole('button', { name: 'Skip' }));
    const text = await screen.findByLabelText('The request the app will be built from');
    const assembled = 'a world clock\nDisplay: With their unit and sign (−6 h).\nChanges: add and remove cities.';
    expect((text as HTMLTextAreaElement).value).toBe(assembled);
    expect(api().brief).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('creation-brief-cost')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(api().start).toHaveBeenCalledWith({ request: assembled }));
  });

  it('counts what a failed turn spent, and refuses a text the engine would refuse', async () => {
    api().live!.mockResolvedValue({ success: true, data: idle() });
    api().brief!.mockResolvedValue({ success: false, error: 'BRIEF_UNREADABLE: x', data: { costUsd: 0.0003 } });
    render(<CreationStudio initialRequest="a world clock" onClose={() => {}} />);
    expect((await screen.findByTestId('creation-brief-cost')).textContent).toContain('0.0003');
    fireEvent.change(await screen.findByLabelText('Another answer'), { target: { value: 'x'.repeat(2_000) } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    for (let i = 0; i < 4; i++) fireEvent.click(await screen.findByRole('button', { name: 'Skip' }));
    expect((await screen.findByRole('alert')).textContent).toContain('2000');
    expect((screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('starts at once in pro mode, and keeps the mode', async () => {
    api().live!.mockResolvedValue({ success: true, data: idle() });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    const prompt = await screen.findByLabelText('Describe the app to create');
    fireEvent.click(screen.getByRole('button', { name: 'Pro mode' }));
    expect(window.localStorage.getItem(PRO_MODE_KEY)).toBe('1');
    fireEvent.change(prompt, { target: { value: 'a list' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(api().start).toHaveBeenCalledWith({ request: 'a list' }));
    expect(api().brief).not.toHaveBeenCalled();
  });

  it('opens the chat on the words it was opened with, once under StrictMode, and starts nothing', async () => {
    api().live!.mockResolvedValue({ success: true, data: idle() });
    api().brief!.mockResolvedValue(question('Which cities?', ['Paris']));
    render(<StrictMode><CreationStudio initialRequest="a world clock" onClose={() => {}} /></StrictMode>);
    await screen.findByText('Which cities?');
    expect(api().brief).toHaveBeenCalledTimes(1);
    expect(api().start).not.toHaveBeenCalled();
  });

  it('changes a finished app by a sentence: the chat reads the app, the phase starts after the yes', async () => {
    api().live!.mockResolvedValue({ success: true, data: idle() });
    api().list!.mockResolvedValue({ success: true, data: { running: null, creations: [
      { slug: 'une-horloge', name: 'Horloges', status: 'done', updatedAt: Date.now(), appDir: '/creations/une-horloge/app' },
    ] } });
    api().brief!.mockResolvedValue(final('Add Tokyo; its difference with Paris reads +8 h.'));
    api().change!.mockResolvedValue({ success: true, data: { id: 'une-horloge' } });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    await screen.findByText('Horloges');
    fireEvent.click(document.querySelector('.cs-past-row[data-creation="une-horloge"] .cs-evolve')!);
    const prompt = await screen.findByLabelText('What should change in this app');
    // A phase keeps its creation's models: no cloud choice is offered.
    expect(screen.queryByRole('button', { name: 'Cloud' })).toBeNull();
    fireEvent.change(prompt, { target: { value: 'add Tokyo' } });
    // The list keeps its own « Change » buttons: the prompt's is its primary one.
    fireEvent.click(document.querySelector('.cs-composer .cs-btn.is-primary')!);
    await waitFor(() => expect(api().brief).toHaveBeenCalledWith({ kind: 'change', id: 'une-horloge', wish: 'add Tokyo', turns: [], lang: 'en' }));
    await screen.findByLabelText('The change that will be made');
    expect(api().change).not.toHaveBeenCalled();
    fireEvent.click(document.querySelector('.cs-brief .cs-btn.is-primary')!);
    await waitFor(() => expect(api().change).toHaveBeenCalledWith({ id: 'une-horloge', sentence: 'Add Tokyo; its difference with Paris reads +8 h.' }));
    expect(api().start).not.toHaveBeenCalled();
  });
});

describe('the brief chat refuses what cannot change (doc 283)', () => {
  it('says a memory deck cannot change by a sentence, and asks nothing', async () => {
    window.localStorage.removeItem(PRO_MODE_KEY);
    api().live!.mockResolvedValue({ success: true, data: { ...running(), job: null, step: { what: 'idle', since: 0 }, record: null } });
    api().list!.mockResolvedValue({ success: true, data: { running: null, creations: [
      { slug: 'ma-memoire', name: 'Ma mémoire', status: 'done', updatedAt: Date.now(), appDir: '/creations/ma-memoire/app' },
    ] } });
    api().brief!.mockResolvedValue({ success: false, error: 'CREATION_WRITTEN_BY_CODE' });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    await screen.findByText('Ma mémoire');
    fireEvent.click(document.querySelector('.cs-past-row[data-creation="ma-memoire"] .cs-evolve')!);
    fireEvent.change(await screen.findByLabelText('What should change in this app'), { target: { value: 'more colour' } });
    fireEvent.click(document.querySelector('.cs-composer .cs-btn.is-primary')!);
    expect((await screen.findByRole('alert')).textContent).toBe('This app is written by code, not by a model: it cannot change by a sentence.');
    expect(screen.queryByRole('button', { name: 'Skip' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Create as is' })).toBeNull();
    expect(api().change).not.toHaveBeenCalled();
  });
});

describe('the local adviser when the cloud does not answer (doc 283 §10)', () => {
  it('offers the app\'s own model, saying it loads, and reads the code with it only on the yes', async () => {
    window.localStorage.removeItem(PRO_MODE_KEY);
    api().live!.mockResolvedValue({ success: true, data: { ...running(), job: null, step: { what: 'idle', since: 0 }, record: null } });
    api().list!.mockResolvedValue({ success: true, data: { running: null, creations: [
      { slug: 'une-horloge', name: 'Horloges', status: 'done', updatedAt: Date.now(), appDir: '/creations/une-horloge/app' },
    ] } });
    api().brief!
      .mockResolvedValueOnce({ success: false, error: 'NO_CLOUD_KEY' })
      .mockResolvedValueOnce({ success: true, data: { reply: { type: 'final', text: 'ClockDisplay: the difference reads -6 h.' }, costUsd: null, route: 'local' } });
    api().change!.mockResolvedValue({ success: true, data: { id: 'une-horloge' } });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    await screen.findByText('Horloges');
    fireEvent.click(document.querySelector('.cs-past-row[data-creation="une-horloge"] .cs-evolve')!);
    fireEvent.change(await screen.findByLabelText('What should change in this app'), { target: { value: 'the difference is wrong' } });
    fireEvent.click(document.querySelector('.cs-composer .cs-btn.is-primary')!);
    expect((await screen.findByText(/22 GB for Qwen3.6/)).textContent).toContain('NO_CLOUD_KEY');
    expect(api().brief).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Read with the local model' }));
    await waitFor(() => expect(api().brief).toHaveBeenLastCalledWith({ kind: 'change', id: 'une-horloge', route: 'local', wish: 'the difference is wrong', turns: [], lang: 'en' }));
    await screen.findByLabelText('The change that will be made');
    expect(screen.getByTestId('creation-brief-local').textContent).toBe('Local · free');
    expect(screen.queryByTestId('creation-brief-cost')).toBeNull();
    fireEvent.click(document.querySelector('.cs-brief .cs-btn.is-primary')!);
    await waitFor(() => expect(api().change).toHaveBeenCalledWith({ id: 'une-horloge', sentence: 'ClockDisplay: the difference reads -6 h.' }));
  });

  it('goes to the code\'s questions when the person declines the local model', async () => {
    window.localStorage.removeItem(PRO_MODE_KEY);
    api().live!.mockResolvedValue({ success: true, data: { ...running(), job: null, step: { what: 'idle', since: 0 }, record: null } });
    api().list!.mockResolvedValue({ success: true, data: { running: null, creations: [
      { slug: 'une-horloge', name: 'Horloges', status: 'done', updatedAt: Date.now(), appDir: '/creations/une-horloge/app' },
    ] } });
    api().brief!.mockResolvedValue({ success: false, error: 'NO_CLOUD_KEY' });
    render(<CreationStudio initialRequest={null} onClose={() => {}} />);
    await screen.findByText('Horloges');
    fireEvent.click(document.querySelector('.cs-past-row[data-creation="une-horloge"] .cs-evolve')!);
    fireEvent.change(await screen.findByLabelText('What should change in this app'), { target: { value: 'x' } });
    fireEvent.click(document.querySelector('.cs-composer .cs-btn.is-primary')!);
    fireEvent.click(await screen.findByRole('button', { name: 'Questions without a model' }));
    await screen.findByText('The numbers typed or shown: in which unit?');
    expect(api().brief).toHaveBeenCalledTimes(1);
  });
});
