// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * A stored choice of XTTS after XTTS left (doc 31 §13.6).
 *
 * Without the migration, `readLocalEngine` reads 'xtts' as unavailable and
 * answers Piper: the person's cloned voice becomes a stock one on all three
 * surfaces, main is told so, and nothing says a word. These pin where the
 * choice goes, that an unknown status never counts as "nothing installed",
 * and that the cost is nil for everyone who never chose XTTS.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  migrateRetiredEngines, retiredChoices, readRetiredNotice, readLocalEngine, readVoiceEngineRaw, readReaderEngineRaw,
  LOCAL_ENGINE_KEY, VOICE_ENGINE_KEY, READER_ENGINE_KEY, RETIRED_NOTICE_KEY, LOCAL_TTS_ENGINES, RETIRED_LOCAL_ENGINES,
} from './localTtsEngines';
import {
  runRetiredEngineMigration, mirrorVoicePrefs, resetVoicePrefsMirrorForTests, TTS_FALLBACK_EVENT, TTS_ENGINE_KEY,
} from './ttsPreferences';

beforeEach(() => {
  localStorage.clear();
  resetVoicePrefsMirrorForTests();
  vi.mocked(window.mnemo.tts.localStatus).mockReset();
  vi.mocked(window.mnemo.voicePrefs.set).mockReset();
  vi.mocked(window.mnemo.voicePrefs.set).mockResolvedValue({ success: true } as never);
});

describe('the registry after XTTS', () => {
  it('offers no XTTS, and names it retired', () => {
    expect(LOCAL_TTS_ENGINES.map(e => e.id)).not.toContain('xtts');
    expect(RETIRED_LOCAL_ENGINES).toContain('xtts');
  });
});

describe('migrateRetiredEngines', () => {
  it('moves every surface to the first installed cloning engine, and its language with it', () => {
    localStorage.setItem(LOCAL_ENGINE_KEY, 'xtts');
    localStorage.setItem(VOICE_ENGINE_KEY, 'xtts');
    localStorage.setItem(READER_ENGINE_KEY, 'xtts');
    localStorage.setItem('mnemo:tts_local_voice_xtts', 'es');
    const r = migrateRetiredEngines(new Set(['qwen3', 'chatterbox']), 'win32');
    expect(r).toEqual({ from: 'xtts', to: 'qwen3', keys: [LOCAL_ENGINE_KEY, VOICE_ENGINE_KEY, READER_ENGINE_KEY] });
    expect(readLocalEngine()).toBe('qwen3');
    expect(readVoiceEngineRaw()).toBe('qwen3');
    expect(readReaderEngineRaw()).toBe('qwen3');
    expect(localStorage.getItem('mnemo:tts_local_voice_qwen3')).toBe('es');
    expect(readRetiredNotice()).toBeNull();
    expect(retiredChoices()).toEqual([]);
  });

  it('keeps a language the new engine already has, and leaves untouched surfaces alone', () => {
    localStorage.setItem(LOCAL_ENGINE_KEY, 'xtts');
    localStorage.setItem(READER_ENGINE_KEY, 'chatterbox');
    localStorage.setItem('mnemo:tts_local_voice_xtts', 'es');
    localStorage.setItem('mnemo:tts_local_voice_qwen3', 'fr');
    migrateRetiredEngines(new Set(['qwen3']), 'win32');
    expect(localStorage.getItem('mnemo:tts_local_voice_qwen3')).toBe('fr');
    expect(readReaderEngineRaw()).toBe('chatterbox');
  });

  it('on a Mac, Qwen3 is not a destination even if a status said installed: Chatterbox is', () => {
    localStorage.setItem(LOCAL_ENGINE_KEY, 'xtts');
    const r = migrateRetiredEngines(new Set(['qwen3', 'chatterbox']), 'darwin');
    expect(r?.to).toBe('chatterbox');
  });

  it('with no cloning engine installed: clears the choices and leaves the notice for Settings', () => {
    localStorage.setItem(LOCAL_ENGINE_KEY, 'xtts');
    localStorage.setItem(VOICE_ENGINE_KEY, 'xtts');
    const r = migrateRetiredEngines(new Set(), 'win32');
    expect(r).toEqual({ from: 'xtts', to: null, keys: [LOCAL_ENGINE_KEY, VOICE_ENGINE_KEY] });
    expect(localStorage.getItem(LOCAL_ENGINE_KEY)).toBeNull();
    expect(readVoiceEngineRaw()).toBe('');
    expect(readRetiredNotice()).toBe('xtts');
  });

  it('does nothing when no surface names a retired engine', () => {
    localStorage.setItem(LOCAL_ENGINE_KEY, 'chatterbox');
    expect(migrateRetiredEngines(new Set(['qwen3']), 'win32')).toBeNull();
    expect(readLocalEngine()).toBe('chatterbox');
    expect(localStorage.getItem(RETIRED_NOTICE_KEY)).toBeNull();
  });
});

