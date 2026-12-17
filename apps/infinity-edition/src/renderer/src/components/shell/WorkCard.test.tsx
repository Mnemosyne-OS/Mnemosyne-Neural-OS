// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WorkCard — mounted on the real hook, driven by the real channels.
 *
 * The wiring is the thing under test, not the pieces: every piece of the todo
 * canvas was correct once and nobody had exercised the CABLE, so the field
 * report said "does not work" while the suite was green.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';

const h = vi.hoisted(() => ({ chime: vi.fn(() => true) }));
vi.mock('../widgets/todo/todoChime', () => ({ playCheerChime: h.chime }));
const chime = h.chime;
vi.mock('../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k }),
}));

import WorkCard from './WorkCard';
import { WORK_PREFS_KEY } from './workCardModel';
import { reloadWorkPrefs } from './workCardPrefsStore';
import { startSimulation, stopSimulation } from '../../lib/devWorkSimulator';

type Cb = (e: Record<string, unknown>) => void;
let wave: Cb;
let index: Cb;

beforeEach(() => {
  vi.useFakeTimers();
  chime.mockClear();
  localStorage.clear();
  // The prefs live in a module store now, so they survive `localStorage.clear()`
  // — the first case in this file would otherwise decide the value for every
  // case after it, which is a green that depends on the order they happen to
  // run in.
  reloadWorkPrefs();
  (window as unknown as { mnemo: unknown }).mnemo = {
    docwatch: { onWave: (cb: Cb) => { wave = cb; return vi.fn(); } },
    theia: { onIndexProgress: (cb: Cb) => { index = cb; return vi.fn(); } },
    ocr: { onProgress: () => vi.fn() },
    activity: { on: () => vi.fn() },
  };
});
afterEach(() => { vi.useRealTimers(); });

const running = (over: Record<string, unknown> = {}) => ({
  kind: 'progress', vaultId: 'v1', vaultName: 'Cours', status: 'running',
  fileCount: 100, processed: 10, errors: 0, ratePerMin: 12, etaSeconds: 1080, ...over,
});

describe('WorkCard — while the orb is in a conversation (Tony, 2026-11-24)', () => {
  it('says the work waits for the end of the conversation, not that it runs', async () => {
    let push: (s: { holders?: string[] }) => void = () => {};
    (window as unknown as { mnemo: Record<string, unknown> }).mnemo.model = {
      onEmbedState: (cb: (s: { holders?: string[] }) => void) => { push = cb; return vi.fn(); },
      embedState: async () => ({ success: true, data: { holders: [] } }),
    };
    render(<WorkCard />);
    act(() => { wave(running()); });
    expect(screen.getByText('work.title')).toBeTruthy();

    act(() => { push({ holders: ['voice'] }); });
    expect(screen.getByText('work.voiceWaitTitle')).toBeTruthy();
    expect(screen.getByText(/work\.voiceWaitResume/)).toBeTruthy();
    expect(screen.getByTestId('work-voice-wait')).toBeTruthy();
    expect(screen.queryByText(/~ 18 min/)).toBeNull();

    act(() => { push({ holders: [] }); });
    expect(screen.getByText('work.title')).toBeTruthy();
    expect(screen.queryByTestId('work-voice-wait')).toBeNull();
  });

  it('the arcade\'s pause alone is not a conversation', () => {
    let push: (s: { holders?: string[] }) => void = () => {};
    (window as unknown as { mnemo: Record<string, unknown> }).mnemo.model = {
      onEmbedState: (cb: (s: { holders?: string[] }) => void) => { push = cb; return vi.fn(); },
      embedState: async () => ({ success: true, data: { holders: [] } }),
    };
    render(<WorkCard />);
    act(() => { wave(running()); });
    act(() => { push({ holders: ['arcade'] }); });
    expect(screen.queryByText('work.voiceWaitTitle')).toBeNull();
  });
});

