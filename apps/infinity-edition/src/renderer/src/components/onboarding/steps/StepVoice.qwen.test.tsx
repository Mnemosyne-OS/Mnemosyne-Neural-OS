// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepVoice.qwen.test.tsx — Qwen3-TTS is offered beside Piper only where this
 * machine runs it: Windows, with an NVIDIA card among the graphics controllers
 * (metrics.get). Unknown GPU shows it (never hidden on a guess); a known « no
 * NVIDIA » hides it.
 */
import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import StepVoice from './StepVoice';
import { resetModelQueue } from '../modelDownloadQueue';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, lang: 'fr' }),
  currentLang: () => 'fr',
}));
vi.mock('../../widgets/chat/useTextToSpeech', () => ({ playPcmBase64: vi.fn() }));

function machine(platform: string, hasNvidia: boolean | null) {
  const m = window.mnemo as unknown as Record<string, Record<string, unknown>>;
  m.window = { ...(m.window ?? {}), platform };
  m.metrics = {
    ...(m.metrics ?? {}),
    get: vi.fn().mockResolvedValue(hasNvidia === null ? {} : {
      gpuInfo: { controllers: hasNvidia ? [{ model: 'Intel Arc Graphics' }, { model: 'NVIDIA GeForce RTX 4060 Laptop GPU' }] : [{ model: 'Intel Arc Graphics' }] },
    }),
  };
}

beforeEach(() => {
  resetModelQueue();
  localStorage.clear();
  (window.mnemo.tts.localStatus as Mock).mockResolvedValue({ success: true, data: { ready: false } });
});
afterEach(() => cleanup());

describe('StepVoice — the Qwen3 voice', () => {
  it('is offered on Windows with an NVIDIA card, and picking it names it in the download row', async () => {
    machine('win32', true);
    render(<StepVoice profile={{}} onNext={vi.fn()} />);
    fireEvent.click(await screen.findByTestId('voice-engine-qwen3'));
    expect(screen.getAllByText(/Qwen3-TTS/).length).toBeGreaterThan(1);
  });

  it('is not offered on Windows without an NVIDIA card', async () => {
    machine('win32', false);
    render(<StepVoice profile={{}} onNext={vi.fn()} />);
    await waitFor(() => expect(screen.queryByTestId('voice-engine-qwen3')).toBeNull());
  });

  it('is not offered outside Windows', async () => {
    machine('darwin', true);
    render(<StepVoice profile={{}} onNext={vi.fn()} />);
    await waitFor(() => expect(screen.queryByTestId('voice-engine-qwen3')).toBeNull());
  });
});

describe('StepVoice — Chatterbox', () => {
  it('is offered on every OS', async () => {
    machine('darwin', false);
    render(<StepVoice profile={{}} onNext={vi.fn()} />);
    expect(await screen.findByTestId('voice-engine-chatterbox')).toBeTruthy();
  });
});

describe('StepVoice — listening (Whisper)', () => {
  it('picks no listening model for the person; the download comes with a pick', async () => {
    machine('win32', true);
    render(<StepVoice profile={{}} onNext={vi.fn()} />);
    const base = await screen.findByTestId('voice-stt-Xenova/whisper-base');
    expect(screen.queryByTestId('voice-stt-download')).toBeNull();
    fireEvent.click(base);
    expect(screen.getByTestId('voice-stt-download')).toBeTruthy();
  });

  // 2026-11-25: Settings ranks the models for the machine; the first run
  // offered Base first even where an NVIDIA card runs Large v3 Turbo.
  const order = () => Array.from(screen.getByTestId('voice-stt').querySelectorAll('[data-testid^="voice-stt-"]'))
    .map(el => el.getAttribute('data-testid'));

  it('an NVIDIA card puts Large v3 Turbo first', async () => {
    machine('win32', true);
    render(<StepVoice profile={{}} onNext={vi.fn()} />);
    await screen.findByTestId('voice-stt-faster-whisper-large-v3-turbo');
    expect(order()[0]).toBe('voice-stt-faster-whisper-large-v3-turbo');
  });

  it('no NVIDIA card puts Small first, and no Turbo', async () => {
    machine('win32', false);
    render(<StepVoice profile={{}} onNext={vi.fn()} />);
    await screen.findByTestId('voice-stt-Xenova/whisper-small');
    await waitFor(() => expect(order()[0]).toBe('voice-stt-Xenova/whisper-small'));
    expect(screen.queryByTestId('voice-stt-faster-whisper-large-v3-turbo')).toBeNull();
  });
});
