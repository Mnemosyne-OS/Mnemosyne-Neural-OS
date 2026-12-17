// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChantierSummary — the IDE Timeline's summary, in sections (doc 158 §23): what
 * the right panel shows when nothing is pressed.
 *
 * « À toi » first (the agents that wait for the person), then « En cours » zone
 * by zone with each agent and the zone's last commit, the red tests, the mail,
 * the declared plans, and the activity of the window. A name is a button that
 * opens what it names (a robot, a zone, the mailbox, the red tests).
 *
 * @module widgets/chantier/ChantierSummary
 */
import type { ReactNode } from 'react';
import { namesOf, type TimelineSummary } from './devTimelineSummary';

type T = (key: string, vars?: Record<string, string | number>) => string;

const linkBtn = {
  background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--text-primary)',
  font: 'inherit', textAlign: 'left' as const, textDecoration: 'underline', textDecorationColor: 'var(--border-subtle)',
};

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section data-testid={`chantier-summary-${id}`} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span style={{ fontSize: 11, letterSpacing: 0.4, textTransform: 'uppercase', color: 'var(--text-muted)' }}>{title}</span>
      {children}
    </section>
  );
}

export default function ChantierSummary({ s, ago, t, onSelect, onZone, onMail, onTests }: {
  s: TimelineSummary;
  ago: (at: number | null) => string;
  t: T;
  onSelect: (session: string) => void;
  onZone: (key: string) => void;
  onMail: () => void;
  onTests: () => void;
}) {
  const tn = (key: string, n: number, vars: Record<string, string | number> = {}) => t(n === 1 ? `${key}One` : key, { ...vars, n });
  const line = { fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.45 } as const;
  const small = { fontSize: 11, color: 'var(--text-muted)' } as const;
  return (
    <div data-testid="chantier-summary" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <span style={{ fontSize: 13, color: 'var(--text-primary)' }}>{t('chantier.summary.title')}</span>

      {s.waiting.length > 0 && (
        <Section id="yours" title={t('chantier.summary.sections.yours')}>
          {s.waiting.map(w => (
            <span key={w.session} style={{ ...line, color: 'var(--accent-warning-text)' }}>
              <button type="button" style={linkBtn} onClick={() => onSelect(w.session)}>{w.title}</button>
              <span style={small}> · {w.zone} · {t('chantier.summary.waitsFor', { delay: ago(w.seenAt) })}</span>
            </span>
          ))}
        </Section>
      )}

      <Section id="active" title={t('chantier.summary.sections.inProgress')}>
        {s.active.length === 0 && <span style={line}>{t('chantier.summary.quiet')}</span>}
        {s.active.map(z => (
          <div key={z.key} data-testid="chantier-summary-zone" style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <button type="button" style={{ ...linkBtn, fontSize: 12.5, fontWeight: 600 }} onClick={() => onZone(z.key)}>
              {z.name}{z.plan ? ` · ${t('chantier.summary.planOf', { done: z.plan.done, total: z.plan.total })}` : ''}
            </button>
            {z.agents.map(a => (
              <span key={a.session} style={{ ...line, paddingLeft: 10 }}>
                {'• '}<button type="button" style={linkBtn} onClick={() => onSelect(a.session)}>{a.title}</button>
                <span style={{ ...small, color: a.status === 'waiting' ? 'var(--accent-warning-text)' : 'var(--text-muted)' }}>
                  {' · '}{a.status === 'waiting' ? t('chantier.summary.waitsFor', { delay: ago(a.seenAt) }) : t('chantier.summary.seen', { delay: ago(a.seenAt) })}
                </span>
              </span>
            ))}
            {z.lastCommit && (
              <span style={{ ...small, paddingLeft: 10 }}>{t('chantier.summary.lastCommit', { subject: z.lastCommit.subject, delay: ago(z.lastCommit.at) })}</span>
            )}
          </div>
        ))}
      </Section>

      {s.red.length > 0 && (
        <Section id="red" title={t('chantier.summary.sections.red')}>
          {s.red.map(r => (
            <span key={r.session} style={{ ...line, color: 'var(--accent-danger-text)' }}>
              <button type="button" style={linkBtn} onClick={() => onSelect(r.session)}>{r.title}</button>
              <span style={small}>{' · '}{r.failing[0] ?? tn('chantier.summary.failedCount', r.failed ?? 0)}</span>
            </span>
          ))}
          <button type="button" style={{ ...linkBtn, ...small }} onClick={onTests}>{t('chantier.summary.seeRed')}</button>
        </Section>
      )}

      {s.mailWaiting !== null && s.mailWaiting > 0 && (
        <Section id="mail" title={t('chantier.summary.sections.mail')}>
          <button type="button" style={{ ...linkBtn, ...line }} onClick={onMail}>{tn('chantier.summary.mail', s.mailWaiting)}</button>
        </Section>
      )}

      {s.plans.length > 0 && (
        <Section id="plans" title={t('chantier.summary.sections.plans')}>
          {s.plans.map(p => <span key={p.zone} style={line}>{p.zone} · {t('chantier.summary.planOf', { done: p.done, total: p.total })}</span>)}
        </Section>
      )}

      <Section id="activity" title={t('chantier.summary.sections.activity')}>
        <span style={line}>{tn('chantier.summary.commits', s.commits, { hours: s.windowHours })}</span>
        {s.busiest.length > 0 && (
          <span style={small}>{t('chantier.summary.busiest', { zones: namesOf(s.busiest.map(b => `${b.name} (${b.commits})`), t) })}</span>
        )}
      </Section>

      <span style={small}>{t('chantier.hint')}</span>
    </div>
  );
}