describe('WorkCard', () => {
  it('shows nothing at all while the machine is idle', () => {
    render(<WorkCard />);
    expect(screen.queryByTestId('work-card')).toBeNull();
  });

  it('appears with no question asked, which is the whole point', () => {
    // An auto-started wave and the image index pass never ask anything. They
    // were the silent cases.
    render(<WorkCard />);
    act(() => { index({ vaultName: 'CERAMIK', derived: 2, failed: 0, done: 2, total: 20 }); });

    expect(screen.getByTestId('work-card')).toBeTruthy();
  });

  it('gives the measured remaining time, marked as an estimate', () => {
    render(<WorkCard />);
    act(() => { wave(running()); });

    // 1080 s of measured rate → "~ 18 min", the number Tony asked for.
    expect(screen.getByText(/~ 18 min/)).toBeTruthy();
  });

  it('marks the total as a floor when something runs unmeasured beside it', () => {
    render(<WorkCard />);
    act(() => { wave(running()); });
    act(() => { index({ vaultName: 'CERAMIK', derived: 1, failed: 0, done: 1, total: 9 }); });

    expect(screen.getByText(/≥ 18 min/)).toBeTruthy();
  });

  it('says it is estimating rather than printing a zero', () => {
    render(<WorkCard />);
    act(() => { index({ vaultName: 'CERAMIK', derived: 0, failed: 0, done: 0, total: 0 }); });

    expect(screen.getByText(/work\.estimating/)).toBeTruthy();
    expect(screen.queryByText(/0 s|0 min/)).toBeNull();
  });

  it('draws a sweep, not a bar, for a job with no census', () => {
    render(<WorkCard />);
    act(() => { index({ vaultName: 'CERAMIK', derived: 0, failed: 0, done: 0, total: 0 }); });

    expect(screen.getByTestId('sweep')).toBeTruthy();
    expect(screen.queryByTestId('bar')).toBeNull();
  });

  it('draws a real bar when there is a census behind it', () => {
    render(<WorkCard />);
    act(() => { wave(running({ processed: 25, fileCount: 100 })); });

    expect(screen.getByTestId('bar').style.width).toBe('25%');
  });

  it('holds one row per concurrent job', () => {
    render(<WorkCard />);
    act(() => { wave(running()); });
    act(() => { wave(running({ vaultId: 'v2', vaultName: 'Notes' })); });
    act(() => { index({ vaultName: 'CERAMIK', derived: 1, failed: 0, done: 1, total: 9 }); });

    expect(screen.getAllByTestId(/bar|sweep/)).toHaveLength(3);
  });

  it('folds itself once it has had time to be read', () => {
    render(<WorkCard />);
    act(() => { wave(running()); });
    expect(screen.getByTestId('bar')).toBeTruthy();

    act(() => { vi.advanceTimersByTime(7000); });

    // The header stays; the detail folds away rather than sitting across the
    // top of the screen for eighteen minutes.
    expect(screen.queryByTestId('bar')).toBeNull();
    expect(screen.getByTestId('work-card')).toBeTruthy();
  });

  it('stays open when the human pinned it', () => {
    localStorage.setItem(WORK_PREFS_KEY, JSON.stringify({ pinned: true, notify: false }));
    render(<WorkCard />);
    act(() => { wave(running()); });
    act(() => { vi.advanceTimersByTime(7000); });

    expect(screen.getByTestId('bar')).toBeTruthy();
  });

  it('rings with the To-do chime when the work finishes, if asked', () => {
    localStorage.setItem(WORK_PREFS_KEY, JSON.stringify({ pinned: false, notify: true }));
    render(<WorkCard />);
    act(() => { wave(running()); });
    expect(chime).not.toHaveBeenCalled();

    act(() => { wave(running({ kind: 'completed', status: 'completed' })); });

    expect(chime).toHaveBeenCalledTimes(1);
  });

  it('stays silent when nobody asked for a bell', () => {
    render(<WorkCard />);
    act(() => { wave(running()); });
    act(() => { wave(running({ kind: 'completed', status: 'completed' })); });

    expect(chime).not.toHaveBeenCalled();
  });

  it('does not ring for an app that simply opened with nothing to do', () => {
    localStorage.setItem(WORK_PREFS_KEY, JSON.stringify({ pinned: false, notify: true }));
    render(<WorkCard />);

    expect(chime).not.toHaveBeenCalled();
  });

  /**
   * A simulated row must be tellable from a measured one at a glance. The card
   * is the one place in the app built to be trusted about where its numbers
   * come from.
   */
  it('marks a simulated row on screen', () => {
    render(<WorkCard />);
    act(() => { wave(running()); });
    expect(screen.queryByTestId('simulated-tag')).toBeNull();

    act(() => { startSimulation({ files: 500, withIndexPass: false }); });

    expect(screen.getByTestId('simulated-tag')).toBeTruthy();
    act(() => { stopSimulation(); });
  });

  it('keeps real rows beside simulated ones, and drops only the simulated', () => {
    render(<WorkCard />);
    act(() => { wave(running()); });
    act(() => { startSimulation({ files: 500, withIndexPass: false }); });
    expect(screen.getAllByTestId(/bar|sweep/)).toHaveLength(2);

    act(() => { stopSimulation(); });

    // The measured wave survives its neighbour being switched off.
    expect(screen.getAllByTestId(/bar|sweep/)).toHaveLength(1);
    expect(screen.queryByTestId('simulated-tag')).toBeNull();
  });

  it('remembers the bell across sessions', () => {
    render(<WorkCard />);
    act(() => { wave(running()); });
    act(() => { screen.getByLabelText('work.notifyOn').click(); });

    expect(JSON.parse(localStorage.getItem(WORK_PREFS_KEY)!)).toMatchObject({ notify: true });
  });
});

