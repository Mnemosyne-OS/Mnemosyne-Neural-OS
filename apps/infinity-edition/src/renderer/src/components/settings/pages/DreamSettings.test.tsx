// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DreamSettings.test.tsx — two ways this page used to state something nobody
 * measured.
 *
 *  1. A failed `dream:getConfig` left `categories` at `{}`, which every row
 *     reads as OFF — and "all off" is this page's word for PAUSED. So a read
 *     that failed announced that the dream scanner is paused, in the amber it
 *     uses for a real pause.
 *  2. Both switches were optimistic and never put back: `dream:setConfig`
 *     answers `{ success: false }` without throwing, so a refused write left
 *     the row ON over a config that still said OFF. The error card said
 *     something went wrong; the switch said the opposite.
 */
import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';
import { render, screen, cleanup, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DreamSettings from './DreamSettings';

const getConfig = vi.mocked(window.mnemo.dream.getConfig);
const setConfig = vi.mocked(window.mnemo.dream.setConfig);

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const loaded = (categories: Record<string, boolean>) => ({
  success: true,
  data: {
    config: { categories, interpret: { enabled: false, model: 'local', kinds: {}, offer: 'surprising', dailyCap: 20 } },
    categories: { code: ['CODE'], ideas: ['IDEA'] },
  },
}) as never;

describe('DreamSettings', () => {
  it('says PAUSED only when it read a corpus and every category was off', async () => {
    getConfig.mockResolvedValue(loaded({ code: false, ideas: false }));
    render(<DreamSettings />);

    await waitFor(() => expect(screen.getByTestId('dream-corpus-state')).toBeInTheDocument());
    expect(screen.getByTestId('dream-corpus-state')).toHaveTextContent(/paused/i);
  });

  it('does NOT announce PAUSED when the config could not be read', async () => {
    getConfig.mockResolvedValue({ success: false, error: 'CONFIG_UNREADABLE' } as never);
    render(<DreamSettings />);

    await waitFor(() => expect(screen.getByText(/CONFIG_UNREADABLE/)).toBeInTheDocument());
    // The banner is withheld entirely: an empty `categories` is the shape of a
    // failed read, not a measurement of the user's corpus.
    expect(screen.queryByTestId('dream-corpus-state')).not.toBeInTheDocument();
  });

  it('puts a refused category switch back where it was', async () => {
    getConfig.mockResolvedValue(loaded({ code: true, ideas: false }));
    setConfig.mockResolvedValue({ success: false, error: 'WRITE_FAILED' } as never);
    render(<DreamSettings />);
    await waitFor(() => expect(screen.getByTestId('dream-corpus-state')).toBeInTheDocument());

    // `code` was ON and the corpus was therefore not paused. Turning it off is
    // refused, so the page must still not be paused.
    await userEvent.click(screen.getByText('CODE').closest('button')!);

    await waitFor(() => expect(screen.getByText(/WRITE_FAILED/)).toBeInTheDocument());
    expect(screen.getByTestId('dream-corpus-state')).not.toHaveTextContent(/paused/i);
  });

  it('keeps an accepted switch where the finger left it', async () => {
    getConfig.mockResolvedValue(loaded({ code: true, ideas: false }));
    setConfig.mockResolvedValue({ success: true, data: { config: { categories: {} } } } as never);
    render(<DreamSettings />);
    await waitFor(() => expect(screen.getByTestId('dream-corpus-state')).toBeInTheDocument());

    await userEvent.click(screen.getByText('CODE').closest('button')!);

    // Both off now, and nothing refused it: PAUSED is the honest word.
    await waitFor(() => expect(screen.getByTestId('dream-corpus-state')).toHaveTextContent(/paused/i));
  });
});

/**
 * 2026-11-14 audit, DREAM-1: the automatic dream could only be switched off
 * from the board's Dream widget, and its cadence was set nowhere.
 */
describe('DreamSettings — when to dream (DREAM-1)', () => {
  const withAuto = (autoDream: { enabled: boolean; everyHours: number; idleMinutes: number }) => ({
    success: true,
    data: {
      config: {
        categories: { code: true },
        interpret: { enabled: false, model: 'local', kinds: {}, offer: 'surprising', dailyCap: 20 },
        autoDream,
      },
      categories: { code: ['CODE'] },
    },
  }) as never;

  it('switches the automatic dream off, writing that field alone', async () => {
    getConfig.mockResolvedValue(withAuto({ enabled: true, everyHours: 24, idleMinutes: 10 }));
    setConfig.mockResolvedValue({ success: true, data: { config: {} } } as never);
    render(<DreamSettings />);

    const row = await screen.findByRole('button', { name: /Dream automatically/ });
    expect(row).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('spinbutton', { name: /Hours between two dreams/ })).toHaveValue(24);
    await userEvent.click(row);

    await waitFor(() => expect(setConfig).toHaveBeenCalledWith({ categories: {}, autoDream: { enabled: false } }));
    expect(row).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('spinbutton', { name: /Hours between two dreams/ })).not.toBeInTheDocument();
  });

  it('writes the hours typed on Enter, bounded as main bounds them (1 to 168)', async () => {
    getConfig.mockResolvedValue(withAuto({ enabled: true, everyHours: 24, idleMinutes: 10 }));
    setConfig.mockResolvedValue({ success: true, data: { config: {} } } as never);
    render(<DreamSettings />);

    const hours = await screen.findByRole('spinbutton', { name: /Hours between two dreams/ });
    await userEvent.clear(hours);
    await userEvent.type(hours, '500{Enter}');
    await waitFor(() => expect(setConfig).toHaveBeenCalledWith({ categories: {}, autoDream: { everyHours: 168 } }));
    expect(hours).toHaveValue(168);
  });

  it('puts a refused switch back and says why', async () => {
    getConfig.mockResolvedValue(withAuto({ enabled: true, everyHours: 24, idleMinutes: 10 }));
    setConfig.mockResolvedValue({ success: false, error: 'WRITE_FAILED' } as never);
    render(<DreamSettings />);

    const row = await screen.findByRole('button', { name: /Dream automatically/ });
    await userEvent.click(row);
    expect(await screen.findByText(/WRITE_FAILED/)).toBeInTheDocument();
    expect(row).toHaveAttribute('aria-pressed', 'true');
  });

  it('draws no cadence it did not read', async () => {
    getConfig.mockResolvedValue(loaded({ code: true }));
    render(<DreamSettings />);
    await waitFor(() => expect(screen.getByTestId('dream-corpus-state')).toBeInTheDocument());
    expect(screen.queryByTestId('dream-auto')).not.toBeInTheDocument();
  });
});

