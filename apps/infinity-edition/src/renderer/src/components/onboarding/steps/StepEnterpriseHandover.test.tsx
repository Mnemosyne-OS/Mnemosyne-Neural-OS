// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepEnterpriseHandover.test.tsx — the claim, and the three ways it must not
 * appear.
 *
 * The model next door already pins what the facts ARE. What is pinned here is
 * the screen refusing to draw the green sentence from anything less than a
 * measured fact, because that sentence is the one a compliance officer will
 * repeat, and the app would be the source they are quoting.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import StepEnterpriseHandover from './StepEnterpriseHandover';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));

const getConfig = vi.fn();
const status = vi.fn();

function bridge() {
  Object.defineProperty(window, 'mnemo', {
    configurable: true,
    value: { model: { getConfig }, vaultEncryption: { status } },
  });
}

beforeEach(() => {
  getConfig.mockReset();
  status.mockReset();
  status.mockResolvedValue({ success: true, data: { armed: false } });
  bridge();
});

afterEach(() => cleanup());

const mount = (llmModel = 'selfhosted') =>
  render(<StepEnterpriseHandover profile={{ llmModel }} onNext={vi.fn()} />);

describe('StepEnterpriseHandover', () => {
  it('says it is reading before it says anything else', () => {
    // Rule 11's third state. A summary that appears fully formed after a silent
    // pause reads as a page that was written in advance rather than measured.
    getConfig.mockReturnValue(new Promise(() => { /* never settles */ }));
    mount();
    expect(screen.getByTestId('handover-loading')).toBeTruthy();
    expect(screen.queryByTestId('handover-claim')).toBeNull();
  });

  it('draws the claim when the embedder was MEASURED to be local', async () => {
    getConfig.mockResolvedValue({ dualEmbedding: { primary: { provider: 'local-transformers' } } });
    mount();
    await waitFor(() => expect(screen.getByTestId('handover-claim')).toBeTruthy());
  });

  it('never draws it when the configuration could not be read', async () => {
    // 🚨 The failure this whole screen has to survive.
    getConfig.mockRejectedValue(new Error('bridge down'));
    mount();
    await waitFor(() => expect(screen.getByTestId('handover-read-failed')).toBeTruthy());
    expect(screen.queryByTestId('handover-claim')).toBeNull();
  });

  it('never draws it when the corpus is embedded by a vendor', async () => {
    getConfig.mockResolvedValue({ dualEmbedding: { primary: { provider: 'vertex' } } });
    mount();
    await waitFor(() => expect(screen.queryByTestId('handover-row-onboarding.handover.corpus.label')).toBeTruthy());
    expect(screen.queryByTestId('handover-claim')).toBeNull();
  });

  it('still reports the other rows when only the encryption status is missing', async () => {
    // One dead call must not blank the screen.
    getConfig.mockResolvedValue({ dualEmbedding: { primary: { provider: 'local-transformers' } } });
    status.mockRejectedValue(new Error('nope'));
    mount();
    await waitFor(() => expect(screen.getByTestId('handover-claim')).toBeTruthy());
    expect(screen.queryByTestId('handover-read-failed')).toBeNull();
  });

  it('warns about a seal measured to be worthless, and only then', async () => {
    getConfig.mockResolvedValue({ dualEmbedding: { primary: { provider: 'local-transformers' } } });
    status.mockResolvedValue({ success: true, data: { armed: false, osKeystoreSeal: 'plaintext' } });
    mount();
    await waitFor(() => expect(screen.getByTestId('handover-seal-warning')).toBeTruthy());

    cleanup();
    status.mockResolvedValue({ success: true, data: { armed: false, osKeystoreSeal: 'unknown' } });
    mount();
    await waitFor(() => expect(screen.getByTestId('handover-claim')).toBeTruthy());
    expect(screen.queryByTestId('handover-seal-warning')).toBeNull();
  });
});