/**
 * The two smaller shapes, asked for from the field on 2026-09-06 alongside the
 * drag: "faudrait vraiment un mode mini et un mode ancrage sur le header".
 */
describe('WorkCard — the shape the human chose', () => {
  const start = () => {
    render(<WorkCard />);
    act(() => { wave(running()); });
  };

  it('folds to one line, with one bar, when asked to be compact', () => {
    start();
    act(() => { fireEvent.click(screen.getByTestId('work-mini-toggle')); });

    const card = screen.getByTestId('work-card');
    expect(card.getAttribute('data-form')).toBe('mini');
    // The per-job rows are what the pill trades away; the count and the
    // remaining time are what it keeps, because they are what anyone looks for.
    expect(card.textContent).not.toContain('work.kind.ingest');
    expect(card.textContent).toContain('work.tasks');
    expect(screen.getByTestId('bar')).toBeTruthy();
  });

  it('remembers the shape across a remount', () => {
    start();
    act(() => { fireEvent.click(screen.getByTestId('work-mini-toggle')); });
    expect(JSON.parse(localStorage.getItem(WORK_PREFS_KEY) as string).mini).toBe(true);
  });

  /**
   * 🚨 Anchored, the card is not merely hidden: it holds no listener either.
   * Hooks run before a component may decide to render nothing, so the readout
   * would otherwise do the whole wave's work twice — once for a surface nobody
   * can see. Same defect doc 63 §13.10 names for the retired beta HUD.
   */
  it('vanishes AND unsubscribes when it is docked in the header', () => {
    start();
    expect(screen.getByTestId('work-card')).toBeTruthy();

    act(() => { fireEvent.click(screen.getByTestId('work-anchor-toggle')); });

    expect(screen.queryByTestId('work-card')).toBeNull();
    // Nothing arriving on the channels can bring it back while it is docked.
    act(() => { wave(running({ processed: 80 })); });
    expect(screen.queryByTestId('work-card')).toBeNull();
  });

  /**
   * 🚨 Moving the readout is not the work ending. Both readouts are mounted and
   * exactly one subscribes, so the one being switched off watches its task list
   * go empty — and rang the "it's finished" chime over an ingest that was still
   * running. An app announcing an end nobody observed is the single thing this
   * card exists not to do.
   */
  it('does not ring when the human moves it mid-wave', () => {
    localStorage.setItem(WORK_PREFS_KEY, JSON.stringify({ notify: true }));
    reloadWorkPrefs();
    start();
    expect(chime).not.toHaveBeenCalled();

    act(() => { fireEvent.click(screen.getByTestId('work-anchor-toggle')); });

    expect(screen.queryByTestId('work-card')).toBeNull();
    expect(chime).not.toHaveBeenCalled();
  });

  /** The compact form keeps the same refusal the full one has. */
  it('shows the sweep, not a bar, when one job has no census', () => {
    start();
    act(() => { fireEvent.click(screen.getByTestId('work-mini-toggle')); });
    act(() => { index({ vaultName: 'CERAMIK', derived: 1, failed: 0, done: 3, total: 0 }); });

    expect(screen.getByTestId('sweep')).toBeTruthy();
    expect(screen.queryByTestId('bar')).toBeNull();
  });
});

/**
 * Field, 2026-10-21: "Images des documents 3/3, estimation en cours" for
 * minutes, with nothing saying what was read and no way to stop it.
 */
