// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WorkHeaderReadout — the work readout, docked in the window's own header.
 *
 * Tony, 2026-09-06: "faudrait vraiment un mode mini et un mode ancrage sur le
 * header de la window electron globale". Anchored, the readout stops being a
 * floating panel over the board and becomes part of the chrome: it covers no
 * window, it is not draggable, and the drag that made the card expensive during
 * an ingest wave simply does not exist here.
 *
 * ⚖️ Same honesty as the card, in a tenth of the space:
 *
 *  - the bar is drawn ONLY when every running job reported a census
 *    ({@link meanPercent}); otherwise it is the indeterminate sweep, never a
 *    bar parked at a number nobody measured;
 *  - a remaining time that can only grow keeps its `≥`, and "estimating" is
 *    written out rather than shown as 0.
 *
 * 🚨 It stays mounted, quietly, when nothing is running — as a single muted
 * anchor glyph. Not decoration: it is the ONLY way back. The un-anchor control
 * lives on this readout, so hiding the readout whenever the machine is idle
 * would make anchoring a one-way door that only a wave could reopen. The glyph
 * says where the readout went; it never says anything about work.
 */
import { Loader2, Anchor, AudioLines } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { useVoiceHold } from './voice/useVoiceHold';
import { useShellWork } from './useShellWork';
import { formatDuration } from './updateDownloadFormat';
import WorkProgressBar from './WorkProgressBar';
import { useWorkChime } from './useWorkChime';
import { useWorkPrefs, patchWorkPrefs } from './workCardPrefsStore';
import { etaDisplay, meanPercent } from './workCardModel';

/** Never wider than this, whatever a vault is called. */
const MAX_WIDTH_PX = 260;

/** @param compact Icons mode (titleBarMode): the spinner and the count, the sentence in the tooltip. */
export default function WorkHeaderReadout({ compact = false }: { compact?: boolean } = {}): React.JSX.Element | null {
  const { t } = useI18n();
  const prefs = useWorkPrefs();
  // Floating, this component is the one that must subscribe to nothing — the
  // card is showing and doing exactly this work already.
  const { tasks, summary } = useShellWork({ enabled: prefs.anchored });
  // [DOC-178 §14] The work is parked while Tony talks to the orb.
  const voiceHeld = useVoiceHold(prefs.anchored);

  const working = tasks.length > 0;
  useWorkChime({ working, notify: prefs.notify, active: prefs.anchored });

  if (!prefs.anchored) return null;

  const unanchor = (): void => { patchWorkPrefs({ anchored: false }); };

  if (!working) {
    return (
      <button
        type="button"
        data-testid="work-header-idle"
        aria-label={t('work.unanchor')}
        title={t('work.unanchor')}
        onClick={unanchor}
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          width: 20, height: 20, borderRadius: 5, cursor: 'pointer',
          background: 'transparent', border: 'none',
          color: 'var(--text-muted)', opacity: 0.4,
          WebkitAppRegion: 'no-drag' as never,
        }}
      >
        <Anchor size={11} />
      </button>
    );
  }

  const eta = etaDisplay(summary);
  const etaText = voiceHeld ? t('work.voiceWaitResume')
    : eta.kind === 'estimating' ? t('work.estimating')
      : eta.kind === 'paused' ? t('work.paused')
      : eta.kind === 'eta'
        ? (eta.atLeast ? '≥ ' : '~ ') + formatDuration(eta.seconds)
        : '';

  const tasksText = t('work.tasks').replace('{n}', String(summary.count));
  const sentence = `${tasksText}${etaText ? ` · ${etaText}` : ''}`;

  return (
    <div
      data-testid="work-header-readout"
      title={compact ? `${voiceHeld ? t('work.voiceWaitTitle') : t('work.title')}\n${sentence}` : (voiceHeld ? t('work.voiceWaitTitle') : t('work.title'))}
      style={{
        display: 'flex', alignItems: 'center', gap: 6,
        maxWidth: MAX_WIDTH_PX, minWidth: 0,
        padding: '2px 4px 2px 7px', borderRadius: 8,
        border: '1px solid var(--border-subtle)',
        background: 'var(--bg-menu)',
        WebkitAppRegion: 'no-drag' as never,
      }}
    >
      {voiceHeld
        ? <AudioLines data-testid="work-voice-wait" size={11} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
        : <Loader2 size={11} className="mnemo-spin" style={{ color: 'var(--accent-violet, #7c4dff)', flexShrink: 0 }} />}

      <span
        aria-label={compact ? sentence : undefined}
        style={{
          fontSize: 10.5, color: 'var(--text-muted)', flexShrink: 0, whiteSpace: 'nowrap',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {compact ? summary.count : sentence}
      </span>

      {!compact && <WorkProgressBar percent={meanPercent(tasks)} width={44} />}

      <button
        type="button"
        data-testid="work-unanchor"
        aria-label={t('work.unanchor')}
        aria-pressed
        onClick={unanchor}
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          width: 18, height: 18, borderRadius: 5, cursor: 'pointer',
          background: 'transparent', border: 'none',
          color: 'var(--accent-violet, #7c4dff)', flexShrink: 0,
        }}
      >
        <Anchor size={11} />
      </button>
    </div>
  );
}
