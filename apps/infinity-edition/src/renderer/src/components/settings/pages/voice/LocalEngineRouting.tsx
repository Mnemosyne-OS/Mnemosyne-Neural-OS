// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LocalEngineRouting — which installed local engine the ∞ conversation and the
 * reader speak with, when it is not the read-aloud one. Stateless: the two
 * choices are held by LocalTtsSection.
 *
 * @module settings/pages/voice/LocalEngineRouting
 */
import CustomSelect from '../../../ui/CustomSelect';
import { LOCAL_TTS_ENGINES } from '../../../widgets/chat/localTtsEngines';

interface LocalEngineRoutingProps {
  t: (key: string) => string;
  /** Install verdict per engine id; undefined = not answered yet. */
  localReady: Record<string, boolean | undefined>;
  voiceEngine: string;
  readerEngine: string;
  onVoiceEngineChange: (v: string) => void;
  onReaderEngineChange: (v: string) => void;
}

export function LocalEngineRouting({
  t, localReady, voiceEngine, readerEngine, onVoiceEngineChange, onReaderEngineChange,
}: LocalEngineRoutingProps) {
  /* The ∞ conversation may speak with a DIFFERENT engine from read-aloud.
     🚨 Not a preference for its own sake: the two surfaces have opposite
     constraints. A conversation cannot wait, so it needs an engine that
     synthesizes faster than speech; a read-aloud can wait, so it can
     afford the one that sounds best. Both cloning engines use the SAME
     recorded sample, so a split costs one surface's timbre, never the
     clone. Shown only when there is more than one installed engine to
     choose between — an empty choice is not a choice. */
  if (!(LOCAL_TTS_ENGINES.filter(e => e.available && localReady[e.id] === true).length > 1)) return null;
  return (
    <div style={{ marginTop: 14, padding: '12px 14px', borderRadius: 10, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
      <div style={{ fontSize: 12, color: 'var(--text-primary)', marginBottom: 2 }}>
        {t('voice.convEngine')}
      </div>
      {/* 2026-11-14 (voix-texte-10px): the hints and the warning below were
          10 px; they say what a choice costs, so they are read at 12 px. */}
      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8, lineHeight: 1.45 }}>
        {t('voice.convEngineHint')}
      </div>
      {/* 🚨 The cost the choice does not look like it has. Stated before
          the selector, not after: a split keeps BOTH models in VRAM, and
          a saturated card does not fail — it just makes every synthesis
          several times slower, which reads as the engine having got worse. */}
      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8, lineHeight: 1.45 }}>
        {t('voice.convEngineVram')}
      </div>
      <CustomSelect
        value={voiceEngine}
        onChange={onVoiceEngineChange}
        options={[
          { value: '', label: t('voice.convEngineSame') },
          ...LOCAL_TTS_ENGINES.filter(e => e.available && localReady[e.id] === true)
            .map(e => ({ value: e.id, label: e.name })),
        ]}
      />

      {/* The third surface, and the one with the most room: a book is not
          waited on the way a reply is, so the engine that sounds best
          belongs here even when the conversation cannot afford it. Same
          VRAM warning above applies — it is stated once, for both. */}
      <div style={{ fontSize: 12, color: 'var(--text-primary)', margin: '14px 0 2px' }}>
        {t('voice.readerEngine')}
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8, lineHeight: 1.45 }}>
        {t('voice.readerEngineHint')}
      </div>
      <CustomSelect
        value={readerEngine}
        onChange={onReaderEngineChange}
        options={[
          { value: '', label: t('voice.convEngineSame') },
          ...LOCAL_TTS_ENGINES.filter(e => e.available && localReady[e.id] === true)
            .map(e => ({ value: e.id, label: e.name })),
        ]}
      />
    </div>
  );
}
