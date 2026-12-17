// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * harnessPrefs.test.ts — the person's choices about what surrounds the model
 * (doc 207 lot 3). The defaults are the behaviour before the page existed.
 */
import { describe, it, expect, afterEach } from 'vitest';
import {
  readChatManualMode, writeChatManualMode, chatManualLocale,
  readCommandsMode, writeCommandsMode, resolveCommands,
} from './harnessPrefs';
import { orbManualLocale, writeOrbManualMode } from '../components/shell/voice/orbPrefs';

afterEach(() => localStorage.clear());

describe('the manual in the chat', () => {
  it('is read on every turn by default', () => {
    expect(readChatManualMode()).toBe('always');
    expect(chatManualLocale('bonjour', 'fr')).toBe('fr');
  });

  it('asked: only a question about the app', () => {
    writeChatManualMode('asked');
    expect(chatManualLocale('comment je crée un coffre', 'fr')).toBe('fr');
    expect(chatManualLocale('quelle version tourne orchard tv', 'fr')).toBeUndefined();
  });

  it('off: never', () => {
    writeChatManualMode('off');
    expect(chatManualLocale('comment je crée un coffre', 'fr')).toBeUndefined();
  });

  it('an unknown stored value reads as the default', () => {
    localStorage.setItem('mnemo:chat_manual_mode', 'sometimes');
    expect(readChatManualMode()).toBe('always');
  });
});

describe('the manual for the orb (orbPrefs, doc 182 §11.8)', () => {
  it('off: never, even for a question about the app', () => {
    writeOrbManualMode('off');
    expect(orbManualLocale('comment je crée un coffre', 'fr')).toBeUndefined();
  });
});

describe('the commands block', () => {
  it('auto keeps the model-size decision', () => {
    expect(readCommandsMode('chat')).toBe('auto');
    expect(resolveCommands('auto', false)).toBe('full');
    expect(resolveCommands('auto', true)).toBe('short');
  });

  it('a chosen form holds whatever the model', () => {
    expect(resolveCommands('full', true)).toBe('full');
    expect(resolveCommands('off', false)).toBe('off');
  });

  it('each surface keeps its own choice', () => {
    writeCommandsMode('orb', 'off');
    expect(readCommandsMode('orb')).toBe('off');
    expect(readCommandsMode('chat')).toBe('auto');
  });
});