/**
 * Review of DREAM-1, F1: with Dream State itself off (`config.enabled`), nothing
 * dreams, and the « When to dream » card still showed the automatic dream ON
 * with its hours. The board's widget sends people here to turn it back on.
 */
describe('DreamSettings — Dream State itself off (review F1)', () => {
  const withEngine = (enabled: boolean | undefined) => ({
    success: true,
    data: {
      config: {
        ...(enabled === undefined ? {} : { enabled }),
        categories: { code: true },
        interpret: { enabled: false, model: 'local', kinds: {}, offer: 'surprising', dailyCap: 20 },
        autoDream: { enabled: true, everyHours: 24, idleMinutes: 10 },
      },
      categories: { code: ['CODE'] },
    },
  }) as never;

  it('says Dream State is off; its button writes that field alone, and the start waits for the next launch', async () => {
    getConfig.mockResolvedValue(withEngine(false));
    setConfig.mockResolvedValue({ success: true, data: { config: {}, requiresRestart: true } } as never);
    render(<DreamSettings />);

    const line = await screen.findByTestId('dream-engine');
    expect(line).toHaveTextContent('Dream State is off, so no dream runs.');
    await userEvent.click(within(line).getByRole('button', { name: 'Enable Dream State' }));

    await waitFor(() => expect(setConfig).toHaveBeenCalledWith({ categories: {}, enabled: true }));
    await waitFor(() => expect(screen.getByTestId('dream-engine')).toHaveTextContent('Dream State is on. It starts at the next launch of Mnemosyne OS.'));
    expect(within(screen.getByTestId('dream-engine')).queryByRole('button')).not.toBeInTheDocument();
  });

  it('a refused turn-on says why, and the page still says Dream State is off', async () => {
    getConfig.mockResolvedValue(withEngine(false));
    setConfig.mockResolvedValue({ success: false, error: 'WRITE_FAILED' } as never);
    render(<DreamSettings />);

    await userEvent.click(await screen.findByRole('button', { name: 'Enable Dream State' }));
    expect(await screen.findByText(/WRITE_FAILED/)).toBeInTheDocument();
    expect(screen.getByTestId('dream-engine')).toHaveTextContent('Dream State is off');
  });

  it('on in the config but not running (turned on elsewhere, no restart yet): says it starts at the next launch (doc 169 §11.7)', async () => {
    getConfig.mockResolvedValue({ success: true, data: { ...(withEngine(true) as { data: object }).data, engineRunning: false } } as never);
    render(<DreamSettings />);
    expect(await screen.findByTestId('dream-engine')).toHaveTextContent('Dream State is on. It starts at the next launch of Mnemosyne OS.');
    expect(within(screen.getByTestId('dream-engine')).queryByRole('button')).not.toBeInTheDocument();
  });

  it('a config main could not write is said in words, never as its code', async () => {
    getConfig.mockResolvedValue(withEngine(false));
    setConfig.mockResolvedValue({ success: false, error: 'CONFIG_WRITE_FAILED' } as never);
    render(<DreamSettings />);
    await userEvent.click(await screen.findByRole('button', { name: 'Enable Dream State' }));
    expect(await screen.findByText('The dream settings could not be written to the disk. Nothing changed.')).toBeInTheDocument();
    expect(screen.queryByText(/CONFIG_WRITE_FAILED/)).not.toBeInTheDocument();
  });

  it('says nothing about Dream State when it is on, or when the config did not say', async () => {
    getConfig.mockResolvedValue(withEngine(true));
    const first = render(<DreamSettings />);
    await screen.findByTestId('dream-auto');
    expect(screen.queryByTestId('dream-engine')).not.toBeInTheDocument();
    first.unmount();

    getConfig.mockResolvedValue(withEngine(undefined));
    render(<DreamSettings />);
    await screen.findByTestId('dream-auto');
    expect(screen.queryByTestId('dream-engine')).not.toBeInTheDocument();
  });
});

