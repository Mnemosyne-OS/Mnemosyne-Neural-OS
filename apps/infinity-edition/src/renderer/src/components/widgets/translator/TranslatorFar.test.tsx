// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * [DOC-214 §8] The Translator's far view: the cartridge's languages and engine
 * read from its durable state, a quick translation at screen size, RAG off.
 */
import { StrictMode } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent, cleanup, within } from '@testing-library/react';
import TranslatorFar from './TranslatorFar';
import { detectFarLang, farInferRequest, farPrefsFrom, farTarget, cleanFarTranslation } from './translatorFarModel';

const t = (k: string, v?: Record<string, string | number>) => (v ? `${k}:${JSON.stringify(v)}` : k);
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

const tonyState = {
  prefs: { profile: { mine: ['es', 'en', 'fr'], pair: ['en', 'es'] }, engine: 'local:qwen3-4b', engineLabel: 'Local · Qwen3 4B' },
};

beforeEach(() => {
  vi.mocked(window.mnemo.cartridgeState.get).mockResolvedValue({ success: true, data: { state: tonyState, updatedAt: null } } as never);
  vi.mocked(window.mnemo.model.infer).mockResolvedValue({ success: true, text: 'Hola' } as never);
});
afterEach(() => cleanup());

describe('translatorFarModel', () => {
  it('reads the cartridge prefs: languages, pair, engine', () => {
    const p = farPrefsFrom(tonyState, 'fr');
    expect(p.mine).toEqual(['es', 'en', 'fr']);
    expect(p.pair).toEqual(['en', 'es']);
    expect(p.engine).toEqual({ forceMode: 'local', localModelId: 'qwen3-4b' });
    expect(p.engineLabel).toBe('Local · Qwen3 4B');
  });
  it('defaults from the interface language when the cartridge never wrote', () => {
    expect(farPrefsFrom(null, 'fr')).toMatchObject({ mine: ['fr', 'en'], pair: ['fr', 'en'], engine: {} });
    expect(farPrefsFrom({ prefs: { engine: 'cloud' } }, 'en').engine).toEqual({ forceMode: 'cloud' });
  });
  it('the target follows the pair, like the cartridge', () => {
    const p = farPrefsFrom(tonyState, 'fr');
    expect(farTarget(p, 'en', 'fr')).toBe('es');
    expect(farTarget(p, 'es', 'fr')).toBe('en');
    expect(farTarget(p, 'fr', 'en')).toBe('es');
    expect(farTarget(p, null, 'fr')).toBe('fr');
  });
  it('detects a short sentence and says null on thin evidence', () => {
    expect(detectFarLang('where is the station and the bus')).toBe('en');
    expect(detectFarLang('¿dónde está la estación?')).toBe('es');
    expect(detectFarLang('ok')).toBeNull();
    expect(detectFarLang('Привет, где вокзал?')).toBe('ru');
    expect(detectFarLang('the')).toBeNull();
  });
  it('builds a request with RAG off, the engine of the cartridge, the translator surface', () => {
    const req = farInferRequest('hello', 'en', 'es', farPrefsFrom(tonyState, 'fr'));
    expect(req).toMatchObject({ disableRAG: true, stream: false, forceMode: 'local', localModelId: 'qwen3-4b', receiptSurface: 'translator' });
    expect(req.systemPrompt).toContain('from English into Spanish');
    expect(req.prompt).toBe('⟦SOURCE⟧\nhello\n⟦END⟧');
    const auto = farInferRequest('hello', null, 'es', { engine: {} });
    expect(auto).not.toHaveProperty('forceMode');
    expect(auto.systemPrompt).toContain('automatically detected language');
  });
  it('cleans echoed sentinels', () => {
    expect(cleanFarTranslation('⟦SOURCE⟧ Hola ⟦END⟧')).toBe('Hola');
  });
});

