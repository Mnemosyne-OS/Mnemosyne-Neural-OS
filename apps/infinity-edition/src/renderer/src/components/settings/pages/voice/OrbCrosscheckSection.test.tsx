// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The orb's double check in Settings › Voice › Orb (doc 207 §11.6): the
 * download is offered with its size, the switch turns it on and off, the
 * notebook opens on the board, and a refusal or an unreadable state is said.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { useI18n } from '../../../../i18n/useI18n';
import { OPEN_ORB_NOTEBOOK_EVENT } from '../../../../lib/orbNotebookDeepLink';
import { OrbCrosscheckSection } from './OrbCrosscheckSection';

type Fn = ReturnType<typeof vi.fn>;
const nb = () => window.mnemo.orbNotebook as unknown as { status: Fn; install: Fn; setEnabled: Fn; remove: Fn };
const stats = { read: 0, flags: 0, labelled: 0, commands: 0, precision: null, kindAgreement: null, shared: 0, days: 0, flagsPerDayMedian: null };
const state = (over: Record<string, unknown>) => ({
  success: true,
  data: { supported: true, ready: false, enabled: false, bytes: 444_767_952, installing: null, threshold: 0.9, stats, hasToken: false, dataset: 'Mnemosyne-OS/orb-intents', ...over },
});

function Section() {
  const { t } = useI18n();
  return <OrbCrosscheckSection t={t} />;
}

