// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The woken sentence's hand-off to the orb (doc 165 §5): taken once, by the
 * orb that opens for it, and forgotten when nobody takes it in time.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { handOffWake, peekWakeSentence, takeWakeSentence, resetWakeHandoff, WAKE_SENTENCE_TTL_MS } from './wakeHandoff';

beforeEach(() => resetWakeHandoff());

describe('wakeHandoff', () => {
  it('the sentence is whole, name included, and taken once', () => {
    handOffWake('Irina, ouvre l’agenda', 1000);
    expect(peekWakeSentence(1000)).toBe('Irina, ouvre l’agenda');
    expect(takeWakeSentence(1000)).toBe('Irina, ouvre l’agenda');
    expect(takeWakeSentence(1000)).toBeNull();
  });

  it('a name said alone hands over nothing: the orb opens and listens', () => {
    handOffWake(undefined, 1000);
    expect(takeWakeSentence(1000)).toBeNull();
    handOffWake('   ', 1000);
    expect(takeWakeSentence(1000)).toBeNull();
  });

  it('a sentence nobody took in time belongs to no conversation', () => {
    handOffWake('Irina, quelle heure est-il', 1000);
    expect(peekWakeSentence(1000 + WAKE_SENTENCE_TTL_MS + 1)).toBeNull();
    expect(takeWakeSentence(1000)).toBeNull();
  });
});
