// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VoiceAssistantSection — the ∞ voice assistant's conversation switches:
 * barge-in, and the model's own tone (doc 159 §14).
 *
 * « Short replies in local » used to sit here with its own model download. It
 * was removed on 2026-10-22: it answered every sentence under 15 words with a
 * small model and NO memory, and putting Intelligence in local mode already
 * answers locally, with memory.
 */
import { useState } from 'react';
import { readBargeIn, writeBargeIn } from '../../../shell/voice/useBargeIn';
import { useOrbFreeTone } from '../../../shell/voice/orbTone';
import { Toggle } from './voiceShared';

interface VoiceAssistantSectionProps {
  t: (key: string) => string;
}

export function VoiceAssistantSection({ t }: VoiceAssistantSectionProps) {
  const [bargeIn, setBargeIn] = useState<boolean>(readBargeIn);
  // The same switch the orb's right-click offers: one stored value, read live.
  const [freeTone, setFreeTone] = useOrbFreeTone();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <Toggle
        label={t('voice.bargeIn')}
        sub={t('voice.bargeInSub')}
        on={bargeIn}
        onToggle={() => { const v = !bargeIn; setBargeIn(v); writeBargeIn(v); }}
      />
      <Toggle
        label={t('voice.freeTone')}
        sub={t('voice.freeToneSub')}
        on={freeTone}
        onToggle={() => setFreeTone(!freeTone)}
      />
    </div>
  );
}