describe('OrbCrosscheckSection', () => {
  beforeEach(() => {
    for (const k of ['status', 'install', 'setEnabled', 'remove'] as const) nb()[k].mockReset();
    nb().install.mockResolvedValue({ success: true });
    nb().setEnabled.mockResolvedValue({ success: true });
    nb().remove.mockResolvedValue({ success: true });
  });

  it('offers the download with its size and installs on click', async () => {
    nb().status.mockResolvedValue(state({}));
    render(<Section />);
    const button = await screen.findByRole('button', { name: /^download$/i });
    expect(document.body.textContent).toMatch(/\d+\s*MB to download/);
    expect(screen.queryByRole('switch')).toBeNull();
    fireEvent.click(button);
    await waitFor(() => expect(nb().install).toHaveBeenCalledOnce());
  });

  it('a remount during the download resumes the bar instead of offering a second one', async () => {
    nb().status.mockResolvedValue(state({ installing: { pct: 42 } }));
    render(<Section />);
    await screen.findByText(/downloading… 42 %/i);
    expect(screen.getByRole('button', { name: /downloading/i })).toHaveProperty('disabled', true);
  });

  it('once installed, the switch turns it on, and the hint names the threshold', async () => {
    nb().status.mockResolvedValue(state({ ready: true }));
    render(<Section />);
    const sw = await screen.findByRole('switch');
    expect(sw.getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByRole('button', { name: /^download$/i })).toBeNull();
    fireEvent.click(sw);
    await waitFor(() => expect(nb().setEnabled).toHaveBeenCalledWith(true));

    nb().status.mockResolvedValue(state({ ready: true, enabled: true }));
    render(<Section />);
    await screen.findByText(/at least 90 % confidence/);
  });

  it('switched on, a click turns it off', async () => {
    nb().status.mockResolvedValue(state({ ready: true, enabled: true }));
    render(<Section />);
    const sw = await screen.findByRole('switch');
    expect(sw.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(sw);
    await waitFor(() => expect(nb().setEnabled).toHaveBeenCalledWith(false));
  });

  it('the notebook button asks the board to open the notebook window', async () => {
    nb().status.mockResolvedValue(state({ ready: true }));
    const heard = vi.fn();
    window.addEventListener(OPEN_ORB_NOTEBOOK_EVENT, heard);
    render(<Section />);
    fireEvent.click(await screen.findByRole('button', { name: /open the commands to review/i }));
    expect(heard).toHaveBeenCalledOnce();
    window.removeEventListener(OPEN_ORB_NOTEBOOK_EVENT, heard);
  });

  it('a refused switch is said, never swallowed', async () => {
    nb().status.mockResolvedValue(state({ ready: true }));
    nb().setEnabled.mockResolvedValue({ success: false, error: 'NOT_INSTALLED' });
    render(<Section />);
    fireEvent.click(await screen.findByRole('switch'));
    expect((await screen.findByRole('alert')).textContent).toContain('NOT_INSTALLED');
  });

  it('an unreadable state is said, with a retry that reads again', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    nb().status.mockResolvedValue({ success: false, error: 'BOOM' });
    render(<Section />);
    const retry = await screen.findByRole('button', { name: /retry/i });
    nb().status.mockResolvedValue(state({}));
    fireEvent.click(retry);
    await screen.findByRole('button', { name: /^download$/i });
    quiet.mockRestore();
  });

  it('names the platform limit and offers nothing to download elsewhere', async () => {
    nb().status.mockResolvedValue(state({ supported: false }));
    render(<Section />);
    await screen.findByText(/windows x64 only/i);
    expect(screen.queryByRole('button', { name: /download/i })).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('on but no model installed (a model pinned since): says the model must be downloaded again, above the download', async () => {
    nb().status.mockResolvedValue(state({ enabled: true, ready: false }));
    render(<Section />);
    expect((await screen.findByRole('status')).textContent).toMatch(/turned on, but no model is installed/i);
    expect(screen.getByRole('button', { name: /^download$/i })).toBeTruthy();
  });

  // 2026-11-14 (voix-retirer-modele-verif): « Remove the model » was a grey
  // 13 px bin next to « Open the commands to review », and one click deleted the
  // 440 MB download. It is a named button now, and it asks twice.
  it('removing the model takes two clicks: the first arms the button, the second removes', async () => {
    nb().status.mockResolvedValue(state({ ready: true }));
    render(<Section />);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove the model' }));
    expect(nb().remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm: remove the model' }));
    await waitFor(() => expect(nb().remove).toHaveBeenCalledOnce());
  });

  it('the armed removal falls back after 4 s, and nothing is removed', async () => {
    nb().status.mockResolvedValue(state({ ready: true }));
    render(<Section />);
    const remove = await screen.findByRole('button', { name: 'Remove the model' });
    vi.useFakeTimers();
    try {
      fireEvent.click(remove);
      expect(screen.getByRole('button', { name: 'Confirm: remove the model' })).toBeTruthy();
      act(() => { vi.advanceTimersByTime(4000); });
      expect(screen.getByRole('button', { name: 'Remove the model' })).toBeTruthy();
      expect(nb().remove).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  // Review of the pass, 2026-11-14 (low): one `busy` flag for both calls made
  // « Remove the model » grey out and spin while the switch was being set.
  it('while the switch is being set, the switch says so and « Remove the model » does not spin', async () => {
    nb().status.mockResolvedValue(state({ ready: true }));
    let release!: (v: unknown) => void;
    nb().setEnabled.mockReturnValue(new Promise(res => { release = res; }));
    render(<Section />);
    const sw = await screen.findByRole('switch');
    fireEvent.click(sw);
    await waitFor(() => expect(sw.getAttribute('aria-busy')).toBe('true'));
    const remove = screen.getByTestId('orb-crosscheck-remove');
    expect(remove.querySelector('.mnemo-spin')).toBeNull();
    expect(remove.getAttribute('aria-busy')).toBeNull();
    // A second click on the busy switch sends nothing more.
    fireEvent.click(sw);
    expect(nb().setEnabled).toHaveBeenCalledOnce();
    await act(async () => { release({ success: true }); });
    await waitFor(() => expect(screen.getByRole('switch').getAttribute('aria-busy')).toBeNull());
  });

  it('while the model is being removed, only « Remove the model » spins', async () => {
    nb().status.mockResolvedValue(state({ ready: true }));
    let release!: (v: unknown) => void;
    nb().remove.mockReturnValue(new Promise(res => { release = res; }));
    render(<Section />);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove the model' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm: remove the model' }));
    const remove = screen.getByTestId('orb-crosscheck-remove');
    await waitFor(() => expect(remove.querySelector('.mnemo-spin')).not.toBeNull());
    expect(screen.getByRole('switch').getAttribute('aria-busy')).toBeNull();
    await act(async () => { release({ success: true }); });
  });

  it('the switch is a whole row that says what it turns on, not « On » / « Off »', async () => {
    nb().status.mockResolvedValue(state({ ready: true }));
    render(<Section />);
    const sw = await screen.findByRole('switch');
    expect(sw.textContent).toContain('Reread the unrecognized sentences');
    expect(sw.textContent).toContain('Turn on to list missed commands.');
  });

  it('off and not installed, or downloading: no such line', async () => {
    nb().status.mockResolvedValue(state({ enabled: false, ready: false }));
    const { unmount } = render(<Section />);
    await screen.findByRole('button', { name: /^download$/i });
    expect(document.body.textContent).not.toMatch(/no model is installed/i);
    unmount();
    nb().status.mockResolvedValue(state({ enabled: true, ready: false, installing: { pct: 42 } }));
    render(<Section />);
    await screen.findByText(/downloading… 42 %/i);
    expect(document.body.textContent).not.toMatch(/no model is installed/i);
  });
});
