// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NightTranslateWidget.test.tsx — the morning window (doc 195 §7): the three
 * states, the cost line only for a local pass, the random check, and Apply
 * that writes only after a second click.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('./WidgetShell', () => ({
  default: ({ children, title }: { children: React.ReactNode; title: string }) => (
    <div data-testid="shell" data-title={title}>{children}</div>
  ),
}));

import NightTranslateWidget from './NightTranslateWidget';

const shell = {
  id: 'night-translate', initialX: 0, initialY: 0, zIndex: 1, canvasRef: { current: null }, others: [],
  onFocus: vi.fn(), onClose: vi.fn(), onDragEnd: vi.fn(), onResizeEnd: vi.fn(), onGuide: vi.fn(),
};
const api = () => window.mnemo.i18nNight as unknown as Record<string, ReturnType<typeof vi.fn>>;

const config = { enabled: false, localesDir: 'C:/repo/locales', langs: ['fr'], localModelId: '', startHour: 1, endHour: 6, minIdleMinutes: 20, trialSize: 20, selfCheck: true };
const report = {
  startedAt: 'a', finishedAt: '2026-11-03T05:00:00Z', trial: false, manual: false, model: 'qwen', route: 'local', contextSize: 8192,
  stoppedBy: null, firstPass: true, failures: [], failuresDropped: 0,
  langs: { fr: { work: 3, asked: 3, proposed: 2, flagged: 1, failed: 1, batches: 1, unreadableBatches: 0, selfCheckDisagree: 0, selfCheckUnread: 0 } },
};
const tally = [{ lang: 'fr', pass: 1, flag: 1, pending: 1, accepted: 1, fixed: 0, rejected: 0, keep: 0, applied: 0, flagPending: 1 }];
const prop = (key: string, over: Record<string, unknown> = {}) => ({
  lang: 'fr', key, source: `Save ${key}`, sourceHash: 'h', text: `Enregistrer ${key}`, reason: 'copy', check: 'pass', rules: [], decision: 'pending', at: 'x', ...over,
});
const state = (over: Record<string, unknown> = {}) => ({ success: true, data: { config, running: false, progress: null, report, tally, interrupted: false, model: 'qwen', ...over } });

beforeEach(() => {
  for (const f of Object.values(api())) f.mockReset();
  api().getState!.mockResolvedValue(state());
  api().proposals!.mockResolvedValue({ success: true, data: { total: 1, items: [prop('flagged', { check: 'flag', rules: ['same-as-source'] })] } });
  api().spotCheck!.mockResolvedValue({ success: true, data: { seed: 42, items: [prop('a'), prop('b')] } });
  api().decide!.mockResolvedValue({ success: true, data: { done: ['fr:a'], refused: [] } });
  api().apply!.mockResolvedValue({ success: true, data: { files: ['fr.json'], applied: 1, kept: 0, refused: [] } });
});

describe('NightTranslateWidget', () => {
  it('reads, then shows the pass, its cost and the first-pass warning', async () => {
    render(<NightTranslateWidget {...shell} />);
    expect(screen.getByText('Reading…')).toBeTruthy();
    await screen.findByText('Cost: €0 (local model only)');
    expect(screen.getByText('First pass: changed English cannot be seen yet.')).toBeTruthy();
    expect(screen.getByText('Local model: qwen')).toBeTruthy();
  });

  it('an unreadable state is said', async () => {
    api().getState!.mockResolvedValue({ success: false, error: 'boom' });
    render(<NightTranslateWidget {...shell} />);
    expect((await screen.findByRole('alert')).textContent).toContain('boom');
  });

  it('no cost line for a pass whose road is not local', async () => {
    api().getState!.mockResolvedValue(state({ report: { ...report, route: 'cloud' } }));
    render(<NightTranslateWidget {...shell} />);
    await screen.findByText('Proposed');
    expect(screen.queryByText('Cost: €0 (local model only)')).toBeNull();
  });

  it('the tokens spared are an estimate that says so; no count = no line, never « 0 »', async () => {
    api().getState!.mockResolvedValue(state({ savedTokens: 250 }));
    const { unmount } = render(<NightTranslateWidget {...shell} />);
    await screen.findByText('≈ 250 agent tokens spared (estimate: 4 characters per token)');
    unmount();
    api().getState!.mockResolvedValue(state({ savedTokens: null }));
    render(<NightTranslateWidget {...shell} />);
    await screen.findByText('Proposed');
    expect(screen.queryByText(/tokens spared/)).toBeNull();
  });

  it('no local model: the trial is off and the reason is said', async () => {
    api().getState!.mockResolvedValue(state({ model: null }));
    render(<NightTranslateWidget {...shell} />);
    await screen.findByText(/never falls back to the cloud/);
    expect((screen.getByText('Trial (20 strings)') as HTMLButtonElement).disabled).toBe(true);
  });

  it('the trial is a trial', async () => {
    api().run!.mockResolvedValue({ success: true, data: { started: true } });
    render(<NightTranslateWidget {...shell} />);
    fireEvent.click(await screen.findByText('Trial (20 strings)'));
    await waitFor(() => expect(api().run).toHaveBeenCalledWith({ trial: true }));
  });

  it('the random check draws, and an accepted pair leaves the draw', async () => {
    render(<NightTranslateWidget {...shell} />);
    fireEvent.click(await screen.findByText('Draw 5'));
    await screen.findByText('Draw #42');
    expect(screen.getByText('Enregistrer a')).toBeTruthy();
    // The draw sits above the flagged list: its first pair is the first Accept.
    fireEvent.click(screen.getAllByText('Accept')[0]!);
    await waitFor(() => expect(api().decide).toHaveBeenCalledWith([{ lang: 'fr', key: 'a', decision: 'accepted' }]));
    await waitFor(() => expect(screen.queryByText('Enregistrer a')).toBeNull());
    expect(screen.getByText('Enregistrer b')).toBeTruthy();
  });

  it('a fix sends the edited text, and a refused fix is said', async () => {
    api().decide!.mockResolvedValue({ success: true, data: { done: [], refused: [{ id: 'fr:a', why: 'check:placeholders' }] } });
    render(<NightTranslateWidget {...shell} />);
    fireEvent.click(await screen.findByText('Draw 5'));
    await screen.findByText('Enregistrer a');
    fireEvent.click(screen.getAllByText('Fix')[0]!);
    fireEvent.change(screen.getByDisplayValue('Enregistrer a'), { target: { value: 'Sauver a' } });
    fireEvent.click(screen.getByText('Save the fix'));
    await waitFor(() => expect(api().decide).toHaveBeenCalledWith([{ lang: 'fr', key: 'a', decision: 'fixed', fixedText: 'Sauver a' }]));
    await screen.findByText('Fix refused: check:placeholders');
  });

  it('Apply writes only after the confirmation', async () => {
    render(<NightTranslateWidget {...shell} />);
    fireEvent.click(await screen.findByText('Apply 1'));
    expect(api().apply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Write them'));
    await waitFor(() => expect(api().apply).toHaveBeenCalledTimes(1));
    await screen.findByText(/1 written into 1 file/);
  });

  it('« keep » is offered only on a string kept identical', async () => {
    render(<NightTranslateWidget {...shell} />);
    await screen.findByText('Enregistrer flagged');
    expect(screen.getAllByText('Keep as is')).toHaveLength(1);
    fireEvent.click(screen.getByText('Draw 5'));
    await screen.findByText('Enregistrer a');
    expect(screen.getAllByText('Keep as is')).toHaveLength(1);
  });
});