describe('runRetiredEngineMigration (boot)', () => {
  const statuses = (map: Record<string, { ready: boolean } | 'throw' | 'nodata'>) => {
    vi.mocked(window.mnemo.tts.localStatus).mockImplementation(async (id: string) => {
      const v = map[id] ?? { ready: false };
      if (v === 'throw') throw new Error('main not up');
      if (v === 'nodata') return { success: false, error: 'not ready' } as never;
      return { success: true, data: v } as never;
    });
  };

  it('asks main nothing when no choice names a retired engine', async () => {
    localStorage.setItem(LOCAL_ENGINE_KEY, 'piper');
    expect(await runRetiredEngineMigration()).toBe('none');
    expect(window.mnemo.tts.localStatus).not.toHaveBeenCalled();
  });

  it('tells main the NEW engine once the choice moved: the assistant speaks it too', async () => {
    // Hermes and Telegram read voice-prefs.json, which only this mirror writes.
    localStorage.setItem(TTS_ENGINE_KEY, 'local');
    localStorage.setItem(LOCAL_ENGINE_KEY, 'xtts');
    statuses({ qwen3: { ready: true } });
    expect(await runRetiredEngineMigration()).toBe('moved');
    const last = vi.mocked(window.mnemo.voicePrefs.set).mock.calls.at(-1)?.[0] as { localEngine?: string; family?: string };
    expect(last).toMatchObject({ family: 'local', localEngine: 'qwen3' });
  });

  it('tells main Piper when nothing clones, so the assistant keeps no stale choice', async () => {
    localStorage.setItem(TTS_ENGINE_KEY, 'local');
    localStorage.setItem(LOCAL_ENGINE_KEY, 'xtts');
    statuses({});
    await runRetiredEngineMigration();
    const last = vi.mocked(window.mnemo.voicePrefs.set).mock.calls.at(-1)?.[0] as { localEngine?: string };
    expect(last.localEngine).toBe('piper');
  });

  it('🚨 while a retired choice waits, the mirror tells main nothing (it would say Piper for the session)', async () => {
    localStorage.setItem(TTS_ENGINE_KEY, 'local');
    localStorage.setItem(LOCAL_ENGINE_KEY, 'xtts');
    mirrorVoicePrefs();
    statuses({ qwen3: 'throw' });
    expect(await runRetiredEngineMigration()).toBe('waiting');
    mirrorVoicePrefs();
    expect(window.mnemo.voicePrefs.set).not.toHaveBeenCalled();
  });

  it('moves the choice to the installed Qwen3', async () => {
    localStorage.setItem(LOCAL_ENGINE_KEY, 'xtts');
    statuses({ qwen3: { ready: true }, chatterbox: { ready: false } });
    await runRetiredEngineMigration();
    expect(readLocalEngine()).toBe('qwen3');
  });

  it('🚨 an unknown status is never "nothing installed": the choice waits for the next boot', async () => {
    localStorage.setItem(LOCAL_ENGINE_KEY, 'xtts');
    statuses({ qwen3: 'throw' });
    await runRetiredEngineMigration();
    expect(localStorage.getItem(LOCAL_ENGINE_KEY)).toBe('xtts');
    expect(readRetiredNotice()).toBeNull();
    statuses({ qwen3: 'nodata' });
    await runRetiredEngineMigration();
    expect(localStorage.getItem(LOCAL_ENGINE_KEY)).toBe('xtts');
  });

  it('with nothing to clone, a person on the local voice is TOLD, once', async () => {
    localStorage.setItem(LOCAL_ENGINE_KEY, 'xtts');
    localStorage.setItem(TTS_ENGINE_KEY, 'local');
    statuses({});
    const seen: string[] = [];
    const on = (e: Event) => seen.push((e as CustomEvent<{ reason: string }>).detail.reason);
    window.addEventListener(TTS_FALLBACK_EVENT, on);
    try {
      await runRetiredEngineMigration();
      await runRetiredEngineMigration();
    } finally { window.removeEventListener(TTS_FALLBACK_EVENT, on); }
    expect(seen).toEqual(['ENGINE_RETIRED:xtts']);
    expect(readRetiredNotice()).toBe('xtts');
  });

  it('says nothing to someone on the system voice or ElevenLabs: the notice waits in Settings', async () => {
    localStorage.setItem(LOCAL_ENGINE_KEY, 'xtts');
    localStorage.setItem(TTS_ENGINE_KEY, 'system');
    statuses({});
    const seen: string[] = [];
    const on = (e: Event) => seen.push((e as CustomEvent<{ reason: string }>).detail.reason);
    window.addEventListener(TTS_FALLBACK_EVENT, on);
    try { await runRetiredEngineMigration(); } finally { window.removeEventListener(TTS_FALLBACK_EVENT, on); }
    expect(seen).toEqual([]);
    expect(readRetiredNotice()).toBe('xtts');
  });
});
