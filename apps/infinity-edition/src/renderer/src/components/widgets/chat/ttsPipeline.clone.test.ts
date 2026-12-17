// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ttsPipeline.clone.test.ts — an avatar wearing a voice the studio made speaks
 * with it (doc 181 §10.3): the local synth snapshots the named voice and hands
 * it to `tts:localSpeak`. Without it every avatar would speak with the
 * recorded sample, and that wrong voice sounds perfect.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { makeLocalSynth } from './ttsPipeline';
import { withAvatarVoice } from './avatarVoice';
import { DEFAULT_AI_FACE } from '../../../theme/aiFaceConfig';
import type { Avatar } from '../../../theme/useAvatars';

const localSpeak = () => window.mnemo.tts.localSpeak as unknown as ReturnType<typeof vi.fn>;
const iris: Avatar = { id: 'avatar-iris', name: 'Iris', face: { ...DEFAULT_AI_FACE }, voice: { family: 'local', localEngine: 'qwen3', clone: 'Iris' }, lang: 'fr' };
const plain: Avatar = { ...iris, id: 'avatar-plain', voice: { family: 'local', localEngine: 'qwen3' } };

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => { localSpeak().mockClear(); warn = vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { warn.mockRestore(); });

describe('the named voice reaches the speak door', () => {
  it('a sentence of an avatar wearing a made voice carries its name', async () => {
    const { synth } = withAvatarVoice(iris, () => makeLocalSynth(undefined, 'qwen3'));
    await synth('Bonjour.', 1);
    expect(localSpeak().mock.calls[0]?.[6]).toEqual({ clone: 'Iris' });
  });

  it('a streamed head carries it too', async () => {
    const { synth } = withAvatarVoice(iris, () => makeLocalSynth(undefined, 'qwen3'));
    await synth('Bonjour.', 1, { stream: true });
    expect(localSpeak().mock.calls[0]?.[6]).toEqual({ stream: true, clone: 'Iris' });
  });

  it('an avatar with the recorded sample sends no name, as before', async () => {
    const { synth } = withAvatarVoice(plain, () => makeLocalSynth(undefined, 'qwen3'));
    await synth('Bonjour.', 1);
    expect(localSpeak().mock.calls[0]?.[6]).toBeUndefined();
  });

  it('the name is snapshotted with the synth: an avatar changed mid-turn does not change the voice', async () => {
    const { synth } = withAvatarVoice(iris, () => makeLocalSynth(undefined, 'qwen3'));
    await synth('Une.', 1);
    await synth('Deux.', 1);
    expect(localSpeak().mock.calls.map((c) => c[6])).toEqual([{ clone: 'Iris' }, { clone: 'Iris' }]);
  });

  it('🚨 the engine is given the clock as it is said, in the text\'s language (field 2026-12-11)', async () => {
    const { synth } = withAvatarVoice(plain, () => makeLocalSynth(undefined, 'qwen3', 'fr'));
    await synth('Lundi à 10:00.', 1);
    expect(localSpeak().mock.calls[0]?.[1]).toBe('Lundi à 10 heures.');
  });
});
