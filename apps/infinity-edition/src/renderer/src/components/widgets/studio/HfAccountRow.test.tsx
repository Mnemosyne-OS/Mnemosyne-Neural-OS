// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * HfAccountRow.test.tsx — the door to a gated repo, and the four ways it lies
 * if nobody watches it (doc 90).
 *
 * What is pinned here is not the layout. It is that:
 *   - a network we could not reach never reads as a refused token;
 *   - a machine whose keyring seals with a public key SAYS so, and a machine we
 *     could not read does not get accused of it;
 *   - the field is emptied on success, so no credential is left in the DOM;
 *   - the three paste mistakes stay three sentences.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup, waitFor } from '@testing-library/react';
import HfAccountRow from './HfAccountRow';
import { mockMnemo } from '../../../../../test/setup';
import type { HfState } from './localModels';

const DISCONNECTED: HfState = {
  present: false, savedAt: null, seal: 'sealed',
  tokenUrl: 'https://huggingface.co/settings/tokens',
};
const CONNECTED: HfState = { ...DISCONNECTED, present: true, savedAt: 1_700_000_000_000 };

async function mount(hf: HfState = DISCONNECTED, onChanged = () => {}) {
  await act(async () => { render(<HfAccountRow hf={hf} onChanged={onChanged} />); });
}

/** Types a token into the field and presses Connect. */
async function connectWith(value: string) {
  const field = screen.getByLabelText('Hugging Face account');
  fireEvent.change(field, { target: { value } });
  await act(async () => { fireEvent.click(screen.getByText('Connect')); });
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('before anyone is connected', () => {
  it('says why it is asking, before it asks', async () => {
    await mount();
    expect(screen.getByText(/accept the licence on the vendor's page/i)).toBeTruthy();
  });

  it('asks for a READ token by name', async () => {
    // Hugging Face will issue one with write access to the user's own repos,
    // and nothing here needs that.
    await mount();
    expect(screen.getByText(/read token is enough/i)).toBeTruthy();
  });

  it('opens the token page through the shell, never by navigating itself', async () => {
    await mount();
    await act(async () => { fireEvent.click(screen.getByText('Create a read token')); });
    expect(mockMnemo.openExternal).toHaveBeenCalledWith(DISCONNECTED.tokenUrl);
  });

  it('will not submit an empty field', async () => {
    await mount();
    expect((screen.getByText('Connect') as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('connecting', () => {
  it('reports the account the token belongs to', async () => {
    mockMnemo.hf.setToken.mockResolvedValue({
      success: true,
      data: { present: true, savedAt: 1, seal: 'sealed', warning: null, verdict: 'valid', account: 'tony' },
    });
    await mount();
    await connectWith('hf_good');
    await waitFor(() => expect(screen.getByText('Connected as tony')).toBeTruthy());
  });

  it('empties the field on success', async () => {
    // A token left sitting in a DOM node is a credential in a process that
    // renders web content.
    mockMnemo.hf.setToken.mockResolvedValue({
      success: true,
      data: { present: true, savedAt: 1, seal: 'sealed', warning: null, verdict: 'valid', account: 'tony' },
    });
    await mount();
    await connectWith('hf_good');
    await waitFor(() => {
      expect((screen.getByLabelText('Hugging Face account') as HTMLInputElement).value).toBe('');
    });
  });

  it('does NOT call an unreachable check a refusal', async () => {
    // 🚨 The one that matters. An offline laptop and a revoked token produce
    // the same blank, and they mean opposite things.
    mockMnemo.hf.setToken.mockResolvedValue({
      success: true,
      data: { present: true, savedAt: 1, seal: 'sealed', warning: null, verdict: 'unreachable', account: null },
    });
    await mount();
    await connectWith('hf_maybe');
    await waitFor(() => expect(screen.getByText(/saved but untested/i)).toBeTruthy());
    expect(screen.queryByText(/refused this token/i)).toBeNull();
  });

  it('says plainly when Hugging Face refused the token', async () => {
    mockMnemo.hf.setToken.mockResolvedValue({
      success: true,
      data: { present: true, savedAt: 1, seal: 'sealed', warning: null, verdict: 'rejected', account: null },
    });
    await mount();
    await connectWith('hf_stale');
    await waitFor(() => expect(screen.getByText(/refused this token/i)).toBeTruthy());
  });

  it('warns about an odd-looking token without pretending it failed', async () => {
    mockMnemo.hf.setToken.mockResolvedValue({
      success: true,
      data: { present: true, savedAt: 1, seal: 'sealed', warning: 'UNEXPECTED_PREFIX', verdict: 'valid', account: 'tony' },
    });
    await mount();
    await connectWith('api_odd');
    await waitFor(() => expect(screen.getByText(/normally starts with hf_/i)).toBeTruthy());
  });

  it.each([
    ['EMPTY', /paste a token first/i],
    ['HAS_WHITESPACE', /space or a line break/i],
    ['LOOKS_LIKE_URL', /web address, not a token/i],
    ['SEAL_REFUSED', /refused to store the token safely/i],
  ])('gives %s its own sentence', async (error, sentence) => {
    mockMnemo.hf.setToken.mockResolvedValue({ success: false, error });
    await mount();
    await connectWith('whatever');
    await waitFor(() => expect(screen.getByText(sentence)).toBeTruthy());
  });

  it('tells the panel to re-read, so gated rows stop being disabled', async () => {
    const onChanged = vi.fn();
    mockMnemo.hf.setToken.mockResolvedValue({
      success: true,
      data: { present: true, savedAt: 1, seal: 'sealed', warning: null, verdict: 'valid', account: 'tony' },
    });
    await mount(DISCONNECTED, onChanged);
    await connectWith('hf_good');
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });
});

describe('once connected', () => {
  it('offers to re-check and to disconnect, and stops asking for a token', async () => {
    await mount(CONNECTED);
    expect(screen.getByText('Check')).toBeTruthy();
    expect(screen.getByText('Disconnect')).toBeTruthy();
    expect(screen.queryByLabelText('Hugging Face account')).toBeNull();
  });

  it('forgets the token and tells the panel', async () => {
    const onChanged = vi.fn();
    await mount(CONNECTED, onChanged);
    await act(async () => { fireEvent.click(screen.getByText('Disconnect')); });
    expect(mockMnemo.hf.clearToken).toHaveBeenCalled();
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });
});

describe('how this machine protects it', () => {
  it('SAYS when the keyring seals with a publicly known key', async () => {
    await mount({ ...CONNECTED, seal: 'plaintext' });
    expect(screen.getByText(/publicly known/i)).toBeTruthy();
  });

  it('does not accuse a machine whose backend it could not read', async () => {
    // 🚨 'unknown' is "we did not look", not "it is in the clear". Printing the
    // warning for it puts an accusation on screen about a machine nobody
    // measured.
    await mount({ ...CONNECTED, seal: 'unknown' });
    expect(screen.queryByText(/publicly known/i)).toBeNull();
  });

  it('stays quiet on a properly sealed machine', async () => {
    await mount(CONNECTED);
    expect(screen.queryByText(/publicly known/i)).toBeNull();
  });
});