/**
 * Review of 2026-11-14 (verifier, finding 7): main lays a save over the config
 * it holds (dreamHandlers normalizeConfig), each category, each interpretation
 * field and each kind on its own. The page sent its whole copy of both at every
 * switch, so an interpretation leg the Dream widget changed while the page was
 * open came back with the next category switch.
 */
describe('DreamSettings — writes the field that changed, never its whole copy (review, finding 7)', () => {
  const full = () => ({
    success: true,
    data: {
      config: {
        categories: { code: true, ideas: false },
        interpret: { enabled: true, model: 'cloud', kinds: { bug: true, security: true, refactor: true, insight: false }, offer: 'surprising', dailyCap: 20 },
      },
      categories: { code: ['CODE'], ideas: ['IDEA'] },
    },
  }) as never;

  // jsdom has no scrollIntoView, and CustomSelect (the offer) calls it when its list opens.
  beforeAll(() => {
    Object.defineProperty(Element.prototype, 'scrollIntoView', { value: () => {}, writable: true, configurable: true });
  });

  it('a category switch sends that category alone, and nothing of the interpretation', async () => {
    getConfig.mockResolvedValue(full());
    setConfig.mockResolvedValue({ success: true, data: { config: {} } } as never);
    render(<DreamSettings />);

    await userEvent.click((await screen.findByText('CODE')).closest('button')!);
    await waitFor(() => expect(setConfig).toHaveBeenCalledTimes(1));
    expect(setConfig).toHaveBeenCalledWith({ categories: { code: false } });
  });

  it('an interpretation change sends that field alone: one kind, the offer, the cap, the switch', async () => {
    getConfig.mockResolvedValue(full());
    setConfig.mockResolvedValue({ success: true, data: { config: {} } } as never);
    render(<DreamSettings />);

    await userEvent.click(await screen.findByRole('button', { name: 'Bug' }));
    await waitFor(() => expect(setConfig).toHaveBeenLastCalledWith({ categories: {}, interpret: { kinds: { bug: false } } }));

    await userEvent.click(screen.getByRole('button', { name: 'Most surprising' }));
    await userEvent.click(await screen.findByRole('option', { name: /^Balanced/ }));
    await waitFor(() => expect(setConfig).toHaveBeenLastCalledWith({ categories: {}, interpret: { offer: 'balanced' } }));

    fireEvent.change(screen.getByDisplayValue('20'), { target: { value: '5' } });
    await waitFor(() => expect(setConfig).toHaveBeenLastCalledWith({ categories: {}, interpret: { dailyCap: 5 } }));

    await userEvent.click(screen.getByRole('button', { name: /Enable interpretation/ }));
    await waitFor(() => expect(setConfig).toHaveBeenLastCalledWith({ categories: {}, interpret: { enabled: false } }));
    expect(setConfig).toHaveBeenCalledTimes(4);
  });

  it('a refused interpretation write puts that field back', async () => {
    getConfig.mockResolvedValue(full());
    setConfig.mockResolvedValue({ success: false, error: 'WRITE_FAILED' } as never);
    render(<DreamSettings />);

    await userEvent.click(await screen.findByRole('button', { name: /Enable interpretation/ }));
    expect(await screen.findByText(/WRITE_FAILED/)).toBeInTheDocument();
    // The switch is ON again: the kinds it shows are back on screen.
    expect(screen.getByRole('button', { name: 'Bug' })).toBeInTheDocument();
  });
});

/** DREAM-2: what a category covers was raw ids in 10 px monospace. */
describe('DreamSettings — the spines of a category, by name (DREAM-2)', () => {
  it('names them in the person\'s language, never by their raw id', async () => {
    getConfig.mockResolvedValue({
      success: true,
      data: {
        config: { categories: { reflections: true }, interpret: { enabled: false, model: 'local', kinds: {}, offer: 'surprising', dailyCap: 20 } },
        categories: { reflections: ['DIARY', 'SESSION'] },
      },
    } as never);
    render(<DreamSettings />);
    expect(await screen.findByText('Diary · Session')).toBeInTheDocument();
    expect(screen.queryByText(/DIARY/)).not.toBeInTheDocument();
  });
});
