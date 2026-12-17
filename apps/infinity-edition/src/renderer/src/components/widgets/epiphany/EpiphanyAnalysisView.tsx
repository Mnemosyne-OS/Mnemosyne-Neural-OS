// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EpiphanyAnalysisView — one spark, opened: where it came from, the cost-guarded
 * actionable verdict (dreams only), and the cognitive synthesis panel.
 *
 * Everything expensive stays with the parent — the verdict call, the streaming
 * synthesis and its abort — because those are IPC with a running cost. This
 * view renders their state and reports the clicks back.
 */
import { useI18n } from '../../../i18n/useI18n';
import MiniMarkdown from '../MiniMarkdown';
import { splitThinking } from '../chat/thinkingBlocks';
import { getExcerpt, type EpiphanySpark } from './epiphanyTypes';

import { previewNote } from '../../../lib/noteDeepLink';
export interface EpiphanyVerdict {
  actionable: boolean;
  kind: string;
  summary: string;
  confidence: number;
  model: string;
}

export interface EpiphanyAnalysisViewProps {
  activeSpark: EpiphanySpark;
  onBack: () => void;
  /** Null until the guarded interpret call has returned. */
  verdict: EpiphanyVerdict | null;
  /** True while the verdict call is in flight. */
  vBusy: boolean;
  /** Human-readable outcome of the last verdict attempt (refusal, error…). */
  vMsg: string;
  onInterpretLead: () => void;
  /** The streamed synthesis text, '' before the first run. */
  interpretation: string;
  /** True while the synthesis is streaming. */
  loading: boolean;
  onGenerateSynthesis: () => void;
  onStopGeneration: () => void;
}

