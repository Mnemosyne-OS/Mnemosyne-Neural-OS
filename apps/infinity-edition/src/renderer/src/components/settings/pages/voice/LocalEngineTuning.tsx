// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LocalEngineTuning — the pacing and expressivity sliders under a local engine
 * card, each drawn only for an engine that honours it. Stateless: the values
 * are stored once for every engine and held by LocalTtsSection.
 *
 * @module settings/pages/voice/LocalEngineTuning
 */
import {
  LOCAL_TTS_ENGINES, EXAGGERATION_MIN, EXAGGERATION_MAX,
} from '../../../widgets/chat/localTtsEngines';

interface LocalEngineTuningProps {
  t: (key: string) => string;
  eng: (typeof LOCAL_TTS_ENGINES)[number];
  localSpeed: number;
  localExag: number;
  onSpeedChange: (v: number) => void;
  onExagChange: (v: number) => void;
}

export function LocalEngineTuning({ t, eng, localSpeed, localExag, onSpeedChange, onExagChange }: LocalEngineTuningProps) {
  return (
    <>
      {/* Pacing. 🚨 Drawn under EVERY engine the slider reaches, not just
          Piper: the stored value was always sent to all of them, so a
          Piper-only control was silently retuning Chatterbox. */}
      {eng.hasSpeed && (
        <div style={{ marginTop: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-muted)', marginBottom: 4 }}>
            <span>{t('voice.localSpeed')}</span>
            <span>{localSpeed.toFixed(2)}×</span>
          </div>
          {/* 🚨 The bounds are the ENGINE's, not a constant. This slider
              ran 0.7-1.3 for everyone while chatterboxCfgWeight reads
              `speed < 1 ? CFG_DEFAULT * speed : CFG_DEFAULT` — so on
              Chatterbox every value from 1.0 up was byte-identical, and
              the half of the slider above the middle did nothing at all.
              A control must not offer what its engine ignores. */}
          <input
            type="range"
            min={eng.speedRange?.min ?? 0.7}
            max={eng.speedRange?.max ?? 1.3}
            step={0.05}
            value={Math.min(Math.max(localSpeed, eng.speedRange?.min ?? 0.7), eng.speedRange?.max ?? 1.3)}
            onChange={e => onSpeedChange(Number(e.target.value))}
            style={{ width: '100%', accentColor: 'var(--accent)', cursor: 'pointer' }}
          />
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'var(--text-muted)', marginTop: 2 }}>
            <span>{t('voice.localSlower')}</span>
            {/* An engine that only slows says so, rather than labelling a
                faster end it cannot reach. */}
            <span>{(eng.speedRange?.max ?? 1.3) > 1
              ? (t('voice.localFaster'))
              : (t('voice.localNatural'))}</span>
          </div>
        </div>
      )}
      {/* Global expressivity. The hint is not decoration: this one is
          baked into the conditioning, so the NEXT sentence pays for the
          change. Saying nothing would read as a stall. */}
      {eng.hasExpressivity && (
        <div style={{ marginTop: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-muted)', marginBottom: 4 }}>
            <span>{t('voice.localExpressivity')}</span>
            <span>{localExag.toFixed(2)}</span>
          </div>
          <input
            type="range" min={EXAGGERATION_MIN} max={EXAGGERATION_MAX} step={0.05} value={localExag}
            onChange={e => onExagChange(Number(e.target.value))}
            style={{ width: '100%', accentColor: 'var(--accent)', cursor: 'pointer' }}
          />
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'var(--text-muted)', marginTop: 2 }}>
            <span>{t('voice.localFlat')}</span>
            <span>{t('voice.localAnimated')}</span>
          </div>
          <div style={{ fontSize: 10, color: 'var(--text-secondary)', marginTop: 6, lineHeight: 1.4 }}>
            {t('voice.localExpressivityHint')}
          </div>
        </div>
      )}
    </>
  );
}