describe('TranslatorFar', () => {
  it('shows my languages and the engine from the cartridge state', async () => {
    render(<TranslatorFar lang="fr" t={t} onOpen={vi.fn()} />);
    await act(flush);
    expect(window.mnemo.cartridgeState.get).toHaveBeenCalledWith({ cartridgeId: '@mnemosyne-plugins/translator' });
    expect(screen.getByText('ES')).toBeInTheDocument();
    expect(screen.getByText('FR')).toBeInTheDocument();
    expect(screen.getByText('Local · Qwen3 4B')).toBeInTheDocument();
  });

  it('says the state was unreadable and still works with defaults', async () => {
    vi.mocked(window.mnemo.cartridgeState.get).mockResolvedValueOnce({ success: false, error: 'x' } as never);
    render(<TranslatorFar lang="fr" t={t} onOpen={vi.fn()} />);
    await act(flush);
    expect(screen.getByText(/translatorFar.prefsUnreadable/)).toBeInTheDocument();
  });

  it('opens the quick panel, Enter translates English into Spanish on the cartridge engine', async () => {
    render(<TranslatorFar lang="fr" t={t} onOpen={vi.fn()} />);
    await act(flush);
    fireEvent.click(screen.getByTestId('translator-far'));
    const field = screen.getByLabelText('translatorFar.placeholder');
    fireEvent.change(field, { target: { value: 'where is the station and the bus' } });
    await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); await flush(); });
    const req = vi.mocked(window.mnemo.model.infer).mock.calls.at(-1)![0] as Record<string, unknown>;
    expect(req).toMatchObject({ disableRAG: true, forceMode: 'local', localModelId: 'qwen3-4b' });
    expect(String(req.systemPrompt)).toContain('from English into Spanish');
    expect(within(screen.getByTestId('translator-far-panel')).getByText('Hola')).toBeInTheDocument();
    // The last translation stays readable on the far view itself.
    expect(within(screen.getByTestId('translator-far')).getAllByText('Hola').length).toBeGreaterThan(0);
  });

  it('shows the answer under StrictMode too (a guard cleared by the double mount would drop it)', async () => {
    render(<StrictMode><TranslatorFar lang="fr" t={t} onOpen={vi.fn()} /></StrictMode>);
    await act(flush);
    fireEvent.click(screen.getByTestId('translator-far'));
    const field = screen.getByLabelText('translatorFar.placeholder');
    fireEvent.change(field, { target: { value: 'where is the station and the bus' } });
    await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); await flush(); });
    expect(within(screen.getByTestId('translator-far-panel')).getByText('Hola')).toBeInTheDocument();
  });

  it('a space typed in the field stays in the field (the far view does not take it)', async () => {
    render(<TranslatorFar lang="fr" t={t} onOpen={vi.fn()} />);
    await act(flush);
    fireEvent.click(screen.getByTestId('translator-far'));
    const field = screen.getByLabelText('translatorFar.placeholder');
    const ev = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    field.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
  });

  it('translates into ANY language from the « Other » menu, and the pick holds when typing after', async () => {
    render(<TranslatorFar lang="fr" t={t} onOpen={vi.fn()} />);
    await act(flush);
    fireEvent.click(screen.getByTestId('translator-far'));
    fireEvent.change(screen.getByLabelText('translatorFar.other'), { target: { value: 'de' } });
    const field = screen.getByLabelText('translatorFar.placeholder');
    fireEvent.change(field, { target: { value: 'where is the station and the bus' } });
    await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); await flush(); });
    const req = vi.mocked(window.mnemo.model.infer).mock.calls.at(-1)![0] as Record<string, unknown>;
    expect(String(req.systemPrompt)).toContain('from English into German');
    expect(within(screen.getByTestId('translator-far-panel')).getByRole('button', { name: 'DE' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('a host refusal is shown, never an empty success', async () => {
    vi.mocked(window.mnemo.model.infer).mockResolvedValueOnce({ success: false, error: 'NO_LOCAL_MODEL' } as never);
    render(<TranslatorFar lang="fr" t={t} onOpen={vi.fn()} />);
    await act(flush);
    fireEvent.click(screen.getByTestId('translator-far'));
    const field = screen.getByLabelText('translatorFar.placeholder');
    fireEvent.change(field, { target: { value: 'hello there' } });
    await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); await flush(); });
    expect(screen.getByText(/NO_LOCAL_MODEL/)).toBeInTheDocument();
    expect(screen.queryByTestId('translator-far-credit-packs')).toBeNull();
  });

  it('a refusal for want of credit shows the packs under the result line', async () => {
    const credits = window.mnemo.credits as unknown as { purchaseOptions: ReturnType<typeof vi.fn> };
    credits.purchaseOptions.mockResolvedValue({
      success: true, data: { enabled: true, packs: [{ id: 'p5', usdMicro: 5_000_000, url: 'https://checkout.example/p5' }], license: null },
    });
    try {
      vi.mocked(window.mnemo.model.infer).mockResolvedValueOnce({ success: false, error: 'Credit budget exhausted', errorCode: 'CLOUD_CREDITS_EXHAUSTED' } as never);
      render(<TranslatorFar lang="fr" t={t} onOpen={vi.fn()} />);
      await act(flush);
      fireEvent.click(screen.getByTestId('translator-far'));
      const field = screen.getByLabelText('translatorFar.placeholder');
      fireEvent.change(field, { target: { value: 'hello there' } });
      await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); await flush(); });
      expect(screen.getByTestId('translator-far-credit-packs')).toBeInTheDocument();
      expect(await screen.findByRole('button', { name: '$5' })).toBeInTheDocument();
    } finally {
      credits.purchaseOptions.mockResolvedValue({ success: true, data: { enabled: false, packs: [], license: null } });
    }
  });
});
