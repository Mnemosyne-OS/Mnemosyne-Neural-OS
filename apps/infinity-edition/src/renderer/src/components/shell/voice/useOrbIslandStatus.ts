// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useOrbIslandStatus — the orb tells the title bar what its turn is doing.
 *
 * The step is DERIVED from facts the orb already holds (lib/voiceTurnStatus
 * `orbStep`), never set by hand at a dozen call sites: a transition added later
 * to VoiceAssistant reaches the pill without anyone remembering it exists.
 *
 * @module components/shell/voice/useOrbIslandStatus
 */
import { useEffect, useRef, useSyncExternalStore } from 'react';
import {
  isWarming, noteVoiceStage, orbStep, publishVoiceStep, subscribeVoiceStatus, type OrbFacts,
} from '../../../lib/voiceTurnStatus';
import { orbVoiceEngine, sttEngineName } from './voiceEngineNames';

type Facts = Pick<OrbFacts, 'open' | 'phase' | 'listening' | 'transcribing' | 'error' | 'voiceLoading' | 'voicePlaying'> & {
  sttModel: string;
};

export function useOrbIslandStatus(session: string, facts: Facts, t: (key: string) => string): void {
  // The voice's warm-up decides a step (the mic waits for it), so only its
  // settling re-renders the orb.
  const tts = orbVoiceEngine(t);
  const ttsWarming = useSyncExternalStore(subscribeVoiceStatus, () => isWarming('tts', tts.id));
  const step = orbStep({
    ...facts,
    stt: sttEngineName(facts.sttModel),
    tts,
    ttsWarming,
  });
  const key = step ? JSON.stringify(step) : '';
  const stepRef = useRef(step);
  stepRef.current = step;

  useEffect(() => { publishVoiceStep(session, stepRef.current); }, [session, key]);

  // main's own word for the part of the answer under way (model:inferStage).
  // The store applies it only to a THINKING orb (see noteVoiceStage).
  useEffect(() => {
    const off = window.mnemo?.model?.onStage?.((tick: { stage: string; detail?: string }) => noteVoiceStage(tick));
    return () => { off?.(); };
  }, []);

  // Gone (the inline orb unmounts with `open` still true): the pill goes with it.
  useEffect(() => () => publishVoiceStep(session, null), [session]);
}
