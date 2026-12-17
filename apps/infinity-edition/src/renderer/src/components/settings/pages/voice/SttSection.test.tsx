// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SttSection.test.tsx — the speech-to-text panel's honesty about what is on disk.
 *
 * The probe used to write `false` into the map whenever it threw or answered
 * without `data`. "Main did not answer" then rendered as "you have not
 * downloaded this", with a Download button offering a fresh multi-gigabyte
 * fetch of a model already present — and the cloud/GPU lines kept their
 * pessimistic defaults, claiming a machine nobody had read.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, act, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { SttSection } from './SttSection';
import { mockMnemo } from '../../../../../../test/setup';
import { consumeSettingsDeepLink, peekSettingsDeepLink } from '../../../../lib/settingsDeepLink';
import en from '../../../../i18n/locales/en.json';
import fr from '../../../../i18n/locales/fr.json';
import es from '../../../../i18n/locales/es.json';
import de from '../../../../i18n/locales/de.json';
import pt from '../../../../i18n/locales/pt.json';
import ru from '../../../../i18n/locales/ru.json';
import zh from '../../../../i18n/locales/zh.json';

const t = (k: string) => k;

const ANSWERED = {
  success: true,
  data: {
    cloudReady: false, cloudProvider: '', localReady: true,
    gpuEngineReady: false, gpuDevice: '', gpuHasNvidia: false, gpuCudaLibs: false,
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mockMnemo.stt.status.mockResolvedValue(ANSWERED);
});
afterEach(() => { cleanup(); });

async function mount() {
  await act(async () => { render(<SttSection t={t} />); });
}

describe('SttSection — an unanswered probe is not "not downloaded"', () => {
  it('renders "checking", never a Download button, when the probe throws', async () => {
    mockMnemo.stt.status.mockRejectedValue(new Error('main not up'));
    localStorage.setItem('mnemo:chat_stt_engine', 'local');
    await mount();
    await waitFor(() => {
      expect(screen.getAllByText('voice.checking').length).toBeGreaterThan(0);
    }, { timeout: 8000 });
    expect(screen.queryByText('voice.download')).not.toBeInTheDocument();
    expect(screen.queryByText('voice.notDownloadedYet')).not.toBeInTheDocument();
  });

  it('renders "checking" when the reply carries no data at all', async () => {
    mockMnemo.stt.status.mockResolvedValue({ success: false, error: 'NO_ENGINE' });
    localStorage.setItem('mnemo:chat_stt_engine', 'local');
    await mount();
    await waitFor(() => {
      expect(screen.getAllByText('voice.checking').length).toBeGreaterThan(0);
    }, { timeout: 8000 });
    expect(screen.queryByText('voice.notDownloadedYet')).not.toBeInTheDocument();
  });

  it('says the cloud/GPU state is UNKNOWN rather than "needs a key"', async () => {
    mockMnemo.stt.status.mockRejectedValue(new Error('main not up'));
    await mount();
    await waitFor(() => {
      expect(screen.getByText('voice.statusUnknown')).toBeInTheDocument();
    }, { timeout: 8000 });
    expect(screen.queryByText(/voice\.cloudNotReady/)).not.toBeInTheDocument();
  });

  it('still says "not downloaded" when main ANSWERED that it is missing', async () => {
    mockMnemo.stt.status.mockResolvedValue({ ...ANSWERED, data: { ...ANSWERED.data, localReady: false } });
    localStorage.setItem('mnemo:chat_stt_engine', 'local');
    await mount();
    await waitFor(() => {
      expect(screen.getByText('voice.notDownloadedYet')).toBeInTheDocument();
    }, { timeout: 8000 });
  });
});

