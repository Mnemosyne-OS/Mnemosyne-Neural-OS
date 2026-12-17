// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TranscribeHud — the transcription made visible while it runs.
 *
 * A ring and the voice wave beside it. Everything that moves says something
 * true:
 * - the arc is the measured share of audio already heard; with no measured
 *   total there is no arc and no percentage, only the turning rings that say
 *   the work is alive (the same rule as the bar below it);
 * - the wave swells each time the model writes a line, and calms between
 *   lines. A long silence of the wave is a long silence of the model.
 *
 * The movement is CSS and one frame loop owned by VoiceWave, both off under
 * `prefers-reduced-motion`.
 *
 * @module widgets/recorder/TranscribeHud
 */
import VoiceWave from './VoiceWave';
import { useLinePulse } from './useLinePulse';

interface Props {
  /** Share of the audio already transcribed, or null when no total is measured. */
  fraction: number | null;
  /** The identity of the last line written (`lastLineKey`): each new one is a pulse. */
  lastLine: string | null;
}

const R = 26;
const CIRC = 2 * Math.PI * R;

export default function TranscribeHud({ fraction, lastLine }: Props) {
  const level = useLinePulse(lastLine);

  const measured = fraction !== null && Number.isFinite(fraction);
  const pct = measured ? Math.round(Math.min(1, Math.max(0, fraction)) * 100) : null;

  return (
    <div className="rec-hud" data-testid="transcribe-hud">
      <svg className="rec-hud-ring" viewBox="0 0 64 64" aria-hidden>
        <circle className="rec-hud-orbit" cx="32" cy="32" r="30" />
        <circle className="rec-hud-inner" cx="32" cy="32" r="21" />
        <circle className="rec-hud-track" cx="32" cy="32" r={R} />
        {measured ? (
          <circle
            className="rec-hud-arc"
            cx="32" cy="32" r={R}
            strokeDasharray={`${(CIRC * (pct ?? 0)) / 100} ${CIRC}`}
            transform="rotate(-90 32 32)"
            data-testid="transcribe-hud-arc"
          />
        ) : (
          <circle className="rec-hud-arc rec-hud-arc-free" cx="32" cy="32" r={R} strokeDasharray={`${CIRC * 0.22} ${CIRC}`} />
        )}
      </svg>
      {pct !== null && <span className="rec-hud-pct" data-testid="transcribe-hud-pct">{pct}%</span>}
      <div className="rec-hud-stage">
        <VoiceWave getLevel={level} active width={360} height={56} className="rec-live-wave" />
      </div>
    </div>
  );
}
