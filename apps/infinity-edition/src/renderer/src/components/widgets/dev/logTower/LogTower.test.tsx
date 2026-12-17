// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LogTower.test.tsx — the journal read by who wrote it.
 *
 * jsdom has no layout, so the tower is one panel wide here: its header buttons
 * are tabs. The lines are real ones (lib/logTower/logFixtures).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, within, act, waitFor } from '@testing-library/react';
import LogTower from './LogTower';
import { setLang } from '../../../../i18n/useI18n';
import { emptyTower, ingest, journalLine, problemsText, type RawLogEntry, type TowerState } from '../../../../lib/logTower/towerState';
import {
  REVIEW_DUPLICATE_KEY, EXPLORER_DUPLICATE_KEY, VOICE_RENDER_FAILED, EMBED_GPU_IDLE, FREEZE, DEV_SERVER_EXITED,
  SETTINGS_PAGE_CRASH_CUT, RENDERER_CALL_STACK, EXPLORER_THUMB,
} from '../../../../lib/logTower/logFixtures';
import type { CartridgeFace } from '../../../../lib/logTower/sourceFace';
import { translate } from '../../../../i18n/useI18n';
import { mockMnemo } from '../../../../../../test/setup';

const HOUR = 3_600_000;
const line = (ago: number, level: RawLogEntry['level'], text: string): RawLogEntry =>
  ({ ts: Date.now() - ago, level, text });

/** Review twice, Explorer once, a voice failure, a freeze, one calm line. All an hour old. */
function oldTower(): TowerState {
  return ingest(emptyTower(), [
    line(HOUR + 60_000, 'log', EMBED_GPU_IDLE),
    line(HOUR + 50_000, 'error', REVIEW_DUPLICATE_KEY),
    line(HOUR + 40_000, 'error', EXPLORER_DUPLICATE_KEY),
    line(HOUR + 30_000, 'error', REVIEW_DUPLICATE_KEY),
    line(HOUR + 20_000, 'error', VOICE_RENDER_FAILED),
    // The freeze as the watchdog writes it: one warning, then a warning per frame.
    ...FREEZE.map((text, i) => line(HOUR + 10_000 - i * 10, 'warn', text)),
  ]);
}

const none = new Map<string, CartridgeFace>();
const show = (tower: TowerState, props: Partial<Parameters<typeof LogTower>[0]> = {}) =>
  render(<LogTower tower={tower} loaded loadError={null} onClear={() => {}} cartridges={none} {...props} />);

const tile = (name: string) => screen.getAllByRole('button').find(b => b.classList.contains('lt-tile') && b.querySelector('.lt-tile-name')?.textContent === name);
const tab = (id: string) => document.querySelector(`[data-panel-toggle="${id}"]`) as HTMLElement;
const cards = () => [...document.querySelectorAll('.lt-card')];

