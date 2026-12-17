// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * modelErrors — a main-process model error becomes a translated sentence, or
 * stays the raw English one; the server-only refusal of doc 76 §11.7 is the
 * case that arrives through `model:download` with `Error: ` in front.
 */
import { describe, it, expect } from 'vitest';
import { localizeModelError } from './modelErrors';

const LOCALE: Record<string, string> = {
  'modelErrors.ERR_LLM_SERVER_ONLY': '{detail} ne tourne que dans le serveur llama.cpp.',
};
const t = (key: string): string => LOCALE[key] ?? key;

const NOT_HERE = "[ERR_LLM_SERVER_ONLY:Carbon-X 14B DNA (Q4)] Carbon-X 14B DNA (Q4) runs only in llama.cpp's server (Windows, an NVIDIA card, GPU set to auto or CUDA): llama-server is not the engine on this machine. The built-in engine would load it and answer wrongly.";

describe('localizeModelError', () => {
  it('translates a coded refusal, with the label as its detail', () => {
    expect(localizeModelError(NOT_HERE, t)).toBe('Carbon-X 14B DNA (Q4) ne tourne que dans le serveur llama.cpp.');
  });

  it('reads the code behind the « Error: » that String(err) puts in front (model:download)', () => {
    expect(localizeModelError(`Error: ${NOT_HERE}`, t)).toBe('Carbon-X 14B DNA (Q4) ne tourne que dans le serveur llama.cpp.');
  });

  it('keeps a server failure raw, so its cause stays readable', () => {
    const failed = '[ERR_LLM_SERVER_ONLY_FAILED:Carbon-X 14B DNA (Q4)] Carbon-X 14B DNA (Q4) runs only in llama.cpp\'s server: llama-server failed (LLM init error: [ERR_LLM_SERVER_START] llama-server stopped).';
    expect(localizeModelError(failed, t)).toBe(failed);
    expect(localizeModelError(`Error: ${failed}`, t)).toBe(`Error: ${failed}`);
  });

  it('the no-room refusal (doc 76 §13) keeps the offered smaller models in the translated line', async () => {
    const fr = (await import('../i18n/locales/fr.json')).default as { modelErrors: Record<string, string> };
    const tFr = (key: string): string => fr.modelErrors[key.replace('modelErrors.', '')] ?? key;
    const raw = 'Error: [ERR_LLM_NO_FIT:qwen35-9b-q4 → lfm3-1.7b-q4] The local model Qwen3.5 9B could not load: no room on the graphics card, and not on the processor either.';
    const shown = localizeModelError(raw, tFr);
    expect(shown).toMatch(/^Pas de place pour charger qwen35-9b-q4 → lfm3-1\.7b-q4 : /);
    expect(shown).toContain('Paramètres → Modèles');
  });

  it('returns an uncoded message as it is', () => {
    expect(localizeModelError('Error: something else', t)).toBe('Error: something else');
  });
});
