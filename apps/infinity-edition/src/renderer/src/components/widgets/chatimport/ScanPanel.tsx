// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ScanPanel — an export as it was read, before anything is kept. Doc 118 §13.
 *
 * Four views of main's counts, nothing invented:
 *
 *  - the field: one cell per conversation, brighter for more messages;
 *  - kept: who the memory will hold, in what share (`User`, `ChatGPT`…);
 *  - set aside: what will NOT be in memory, and why (custom instructions,
 *    notes the model wrote to its own tools, regenerated replies…);
 *  - over time: conversations per month.
 *
 * The field lights up once when a file has just been read (style-cartouche §7).
 *
 * @module widgets/chatimport/ScanPanel
 */
import { useMemo, useState, type CSSProperties } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { monthHistogram, percent, scanCells, setAside, reportText } from './scanModel';
import './scanPanel.css';

/** Speakers listed by name; past this a group is counted on one line. */
const MAX_SPEAKER_ROWS = 6;

type Inspect = NonNullable<Awaited<ReturnType<Window['mnemo']['chatImport']['inspect']>>['data']>;

/** The copy icon: two sheets. */
function CopyIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <rect x="5" y="5" width="8.5" height="8.5" rx="1.5" />
      <path d="M3 10.5V3.5A1.5 1.5 0 0 1 4.5 2h6" />
    </svg>
  );
}

/** Copies the shape report: the one thing a person can send to get a format fixed. */
export function CopyReportButton({ report }: { report: ChatImportShapeReport }): JSX.Element {
  const { t } = useI18n();
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');
  return (
    <button
      type="button"
      data-testid="chat-import-copy-report"
      className={`cis-copy${state === 'done' ? ' done' : ''}`}
      title={t('chatImport.scan.copyHint')}
      onClick={() => {
        void navigator.clipboard.writeText(reportText(report)).then(
          () => setState('done'),
          (err: unknown) => { console.warn('[chat-import] could not copy the report:', err); setState('failed'); },
        );
      }}
    >
      <CopyIcon />
      {state === 'done' ? t('chatImport.scan.copied') : state === 'failed' ? t('chatImport.scan.copyFailed') : t('chatImport.scan.copy')}
    </button>
  );
}

/**
 * @param selfName the person's own name, shown where a provider archive signs
 * them `User` (display only, the vault file keeps `User`).
 */
export default function ScanPanel({ file, selfName }: { file: Inspect; selfName?: string }): JSX.Element {
  const { t } = useI18n();
  const field = useMemo(() => scanCells(file.conversations), [file]);
  const aside = useMemo(() => setAside(file.totals), [file]);
  const months = useMemo(() => monthHistogram(file.conversations), [file]);
  const kept = file.totals.turns;
  // A main from before the scan (dev, mid-update) sends neither: the cards
  // show what they can instead of crashing the window.
  const speakers = file.speakers ?? [];
  const asideTotal = aside.reduce((n, r) => n + r.count, 0);
  const asideMax = Math.max(1, ...aside.map(r => r.count));
  const monthMax = Math.max(1, ...months.bars.map(b => b.count));

  return (
    <div className="cis" data-testid="chat-import-scan">
      {/* The squares are a picture; the caption under them is what a screen reader reads. */}
      <div className="cis-field">
        {field.cells.map((c, i) => (
          <span key={i} aria-hidden="true" className="cis-cell" style={{ '--w': c.weight, '--i': i } as CSSProperties} />
        ))}
        <span aria-hidden="true" className="cis-sweep" />
        <div className="cis-field-caption">
          <span>{t('chatImport.conversations', { n: file.totals.conversations })}</span>
          {field.per > 1 ? <span>{t('chatImport.scan.perCell', { n: field.per })}</span> : null}
        </div>
      </div>

      <div className="cis-cards">
        <section className="cis-card" data-testid="chat-import-scan-kept">
          <div className="cis-card-title">
            <span>{t('chatImport.scan.kept')}</span>
            <span>{t('chatImport.turns', { n: kept })}</span>
          </div>
          <div className="cis-split">
            {speakers.map(s => (
              <span
                key={`${s.role}-${s.name}`}
                className={s.role === 'self' ? 'cis-self' : 'cis-peer'}
                style={{ width: `${percent(s.count, kept)}%` }}
              />
            ))}
          </div>
          {speakers.slice(0, MAX_SPEAKER_ROWS).map(s => (
            <div key={`${s.role}-${s.name}`} className="cis-row">
              <span className={`cis-dot ${s.role === 'self' ? 'cis-self' : 'cis-peer'}`} />
              <span className="cis-row-label">{s.role === 'self' && s.name === 'User' && selfName ? selfName : s.name}</span>
              <span className="cis-row-value">{s.count} · {percent(s.count, kept)} %</span>
            </div>
          ))}
          {/* A group export has more people than rows: the rest is counted, never dropped. */}
          {speakers.length > MAX_SPEAKER_ROWS ? (
            <span className="cis-none" data-testid="chat-import-scan-more-speakers">
              {t('chatImport.scan.moreSpeakers', { n: speakers.length - MAX_SPEAKER_ROWS })}
            </span>
          ) : null}
        </section>

        <section className="cis-card" data-testid="chat-import-scan-aside">
          <div className="cis-card-title">
            <span>{t('chatImport.scan.setAside')}</span>
            <span>{asideTotal}</span>
          </div>
          {aside.length === 0 ? <span className="cis-none">{t('chatImport.scan.nothingAside')}</span> : null}
          {aside.map(r => (
            <div key={r.reason} className="cis-row">
              <span className="cis-dot cis-aside" />
              {/* 🎭 A reason with no words is shown as the reader's own code. */}
              <span className="cis-row-label">
                {r.key ? t(r.key) : <span className="cis-code">{r.reason}</span>}
              </span>
              <span className="cis-row-value">{r.count}</span>
              <span className="cis-bar"><span style={{ width: `${(r.count / asideMax) * 100}%` }} /></span>
            </div>
          ))}
        </section>

        <section className="cis-card" data-testid="chat-import-scan-time">
          <div className="cis-card-title">
            <span>{t('chatImport.scan.overTime')}</span>
            {months.undated > 0 ? <span>{t('chatImport.scan.undated', { n: months.undated })}</span> : null}
          </div>
          {months.bars.length === 0 ? (
            <span className="cis-none">{t('chatImport.noDates')}</span>
          ) : (
            <>
              <div className="cis-timeline">
                {months.bars.map((b, i) => (
                  <span
                    key={b.month}
                    title={`${b.month} · ${b.count}`}
                    className={`cis-month${b.count === 0 ? ' empty' : ''}`}
                    style={{ height: b.count ? `${(b.count / monthMax) * 100}%` : undefined, '--i': i } as CSSProperties}
                  />
                ))}
              </div>
              <div className="cis-timeline-ends">
                <span>{months.bars[0]?.month}</span>
                {months.olderLeftOut > 0 ? <span>{t('chatImport.scan.older', { n: months.olderLeftOut })}</span> : null}
                <span>{months.bars[months.bars.length - 1]?.month}</span>
              </div>
            </>
          )}
        </section>
      </div>

      {file.report ? <CopyReportButton report={file.report} /> : null}
    </div>
  );
}