export default function EpiphanyAnalysisView({
  activeSpark, onBack, verdict, vBusy, vMsg, onInterpretLead,
  interpretation, loading, onGenerateSynthesis, onStopGeneration,
}: EpiphanyAnalysisViewProps) {
  const { t } = useI18n();
  // Parse thinking process and main response for reasoning models.
  //
  // This used to be a hand-rolled split on '</think>' — the SECOND implementation
  // of the same rule in the app. It only knew the `<think>` spelling (missing the
  // `<thinking>` some GGUF fine-tunes emit), kept only the first block when a model
  // reasoned twice, and dropped any text preceding an unterminated block. Shared
  // with the chat now, so one fix reaches both.
  const { thinking, answer: mainResponse } = splitThinking(interpretation);
  return (
  <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
    {/* Back to list */}
    <div>
      <button
        onClick={onBack}
        style={{
          background: 'none', border: 'none', color: 'var(--text-muted)',
          fontSize: '11px', cursor: 'pointer', fontFamily: 'monospace',
          display: 'flex', alignItems: 'center', gap: '4px'
        }}
        onMouseEnter={(e) => e.currentTarget.style.color = 'var(--synapse-pink)'}
        onMouseLeave={(e) => e.currentTarget.style.color = 'var(--text-muted)'}
      >
        {t('synapse.backToList')}
      </button>
    </div>

    {/* Title / Badge */}
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
      <span style={{ fontSize: '11px', fontFamily: 'monospace', fontWeight: 'bold', color: 'var(--synapse-pink)', letterSpacing: '0.1em' }}>
        {t('synapse.analysisTitle')}
      </span>
      <span style={{
        fontSize: '11px', fontFamily: 'monospace', fontWeight: 'bold',
        background: 'var(--synapse-pink-bg)', color: 'var(--synapse-pink)',
        padding: '2px 8px', borderRadius: '4px', border: '1px solid var(--synapse-pink-border)'
      }}>
        {t('neural.epiphanyProximity').replace('{pct}', String(activeSpark.similarity))}
      </span>
    </div>

    {/* Document details cards */}
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      {/* Source Element */}
      <div style={{
        background: 'var(--synapse-card-bg)', border: '1px solid var(--synapse-pink-border)',
        borderRadius: '8px', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '4px'
      }}>
        <span style={{ fontSize: '8px', color: 'var(--synapse-pink)', fontFamily: 'monospace', textTransform: 'uppercase' }}>
          {t('synapse.vaultA')}: {activeSpark.sourceVault} &middot; {activeSpark.sourceSpine}
        </span>
        <div style={{
          fontSize: '11px', color: 'var(--synapse-card-text)', fontFamily: 'monospace',
          maxHeight: '70px', overflowY: 'auto', whiteSpace: 'pre-wrap', lineHeight: '1.4'
        }}>
          {getExcerpt(activeSpark.sourceContent || '')}
        </div>
      </div>

      {/* Bridge arrow */}
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', margin: '-4px 0' }}>
        <span style={{ fontSize: '12px', color: 'var(--synapse-pink-border)' }}>⇅</span>
      </div>

      {/* Target Element */}
      <div style={{
        background: 'var(--synapse-card-bg)', border: '1px solid var(--synapse-cyan-border)',
        borderRadius: '8px', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '4px'
      }}>
        <span style={{ fontSize: '8px', color: 'var(--synapse-cyan)', fontFamily: 'monospace', textTransform: 'uppercase' }}>
          {t('synapse.vaultB')}: {activeSpark.targetVault} &middot; {activeSpark.targetSpine}
        </span>
        <div style={{
          fontSize: '11px', color: 'var(--synapse-card-text)', fontFamily: 'monospace',
          maxHeight: '70px', overflowY: 'auto', whiteSpace: 'pre-wrap', lineHeight: '1.4'
        }}>
          {getExcerpt(activeSpark.targetContent || '')}
        </div>
      </div>
    </div>

    {/* [DREAM-INTERPRET] Cost-guarded actionable verdict (dreams only) */}
    {activeSpark.sourceVaultId && activeSpark.targetVaultId && (
      <div style={{
        background: 'var(--synapse-card-bg)', border: '1px solid var(--border-subtle)',
        borderRadius: '10px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: '10px', fontFamily: 'monospace', fontWeight: 'bold', color: 'var(--text-muted)' }}>
            {t('synapse.interpretHeader')}
          </span>
          {vBusy && <div className="orb-pulse-neon" />}
        </div>

        {verdict ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <span style={{
              alignSelf: 'flex-start', fontSize: '10px', fontFamily: 'monospace', fontWeight: 'bold',
              padding: '2px 8px', borderRadius: '4px',
              background: verdict.actionable ? 'rgba(0,210,110,0.15)' : 'var(--bg-surface)',
              color: verdict.actionable ? 'var(--accent-green, #00e676)' : 'var(--text-muted)',
              border: `1px solid ${verdict.actionable ? 'rgba(0,210,110,0.4)' : 'var(--border-subtle)'}`,
            }}>
              {verdict.actionable ? `${verdict.kind.toUpperCase()} · ${Math.round(verdict.confidence * 100)}%` : t('synapse.interpretNone')}
            </span>
            {verdict.summary && (
              <p style={{ fontSize: '12px', color: 'var(--text-primary)', lineHeight: 1.5, margin: 0, fontFamily: 'sans-serif' }}>
                {verdict.summary}
              </p>
            )}
            <span style={{ fontSize: '9px', color: 'var(--text-muted)', fontFamily: 'monospace' }}>{verdict.model}</span>
          </div>
        ) : vMsg ? (
          <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: 0 }}>{vMsg}</p>
        ) : (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '4px 0' }}>
            <button
              onClick={onInterpretLead}
              disabled={vBusy}
              style={{
                background: 'var(--synapse-btn-bg)', border: '1px solid var(--synapse-btn-border)',
                borderRadius: '6px', color: 'var(--synapse-btn-text)', fontSize: '11px',
                fontFamily: 'monospace', fontWeight: 'bold', padding: '8px 20px',
                cursor: vBusy ? 'default' : 'pointer', opacity: vBusy ? 0.6 : 1,
              }}
            >
              🔍 {t('synapse.interpretBtn')}
            </button>
          </div>
        )}
      </div>
    )}

    {/* Cognitive Synthesis Panel */}
    <div style={{
      background: 'var(--synapse-pink-bg)',
      border: '1px solid var(--synapse-pink-border)',
      borderRadius: '10px', padding: '14px',
      display: 'flex', flexDirection: 'column', gap: '10px'
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: '10px', fontFamily: 'monospace', fontWeight: 'bold', color: 'var(--text-muted)' }}>
          {t('synapse.synthesisHeader')}
        </span>
        {loading && <div className="orb-pulse-neon" />}
      </div>

      {interpretation === '' && !loading ? (
        // Generate button
        <div style={{ display: 'flex', justifyContent: 'center', padding: '10px 0' }}>
          <button
            onClick={onGenerateSynthesis}
            style={{
              background: 'var(--synapse-btn-bg)',
              border: '1px solid var(--synapse-btn-border)', borderRadius: '6px', color: 'var(--synapse-btn-text)',
              fontSize: '11px', fontFamily: 'monospace', fontWeight: 'bold',
              padding: '8px 20px', cursor: 'pointer',
              boxShadow: 'var(--synapse-btn-shadow)',
              transition: 'transform 0.15s, background-color 0.15s, box-shadow 0.15s'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = 'scale(1.02)';
              e.currentTarget.style.background = 'var(--synapse-btn-bg-hover)';
              e.currentTarget.style.boxShadow = 'var(--synapse-btn-shadow-hover)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = 'scale(1)';
              e.currentTarget.style.background = 'var(--synapse-btn-bg)';
              e.currentTarget.style.boxShadow = 'var(--synapse-btn-shadow)';
            }}
          >
            {t('synapse.generateBtn')}
          </button>
        </div>

      ) : (
        // Interpretation text / loading status
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {thinking && (
            <details
              open={mainResponse === ''} // open by default while thinking, collapsed when done
              style={{
                background: 'rgba(255, 255, 255, 0.02)',
                border: '1px solid var(--border-subtle)',
                borderRadius: '6px',
                padding: '8px 10px',
                fontSize: '11px',
                fontFamily: 'monospace',
                color: 'var(--text-muted)',
              }}
            >
              <summary style={{ cursor: 'pointer', outline: 'none', userSelect: 'none', color: 'var(--synapse-pink)', fontWeight: 'bold' }}>
                {mainResponse === '' ? t('synapse.thinkingInProgress') : t('synapse.viewThinking')}
              </summary>
              <div style={{ marginTop: '6px', whiteSpace: 'pre-wrap', maxHeight: '120px', overflowY: 'auto', lineHeight: '1.4' }}>
                {thinking}
              </div>
            </details>
          )}

          <div style={{
            fontSize: '12px', color: 'var(--text-primary)', lineHeight: '1.6',
            fontFamily: 'sans-serif'
          }}>
            {mainResponse !== '' ? (
              <MiniMarkdown
              onNoteLink={(p) => { void previewNote(p); }} text={mainResponse} />
            ) : thinking ? (
              <span style={{ fontSize: '11px', fontStyle: 'italic', color: 'var(--text-muted)' }}>
                {t('synapse.writingSynthesis')}
              </span>
            ) : (
              t('synapse.analysisInProgress')
            )}
          </div>

          {loading && (
            <button
              onClick={onStopGeneration}
              style={{
                alignSelf: 'flex-end',
                background: 'var(--synapse-pink-bg)',
                border: '1px solid var(--synapse-pink-border)',
                borderRadius: '4px', color: 'var(--synapse-pink)',
                fontSize: '9px', fontFamily: 'monospace',
                padding: '3px 8px', cursor: 'pointer'
              }}
              onMouseEnter={(e) => e.currentTarget.style.background = 'var(--synapse-pink-border)'}
              onMouseLeave={(e) => e.currentTarget.style.background = 'var(--synapse-pink-bg)'}
            >
              {t('synapse.cancel')}
            </button>
          )}

          {!loading && interpretation !== '' && (
            <button
              onClick={onGenerateSynthesis}
              style={{
                alignSelf: 'flex-end',
                background: 'transparent',
                border: 'none', color: 'var(--text-muted)',
                fontSize: '9px', fontFamily: 'monospace',
                cursor: 'pointer'
              }}
              onMouseEnter={(e) => e.currentTarget.style.color = 'var(--synapse-pink)'}
              onMouseLeave={(e) => e.currentTarget.style.color = 'var(--text-muted)'}
            >
              {t('synapse.regenerate')}
            </button>
          )}
        </div>
      )}
    </div>
  </div>
  );
}