// 2026-11-14 (renvois-sans-lien, voix-texte-10px): the reason the cloud does
// not transcribe named a page in prose, and the tiles said it in 10 px.
describe('SttSection — the cloud that cannot transcribe points the way', () => {
  afterEach(() => { consumeSettingsDeepLink(); });

  it('the warning comes with a button to the AI page, Keys tab', async () => {
    localStorage.setItem('mnemo:chat_stt_engine', 'cloud');
    await mount();
    const open = await screen.findByRole('button', { name: 'nav.api' });
    fireEvent.click(open);
    expect(peekSettingsDeepLink()).toEqual({ page: 'api', tab: 'keys' });
  });

  // Review of the pass, 2026-11-14: `cloud` starts as « not ready », so before
  // the probe answered, or when it failed, the box said the cloud model cannot
  // transcribe and offered the Keys, over a key that may well be set.
  it('a probe that failed: no « cannot transcribe », no way to the Keys', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockMnemo.stt.status.mockRejectedValue(new Error('main not up'));
    localStorage.setItem('mnemo:chat_stt_engine', 'cloud');
    await mount();
    await waitFor(() => expect(screen.getByText('voice.statusUnknown')).toBeInTheDocument(), { timeout: 8000 });
    expect(screen.queryByText(/voice\.cloudNeedsConfig/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'nav.api' })).toBeNull();
    warn.mockRestore();
  });

  it('a probe that has not answered yet: neither', async () => {
    mockMnemo.stt.status.mockReturnValue(new Promise(() => {}));
    localStorage.setItem('mnemo:chat_stt_engine', 'cloud');
    await mount();
    expect(screen.queryByText(/voice\.cloudNeedsConfig/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'nav.api' })).toBeNull();
  });

  it('a ready cloud needs no way there', async () => {
    mockMnemo.stt.status.mockResolvedValue({ ...ANSWERED, data: { ...ANSWERED.data, cloudReady: true, cloudProvider: 'openai' } });
    localStorage.setItem('mnemo:chat_stt_engine', 'cloud');
    await mount();
    await waitFor(() => expect(screen.getByText(/voice\.cloudUses/)).toBeInTheDocument(), { timeout: 8000 });
    expect(screen.queryByRole('button', { name: 'nav.api' })).toBeNull();
  });

  it('the tiles say what each engine needs in 12 px', async () => {
    await mount();
    expect(screen.getByText('voice.engineLocalSub').style.fontSize).toBe('12px');
  });

  // Review of the pass, 2026-11-14: in Portuguese the sentence sent people to
  // « Inteligência », a page their rail does not have, beside a button reading
  // « IA e Modelos ». The button is labelled by the rail; the sentence follows it.
  it('in every language, the sentence names the page the button names', () => {
    const LOCALES = { en, fr, es, de, pt, ru, zh };
    for (const [name, dict] of Object.entries(LOCALES)) {
      expect(dict.voice.cloudNeedsConfig, name).toContain(dict.nav.api);
    }
  });
});

