// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * voiceEngineNames — which engine each part of a voice turn runs on, by name.
 *
 * The title bar's pill says WHICH model a turn waits on (lib/voiceTurnStatus).
 * The names come from the same catalogues Settings › Voice shows, so the pill
 * and the settings page never call one engine two things.
 *
 * @module components/shell/voice/voiceEngineNames
 */
import { STT_MODELS } from '../../widgets/chat/sttModels';
import { LOCAL_TTS_ENGINES, readVoiceEngine } from '../../widgets/chat/localTtsEngines';
import { readTtsEngine } from '../../widgets/chat/ttsPreferences';
import { shortModelName } from '../../../lib/voiceTurnStatus';

export interface EngineName { id: string; name: string }

/** The transcription model, by its catalogue label (an unknown id is its own name). */
export function sttEngineName(id: string): EngineName {
  const m = STT_MODELS.find(x => x.id === id);
  return { id, name: m ? shortModelName(m.label) : id };
}

/**
 * The voice the ORB speaks with: the conversation engine (`readVoiceEngine`),
 * which is not always read-aloud's.
 */
export function orbVoiceEngine(t: (key: string) => string): EngineName {
  const kind = readTtsEngine();
  if (kind === 'local') {
    const id = readVoiceEngine();
    const m = LOCAL_TTS_ENGINES.find(x => x.id === id);
    return { id, name: m ? shortModelName(m.name) : id };
  }
  if (kind === 'elevenlabs') return { id: 'elevenlabs', name: 'ElevenLabs' };
  return { id: 'system', name: t('voiceAgent.island.systemVoice') };
}
