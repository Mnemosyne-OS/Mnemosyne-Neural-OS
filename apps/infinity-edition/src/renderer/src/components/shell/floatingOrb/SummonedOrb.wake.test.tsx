// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SummonedOrb.wake.test.tsx — the woken sentence reaches the conversation
 * (doc 165 §5). The orb summoned by a wake takes the whole sentence as her
 * first turn; an orb already open and waiting starts a fresh conversation so
 * the sentence is not lost; a name said alone opens a fresh listen.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act } from '@testing-library/react';
import { useEffect } from 'react';

interface SessionProps { onClose: () => void; firstUtterance?: string }
const session = { props: null as SessionProps | null, mounts: 0 };
function FakeSession(p: SessionProps) {
  session.props = p;
  useEffect(() => { session.mounts += 1; }, []);
  return <button data-testid="session" onClick={p.onClose} />;
}
vi.mock('../voice/VoiceAssistant', () => ({ VoiceAssistant: (p: SessionProps) => FakeSession(p) }));
vi.mock('../voice/OrbAura', () => ({ default: () => null }));
vi.mock('../InfinityLoader', () => ({ default: () => null }));
vi.mock('../voice/useConversationListen', () => ({ resolveEngine: async () => 'local' }));

import SummonedOrb from './SummonedOrb';
import { handOffWake, peekWakeSentence, resetWakeHandoff, WAKE_SENTENCE_TTL_MS } from '../../../lib/wake/wakeHandoff';
import { writeOrbHelpClosed } from './orbHelpStore';
import { setScenarioRunning } from '../../../lib/scenarios/scenarioEvents';

function orb(summoned: boolean) {
  return render(<SummonedOrb summoned={summoned} atRest={false} centred onSummon={vi.fn()} onDismiss={vi.fn()} />);
}

beforeEach(() => {
  resetWakeHandoff();
  localStorage.setItem('mnemo:orb_bare', 'false');
  writeOrbHelpClosed(false);
  setScenarioRunning(false);
  session.props = null;
  session.mounts = 0;
});

describe('SummonedOrb and the wake word', () => {
  it('summoned by a wake: the whole sentence is her first turn, and it is taken', async () => {
    handOffWake('Irina, ouvre l’agenda');
    await act(async () => { orb(true); });
    expect(session.props?.firstUtterance).toBe('Irina, ouvre l’agenda');
    expect(peekWakeSentence()).toBeNull();
  });

  it('🚨 a wake while a conversation waits for a tap: a fresh conversation with the sentence, never lost', async () => {
    await act(async () => { orb(true); });
    expect(session.mounts).toBe(1);
    expect(session.props?.firstUtterance).toBeUndefined();
    await act(async () => { handOffWake('Irina, quelle heure est-il'); });
    expect(session.props?.firstUtterance).toBe('Irina, quelle heure est-il');
    expect(session.mounts).toBe(2);
  });

  it('the name alone while she is open starts a fresh listen, with nothing to say', async () => {
    await act(async () => { orb(true); });
    await act(async () => { handOffWake(undefined); });
    expect(session.mounts).toBe(2);
    expect(session.props?.firstUtterance).toBeUndefined();
  });

  it('a sentence nobody took in time is not a first turn', async () => {
    handOffWake('Irina, ouvre l’agenda', Date.now() - WAKE_SENTENCE_TTL_MS - 1);
    await act(async () => { orb(true); });
    expect(session.props?.firstUtterance).toBeUndefined();
  });
});
