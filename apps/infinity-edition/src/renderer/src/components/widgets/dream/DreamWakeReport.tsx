// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DreamWakeReport — the morning greeting: what the night's dream actually did,
 * shown once and then acknowledged away.
 *
 * A whole screen rather than a banner on purpose — it is the one moment the
 * engine speaks to the human, so it gets the starfield, the topics it dreamt
 * of, and a single button that ONLY dismisses the report (it never stops or
 * changes the engine, which is why the caller's copy says so).
 */
import { statPill, btn, WAKE_STARS } from './dreamStyles';

/** The run the report describes — `dash.lastRun`, non-null at the call site. */
export interface DreamNightRun {
  startedAt?: string | null;
  finishedAt?: string | null;
  error?: string | null;
  consolidation?: { sealed: number; drafts?: number } | null;
  /**
   * `scanned` earns its place next to `updated`: the pill used to appear only
   * when `updated > 0`, so a night that read 200 memories and filed NONE showed
   * nothing at all — indistinguishable from a night with nothing to sort. With
   * both numbers, "0/200" says what happened. (updated + refused === scanned.)
   */
  spineSort?: { updated: number; scanned?: number } | null;
  bridges?: { newBridges: number } | null;
}

export interface DreamWakeReportProps {
  night: DreamNightRun;
  /** Humanized spine names the night wrote to, already capped by the caller. */
  nightTopics: string[];
  /** Wall-clock length of the run, 0 when it cannot be computed. */
  nightMinutes: number;
  onGreet: () => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

export default function DreamWakeReport({ night, nightTopics, nightMinutes, onGreet, t }: DreamWakeReportProps) {
  return (

    <div style={{
      flex: 1, position: 'relative', overflow: 'hidden', borderRadius: 12,
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      gap: '14px', padding: '28px 20px', minHeight: 320,
      background: 'linear-gradient(180deg, rgba(12,10,34,0.95) 0%, rgba(30,20,60,0.85) 70%, rgba(60,40,80,0.7) 100%)',
      border: '1px solid var(--border-subtle)',
    }}>
      <style>{`
        @keyframes wake-twinkle { 0%,100% { opacity: 0.15; } 50% { opacity: 0.9; } }
        @keyframes wake-moonglow {
          0%,100% { text-shadow: 0 0 18px rgba(192,132,252,0.5), 0 0 40px rgba(192,132,252,0.2); }
          50% { text-shadow: 0 0 30px rgba(250,204,21,0.6), 0 0 70px rgba(250,204,21,0.25); }
        }
        @keyframes wake-fadeup { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
      `}</style>
      {WAKE_STARS.map((s, i) => (
        <span key={i} style={{
          position: 'absolute', left: s.left, top: s.top,
          width: s.size, height: s.size, borderRadius: '50%',
          background: '#fff', pointerEvents: 'none',
          animation: `wake-twinkle 2.8s ease-in-out ${s.delay} infinite`,
        }} />
      ))}

      <span style={{
        fontSize: 44, lineHeight: 1, color: '#e9d5ff',
        animation: 'wake-moonglow 3.5s ease-in-out infinite, wake-fadeup 900ms ease-out',
      }}>☾</span>

      <span style={{
        fontSize: 16, fontWeight: 700, color: 'var(--text-primary, #fff)',
        animation: 'wake-fadeup 900ms ease-out 200ms backwards',
      }}>{t('dreamlab.wake_title')}</span>

      {/* The button below only dismisses this report — say so, so the
          human never validates something they don't understand. */}
      <span style={{
        fontSize: 11, color: 'var(--text-muted, #94a3b8)', textAlign: 'center',
        maxWidth: 420, lineHeight: 1.5,
        animation: 'wake-fadeup 900ms ease-out 300ms backwards',
      }}>{t('dreamlab.wake_explain')}</span>

      <div style={{
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px',
        animation: 'wake-fadeup 900ms ease-out 450ms backwards', maxWidth: 420,
      }}>
        {nightTopics.length > 0 ? (
          <>
            <span style={{ fontSize: 12, color: 'var(--text-secondary, #cbd5e1)', fontStyle: 'italic' }}>
              {t('dreamlab.wake_dreamed_of')}
            </span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', justifyContent: 'center' }}>
              {nightTopics.map(topic => (
                <span key={topic} style={{
                  fontSize: 11, padding: '3px 10px', borderRadius: 999,
                  border: '1px solid rgba(192,132,252,0.5)', color: '#e9d5ff',
                  background: 'rgba(192,132,252,0.12)',
                }}>{topic}</span>
              ))}
            </div>
          </>
        ) : (
          <span style={{ fontSize: 12, color: 'var(--text-secondary, #cbd5e1)', fontStyle: 'italic' }}>
            {t('dreamlab.wake_calm')}
          </span>
        )}
      </div>

      <div style={{
        display: 'flex', flexWrap: 'wrap', gap: '6px', justifyContent: 'center',
        animation: 'wake-fadeup 900ms ease-out 700ms backwards',
      }}>
        {night.consolidation && (
          <span style={statPill}>{t('dreamlab.wake_sealed')}: {night.consolidation.sealed}</span>
        )}
        {(night.consolidation?.drafts ?? 0) > 0 && (
          <span style={{ ...statPill, borderColor: 'var(--warning, #facc15)', color: 'var(--warning, #facc15)' }}>
            {t('dreamlab.wake_drafts_review')}: {night.consolidation?.drafts}
          </span>
        )}
        {night.spineSort && (night.spineSort.scanned ?? 0) > 0 && (
          <span style={statPill}>
            {t('dreamlab.sorted')}: {night.spineSort.updated}/{night.spineSort.scanned}
          </span>
        )}
        {night.bridges && (
          <span style={statPill}>{t('dreamlab.new_bridges')}: {night.bridges.newBridges}</span>
        )}
        {nightMinutes > 0 && (
          <span style={statPill}>{t('dreamlab.wake_duration')}: {t('dreamlab.wake_minutes', { n: nightMinutes })}</span>
        )}
      </div>

      {night.error && (
        <span style={{ fontSize: 11, color: 'var(--danger, #f87171)', animation: 'wake-fadeup 900ms ease-out 800ms backwards' }}>
          {night.error}
        </span>
      )}

      <button
        onClick={onGreet}
        style={{
          ...btn, marginTop: 6, padding: '8px 22px', fontSize: 13,
          borderColor: 'var(--warning, #facc15)', color: 'var(--warning, #facc15)',
          background: 'rgba(250,204,21,0.08)',
          animation: 'wake-fadeup 900ms ease-out 950ms backwards',
        }}
      >
        ☀ {t('dreamlab.wake_good_morning')}
      </button>
    </div>
  );
}
