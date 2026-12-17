// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cloudProviderLabel, listenTitlePrompt, readyForTitle, titleSourceText } from './orbListenNote';
import { TITLE_MAX_CHARS, cleanProposedTitle } from '../../../lib/noteTitle';

describe('a proposed title (doc 31 §14.8)', () => {
  it('asked for once the transcript holds enough words, read without its times', () => {
    expect(readyForTitle(['**00:22:28** Une phrase courte'])).toBe(false);
    const lines = ['**00:22:28** Enfin, toutes les soupapes sont bien mises en place car si la soupape tombe'];
    expect(readyForTitle(lines)).toBe(true);
    expect(titleSourceText(lines)).toBe('Enfin, toutes les soupapes sont bien mises en place car si la soupape tombe');
  });

  it('the prompt carries the transcript, bounded', () => {
    const { prompt, systemPrompt } = listenTitlePrompt('x'.repeat(5000));
    expect(systemPrompt).toMatch(/title alone/);
    expect(prompt.length).toBeLessThan(1600);
  });

  it('the answer cleaned: first line, no label, quotes, markdown or final dot; bounded', () => {
    expect(cleanProposedTitle('\n**« Reconstruire le moteur Ferrari. »**\nexplanation')).toBe('Reconstruire le moteur Ferrari');
    expect(cleanProposedTitle('Titre : La culasse')).toBe('La culasse');
    expect(cleanProposedTitle('   ')).toBe('');
    // Too long is refused, never cut mid-word: the model recited the paragraph.
    expect(cleanProposedTitle('y'.repeat(TITLE_MAX_CHARS + 1))).toBe('');
    expect(cleanProposedTitle("Enfin, toutes les soupapes sont bien mises en place. Car si la soupape s'ouvre et qu'elle tombe")).toBe('');
    expect(cleanProposedTitle('Les soupapes du moteur')).toBe('Les soupapes du moteur');
  });
});

describe('where a title asked of the cloud would go (doc 31 §14.13)', () => {
  const t = (key: string) => `<${key}>`;
  const config = (value: unknown) => vi.mocked(window.mnemo.model.getConfig).mockResolvedValue(value as never);
  afterEach(() => { config({}); });

  it('the configured provider, by the name a person knows it under', async () => {
    config({ cloud: { provider: 'gemini' } });
    expect(await cloudProviderLabel(t)).toBe('Google Gemini');
    config({ cloud: { provider: 'somethingnew' } });
    expect(await cloudProviderLabel(t)).toBe('somethingnew');
    config({ cloud: { provider: 'mnemo' } });
    expect(await cloudProviderLabel(t)).toBe('<voice.listenNote.providerMnemo>');
  });

  it('a self-hosted server: its host, or the plain words when none can be read', async () => {
    config({ cloud: { provider: 'selfhosted', baseUrl: 'http://192.168.1.20:11434/v1' } });
    expect(await cloudProviderLabel(t)).toBe('192.168.1.20:11434');
    config({ cloud: { provider: 'selfhosted', baseUrl: 'not a url' } });
    expect(await cloudProviderLabel(t)).toBe('<voice.listenNote.providerSelfHosted>');
  });

  it('🎭 no cloud set up, or a config that cannot be read: null, never a provider guessed', async () => {
    config({});
    expect(await cloudProviderLabel(t)).toBeNull();
    config({ cloud: { provider: '  ' } });
    expect(await cloudProviderLabel(t)).toBeNull();
    vi.mocked(window.mnemo.model.getConfig).mockRejectedValueOnce(new Error('ipc down'));
    expect(await cloudProviderLabel(t)).toBeNull();
  });
});