describe('WorkCard — the document-image catch-up', () => {
  let doc: Cb;
  let cancel: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    cancel = vi.fn().mockResolvedValue({ success: true, data: { running: true } });
    const m = (window as unknown as { mnemo: { theia: Record<string, unknown> } }).mnemo;
    m.theia = { ...m.theia, onDocImageProgress: (cb: Cb) => { doc = cb; return vi.fn(); }, cancelDocImages: cancel };
  });

  it('names the vault and the document being read', () => {
    render(<WorkCard />);
    act(() => { doc({ done: 1, total: 5, ingested: 0, vault: 'Cours', document: 'Chapitre 3.docx' }); });
    expect(screen.getByText(/Cours · Chapitre 3\.docx/)).toBeTruthy();
  });

  it('says how long it has been running when nothing can estimate', () => {
    render(<WorkCard />);
    act(() => { doc({ done: 1, total: 5, ingested: 0, vault: 'Cours', document: 'a.docx' }); });
    expect(screen.queryByText(/work\.runningFor/)).toBeNull();   // too early to matter
    act(() => { vi.advanceTimersByTime(125_000); });
    expect(screen.getByText(/work\.estimating · work\.runningFor/)).toBeTruthy();
  });

  it('stops the pass from its own row, and says it is stopping', async () => {
    render(<WorkCard />);
    act(() => { doc({ done: 1, total: 5, ingested: 0, vault: 'Cours', document: 'a.docx' }); });
    await act(async () => { fireEvent.click(screen.getByTestId('work-cancel')); });
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('work-cancel-state').textContent).toBe('work.cancelling');
    // The close removes the row, cancelled or not.
    act(() => { doc({ done: 1, total: 5, ingested: 0, finished: true, cancelled: true }); });
    expect(screen.queryByTestId('work-card')).toBeNull();
  });

  it('says so when the stop is refused', async () => {
    cancel.mockResolvedValue({ success: false, error: 'NO_ENGINE' });
    render(<WorkCard />);
    act(() => { doc({ done: 1, total: 5, ingested: 0, vault: 'Cours', document: 'a.docx' }); });
    await act(async () => { fireEvent.click(screen.getByTestId('work-cancel')); });
    expect(screen.getByTestId('work-cancel-state').textContent).toBe('work.cancelFailed');
  });

  it('offers no stop on a row that cannot honour it', () => {
    render(<WorkCard />);
    act(() => { index({ vaultName: 'CERAMIK', derived: 1, failed: 0, done: 1, total: 9 }); });
    expect(screen.queryByTestId('work-cancel')).toBeNull();
  });
});

describe('WorkCard — the slow lane', () => {
  let accelerate: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    accelerate = vi.fn().mockResolvedValue({ success: true, accelerated: true });
    const m = (window as unknown as { mnemo: { docwatch: Record<string, unknown> } }).mnemo;
    m.docwatch = { ...m.docwatch, accelerateWave: accelerate };
  });

  it('wears a badge and offers « Fast » on a slowed-down wave', async () => {
    render(<WorkCard />);
    act(() => { wave(running({ status: 'throttled' })); });
    expect(screen.getByTestId('work-throttled-badge').textContent).toContain('work.throttled');
    await act(async () => { fireEvent.click(screen.getByTestId('work-go-fast')); });
    expect(accelerate).toHaveBeenCalledWith('v1');
    // The engine answers with a running wave: badge and button go.
    act(() => { wave(running({ status: 'running' })); });
    expect(screen.queryByTestId('work-throttled-badge')).toBeNull();
    expect(screen.queryByTestId('work-go-fast')).toBeNull();
  });

  it('says so when the switch is refused', async () => {
    accelerate.mockResolvedValue({ success: false, error: 'NO_ENGINE' });
    render(<WorkCard />);
    act(() => { wave(running({ status: 'throttled' })); });
    await act(async () => { fireEvent.click(screen.getByTestId('work-go-fast')); });
    expect(screen.getByTestId('work-go-fast-failed').textContent).toBe('work.goFastFailed');
  });

  it('offers nothing on a wave already at full speed', () => {
    render(<WorkCard />);
    act(() => { wave(running()); });
    expect(screen.queryByTestId('work-throttled-badge')).toBeNull();
    expect(screen.queryByTestId('work-go-fast')).toBeNull();
  });

  it('keeps the slow lane visible in the head once the card folds', () => {
    render(<WorkCard />);
    act(() => { wave(running({ status: 'throttled' })); });
    expect(screen.queryByTestId('work-throttled-head')).toBeNull();   // rows show it
    act(() => { vi.advanceTimersByTime(7_000); });
    expect(screen.getByTestId('work-throttled-head')).toBeTruthy();
  });
});
