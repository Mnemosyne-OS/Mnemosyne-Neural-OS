// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EmbedModelList & DownloadControl — embedding model list with inline download
 * management.
 *
 * `DownloadState.status` has FOUR values and both controls used to render three.
 * `HuggingFaceHub` emits `status: 'error'` (with the reason) whenever a download
 * fails, so a refused range request, a full disk or a dropped connection left the
 * row rendering nothing at all: the progress bar vanished, no message replaced it,
 * and the Download button never came back because it is bound to `idle`. The panel
 * was dead for that model until the whole page was remounted.
 *
 * The failure now says so and offers the way back. It does NOT name the cause: the
 * reason main sends alongside the status is dropped one layer up, in the
 * `onDownloadProgress` subscription, and inventing a cause here would be worse than
 * saying only what is known.
 */
import { useI18n } from '../../../i18n/useI18n';
import { localizeModelError } from '../../../lib/modelErrors';
import type { EmbedModel, DownloadState } from './models.catalog';
import { dlBtnStyle, dlPrimaryBtnStyle } from './shared.styles';

/**
 * The two lines a failed download owes the person who started it: that it failed,
 * and a way to try again. Shared so the list row and the standalone control cannot
 * drift into saying it differently.
 */
function DownloadFailed(
  { onRetry, reason, compact = false }:
  { onRetry: () => void; reason?: string; compact?: boolean },
) {
  const { t } = useI18n();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? '4px' : '6px' }}>
      <span
        title={reason}
        style={{ fontSize: compact ? '11px' : '12px', color: 'var(--accent-danger-text)' }}
      >
        {t('api.download_failed')}
      </span>
      {/* The reason main sent, shown raw and only when there IS one. Never a
          sentence invented to fill the gap: "it failed" plus nothing is honest,
          "it failed because X" where X was guessed is not. */}
      {reason && (
        <span
          title={reason}
          style={{
            fontSize: compact ? '10px' : '11px', color: 'var(--text-muted)',
            maxWidth: compact ? 180 : 260,
            // The full control has room to wrap: a refusal says what the
            // machine needs (doc 76 §11.7), and an ellipsis cut that off.
            ...(compact ? { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' as const } : {}),
          }}
        >
          {localizeModelError(reason, t)}
        </span>
      )}
      <button onClick={onRetry} style={dlBtnStyle}>{t('api.retry')}</button>
    </div>
  );
}

/**
 * The progress bar, and what it does when there is no progress to show.
 *
 * 🎭 `progress` is `null` when the server never told us the size. A bar parked
 * at 0 % is a very convincing way of displaying a number nobody measured, and it
 * reads as "started and stuck" rather than "running, length unknown" — so the
 * null case sweeps instead, and the label says `—` rather than `0.0 %`. Speed
 * and ETA are already blank when they are not known, so an unmeasured download
 * shows movement and no invented figures (doc 91 §7).
 *
 * Shared by the list row and the standalone control for the same reason
 * `DownloadFailed` is: two copies drift into saying it differently.
 */
export function DownloadBar({ progress, height }: { progress: number | null; height: number }) {
  const known = progress !== null;
  return (
    <>
      {!known && (
        <style>{`@keyframes mnemoDlSweep {
          0%   { transform: translateX(-100%); }
          100% { transform: translateX(300%); }
        }`}</style>
      )}
      <div style={{ height, background: 'var(--border-subtle)', borderRadius: height / 2, overflow: 'hidden' }}>
        <div
          style={known
            ? { height: '100%', width: `${progress.toFixed(1)}%`, background: 'var(--accent-info-text)', transition: 'width 300ms ease-out' }
            : { height: '100%', width: '33%', background: 'var(--accent-info-text)', animation: 'mnemoDlSweep 1.2s ease-in-out infinite' }}
        />
      </div>
    </>
  );
}

/** `12.3%`, or a dash when the size was never reported. */
function progressLabel(progress: number | null): string {
  return progress === null ? '—' : `${progress.toFixed(1)}%`;
}

// ── EmbedModelList ────────────────────────────────────────────────────────────

interface ListProps {
  models: EmbedModel[];
  selected: string;
  onSelect: (id: string) => void;
  downloads: Record<string, DownloadState>;
  onDownload: (id: string) => void;
  onCancel: (id: string) => void;
}