describe('LogTower', () => {
  beforeEach(() => { localStorage.clear(); setLang('en'); });
  afterEach(cleanup);

  it('gives every source that wrote a line its own tile, with its counts, and no tile to the others', () => {
    show(oldTower());
    const errorsOn = (name: string) => tile(name)?.querySelector('.lt-badge[data-level="error"]')?.textContent;
    expect(errorsOn('Review')).toBe('2');
    expect(errorsOn('Explorer')).toBe('1');
    expect(errorsOn('Voice')).toBe('1');
    expect(tile('System')?.querySelector('.lt-badge[data-level="warn"]')?.textContent).toBe('1');
    expect(tile('Models')).toBeTruthy();
    // Chat wrote nothing: it is not listed, and so not vouched for either.
    expect(tile('Chat')).toBeUndefined();
    expect(errorsOn('All')).toBe('4');
  });

  it('empties the view from the header, whatever panel is shown', () => {
    const onClear = vi.fn();
    show(oldTower(), { onClear });
    // One panel wide here, and it is not the stream: its own clear is not on screen.
    fireEvent.click(tab('map'));
    const reset = document.querySelector('.lt-head [data-reset]') as HTMLElement;
    expect(reset.getAttribute('aria-label')).toBe(translate('devLogs.clearTitle'));
    fireEvent.click(reset);
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('copies the errors alone, or the warnings alone, from the header', () => {
    const tower = oldTower();
    show(tower);
    const copyOf = (level: string) => document.querySelector(`.lt-head [data-copy="${level}"]`) as HTMLButtonElement;
    mockMnemo.dialog.copyText.mockClear();
    fireEvent.click(copyOf('error'));
    const errors = mockMnemo.dialog.copyText.mock.calls[0]?.[0] as string;
    expect(errors).toBe(problemsText(tower, 'error'));
    // Review, Explorer and the voice: three blocks, and the freeze is not in them.
    expect(errors.split('\n\n')).toHaveLength(3);
    expect(errors).not.toContain('[WARN]');
    fireEvent.click(copyOf('warn'));
    expect(mockMnemo.dialog.copyText.mock.calls[1]?.[0]).toBe(problemsText(tower, 'warn'));
    expect(mockMnemo.dialog.copyText.mock.calls[1]?.[0]).toContain('main loop silent');
  });

  it('says « copied » on the button that was used, once the text is in the clipboard', async () => {
    // The host's answer, said here: the mark depends on it (setup's default too).
    mockMnemo.dialog.copyText.mockResolvedValue({ success: true });
    show(oldTower());
    const copyOf = (level: string) => document.querySelector(`.lt-head [data-copy="${level}"]`) as HTMLButtonElement;
    fireEvent.click(copyOf('warn'));
    await waitFor(() => expect(copyOf('warn').getAttribute('aria-label')).toBe(translate('devLogs.copied')));
    expect(copyOf('warn').hasAttribute('data-copied')).toBe(true);
    // The errors were not copied: their button still offers to.
    expect(copyOf('error').getAttribute('aria-label')).toBe(translate('devLogs.copyErrorsTitle'));
    // A card's own Copy says it in words, where it has a word to change.
    const review = cards().find(c => c.querySelector('.lt-card-who')?.textContent === 'Review') as HTMLElement;
    fireEvent.click(review.querySelector('.lt-card-head') as HTMLElement);
    fireEvent.click(within(review).getByRole('button', { name: translate('devLogs.copy') }));
    expect(await within(review).findByRole('button', { name: translate('devLogs.copied') })).toBeTruthy();
  });

  it('offers no copy of a level that has nothing', () => {
    show(ingest(emptyTower(), [line(HOUR, 'error', VOICE_RENDER_FAILED)]));
    expect((document.querySelector('.lt-head [data-copy="error"]') as HTMLButtonElement).disabled).toBe(false);
    expect((document.querySelector('.lt-head [data-copy="warn"]') as HTMLButtonElement).disabled).toBe(true);
  });

  it('lists one card per distinct problem, the count on it', () => {
    show(oldTower());
    // Review ×2, Explorer, voice, the freeze.
    expect(cards()).toHaveLength(4);
    const review = cards().find(c => c.textContent?.includes('Review'));
    // Two journal lines from the renderer: at least two failures, not exactly two
    // (errorCapture writes identical errors that follow closely once).
    expect(review?.querySelector('.lt-card-count')?.textContent).toBe('×2+');
    expect(review?.querySelector('.lt-card-count')?.getAttribute('title')).toMatch(/At least 2.*3 s/);
  });

  it('writes a count main made itself as the count it is', () => {
    show(ingest(oldTower(), [line(HOUR, 'error', VOICE_RENDER_FAILED)]));
    const voice = cards().find(c => c.textContent?.includes('Voice'));
    const count = voice?.querySelector('.lt-card-count');
    expect(count?.textContent).toBe('×2');
    expect(count?.hasAttribute('title')).toBe(false);
  });

  it('writes the day beside an hour that is not of today, and the hour alone for one that is', () => {
    vi.useFakeTimers();
    try {
      // Noon: an hour ago is today whenever this runs, two days ago never is.
      vi.setSystemTime(new Date(2026, 10, 18, 12, 0, 0));
      const first = Date.now() - 48 * HOUR;
      show(ingest(emptyTower(), [
        { ts: first, level: 'error', text: VOICE_RENDER_FAILED },
        line(HOUR, 'error', VOICE_RENDER_FAILED),
      ]));
      const day = `(${new Date(first).toLocaleDateString(undefined, { day: '2-digit', month: '2-digit' })})`;
      const meta = [...(cards()[0]?.querySelectorAll('.lt-card-meta span') ?? [])].map(s => s.textContent ?? '');
      expect(meta.find(s => s.startsWith('first at'))).toContain(day);
      expect(meta.find(s => s.startsWith('last at'))).not.toContain('(');
      // The count started two days ago too, and the header says which day.
      expect(document.querySelector('.lt-fact')?.textContent).toContain(day);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows only the chosen app, and everything again on a second click', () => {
    show(oldTower());
    fireEvent.click(tile('Explorer') as HTMLElement);
    expect(cards()).toHaveLength(1);
    expect(tile('Explorer')?.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(tile('Explorer') as HTMLElement);
    expect(cards()).toHaveLength(4);
  });

  it('shows WHERE on an opened problem: the side, the app, the failing component and its line', () => {
    show(oldTower());
    const review = cards().find(c => c.textContent?.includes('Review')) as HTMLElement;
    fireEvent.click(review.querySelector('.lt-card-head') as HTMLElement);
    const trail = review.querySelector('.lt-trail') as HTMLElement;
    const names = [...trail.querySelectorAll('.lt-trail-name')].map(n => n.textContent);
    expect(names).toEqual(['Interface', 'Review', 'FilmPage', '<div>']);
    expect(trail.querySelector('.lt-trail-file')?.textContent).toBe('review/FilmPage.tsx:138');
    expect(trail.querySelector('[data-role="culprit"]')?.textContent).toBe('<div>');
    // The whole entry is there, verbatim, cut mark included.
    expect(review.querySelector('.lt-card-text')?.textContent).toContain('[cut here, the entry was longer]');
  });

  it('draws a hole in the chain only where the entry was cut before its window frame', () => {
    show(ingest(oldTower(), [
      line(HOUR - 1_000, 'error', SETTINGS_PAGE_CRASH_CUT),
      line(HOUR - 2_000, 'error', RENDERER_CALL_STACK),
    ]));
    const opened = (who: string) => {
      const card = cards().find(c => c.querySelector('.lt-card-who')?.textContent === who) as HTMLElement;
      fireEvent.click(card.querySelector('.lt-card-head') as HTMLElement);
      return card;
    };
    // Cut inside `SettingsCard (`, before any window frame: something IS missing.
    const settings = opened('Settings');
    expect(settings.querySelector('.lt-card-text')?.textContent).toContain('[cut here');
    expect(settings.querySelector('[data-role="gap"]')).toBeTruthy();

    // A whole call stack: one frame, nothing cut. It never had a window frame
    // to reach, and 30 of the 35 holes drawn from 19 real days were on these.
    const board = opened('Board');
    expect(board.querySelector('.lt-card-text')?.textContent).not.toContain('[cut here');
    expect(board.querySelector('[data-role="culprit"] .lt-trail-name')?.textContent).toBe('frame');
    expect(board.querySelector('[data-role="gap"]')).toBeNull();

    // Cut too, but AFTER its window frame: the chain is whole.
    const explorer = opened('Explorer');
    expect(explorer.querySelector('.lt-card-text')?.textContent).toContain('[cut here');
    expect(explorer.querySelector('[data-role="gap"]')).toBeNull();

    // No stack at all: the app itself is where it happened.
    const voice = opened('Voice');
    expect(voice.querySelector('[data-role="gap"]')).toBeNull();
    expect(voice.querySelector('[data-role="culprit"] .lt-trail-name')?.textContent).toBe('Voice');

    // A main-side stack has no window frame either, and was not cut.
    const freeze = opened('System');
    expect(freeze.querySelector('.lt-trail')?.textContent).toContain('runDocImageBackfill');
    expect(freeze.querySelector('[data-role="gap"]')).toBeNull();
  });

  it("copies a problem as the journal file has it: stamp, level, side, and its count", () => {
    const tower = ingest(oldTower(), [line(HOUR, 'error', VOICE_RENDER_FAILED)]);
    show(tower);
    const review = cards().find(c => c.querySelector('.lt-card-who')?.textContent === 'Review') as HTMLElement;
    fireEvent.click(review.querySelector('.lt-card-head') as HTMLElement);
    mockMnemo.dialog.copyText.mockClear();
    fireEvent.click(within(review).getByRole('button', { name: translate('devLogs.copy') }));
    const problem = [...tower.problems.values()].find(p => p.sourceId === 'window:review');
    const copied = mockMnemo.dialog.copyText.mock.calls[0]?.[0] as string;
    expect(copied).toBe(journalLine({ ts: problem?.lastTs ?? 0, level: 'error', side: 'renderer', body: problem?.body ?? '', repeat: 2 }));
    // What the stream's own Copy writes for the same line: the marker is back.
    expect(copied).toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z \[ERROR\] \[renderer\] Warning: Encountered two children/);
    expect(copied.endsWith(' ×2')).toBe(true);
  });

  it('opens the stream on an app from its problem', () => {
    show(oldTower());
    const voice = cards().find(c => c.textContent?.includes('Voice')) as HTMLElement;
    fireEvent.click(voice.querySelector('.lt-card-head') as HTMLElement);
    fireEvent.click(within(voice).getByRole('button', { name: /Show its lines/ }));
    const rows = [...document.querySelectorAll('.lt-row')];
    expect(rows).toHaveLength(1);
    expect(rows[0]?.textContent).toContain('Voice not downloaded');
    expect(tile('Voice')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('folds a stack to its message in the stream, and opens it on demand', () => {
    show(oldTower());
    fireEvent.click(tab('stream'));
    const row = [...document.querySelectorAll('.lt-row')].find(r => r.textContent?.includes('Encountered two children')) as HTMLElement;
    expect(row.textContent).not.toContain('at FilmPage');
    fireEvent.click(row.querySelector('.lt-row-more') as HTMLElement);
    expect(row.textContent).toContain('at FilmPage');
  });

  it('claims no count before the journal has answered, in the header or on the rail', () => {
    const { unmount } = show(emptyTower(), { loaded: false });
    expect([...document.querySelectorAll('.lt-total b')].map(b => b.textContent)).toEqual(['—', '—']);
    // The « All » tile wrote 0 lines here: a total nobody had read.
    expect(tile('All')?.querySelector('.lt-tile-lines')?.textContent).toBe('—');
    unmount();
    // A read that FAILED knows no more than one that has not landed.
    show(emptyTower(), { loaded: false, loadError: 'logs.getRecent timed out' });
    expect(tile('All')?.querySelector('.lt-tile-lines')?.textContent).toBe('—');
  });

  it('claims no calm on the Problems tab before the journal has answered', () => {
    show(emptyTower(), { loaded: false });
    fireEvent.click(tab('problems'));
    expect(screen.queryByText(/No error or warning in these lines/)).toBeNull();
  });

  it('says "no error in these lines", never that an app is healthy', () => {
    show(ingest(emptyTower(), [line(HOUR, 'log', EMBED_GPU_IDLE)]));
    fireEvent.click(tab('problems'));
    expect(screen.getByText(/No error or warning in these lines/)).toBeTruthy();
    expect(document.querySelector('[data-heat="error"], [data-heat="warn"]')).toBeNull();
    // A calm tile wears counts and nothing else: no mark that vouches for it.
    expect(tile('Models')?.querySelector('.lt-badge')).toBeNull();
  });

  it('says why when the journal could not be read, whichever panel is on screen', () => {
    show(emptyTower(), { loaded: false, loadError: 'logs.getRecent timed out' });
    // Under the Problems tab alone it read « waiting for logs ».
    for (const id of ['problems', 'map', 'stream']) {
      fireEvent.click(tab(id));
      expect(document.querySelector('.lt-panel')?.getAttribute('data-panel')).toBe(id);
      expect(screen.getByRole('alert').textContent).toContain('logs.getRecent timed out');
    }
  });

  it('keeps what was typed in the filter across a look at another tab', () => {
    show(ingest(emptyTower(), [line(HOUR, 'log', '[RAG] 12 chunks'), line(HOUR - 1, 'log', EMBED_GPU_IDLE)]));
    const filterBox = () => screen.getByPlaceholderText(translate('devLogs.filterPlaceholder')) as HTMLInputElement;
    fireEvent.change(filterBox(), { target: { value: 'RAG' } });
    fireEvent.click(screen.getByRole('button', { name: 'Errors' }));
    fireEvent.click(tab('map'));
    fireEvent.click(tab('stream'));
    expect(filterBox().value).toBe('RAG');
    expect(screen.getByRole('button', { name: 'Errors' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps the app someone chose across a look at another tab', () => {
    show(oldTower());
    fireEvent.click(tile('Explorer') as HTMLElement);
    fireEvent.click(tab('stream'));
    fireEvent.click(tab('problems'));
    expect(tile('Explorer')?.getAttribute('aria-pressed')).toBe('true');
    expect(cards()).toHaveLength(1);
  });

  it('moves only for what failed in the last two minutes', () => {
    // An hour old: counted, listed, and perfectly still.
    const { unmount } = show(oldTower());
    expect(document.querySelector('[data-heat="error"], [data-heat="warn"], [data-fresh]')).toBeNull();
    unmount();

    show(ingest(oldTower(), [line(1_000, 'error', VOICE_RENDER_FAILED)]));
    expect(tile('Voice')?.getAttribute('data-heat')).toBe('error');
    expect(tile('Review')?.getAttribute('data-heat')).toBe('calm');
    const fresh = cards().filter(c => c.hasAttribute('data-fresh'));
    expect(fresh).toHaveLength(1);
    expect(fresh[0]?.textContent).toContain('Voice');
  });

  it('lets go of a failure when its two minutes end, with no new line to say so', () => {
    vi.useFakeTimers();
    try {
      show(ingest(oldTower(), [line(1_000, 'error', VOICE_RENDER_FAILED)]));
      expect(tile('Voice')?.getAttribute('data-heat')).toBe('error');
      expect(document.querySelector('.lt-card[data-fresh]')).toBeTruthy();
      // A quiet journal: no line arrives to render the screen again. The ring
      // and the light must still stop on their own.
      act(() => { vi.advanceTimersByTime(118_000); });
      expect(tile('Voice')?.getAttribute('data-heat')).toBe('error');
      act(() => { vi.advanceTimersByTime(2_000); });
      expect(tile('Voice')?.getAttribute('data-heat')).toBe('calm');
      expect(document.querySelector('[data-fresh]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('draws the map with the failing app tied to its side', () => {
    show(ingest(oldTower(), [line(1_000, 'error', REVIEW_DUPLICATE_KEY), line(900, 'log', DEV_SERVER_EXITED)]));
    fireEvent.click(tab('map'));
    const node = (name: string) => [...document.querySelectorAll('.lt-node')].find(n => n.querySelector('.lt-node-name')?.textContent === name);
    expect(node('Review')?.getAttribute('data-heat')).toBe('error');
    expect(node('Explorer')?.getAttribute('data-heat')).toBe('calm');
    // A cartridge named only by its id is still drawn, under that name.
    expect(node('benchq')).toBeTruthy();
    const hubs = [...document.querySelectorAll('.lt-hub')];
    expect(hubs.map(h => h.getAttribute('data-heat'))).toEqual(['error', 'calm']);
    // Two paths run: Review's own, and the bridge between the two processes.
    expect(document.querySelectorAll('.lt-edge[data-heat="error"]')).toHaveLength(2);
  });

  it('ties a window whose line MAIN wrote to the main process, and leaves the bridge still', () => {
    // Verbatim, main-2026-11-10.log: a warning the main process wrote for the Mail window.
    show(ingest(emptyTower(), [line(1_000, 'warn', '[MAIL] list inbox refused (TIMEOUT) on imap.gmail.com')]));
    fireEvent.click(tab('map'));
    const hubs = [...document.querySelectorAll('.lt-hub')] as HTMLElement[];
    // Interface first, main process second: the one that reported it is the main process.
    expect(hubs.map(h => [h.getAttribute('data-side'), h.getAttribute('data-heat')])).toEqual([['renderer', 'calm'], ['main', 'warn']]);
    const lit = document.querySelector('.lt-edge[data-heat="warn"]') as SVGPathElement;
    expect(lit.getAttribute('data-side')).toBe('main');
    // And the path ENDS on that process: its last point is inside the main hub's box.
    const endY = Number((lit.getAttribute('d') ?? '').trim().split(/[\s,]+/).pop());
    const main = hubs[1] as HTMLElement;
    const top = parseFloat(main.style.top);
    expect(endY).toBeGreaterThanOrEqual(top);
    expect(endY).toBeLessThanOrEqual(top + parseFloat(main.style.height));
    // What main wrote did not cross the bridge to get into the journal.
    expect(document.querySelector('.lt-edge-bridge')?.getAttribute('data-heat')).toBe('calm');
  });

  it('never lights a path, or a half, towards a process that is dark', () => {
    show(ingest(oldTower(), [
      line(3_000, 'error', REVIEW_DUPLICATE_KEY),                                       // the interface
      line(2_000, 'warn', '[MAIL] list inbox refused (TIMEOUT) on imap.gmail.com'),     // main, for a window
      line(1_000, 'warn', EXPLORER_THUMB),                                              // main, for a window the interface also wrote for
    ]));
    fireEvent.click(tab('map'));
    const hubHeat = (side: string | null) => document.querySelector(`.lt-hub[data-side="${side}"]`)?.getAttribute('data-heat');
    const lit = [...document.querySelectorAll('.lt-edge:not(.lt-edge-bridge), .lt-node')].filter(el => {
      const heat = el.getAttribute('data-heat');
      return heat === 'error' || heat === 'warn';
    });
    // Review's half above; Mail's and the Explorer's main-side halves below: a path and a node each.
    expect(lit).toHaveLength(6);
    for (const el of lit) expect(hubHeat(el.getAttribute('data-side'))).not.toBe('calm');
  });

  it('draws a source both sides wrote for once under each, and one click chooses the source', () => {
    show(ingest(emptyTower(), [
      line(HOUR, 'error', EXPLORER_DUPLICATE_KEY),
      line(HOUR - 1, 'warn', EXPLORER_THUMB),
    ]));
    fireEvent.click(tab('map'));
    const halves = [...document.querySelectorAll('.lt-node')].filter(n => n.querySelector('.lt-node-name')?.textContent === 'Explorer');
    expect(halves.map(n => n.getAttribute('data-side'))).toEqual(['renderer', 'main']);
    // Each half wears what ITS side wrote: one error above, one warning below.
    expect(halves.map(n => [n.querySelector('.lt-badge')?.getAttribute('data-level'), n.querySelector('.lt-badge')?.textContent]))
      .toEqual([['error', '1'], ['warn', '1']]);
    fireEvent.click(halves[1] as HTMLElement);
    expect(halves.map(n => n.getAttribute('aria-pressed'))).toEqual(['true', 'true']);
  });

  it('asks the machine nothing while neither the map nor the processes are on screen', async () => {
    mockMnemo.metrics.get.mockClear();
    mockMnemo.runtime.list.mockClear();
    // One panel wide, on its problems: nothing here draws what is running.
    show(oldTower());
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
    expect(mockMnemo.metrics.get).not.toHaveBeenCalled();
    expect(mockMnemo.runtime.list).not.toHaveBeenCalled();
    // The map does: the first sample is taken when it comes on screen.
    fireEvent.click(tab('map'));
    await waitFor(() => expect(mockMnemo.runtime.list).toHaveBeenCalledTimes(1));
    expect(mockMnemo.metrics.get).toHaveBeenCalledTimes(1);
  });

  it('starts the sample for the process list alone, with no map on screen', async () => {
    mockMnemo.runtime.list.mockClear();
    show(oldTower());
    fireEvent.click(tab('processes'));
    expect(document.querySelector('[data-panel="map"]')).toBeNull();
    await waitFor(() => expect(mockMnemo.runtime.list).toHaveBeenCalledTimes(1));
  });

  it('takes ONE sample for the map and the process list, so both draw the same reading', async () => {
    const GB = 1024 ** 3;
    mockMnemo.metrics.get.mockClear();
    mockMnemo.runtime.list.mockClear();
    mockMnemo.metrics.get.mockResolvedValueOnce({
      cpuLoad: 0, memUsed: 50, memTotal: 16, memUsedBytes: 8 * GB, memFreeBytes: 8 * GB, tempCpu: null,
      cpuCores: new Array<number>(22).fill(3),
      appProcesses: {
        rows: [{ pid: 22, role: 'main', cpuPercent: 0.2, memBytes: 0.6 * GB, peakMemBytes: 0.7 * GB }],
        chromiumMemBytes: GB, partial: false, sampledAt: 'now',
      },
    });
    // Wide enough for the four panels side by side.
    const wide = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1900);
    try {
      show(oldTower());
      await waitFor(() => expect(document.querySelector('.lt-proc[data-role="main"]')).toBeTruthy());
      expect(document.querySelector('[data-panel="map"]')).toBeTruthy();
      expect(mockMnemo.metrics.get).toHaveBeenCalledTimes(1);
      expect(mockMnemo.runtime.list).toHaveBeenCalledTimes(1);
      const written = translate('devLogs.proc.ofOneCore', { n: 4 });
      expect(document.querySelector('.lt-hub[data-side="main"] .lt-hub-cpu')?.textContent).toBe(written);
      expect(document.querySelector('.lt-proc[data-role="main"] .lt-proc-cost')?.textContent).toContain(written);
    } finally {
      wide.mockRestore();
    }
  });

  it('reads the network journal only once its panel is asked for (doc 284 §12.4)', async () => {
    mockMnemo.egress.read.mockClear();
    show(oldTower());
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
    expect(mockMnemo.egress.read).not.toHaveBeenCalled();
    expect(document.querySelector('[data-panel="egress"]')).toBeNull();

    fireEvent.click(tab('egress'));
    expect(document.querySelector('.lt-panel')?.getAttribute('data-panel')).toBe('egress');
    await waitFor(() => expect(mockMnemo.egress.read).toHaveBeenCalledTimes(1));
    // The same view as Settings, empty journal here.
    expect(await screen.findByTestId('egress-empty')).toBeTruthy();
    // The live map and the internet cut ride on the same read, in the same panel.
    expect(screen.getByTestId('egress-live-map')).toBeTruthy();
    expect(await screen.findByTestId('internet-cut-switch')).toBeTruthy();
    expect(tab('egress').getAttribute('aria-pressed')).toBe('true');

    // Leaving the panel stops its reads: it is not mounted any more.
    fireEvent.click(tab('problems'));
    expect(document.querySelector('[data-panel="egress"]')).toBeNull();
  });

  it('remembers which panel was asked for', () => {
    const { unmount } = show(oldTower());
    fireEvent.click(tab('stream'));
    expect(document.querySelector('.lt-panel')?.getAttribute('data-panel')).toBe('stream');
    unmount();
    show(oldTower());
    expect(document.querySelector('.lt-panel')?.getAttribute('data-panel')).toBe('stream');
  });
});
