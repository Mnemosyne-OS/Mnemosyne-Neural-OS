// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ResetSettings.test.tsx — the factory wipe, when it does not start.
 *
 * `system:factoryWipe` is an `ipcMain.handle`: it catches its own throw and
 * answers `{ success: false, error }`. The page awaited it inside a try/catch,
 * so the ONE path that can actually fail — a marker file it could not write —
 * was the one path nothing was watching: the button stayed on "Erasing — the
 * app will restart…" for as long as the page was open, over a wipe that never
 * began.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import ResetSettings from './ResetSettings';
import { setLang } from '../../../i18n/useI18n';
import de from '../../../i18n/locales/de.json';

const factoryWipe = vi.mocked(window.mnemo.system.factoryWipe);

afterEach(() => { cleanup(); vi.clearAllMocks(); });

/**
 * Types the confirmation word and presses the wipe button.
 *
 * The word is read off the field's own placeholder rather than hardcoded: a
 * literal this build no longer uses would arm nothing, the button would stay
 * disabled, and the assertions below would be measuring a click that never
 * happened.
 */
async function arm(): Promise<HTMLElement> {
  const user = userEvent.setup();
  const field = screen.getByRole('textbox');
  const word = field.getAttribute('placeholder') ?? '';
  expect(word.length).toBeGreaterThan(0);
  await user.type(field, word);
  const button = screen.getByRole('button', { name: /Erase everything/i });
  expect(button).not.toBeDisabled();
  await user.click(button);
  return button;
}

describe('ResetSettings — factory wipe', () => {
  it('says why the wipe did not start, instead of erasing forever', async () => {
    factoryWipe.mockResolvedValue({ success: false, error: 'EPERM: marker not writable' });
    render(<ResetSettings />);

    await arm();

    expect(factoryWipe).toHaveBeenCalledTimes(1);
    // The reason, verbatim. A wipe that will not start is exactly when the code
    // matters most, so it sits next to the sentence rather than being flattened.
    await waitFor(() =>
      expect(screen.getByTestId('wipe-error')).toHaveTextContent('EPERM: marker not writable'));
  });

  it('leaves the button usable again after a refusal', async () => {
    factoryWipe.mockResolvedValue({ success: false, error: 'NOPE' });
    render(<ResetSettings />);

    const button = await arm();

    await waitFor(() => expect(screen.getByTestId('wipe-error')).toBeInTheDocument());
    // The old code left `wiping` true forever, which disabled the only control
    // on the page and froze "Erasing…" on it.
    expect(button).not.toBeDisabled();
    expect(button).toHaveTextContent(/Erase everything/i);
  });

  it('says "it failed without saying why" rather than a blank, when there is no reason', async () => {
    factoryWipe.mockResolvedValue({ success: false });
    render(<ResetSettings />);

    await arm();

    await waitFor(() => expect(screen.getByTestId('wipe-error')).toBeInTheDocument());
    expect(screen.getByTestId('wipe-error').textContent?.trim().length).toBeGreaterThan(10);
  });

  it('says nothing when the wipe was accepted — the app is about to exit', async () => {
    factoryWipe.mockResolvedValue({ success: true });
    render(<ResetSettings />);

    await arm();

    expect(factoryWipe).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('wipe-error')).not.toBeInTheDocument();
  });
});

/**
 * The word to type is the ACTIVE locale's, never a literal: a German install
 * read "ERASE" (and Russian "Эраз") until the release i18n sweep, and nothing
 * held the comparison to the locale. Typing the English word in German must
 * leave the button disabled; typing the German word must arm it.
 */
describe('ResetSettings — the confirmation word follows the language', () => {
  afterEach(() => { act(() => setLang('en')); });

  it('in German, ERASE arms nothing and LÖSCHEN arms the wipe', async () => {
    act(() => setLang('de'));
    render(<ResetSettings />);
    const user = userEvent.setup();
    const field = screen.getByRole('textbox');
    expect(field.getAttribute('placeholder')).toBe(de.reset.wipeConfirmWord);
    const button = screen.getByRole('button', { name: de.reset.wipeButton });

    await user.type(field, 'ERASE');
    expect(button).toBeDisabled();

    await user.clear(field);
    await user.type(field, de.reset.wipeConfirmWord.toLowerCase());
    expect(button).not.toBeDisabled();
  });
});