export function EmbedModelList({ models, selected, onSelect, downloads, onDownload, onCancel }: ListProps) {
  const { t } = useI18n();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
      {models.map(m => {
        const isSelected = m.id === selected;
        const dl = downloads[m.id];
        const dlStatus = dl?.status ?? 'idle';

        return (
          <div
            key={m.id}
            data-selected={isSelected}
            onClick={() => onSelect(m.id)}
            style={{
              padding: '10px 12px', borderRadius: '8px', cursor: 'pointer',
              background: isSelected ? 'var(--accent-info-bg)' : 'var(--bg-surface)',
              border: `1px solid ${isSelected ? 'var(--accent-info-border)' : 'var(--border-subtle)'}`,
              transition: 'all 120ms ease-out',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
              <span style={{ fontSize: '11px', marginTop: '1px' }}>{m.local ? '⊡' : '☁'}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '12px', color: isSelected ? 'var(--text-primary)' : 'var(--text-secondary)' }}>{m.label}</span>
                  {m.tags.map(tag => (
                    <span key={tag} style={{ fontSize: '11px', padding: '1px 6px', borderRadius: '4px', background: 'var(--chip-bg)', color: 'var(--chip-text)' }}>{tag}</span>
                  ))}
                </div>
                {m.size && <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>{m.size}</div>}
              </div>
              {isSelected && <span style={{ fontSize: '11px', color: 'var(--accent-info-text)', flexShrink: 0 }}>✓</span>}
            </div>

            {/* Inline download control — only for selected local models */}
            {isSelected && m.local && (
              <div style={{ marginTop: '8px' }} onClick={e => e.stopPropagation()}>
                {dlStatus === 'idle' && (
                  <button onClick={() => onDownload(m.id)} style={dlBtnStyle}>{t('api.download')}</button>
                )}
                {dlStatus === 'ready' && (
                  <span style={{ fontSize: '11px', color: 'var(--accent-success-text)' }}>✓ {t('api.downloaded')}</span>
                )}
                {dlStatus === 'downloading' && dl && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <DownloadBar progress={dl.progress} height={2} />
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'var(--text-muted)' }}>
                      <span>{progressLabel(dl.progress)}</span><span>{dl.speed} · {dl.eta}</span>
                    </div>
                    <button onClick={() => onCancel(m.id)} style={{ ...dlBtnStyle, fontSize: '12px', padding: '4px', color: 'var(--accent-danger-hover)' }}>{t('api.cancel')}</button>
                  </div>
                )}
                {dlStatus === 'error' && (
                  <DownloadFailed compact reason={dl?.error} onRetry={() => onDownload(m.id)} />
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ── DownloadControl ───────────────────────────────────────────────────────────
// Standalone version used for LLM local models (outside the list context).

interface CtrlProps {
  modelId: string;
  dl: DownloadState | undefined;
  onDownload: (id: string) => void;
  onCancel: (id: string) => void;
  /**
   * The weight the button promises, e.g. `4.7 GB`. Absent when unknown (a custom
   * model added by repo): the button then says nothing about size rather than a
   * guess — gigabytes are the one thing a person weighs before clicking.
   */
  sizeLabel?: string;
  /**
   * Whether « is this model on disk » has been ANSWERED. `reading` while the
   * installed list is on its way, `unknown` when it could not be read.
   * « Not on this machine yet » is only said when it is known (cold
   * verification T5: a model on disk carried the sentence while the page opened,
   * and for good when the listing failed).
   */
  presence?: 'known' | 'reading' | 'unknown';
}

export function DownloadControl({ modelId, dl, onDownload, onCancel, sizeLabel, presence = 'known' }: CtrlProps) {
  const { t } = useI18n();
  const status = dl?.status ?? 'idle';

  return (
    <div>
      {status === 'idle' && presence === 'reading' && (
        <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('api.presenceReading')}</span>
      )}
      {status === 'idle' && presence !== 'reading' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {/* Says WHY the button is there: a selected model that is not on disk
              looks selected and answers nothing until it is fetched. Said only
              when the installed list was READ; otherwise the doubt is said. */}
          <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
            {presence === 'unknown' ? t('api.presenceUnknown') : t('api.notOnDisk')}
          </span>
          <button onClick={() => onDownload(modelId)} style={dlPrimaryBtnStyle}>
            <span>{t('api.download')}</span>
            {sizeLabel && <span style={{ fontWeight: 400, opacity: 0.8 }}>· {sizeLabel}</span>}
          </button>
        </div>
      )}
      {status === 'ready' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--accent-success-text)' }}>
          {/* « Downloaded », not « Saved »: this is a model on disk, and the
              « saved » string already carries its own ✓ (it read « ✓ Enregistré ✓ »). */}
          <span>✓</span><span>{t('api.downloaded')}</span>
        </div>
      )}
      {status === 'downloading' && dl && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <DownloadBar progress={dl.progress} height={3} />
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'var(--text-muted)' }}>
            <span>{progressLabel(dl.progress)}</span>
            <span>{dl.speed} · {dl.eta}</span>
          </div>
          <button onClick={() => onCancel(modelId)} style={{ ...dlBtnStyle, borderColor: 'var(--accent-danger-text)', color: 'var(--accent-danger-hover)', background: 'transparent' }}>
            {t('api.cancel')}
          </button>
        </div>
      )}
      {status === 'error' && (
        <DownloadFailed reason={dl?.error} onRetry={() => onDownload(modelId)} />
      )}
    </div>
  );
}