// 2026-11-25 (Tony): the list was split « standard / large (GPU) », so the best
// model for an NVIDIA machine sat fifth, under a heading that told nobody which
// one to take. It is now ranked for the machine, the best fit first.
describe('SttSection — the model list is ranked for this computer', () => {
  async function openModels(controllers: Array<{ model: string; vendor: string }> | null) {
    mockMnemo.metrics.get.mockResolvedValue(controllers ? { gpuInfo: { controllers } } : {});
    await mount();
    fireEvent.click(screen.getByText('voice.advancedModels'));
  }
  const rowNames = (testId: string) =>
    Array.from(screen.getByTestId(testId).querySelectorAll('div[style*="cursor: pointer"] > div > div:first-child'))
      .map(el => el.textContent ?? '');

  it('an NVIDIA card puts Large v3 Turbo first, alone under « recommended »', async () => {
    await openModels([{ model: 'NVIDIA GeForce RTX 3060', vendor: 'NVIDIA' }]);
    await waitFor(() => expect(screen.getByTestId('stt-recommended')).toBeInTheDocument());
    expect(rowNames('stt-recommended')).toHaveLength(1);
    expect(rowNames('stt-recommended')[0]).toContain('Large v3 Turbo');
    expect(screen.getByText('voice.recommendedWhyNvidia')).toBeInTheDocument();
  });

  it('no NVIDIA card puts Small first and the large models last', async () => {
    await openModels([{ model: 'Intel(R) Iris(R) Xe Graphics', vendor: 'Intel' }]);
    await waitFor(() => expect(screen.getByTestId('stt-recommended')).toBeInTheDocument());
    expect(rowNames('stt-recommended')[0]).toContain('Whisper Small');
    expect(screen.getByText('voice.recommendedWhyCpu')).toBeInTheDocument();
    expect(rowNames('stt-others').at(-1)).toContain('Large v3');
  });

  it('an unread machine makes no recommendation', async () => {
    await openModels(null);
    expect(screen.queryByTestId('stt-recommended')).toBeNull();
    expect(rowNames('stt-others')).toHaveLength(7);
  });

  // Doc 295: Whisper on the Intel NPU, offered only where main says there is one.
  const withNpu = (npu: { hint: boolean; seen: boolean | null }) =>
    mockMnemo.stt.status.mockResolvedValue({ ...ANSWERED, data: { ...ANSWERED.data, npu: { ...npu, prepared: false } } });

  it('a Core Ultra without NVIDIA puts the NPU model first, and says why', async () => {
    withNpu({ hint: true, seen: null });
    await openModels([{ model: 'Intel(R) Arc(TM) Graphics', vendor: 'Intel' }]);
    await waitFor(() => expect(rowNames('stt-recommended')[0]).toContain('(NPU)'));
    expect(screen.getByText('voice.recommendedWhyNpu')).toBeInTheDocument();
    expect(rowNames('stt-others')[0]).toContain('Whisper Small');
  });

  it('OpenVINO seeing no NPU hides the model, whatever the processor name hinted', async () => {
    withNpu({ hint: true, seen: false });
    await openModels([{ model: 'Intel(R) Arc(TM) Graphics', vendor: 'Intel' }]);
    await waitFor(() => expect(rowNames('stt-recommended')[0]).toContain('Whisper Small'));
    expect(screen.queryByText(/\(NPU\)/)).toBeNull();
  });

  it('choosing the prepared NPU model starts its process ahead of the first order', async () => {
    mockMnemo.stt.status.mockResolvedValue({ ...ANSWERED, data: { ...ANSWERED.data, npu: { hint: true, seen: true, prepared: true } } });
    await openModels([{ model: 'Intel(R) Arc(TM) Graphics', vendor: 'Intel' }]);
    const row = await screen.findByText(/Whisper Large v3 Turbo \(NPU\)/);
    await waitFor(() => expect(screen.queryAllByText('voice.checking')).toHaveLength(0));
    fireEvent.click(row);
    expect(mockMnemo.stt.warmGpu).toHaveBeenCalledWith('openvino-whisper-large-v3-turbo-npu');
  });
});

describe('SttSection — the panel survives a hostile localStorage', () => {
  it('mounts even when reading the engine preference throws', async () => {
    // The write was already guarded and the read was not, in a useState
    // initializer: the throw took the whole Voice tab down with it.
    //
    // The stub goes on the INSTANCE, not on `Storage.prototype`: under this
    // suite's jsdom setup a prototype patch is never reached, so a test written
    // that way asserts nothing at all and survives the mutation it exists for.
    const real = window.localStorage.getItem.bind(window.localStorage);
    const spy = vi.spyOn(window.localStorage, 'getItem').mockImplementation((k: string) => {
      if (k === 'mnemo:chat_stt_engine') throw new Error('blocked site data');
      return real(k);
    });
    try {
      await mount();
      // The section still draws its engine tiles: the throw did not take it down.
      expect(screen.getByText('voice.engineLocal')).toBeInTheDocument();
    } finally {
      spy.mockRestore();
    }
  });
});
