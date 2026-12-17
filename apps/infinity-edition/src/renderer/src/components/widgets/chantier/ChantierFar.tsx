// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChantierFar — the Chantier seen from far away (doc 158 §11): the four
 * numbers that matter at 40 % zoom, sized to the box, and nothing to read.
 *
 * Who waits for the person comes first and in the warning colour; a zone with
 * several hands in the danger colour; the rest stays quiet. A number not
 * measured yet is a dash, never a zero.
 *
 * @module widgets/chantier/ChantierFar
 */

type T = (key: string, vars?: Record<string, string | number>) => string;

export interface FarCounts {
  waiting: number;
  live: number;
  /** Null until main has answered: the crowds come from the files main read. */
  crowds: number | null;
  /** Null until main has answered once. */
  commits: number | null;
}

function Figure({ n, label, color, testId }: { n: number | null; label: string; color: string; testId: string }) {
  return (
    <div data-testid={testId} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, minWidth: 0 }}>
      <span style={{ fontSize: 'clamp(28px, 12cqw, 96px)', lineHeight: 1, color, fontVariantNumeric: 'tabular-nums' }}>{n === null ? '—' : n}</span>
      <span style={{ fontSize: 'clamp(11px, 3cqw, 22px)', color: 'var(--text-secondary)', textAlign: 'center' }}>{label}</span>
    </div>
  );
}

/** The far view. `error`: main could not read, said in the danger colour under the figures. */
export default function ChantierFar({ counts, error, t }: { counts: FarCounts; error: string | null; t: T }) {
  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <div data-testid="chantier-far" style={{
        containerType: 'inline-size', flex: 1, minHeight: 0, display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(0, 1fr))', alignItems: 'center', gap: 12, padding: 16,
      }}>
        <Figure testId="chantier-far-waiting" n={counts.waiting} label={t('chantier.far.waiting')}
          color={counts.waiting > 0 ? 'var(--accent-warning-text)' : 'var(--text-muted)'} />
        <Figure testId="chantier-far-live" n={counts.live} label={t('chantier.far.live')} color="var(--accent-teal-text)" />
        <Figure testId="chantier-far-crowd" n={counts.crowds} label={t('chantier.far.crowd')}
          color={counts.crowds !== null && counts.crowds > 0 ? 'var(--accent-danger-text)' : 'var(--text-muted)'} />
        <Figure testId="chantier-far-commits" n={counts.commits} label={t('chantier.far.commits')} color="var(--text-primary)" />
      </div>
      {error !== null && (
        <span role="alert" data-testid="chantier-far-error" style={{ fontSize: 'clamp(11px, 3cqw, 20px)', color: 'var(--accent-danger)', textAlign: 'center', padding: '0 16px 12px' }}>
          {t('chantier.readFailed', { code: error })}
        </span>
      )}
    </div>
  );
}
