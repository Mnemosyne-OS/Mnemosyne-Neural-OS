// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CreationStudio — the Création screen (doc 270 §5, lot 3): the person says
 * what they want, and watches the app being written.
 *
 *  - Sections: each section of the plan with its role, what it reads and
 *    writes, and every try (its model, its duration, its verdict, every
 *    reason); a send-back by the whole page is said as such; then the whole
 *    page's checks;
 *  - En ce moment: the step and what such a step usually takes, the plan's
 *    variables (those the section being written reads and writes stand out),
 *    the model's thought in headings and lists, then its code in the theme's
 *    colours, as they stream (doc 270 §14.13);
 *  - Plan: the request, the plan (its shared state, its tables), the plan's
 *    tries with their problems, the journal;
 *  - L'app: the real page, green sections and the places still to write,
 *    framed again each time a section turns green;
 *  - Matériel: processor (each core), memory, graphics card and its memory
 *    (a memory near full in the theme's warning colours), the writing speed.
 *
 * The panes say what the bench viewer says, by its rules
 * (tools/creation-bench/viewer.html, doc 270 §13.1). Everything shown comes
 * from the engine's doors (main/creation/creationLive): a motion means
 * something is happening (style-cartouche §7, doc 270 §6). Only the stream
 * pane redraws with each streamed piece. The job runs in main: closing this
 * screen never stops it, and reopening it shows where it stands. When a build
 * it watched ends green, the app opens on the board as a cartridge.
 *
 * @module components/creation/CreationStudio
 */
import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type KeyboardEvent as ReactKeyboardEvent, type ReactElement, type SetStateAction } from 'react';
import type { CreationRecord, CreationRole } from '../../../../shared/types/creation/creationEngine';
import type { LiveCheck, LiveJob, LiveSnapshot, LiveStep } from '../../../../shared/types/creation/creationLive';
import type { PlanState } from '../../../../shared/types/creation/creationPlan';
import { getTargetOrigin } from '../../hooks/usePluginBridge';
import { useI18n } from '../../i18n/useI18n';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { collectDesignTokens } from '../../theme/designTokens';
import { paintedThemeBase } from '../../theme/useTheme';
import { openSettingsAt } from '../../lib/settingsDeepLink';
import { codeLang, highlight, tokenLines, type Token } from './codeHighlight';
import {
  answerSegments, attemptLines, callRefs, callsKey, checkPageUrl, clock, currentCall, currentCheck, durationOf,
  inlineParts, lastPageOf, loadLevel, modelLines, PAGE_HEIGHT_MESSAGE, pageCheckLines, planAttemptLines, planVars, previewUrl, progressOf, readPlanDraft,
  removedSections, sectionChip, sectionUse, sectionViews, splitThought, stepEstimate, stepTopic, textChunks,
  type AttemptLine, type CallRef, type PlanAttemptLine, type PlanDraft, type PlanVars, type SectionChip, type SectionUse,
  type SectionView,
} from './creationLiveModel';
import MemoryDeckStart from './MemoryDeckStart';
import { useCreationLive } from './useCreationLive';
import CreationBrief from './CreationBrief';
import { readProMode, writeProMode, readResultView, writeResultView, RESULT_VIEWS, type ResultView } from './creationBriefModel';
import CreationCloudChoice from './CreationCloudChoice';
import CreationReview from './CreationReview';
import { BetaNoticeBadge, BetaNoticeDialog } from '../ui/BetaNotice';
import { cloudCostOf, cloudOfRoutes, DEFAULT_CAP_USD, pickOn, readCloudPick, type Spend, writeCloudPick, type AdviceLine, type CloudPick } from './creationCloudModel';
import {
  deletePastCreation, downloadMissingModel, followLastPassed, lastPassedOf, launchCreation, listenEscape, modelsText, onMissingModelProgress,
  openCreationOnBoard, pinPastCreation, readAdvice, readPast, resumeCreation, stopJob,
  type Evolving, type Framed, type Opening, type PastState, type StartError,
} from './creationStudioActions';
import './creationStudio.css';
import './creationBrief.css';

type T = ReturnType<typeof useI18n>['t'];

export interface CreationStudioProps {
  /** What the person asked for where they opened the screen: the creation starts with it. */
  initialRequest: string | null;
  onClose(): void;
}

// ── Icons (inline SVG, style-cartouche §3) ──────────────────────────────────

const Icon = {
  check: <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  cross: <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>,
  close: <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>,
  stop: <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><rect x="3.5" y="3.5" width="9" height="9" rx="1.5" fill="currentColor" /></svg>,
  play: <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M5 3.5v9l7-4.5z" fill="currentColor" /></svg>,
  spark: <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8z" fill="currentColor" /></svg>,
  dot: <svg viewBox="0 0 16 16" width="10" height="10" aria-hidden="true"><circle cx="8" cy="8" r="3" fill="currentColor" /></svg>,
  follow: <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M1.5 8.5h3l2-5 3 9 2-4h3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  app: <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><rect x="2" y="2.5" width="12" height="11" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M2 6h12" stroke="currentColor" strokeWidth="1.5" /></svg>,
  plan: <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M6 4h8M6 8h8M6 12h8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /><circle cx="2.8" cy="4" r="1" fill="currentColor" /><circle cx="2.8" cy="8" r="1" fill="currentColor" /><circle cx="2.8" cy="12" r="1" fill="currentColor" /></svg>,
  table: <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.4" /><path d="M2 6.5h12M6.5 6.5V13" stroke="currentColor" strokeWidth="1.4" /></svg>,
  state: <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M8 2.5L13.5 8 8 13.5 2.5 8z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /></svg>,
  back: <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  pin: <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M6 2.5h4M7 2.5v4L4.5 9h7L9 6.5v-4M8 9v4.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  pinned: <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M6 2.5h4M7 2.5v4L4.5 9h7L9 6.5v-4z" fill="currentColor" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /><path d="M8 9v4.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>,
  trash: <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M2.5 4.5h11M6.5 4.5V3h3v1.5M4 4.5l.7 9h6.6l.7-9M6.7 7v4.5M9.3 7v4.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  board: <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M9 2.5h4.5V7M13.5 2.5 7.5 8.5M12 9.5v3.5a.5.5 0 0 1-.5.5h-8a.5.5 0 0 1-.5-.5v-8a.5.5 0 0 1 .5-.5H7" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  enlarge: <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  edit: <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M10.5 2.5l3 3-8 8H2.5v-3z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /></svg>,
  phone: <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><rect x="4.5" y="1.5" width="7" height="13" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.4" /><path d="M7 12.3h2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>,
  tablet: <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><rect x="2.5" y="2" width="11" height="12" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.4" /><path d="M7 11.8h2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>,
  fit: <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><rect x="1.5" y="3" width="13" height="8.5" rx="1.2" fill="none" stroke="currentColor" strokeWidth="1.4" /><path d="M5.5 13.5h5M8 11.5v2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>,
  kept: <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M12.5 8A4.5 4.5 0 1 1 8 3.5h2.5M9 1.5l2 2-2 2" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>,
};

/**
 * The value of the last render while `key` stays the same: what the slow panes
 * read keeps its identity through the streamed pieces, so they redraw only when
 * their own subject moves.
 */
function useStable<V>(value: V, key: string): V {
  const kept = useRef<{ key: string; value: V } | null>(null);
  if (!kept.current || kept.current.key !== key) kept.current = { key, value };
  return kept.current.value;
}

/** « 6 min 39 s », « 51 s ». */
function durationText(t: T, ms: number): string {
  const { min, sec } = durationOf(ms);
  return min > 0 ? t('creation.dur.min', { m: min, s: String(sec).padStart(2, '0') }) : t('creation.dur.sec', { s: sec });
}

/** The time of day of `at`, in the app's language. */
function timeOf(at: number, lang: string): string {
  try {
    return new Date(at).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  } catch (err) {
    // A language tag the engine does not know: the machine's own format still says the time.
    console.warn('[CREATION] time unreadable in', lang, err);
    return new Date(at).toLocaleTimeString();
  }
}

function labelOfSection(record: CreationRecord | null, name: string): string {
  return record?.plan.sections.find((s) => s.name === name)?.label ?? name;
}

/** Every reason, whole: a reason cut short hides the one word that says what to fix. */
function Reasons({ reasons }: { reasons: readonly string[] }) {
  if (!reasons.length) return null;
  return <ul className="cs-why">{reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>;
}

// ── Sections ────────────────────────────────────────────────────────────────

const CHIP_TONE: Record<SectionChip['key'], 'run' | 'muted' | 'ok' | 'bad'> = {
  todo: 'muted', writing: 'run', rewriting: 'run', checking: 'run', green: 'ok', greenAfter: 'ok', red: 'bad',
};

function chipText(t: T, chip: SectionChip): string {
  return chip.key === 'greenAfter' ? t('creation.chip.greenAfter', { n: chip.n }) : t(`creation.chip.${chip.key}`);
}

/** The words of a try's role: a section's own try needs none, the large model's says so. */
function roleWord(t: T, role: CreationRole | null): string | null {
  return role === 'escalate' ? t('creation.escalated') : null;
}

interface LineWords { t: T; lang: string; labelOf(id: string): string; before: string }

function AttemptItem({ line, w }: { line: AttemptLine; w: LineWords }) {
  const { t } = w;
  if (line.kind === 'sentBack') {
    return (
      <li className="cs-att is-back">
        <span className="cs-att-head">
          <b>{t('creation.att.sentBack', { at: timeOf(line.at, w.lang) })}</b>
          {line.before && <span className="cs-before">{w.before}</span>}
        </span>
        <Reasons reasons={line.reasons} />
      </li>
    );
  }
  if (line.kind === 'live') {
    const role = roleWord(t, line.role);
    return (
      <li className="cs-att is-live">
        <span className="cs-att-head">
          <b>{t('creation.att.try', { n: line.n })}</b>
          {role && <span>{role}</span>}
          {line.model && <span>{w.labelOf(line.model)}</span>}
          <span className="cs-run">{t(line.what === 'writing' ? 'creation.att.writing' : 'creation.att.checking')}</span>
        </span>
      </li>
    );
  }
  const role = roleWord(t, line.role);
  return (
    <li className={`cs-att ${line.ok ? 'is-ok' : 'is-bad'}`}>
      <span className="cs-att-head">
        <b>{t('creation.att.try', { n: line.n })}</b>
        {role && <span>{role}</span>}
        <span>{w.labelOf(line.model)}</span>
        <span className="cs-mono">{durationText(t, line.ms)}</span>
        <span className={line.ok ? 'cs-ok' : 'cs-bad'}>{t(line.ok ? 'creation.att.green' : 'creation.att.red')}</span>
        {line.before && <span className="cs-before">{w.before}</span>}
      </span>
      <Reasons reasons={line.reasons} />
      {line.note && <span className="cs-att-note">{t('creation.att.note', { note: line.note })}</span>}
    </li>
  );
}

/** What the app's pane frames: the app as it grows (null), or the last page checked for a section (null section: the whole app). */
/** The button that frames a checked page in the app's pane. */
function PageButton({ section, framed, onFrame, t }: { section: string | null; framed: Framed; onFrame(section: string | null): void; t: T }) {
  const on = !!framed && framed.section === section;
  return (
    <button type="button" className={`cs-link cs-page-btn${on ? ' is-chosen' : ''}`} aria-pressed={on} onClick={() => onFrame(section)}>
      {t('creation.seePage')}
    </button>
  );
}

interface SectionCardProps {
  view: SectionView;
  index: number;
  lines: AttemptLine[];
  /** The last page checked for it in this job, if one was written. */
  page: string | null;
  framed: Framed;
  onFrame(section: string | null): void;
  w: LineWords;
}

function SectionCard({ view, index, lines, page, framed, onFrame, w }: SectionCardProps) {
  const { t } = w;
  const chip = sectionChip(view);
  return (
    <li className={`cs-sec is-${view.phase}`} data-section={view.name} style={{ animationDelay: `${Math.min(index, 11) * 60}ms` }}>
      <div className="cs-sec-head">
        <span className="cs-tile-num">{index + 1}</span>
        <span className="cs-sec-label">{view.label}</span>
        <span className="cs-sec-name">{view.name}</span>
        <span className={`cs-sec-chip is-${CHIP_TONE[chip.key]}`}>{chipText(t, chip)}</span>
      </div>
      {view.role && <p className="cs-sec-role">{view.role}</p>}
      {(view.reads.length > 0 || view.writes.length > 0) && (
        <p className="cs-sec-io">
          {view.reads.length > 0 && <span>{t('creation.reads', { list: view.reads.join(', ') })}</span>}
          {view.writes.length > 0 && <span>{t('creation.writes', { list: view.writes.join(', ') })}</span>}
        </p>
      )}
      {lines.length > 0 && <ol className="cs-atts">{lines.map((l, i) => <AttemptItem key={i} line={l} w={w} />)}</ol>}
      {view.history > 0 && <p className="cs-small cs-muted">{t('creation.att.history', { n: view.history })}</p>}
      {page && <PageButton section={view.name} framed={framed} onFrame={onFrame} t={t} />}
    </li>
  );
}

interface SectionsPaneProps {
  record: CreationRecord | null;
  calls: CallRef[];
  checks: LiveCheck[];
  step: LiveStep;
  job: LiveJob | null;
  /** The plan as far as it is written, while no plan has passed yet. */
  draft: PlanDraft | null;
  running: boolean;
  framed: Framed;
  onFrame(section: string | null): void;
  labelOf(id: string): string;
  t: T;
  lang: string;
}

const SectionsPane = memo(function SectionsPane({ record, calls, checks, step, job, draft, running, framed, onFrame, labelOf, t, lang }: SectionsPaneProps) {
  const views = useMemo(() => sectionViews({ record, calls, checks, step }), [record, calls, checks, step]);
  const live = useMemo(() => ({ call: currentCall({ calls }), check: currentCheck({ checks, step }) }), [calls, checks, step]);
  const pages = useMemo(() => pageCheckLines(record, job), [record, job]);
  const removed = useMemo(() => removedSections(record), [record]);
  const { green, total } = progressOf(record);
  const w: LineWords = { t, lang, labelOf, before: t(job?.kind === 'change' ? 'creation.before.change' : 'creation.before.build') };
  const pageLive = live.check && live.check.section === null && live.check.ok === null;

  // The section being written or checked stays in view: a check passing or failing is seen.
  const body = useRef<HTMLDivElement>(null);
  const active = views.find((v) => v.phase === 'writing' || v.phase === 'checking')?.name ?? null;
  useEffect(() => {
    const box = body.current;
    if (!box || !active) return;
    const card = box.querySelector<HTMLElement>(`[data-section="${active}"]`);
    if (!card) return;
    const b = box.getBoundingClientRect();
    const c = card.getBoundingClientRect();
    if (c.top < b.top || c.bottom > b.bottom) box.scrollTop += c.top - b.top - 8;
  }, [active]);

  return (
    <section className="cs-panel cs-sections" aria-label={t('creation.panel.sections')}>
      <header className="cs-panel-head">
        <span>{t('creation.panel.sections')}</span>
        {total > 0 && <span className="cs-count">{green}/{total}</span>}
      </header>
      {total > 0 && (
        <div className="cs-progress" aria-hidden="true">
          <span style={{ transform: `scaleX(${green / total})` }} />
        </div>
      )}
      <div className="cs-scroll" ref={body}>
        <ol className="cs-secs">
          {views.map((v, i) => (
            <SectionCard
              key={v.name} view={v} index={i} lines={attemptLines(record, v.name, job, live)}
              page={lastPageOf(checks, v.name)} framed={framed} onFrame={onFrame} w={w}
            />
          ))}
          {!views.length && draft?.sections.map((s, i) => (
            <li key={s.name} className="cs-tile is-draft">
              <span className="cs-tile-num">{i + 1}</span>
              <span className="cs-tile-main">
                <span className="cs-tile-name">{s.label ?? s.name}</span>
                <span className="cs-tile-sub">{t('creation.phase.planned')}</span>
              </span>
            </li>
          ))}
          {!views.length && !draft?.sections.length && (
            <li className="cs-empty">{t(step.what === 'finished' ? 'creation.noPlan' : 'creation.planComing')}</li>
          )}
        </ol>
        {removed.length > 0 && <p className="cs-small cs-muted cs-pad">{t('creation.removed', { list: removed.join(', ') })}</p>}
        {record && (
          <PageChecks record={record} checks={checks} pages={pages} pageLive={pageLive} running={running} framed={framed} onFrame={onFrame} w={w} />
        )}
      </div>
    </section>
  );
});

interface PageChecksProps {
  record: CreationRecord;
  checks: LiveCheck[];
  pages: ReturnType<typeof pageCheckLines>;
  pageLive: boolean | null;
  running: boolean;
  framed: Framed;
  onFrame(section: string | null): void;
  w: LineWords;
}

/** The whole page's checks: each verdict, the one running, the page to frame, what blocks it. */
function PageChecks({ record, checks, pages, pageLive, running, framed, onFrame, w }: PageChecksProps) {
  const { t, lang } = w;
  const blocked = record.blocked ?? null;
  return (
          <div className="cs-block">
            <h3 className="cs-block-head">{t('creation.block.page')}</h3>
            {(pages.length > 0 || pageLive) && (
              <ol className="cs-atts">
                {pages.map((p) => (
                  <li key={p.n} className={`cs-att ${p.ok ? 'is-ok' : 'is-bad'}`}>
                    <span className="cs-att-head">
                      <b>{t('creation.page.check', { n: p.n, at: timeOf(p.at, lang) })}</b>
                      <span className={p.ok ? 'cs-ok' : 'cs-bad'}>{t(p.ok ? 'creation.page.green' : 'creation.page.red')}</span>
                      {p.before && <span className="cs-before">{w.before}</span>}
                    </span>
                    <Reasons reasons={p.reasons} />
                  </li>
                ))}
                {pageLive && (
                  <li className="cs-att is-live">
                    <span className="cs-att-head"><b>{t('creation.page.running')}</b></span>
                  </li>
                )}
              </ol>
            )}
            {!pages.length && !pageLive && <p className="cs-small cs-muted">{t(running ? 'creation.page.notYet' : 'creation.page.none')}</p>}
            {lastPageOf(checks, null) && <PageButton section={null} framed={framed} onFrame={onFrame} t={t} />}
            {blocked && (
              <p className="cs-small cs-bad">
                {blocked.section
                  ? t('creation.page.blockedSection', { section: labelOfSection(record, blocked.section) })
                  : t('creation.page.blockedPage')}
              </p>
            )}
          </div>
  );
}

// ── Plan: the request, the plan, its tries, the journal ─────────────────────

function stateText(t: T, st: PlanState): string {
  const fields = st.fields?.length ? ` {${st.fields.map((f) => f.name).join(', ')}}` : '';
  return `${st.name} (${st.type}${fields}${st.persist ? `, ${t('creation.plan.kept')}` : ''})`;
}

function PlanAttemptItem({ line, w }: { line: PlanAttemptLine; w: LineWords }) {
  const { t } = w;
  const state = line.live ? 'is-live' : line.ok === null ? '' : line.ok ? 'is-ok' : 'is-bad';
  return (
    <li className={`cs-att ${state}`}>
      <span className="cs-att-head">
        <b>{t(line.kind === 'phase' ? 'creation.planAtt.phase' : 'creation.planAtt.plan', { n: line.n })}</b>
        <span>{w.labelOf(line.model)}</span>
        {line.ms !== null && <span className="cs-mono">{durationText(t, line.ms)}</span>}
        {line.live && <span className="cs-run">{t('creation.att.writing')}</span>}
        {!line.live && line.ok !== null && (
          <span className={line.ok ? 'cs-ok' : 'cs-bad'}>{t(line.ok ? 'creation.planAtt.accepted' : 'creation.planAtt.refused')}</span>
        )}
        {line.before && <span className="cs-before">{w.before}</span>}
      </span>
      <Reasons reasons={line.problems} />
      {line.notes.length > 0 && <span className="cs-att-note">{t('creation.planAtt.notes', { notes: line.notes.join(' ; ') })}</span>}
    </li>
  );
}

interface PlanPaneProps {
  record: CreationRecord | null;
  job: LiveJob | null;
  lines: PlanAttemptLine[];
  log: string[];
  labelOf(id: string): string;
  t: T;
  lang: string;
}

const PlanPane = memo(function PlanPane({ record, job, lines, log, labelOf, t, lang }: PlanPaneProps) {
  const plan = record?.plan ?? null;
  // A creation written by code alone (the memory deck) names no model: its routes are the catalogue's.
  const codeOnly = !!plan && plan.sections.length > 0 && plan.sections.every((s) => !!s.module);
  const routes = codeOnly ? undefined : record?.models?.routes;
  const modelOf = (role: CreationRole): string => {
    const r = routes?.[role];
    if (!r) return '—';
    if (r.route === 'local') return labelOf(r.localModelId);
    return r.cloudModelId ? labelOf(r.cloudModelId) : t('creation.cloud');
  };
  const w: LineWords = { t, lang, labelOf, before: t('creation.before.change') };
  const request = record?.request ?? (job?.kind === 'change' ? null : job?.request) ?? '';
  return (
    <section className="cs-panel cs-context" aria-label={t('creation.panel.plan')}>
      <header className="cs-panel-head"><span>{t('creation.panel.plan')}</span></header>
      <div className="cs-scroll">
        <div className="cs-block">
          <h3 className="cs-block-head">{t('creation.block.request')}</h3>
          {request && <p className="cs-request-text">{request}</p>}
          {job?.kind === 'change' && job.request && <p>{t('creation.request.phase', { sentence: job.request })}</p>}
          {record?.phases?.map((ph, i) => (
            <p key={i} className="cs-small cs-muted">{t('creation.request.pastPhase', { sentence: ph.sentence, list: ph.rewrite.join(', ') || '—' })}</p>
          ))}
          {routes && (
            <p className="cs-small cs-muted">{t('creation.request.models', { plan: modelOf('plan'), section: modelOf('section'), escalate: modelOf('escalate') })}</p>
          )}
        </div>
        {plan && (
          <div className="cs-block">
            <h3 className="cs-block-head">{t('creation.block.plan')}</h3>
            <p>
              <b>{plan.name}</b>
              {' · '}{t(`creation.layout.${plan.layout}`)}
              {' · '}{t('creation.plan.sections', { n: plan.sections.length })}
            </p>
            {plan.summary && <p className="cs-muted">{plan.summary}</p>}
            <p className="cs-small">
              {plan.state?.length ? t('creation.plan.state', { list: plan.state.map((st) => stateText(t, st)).join(' · ') }) : t('creation.plan.noState')}
            </p>
            <p className="cs-small">
              {plan.tables?.length
                ? t('creation.plan.tables', { list: plan.tables.map((tb) => `${tb.name} (${t('creation.plan.rows', { n: tb.rows.length })})`).join(' · ') })
                : t('creation.plan.noTables')}
            </p>
          </div>
        )}
        <div className="cs-block">
          <h3 className="cs-block-head">{t('creation.block.planAttempts')}</h3>
          {lines.length > 0
            ? <ol className="cs-atts">{lines.map((l, i) => <PlanAttemptItem key={i} line={l} w={w} />)}</ol>
            : <p className="cs-small cs-muted">{t('creation.planAtt.none')}</p>}
        </div>
        <div className="cs-block">
          <h3 className="cs-block-head">{t('creation.block.journal')}</h3>
          {log.length > 0
            ? <pre className="cs-journal">{log.join('\n')}</pre>
            : <p className="cs-small cs-muted">{t('creation.journal.empty')}</p>}
        </div>
      </div>
    </section>
  );
});

// ── En ce moment ────────────────────────────────────────────────────────────

function StepLine({ snap, t, labelOf }: { snap: LiveSnapshot; t: T; labelOf(id: string): string }) {
  const topic = stepTopic(snap);
  const [now, setNow] = useState(() => Date.now());
  const running = snap.step.what !== 'finished' && snap.step.what !== 'idle';
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(id);
  }, [running]);
  const since = clock(now - snap.step.since);
  // What this step usually takes, from the same steps already done here; nothing to go by, nothing shown.
  const estimate = stepEstimate(snap, labelOf);
  // A call's time runs from its start, a model load included, as the estimate's samples do: the
  // step's clock starts again after a load.
  const step = snap.step;
  const callStart = step.what === 'writing' ? snap.calls.find((c) => c.n === step.call)?.startedAt : undefined;
  const over = !!estimate && now - (callStart ?? step.since) > estimate.ms;
  const label = (() => {
    switch (topic.kind) {
      case 'starting': return t('creation.step.starting');
      // The first use of an engine downloads it first (~360 MB): its percent, never a mute wait.
      case 'loading': return topic.install !== undefined
        ? t('creation.step.installing', { pct: topic.install })
        : t('creation.step.loading', { model: topic.model });
      case 'writing': return topic.section
        ? t('creation.step.writingSection', { section: labelOfSection(snap.record, topic.section), n: topic.attempt })
        : t('creation.step.writingPlan', { n: topic.attempt });
      case 'checking': return topic.section
        ? t('creation.step.checkingSection', { section: labelOfSection(snap.record, topic.section) })
        : t('creation.step.checkingPage');
      default: return null;
    }
  })();
  if (!label) return null;
  return (
    <div className={`cs-step is-${snap.step.what}`} role="status">
      <span className="cs-step-pulse" aria-hidden="true" />
      <span className="cs-step-text">{label}</span>
      {topic.kind === 'writing' && <span className="cs-step-model">{topic.model}</span>}
      <span className="cs-step-time">{since}</span>
      {estimate && (
        <span className={`cs-step-est${over ? ' is-over' : ''}`} title={t('creation.step.estimateWhy', { n: estimate.n })}>
          {t('creation.step.estimate', { time: clock(estimate.ms) })}
        </span>
      )}
    </div>
  );
}

// ── The plan's variables ────────────────────────────────────────────────────

/**
 * The plan's tables and shared state, each as soon as the plan names it; the
 * ones the section being written reads and writes stand out, the others step
 * back (doc 270 §14.13).
 */
const VarsStrip = memo(function VarsStrip({ vars, use, t }: { vars: PlanVars; use: SectionUse | null; t: T }) {
  if (!vars.tables.length && !vars.state.length) return null;
  const badges = (read: boolean, write: boolean) => (
    <>
      {read && <span className="cs-var-badge is-read">{t('creation.var.reads')}</span>}
      {write && <span className="cs-var-badge is-write">{t('creation.var.writes')}</span>}
    </>
  );
  const tone = (read: boolean, write: boolean) => `cs-var${read ? ' is-read' : ''}${write ? ' is-write' : ''}`;
  const delay = (index: number) => ({ animationDelay: `${Math.min(index, 11) * 50}ms` });
  return (
    <ul className={`cs-vars${use ? ' is-focused' : ''}`} aria-label={t('creation.var.title')}>
      {vars.tables.map((tb, i) => {
        const read = !!use && (use.tables.includes(tb.name) || use.reads.includes(tb.name));
        const write = !!use && use.writes.includes(tb.name);
        return (
          <li key={`t:${tb.name}`} className={tone(read, write)} style={delay(i)} title={tb.columns.join(', ')} data-var={tb.name}>
            <span className="cs-var-icon" role="img" aria-label={t('creation.var.table')}>{Icon.table}</span>
            <code className="cs-var-name">{tb.name}</code>
            <span className="cs-var-meta">{t('creation.plan.rows', { n: tb.rows })}</span>
            {badges(read, write)}
          </li>
        );
      })}
      {vars.state.map((st, i) => {
        const read = !!use && use.reads.includes(st.name);
        const write = !!use && use.writes.includes(st.name);
        return (
          <li key={`s:${st.name}`} className={tone(read, write)} style={delay(vars.tables.length + i)} data-var={st.name}>
            <span className="cs-var-icon" role="img" aria-label={t('creation.var.state')}>{Icon.state}</span>
            <code className="cs-var-name">{st.name}</code>
            {st.type && <code className="cs-var-type">{st.type}</code>}
            {st.fields.length > 0 && <code className="cs-var-fields" title={st.fields.join(', ')}>{`{${st.fields.join(', ')}}`}</code>}
            {st.persist && <span className="cs-var-kept" role="img" aria-label={t('creation.plan.kept')} title={t('creation.plan.kept')}>{Icon.kept}</span>}
            {badges(read, write)}
          </li>
        );
      })}
    </ul>
  );
});

// ── The thought and the answer, drawn ───────────────────────────────────────

/** Bold and inline code in a line of a model's text; every other character as typed. */
function Inline({ text }: { text: string }) {
  return (
    <>
      {inlineParts(text).map((p, i) => (p.kind === 'bold'
        ? <strong key={i}>{p.s}</strong>
        : p.kind === 'code' ? <code key={i}>{p.s}</code> : <Fragment key={i}>{p.s}</Fragment>))}
    </>
  );
}

/**
 * One paragraph of a model's text, drawn again only when it changes. Not the
 * chat's MiniMarkdown: on the shape local models reason in, it renumbered every
 * list from 1, took `    *   **Role:**` for italics and lost its star, and read
 * `price * qty * 2` the same way (doc 270 §14.13).
 */
const Paragraph = memo(function Paragraph({ text }: { text: string }) {
  const lines = modelLines(text);
  return (
    <div className="cs-para">
      {lines.map((l, i) => {
        switch (l.kind) {
          case 'head': return <div key={i} className={`cs-tl is-head is-h${l.level}`}><Inline text={l.text} /></div>;
          case 'item': return (
            <div key={i} className="cs-tl is-item" style={{ paddingLeft: `${l.indent * 0.5}em` }}>
              <span className="cs-tl-marker">{l.marker}</span>
              <span><Inline text={l.text} /></span>
            </div>
          );
          case 'code': return <div key={i} className="cs-tl is-code">{l.text}</div>;
          case 'rule': return <div key={i} className="cs-tl is-rule" />;
          default: return <div key={i} className="cs-tl"><Inline text={l.text} /></div>;
        }
      })}
    </div>
  );
});

/** A model's text in headings, items, bold and code, paragraph by paragraph: only the last one grows. */
function ModelText({ text }: { text: string }) {
  const chunks = useMemo(() => textChunks(text), [text]);
  return <>{chunks.map((c, i) => <Paragraph key={i} text={c} />)}</>;
}

function sameTokens(a: { tokens: Token[] }, b: { tokens: Token[] }): boolean {
  return a.tokens.length === b.tokens.length && a.tokens.every((tok, i) => {
    const other = b.tokens[i];
    return other !== undefined && tok.k === other.k && tok.s === other.s;
  });
}

/** One line of code in the theme's colours: a line already written is not drawn again. */
const CodeLine = memo(function CodeLine({ tokens }: { tokens: Token[] }) {
  return <>{tokens.map((tok, i) => (tok.k ? <span key={i} className={`cs-tok-${tok.k}`}>{tok.s}</span> : <Fragment key={i}>{tok.s}</Fragment>))}</>;
}, sameTokens);

/** A block of code as the model writes it, coloured by its language; the caret ends the block being written. */
function CodeBlock({ code, lang, caret }: { code: string; lang: string; caret: boolean }) {
  const lines = useMemo(() => tokenLines(highlight(code, codeLang(lang))), [code, lang]);
  return (
    <div className="cs-codeblock">
      <span className="cs-lang">{lang}</span>
      <pre>
        {lines.map((l, i) => <Fragment key={i}>{i > 0 && '\n'}<CodeLine tokens={l} /></Fragment>)}
        {caret && <span className="cs-caret" aria-hidden="true" />}
      </pre>
    </div>
  );
}

/**
 * Follows the end of a growing text unless the person scrolled up to read; a new call (`key`)
 * is followed again from its start.
 */
function useFollow(dep: unknown, key: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const onScroll = useCallback(() => {
    const el = ref.current;
    if (el) pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
  }, []);
  useEffect(() => { pinned.current = true; }, [key]);
  useEffect(() => {
    const el = ref.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [dep, key]);
  return { ref, onScroll };
}

interface NowPanelProps {
  snap: LiveSnapshot;
  /** The plan's tables and shared state, from the record or the plan being written. */
  vars: PlanVars;
  labelOf(id: string): string;
  t: T;
  lang: string;
}

function NowPanel({ snap, vars, labelOf, t, lang }: NowPanelProps) {
  const call = currentCall(snap);
  const stream = snap.stream;
  const shown = stream ? snap.calls.find((c) => c.n === stream.call) ?? null : null;
  const { thought, answer, thinking } = useMemo(() => splitThought(snap.stream?.text ?? ''), [snap.stream]);
  const writing = !!call && shown?.n === call.n;
  const follow = useFollow(thought.length + answer.length, shown?.n ?? null);
  // The answer in prose and code blocks; a plan is JSON, a section JSX, when no fence names its language.
  const segments = useMemo(() => answerSegments(answer, shown?.role === 'plan' ? 'json' : 'jsx'), [answer, shown?.role]);
  const use = useMemo(() => sectionUse(snap.record, shown?.section ?? null), [snap.record, shown?.section]);
  const answerCaret = writing && !thinking;
  // What the model of the call shown was told, the bench viewer's « message sent to the model ».
  const [view, setView] = useState<'answer' | 'received'>('answer');
  const received = snap.received && shown && snap.received.call === shown.n ? snap.received : null;
  const told = received ? `${received.system}\n\n${'─'.repeat(32)}\n\n${received.prompt}` : '';
  const showTold = view === 'received' && !!received;
  return (
    <section className="cs-panel cs-coder" aria-label={t('creation.panel.now')}>
      <NowHead snap={snap} shown={shown} received={received} showTold={showTold} told={told} setView={setView} t={t} lang={lang} />
      <StepLine snap={snap} t={t} labelOf={labelOf} />
      <VarsStrip vars={vars} use={use} t={t} />
      {showTold
        ? <pre className="cs-code is-told">{told}</pre>
        : <ModelStream follow={follow} writing={writing} thinking={thinking} thought={thought} segments={segments} answerCaret={answerCaret} t={t} lang={lang} />}
    </section>
  );
}

interface NowHeadProps {
  snap: LiveSnapshot;
  shown: LiveSnapshot['calls'][number] | null;
  received: LiveSnapshot['received'] | null;
  showTold: boolean;
  told: string;
  setView(view: 'answer' | 'received'): void;
  t: T;
  lang: string;
}

/** The call shown (its section, try and number), and the answer / what it was told switch. */
function NowHead({ snap, shown, received, showTold, told, setView, t, lang }: NowHeadProps) {
  return (
      <header className="cs-panel-head">
        <span>{t('creation.panel.now')}</span>
        {shown && (
          <span className="cs-muted">
            {shown.section ? labelOfSection(snap.record, shown.section) : t('creation.planWord')}
            {' · '}{t('creation.attempt', { n: shown.attempt })}
            {' · '}{t('creation.call', { n: shown.n })}
          </span>
        )}
        {received && (
          <span className="cs-seg" role="group">
            <button type="button" className={`cs-seg-btn${!showTold ? ' is-chosen' : ''}`} aria-pressed={!showTold} onClick={() => setView('answer')}>
              {t('creation.answer')}
            </button>
            <button type="button" className={`cs-seg-btn${showTold ? ' is-chosen' : ''}`} aria-pressed={showTold} onClick={() => setView('received')}>
              {t('creation.receivedChars', { n: told.length.toLocaleString(lang) })}
            </button>
          </span>
        )}
      </header>
  );
}

interface ModelStreamProps {
  follow: ReturnType<typeof useFollow>;
  writing: boolean;
  thinking: boolean;
  thought: string;
  segments: ReturnType<typeof answerSegments>;
  answerCaret: boolean;
  t: T;
  lang: string;
}

/** The model's thought, then its answer, in one scroll that follows the end. */
function ModelStream({ follow, writing, thinking, thought, segments, answerCaret, t, lang }: ModelStreamProps) {
  return (
          // The model's whole thought, then its whole answer, in one scroll that follows the end
          // while they are written: the reasoning is read to learn, so nothing is cut (doc 270 §14.12).
          // The thought in headings, lists and bold; the code in the theme's colours (§14.13).
          <div ref={follow.ref} onScroll={follow.onScroll} className={`cs-code${writing ? ' is-live' : ''}`}>
            {thought && (
              <div className={`cs-thought${thinking && writing ? ' is-live' : ''}`}>
                <span className="cs-thought-label">{t('creation.thoughtChars', { n: thought.length.toLocaleString(lang) })}</span>
                <ModelText text={thought} />
                {thinking && writing && <span className="cs-caret" aria-hidden="true" />}
              </div>
            )}
            {(segments.length > 0 || answerCaret) && (
              <div className="cs-answer">
                {segments.map((seg, i) => {
                  const caret = answerCaret && i === segments.length - 1;
                  return seg.code
                    ? <CodeBlock key={i} code={seg.text} lang={seg.lang} caret={caret} />
                    : (
                      <div key={i} className="cs-prose">
                        <ModelText text={seg.text} />
                        {caret && <span className="cs-caret" aria-hidden="true" />}
                      </div>
                    );
                })}
                {!segments.length && <span className="cs-caret" aria-hidden="true" />}
              </div>
            )}
            {!thought && !segments.length && !writing && <span className="cs-muted">{t('creation.noCodeYet')}</span>}
          </div>
  );
}

// ── Preview ─────────────────────────────────────────────────────────────────

interface PreviewPanelProps {
  slug: string | null;
  version: number;
  name: string | null;
  /** A checked page framed, its words, and whether it is a section's (null section: the whole app). */
  page: { url: string; label: string; section: boolean } | null;
  onBack(): void;
  /** The job is over: an empty pane says no app came, instead of waiting for one. */
  ended?: boolean;
  t: T;
  lang: string;
}

const PreviewPanel = memo(function PreviewPanel({ slug, version, name, page, onBack, ended = false, t, lang }: PreviewPanelProps) {
  const appUrl = slug && version > 0 ? previewUrl(slug, version) : null;
  // A section's checked page sits above the app at the height it tells, and the app fills the rest
  // (doc 270 §14.14): a short section no longer leaves the pane empty. The whole app's checked page
  // is the app again, so it takes the pane alone.
  const split = !!page && page.section && !!appUrl;
  const checkedOnly = !!page && !split;
  const url = checkedOnly && page ? page.url : appUrl;
  const frameRef = useRef<HTMLIFrameElement>(null);
  const pageRef = useRef<HTMLIFrameElement>(null);
  const [loads, setLoads] = useState(0);
  const [pageHeight, setPageHeight] = useState<number | null>(null);
  const pageUrl = split && page ? page.url : null;
  // The page tells its height as it renders: only the frame that shows it is heard, and the frame
  // only grows, so a section sized in vh units cannot shrink it without end.
  useEffect(() => {
    setPageHeight(null);
    if (!pageUrl) return;
    const onMessage = (event: MessageEvent) => {
      const d = event.data as { type?: unknown; height?: unknown } | null;
      if (!pageRef.current || event.source !== pageRef.current.contentWindow || d?.type !== PAGE_HEIGHT_MESSAGE) return;
      const height = typeof d.height === 'number' && Number.isFinite(d.height) ? Math.ceil(d.height) : 0;
      if (height > 0) setPageHeight((h) => Math.max(h ?? 0, height));
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [pageUrl]);
  // The app takes the app's theme as it will on the board (doc 270 §14.10): the same message
  // PluginWidget sends a cartridge, on every load (a new document forgets the last one) and on every
  // theme or Appearance change. A checked page stays as the check saw it, in the plan's look.
  useEffect(() => {
    const frame = frameRef.current;
    if (checkedOnly || loads === 0 || !frame?.contentWindow) return;
    const send = () => {
      frame.contentWindow?.postMessage(
        { type: 'MNEMO_CONFIG_UPDATE', theme: paintedThemeBase(), lang, tokens: collectDesignTokens() },
        getTargetOrigin(frame),
      );
    };
    send();
    const observer = new MutationObserver(send);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style'] });
    return () => observer.disconnect();
  }, [checkedOnly, loads, lang]);
  return (
    <section className="cs-panel cs-preview" aria-label={t('creation.panel.preview')}>
      <PreviewHead page={page} name={name} onBack={onBack} t={t} />
      <div className={`cs-frame${split ? ' is-split' : ''}`}>
        {split && page && (
          <iframe
            key={page.url} ref={pageRef} className="cs-frame-page" src={page.url} title={page.label}
            sandbox="allow-scripts allow-same-origin" style={pageHeight ? { height: `${pageHeight}px` } : undefined}
          />
        )}
        {split && <span className="cs-frame-sub">{name ? `${t('creation.panel.preview')} · ${name}` : t('creation.panel.preview')}</span>}
        {url
          ? (
            <iframe
              key={url} ref={frameRef} src={url} title={checkedOnly && page ? page.label : name ??t('creation.panel.preview')}
              sandbox="allow-scripts allow-same-origin" onLoad={() => setLoads((n) => n + 1)}
            />
          )
          : <p className="cs-empty">{t(ended ? 'creation.previewNone' : 'creation.previewComing')}</p>}
      </div>
    </section>
  );
});

/** The preview's header: the app's name, or the checked page framed with its way back. */
function PreviewHead({ page, name, onBack, t }: Pick<PreviewPanelProps, 'page' | 'name' | 'onBack' | 't'>) {
  return (
      <header className="cs-panel-head">
        <span>{page ? t('creation.pageOf', { section: page.label }) : t('creation.panel.preview')}</span>
        {!page && name && <span className="cs-muted">{name}</span>}
        {page && (
          <button type="button" className="cs-icon-btn cs-back" onClick={onBack} title={t('creation.backToApp')} aria-label={t('creation.backToApp')}>
            {Icon.close}
          </button>
        )}
      </header>
  );
}

// ── Machine ─────────────────────────────────────────────────────────────────

/** One machine sample, as the shared metrics door answers it. */
type MachineSample = Awaited<ReturnType<typeof window.mnemo.metrics.get>>;

/** The live machine: one sample every 2 s from the shared metrics door, while the screen is open. */
function useMachine(active: boolean): MachineSample | null {
  const [m, setM] = useState<MachineSample | null>(null);
  useEffect(() => {
    // Nothing runs: no number is shown as if it were now.
    if (!active) { setM(null); return; }
    let alive = true;
    let timer = 0;
    const read = () => {
      withIpcTimeout(window.mnemo.metrics.get(), 'metrics.get')
        .then((v) => { if (alive) setM(v); })
        .catch((err: unknown) => console.warn('[CREATION] machine sample failed:', err))
        .finally(() => { if (alive) timer = window.setTimeout(read, 2_000); });
    };
    read();
    return () => { alive = false; window.clearTimeout(timer); };
  }, [active]);
  return m;
}

/** A gauge; `level`: a memory near full takes the theme's warning, then danger colour. */
function Gauge({ label, value, pct, level = 'ok' }: { label: string; value: string; pct: number | null; level?: 'ok' | 'warn' | 'bad' }) {
  return (
    <div className={`cs-gauge is-${level}`}>
      <div className="cs-gauge-head"><span>{label}</span><b>{value}</b></div>
      <div className="cs-bar" aria-hidden="true"><span style={{ transform: `scaleX(${pct === null ? 0 : Math.max(0, Math.min(1, pct / 100))})` }} /></div>
    </div>
  );
}

/** The card a model runs on, the memory in GB and the video memory's percent, from one sample. */
function machineNumbers(m: MachineSample | null) {
  // The card that reports its load (nvidia-smi does), else the first with memory: an integrated
  // GPU lists the shared memory first and is not the card a model runs on (cold review, 01/12).
  const controllers = m?.gpuInfo?.controllers ?? [];
  const gpu = controllers.find((c) => typeof c.utilizationGpu === 'number')
    ?? controllers.find((c) => typeof c.vramTotal === 'number' && c.vramTotal > 0) ?? null;
  const gb = (mb: number | undefined) => (typeof mb === 'number' ? (mb / 1024).toFixed(1) : '—');
  const usedGb = m ? m.memUsedBytes / 1024 ** 3 : null;
  // The total from the same bytes as the used part (used + available): the rounded whole number of
  // GB read « 31.2 / 31 » on a full memory (doc 270 §14.13).
  const totalGb = m ? (m.memFreeBytes > 0 ? (m.memUsedBytes + m.memFreeBytes) / 1024 ** 3 : m.memTotal) : null;
  // The video memory fills apart from the card's load: a model that does not fit spills to the RAM.
  const vramPct = gpu && typeof gpu.vramUsed === 'number' && typeof gpu.vramTotal === 'number' && gpu.vramTotal > 0
    ? (gpu.vramUsed / gpu.vramTotal) * 100 : null;
  return { gpu, gb, usedGb, totalGb, vramPct };
}

function MachinePanel({ model, rate, active, t }: { model: string | null; rate: number | null; active: boolean; t: T }) {
  const m = useMachine(active);
  const { gpu, gb, usedGb, totalGb, vramPct } = machineNumbers(m);
  return (
    <section className="cs-panel cs-machine" aria-label={t('creation.panel.machine')}>
      <header className="cs-panel-head">
        <span>{t('creation.panel.machine')}</span>
        {model && <span className="cs-muted">{model}</span>}
      </header>
      <div className="cs-gauges">
        <Gauge label={t('creation.machine.cpu')} value={m?.cpuLoad == null ? '—' : `${Math.round(m.cpuLoad)} %`} pct={m?.cpuLoad ?? null} />
        {m?.cpuCores && m.cpuCores.length > 1 && (
          <div className="cs-cores" aria-hidden="true">
            {m.cpuCores.map((c, i) => <span key={i} style={{ transform: `scaleY(${Math.max(0.04, Math.min(1, c / 100))})` }} />)}
          </div>
        )}
        <Gauge
          label={t('creation.machine.ram')}
          value={usedGb === null || totalGb === null ? '—' : t('creation.machine.gb', { used: usedGb.toFixed(1), total: totalGb.toFixed(1) })}
          pct={m ? m.memUsed : null}
          level={loadLevel(m ? m.memUsed : null)}
        />
        {gpu && (
          <Gauge
            label={t('creation.machine.gpu')}
            value={typeof gpu.utilizationGpu === 'number' ? `${gpu.utilizationGpu} %` : '—'}
            pct={typeof gpu.utilizationGpu === 'number' ? gpu.utilizationGpu : null}
          />
        )}
        {vramPct !== null && (
          <Gauge
            label={t('creation.machine.vram')}
            value={t('creation.machine.gb', { used: gb(gpu?.vramUsed), total: gb(gpu?.vramTotal) })}
            pct={vramPct}
            level={loadLevel(vramPct)}
          />
        )}
        <div className="cs-speed">
          <b>{rate === null ? '—' : rate.toFixed(1)}</b>
          <span>{t('creation.machine.speed')}</span>
        </div>
      </div>
    </section>
  );
}

// ── Outcome ─────────────────────────────────────────────────────────────────

/** What a plan may ask for that lot 1 cannot give (main/creation/creationPlan BEYOND_LOT1), each with its words. */
const NEEDS_WORDS = new Set(['agent-actions', 'vault', 'memory', 'network', 'files']);

interface OutcomeLineProps {
  snap: LiveSnapshot;
  t: T;
  opening: Opening | null;
  /** A plan refused for reading the person's memory: the memory deck is the road that does. */
  onMemoryDeck?: () => void;
}

/**
 * « Paid · provider » beside a Resume or a Change of a creation that bills the person (doc 270 §12.8):
 * the click sends calls to its cloud model, so the screen says it before. Nothing when all is local.
 */
function PaidChip({ cloud, t }: { cloud: string | null; t: T }) {
  if (cloud === null) return null;
  return <span className="cs-cloud-paid">{t('creation.cloudChoice.paid', { provider: cloud || t('creation.cloudChoice.label') })}</span>;
}

/** What the creation's cloud calls cost, once it ends; nothing when every call stayed local. */
function CloudCost({ record, spend = null, t }: { record: CreationRecord | null; spend?: Spend | null; t: T }) {
  const { lang } = useI18n();
  const cost = cloudCostOf(record, spend);
  if (!cost) return null;
  const known = cost.usd.toLocaleString(lang, { style: 'currency', currency: 'USD', maximumFractionDigits: 4 });
  return (
    <span className="cs-cloud-paid" title={t('creation.cloudChoice.costTitle', { calls: cost.calls })}>
      {cost.unknown ? t('creation.cloudChoice.costPartial', { usd: known, unknown: cost.unknown }) : t('creation.cloudChoice.cost', { usd: known })}
    </span>
  );
}

function OutcomeLine({ snap, t, opening, onMemoryDeck }: OutcomeLineProps) {
  if (snap.step.what !== 'finished') return null;
  const o = snap.step.outcome;
  const needs = o.status === 'refused' ? o.refusal?.needs ?? [] : [];
  const needsWhy = needs.length
    ? t('creation.needsWhy', { list: needs.map((n) => (NEEDS_WORDS.has(n) ? t(`creation.needs.${n}`) : n)).join(', ') })
    : undefined;
  const memory = needs.some((n) => n === 'vault' || n === 'memory');
  const record = snap.record;
  const text = outcomeText(o, opening, record, t);
  const openFailed = o.status === 'done' && !!opening?.failed;
  const whyText = outcomeWhy(o, record, openFailed, opening, needsWhy, t);
  return (
    <div className={`cs-outcome is-${o.status}${openFailed ? ' is-open-failed' : ''}`} role="status">
      <span className="cs-outcome-icon">{o.status === 'done' ? Icon.check : o.status === 'planned' ? Icon.dot : Icon.cross}</span>
      <span className="cs-outcome-text">{text}</span>
      {whyText && <span className="cs-outcome-why">{whyText}</span>}
      <CloudCost record={record} spend={o.spend ?? null} t={t} />
      {memory && onMemoryDeck && (
        <button type="button" className="cs-btn is-primary" onClick={onMemoryDeck}>{t('creation.deck.button')}</button>
      )}
    </div>
  );
}

type Outcome = Extract<LiveStep, { what: 'finished' }>['outcome'];

/** The outcome's sentence; a finished app being opened says where the opening stands. */
function outcomeText(o: Outcome, opening: Opening | null, record: CreationRecord | null, t: T): string {
  let text: string;
  switch (o.status) {
    case 'done': text = opening && !opening.failed ? opening.text : t('creation.outcome.done'); break;
    case 'planned': text = t('creation.outcome.planned'); break;
    case 'blocked': text = t('creation.outcome.blocked', { section: record?.blocked?.section ? labelOfSection(record, record.blocked.section) : t('creation.wholePage') }); break;
    case 'stopped': text = t('creation.outcome.stopped'); break;
    case 'refused': text = t('creation.outcome.refused'); break;
    default: text = t('creation.outcome.failed');
  }
  return text;
}

/** Why it ended so: the block's reason, the refusal's problem, the error, a failed opening; the spend cap in words. */
function outcomeWhy(o: Outcome, record: CreationRecord | null, openFailed: boolean, opening: Opening | null, needsWhy: string | undefined, t: T): string | undefined {
  const why = o.status === 'blocked' ? record?.blocked?.reasons[0]
    : o.status === 'refused' ? o.refusal?.problems?.[0] ?? needsWhy
    : o.status === 'failed' ? o.error ?? record?.blocked?.reasons[0]
    : openFailed && opening ? opening.text : undefined;
  return why === SPEND_CAP ? t('creation.error.spendCap', { usd: record?.spendCapUsd ?? DEFAULT_CAP_USD }) : why;
}

// ── The creations on disk ───────────────────────────────────────────────────

const PAST_TONE: Readonly<Record<string, 'ok' | 'bad' | 'muted'>> = {
  done: 'ok', blocked: 'bad', failed: 'bad', stopped: 'muted', building: 'muted', planned: 'muted',
};

/** The day and the hour of `at`, in the app's language. */
function whenOf(at: number, lang: string): string {
  try {
    return new Date(at).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' });
  } catch (err) {
    console.warn('[CREATION] date unreadable in', lang, err);
    return new Date(at).toLocaleString();
  }
}

/** The code a job ends on at its spend cap (main: creationSpend.SPEND_CAP_CODE). */
const SPEND_CAP = 'CREATION_SPEND_CAP';

interface PastCreationsProps {
  past: PastState;
  /** Where opening an app on the board stands, when one of the list asked. */
  opening: Opening | null;
  /** The creation whose job runs now: it cannot be deleted. */
  running: string | null;
  lang: string;
  t: T;
  onResume(id: string): void;
  onOpen(app: { slug: string; appDir: string | null; pinned: boolean; name: string }): void;
  /** A finished app is changed by one sentence (a phase, doc 283). */
  onEvolve(app: Evolving): void;
  /** A finished app shown enlarged, to point at what to change (doc 283 §12). */
  onReview(app: Evolving): void;
  onPin(slug: string, pinned: boolean): void;
  /** Deletes for good, after the person said yes in the row. */
  onDelete(app: { slug: string; name: string }): void;
  /** What the last pin or delete said, when it failed. */
  actionError: string | null;
}

/**
 * Each creation on disk with its state, pinned ones first: a finished app opens on the board, any
 * other is resumed. Every action is an icon (style-cartouche §3), its words in `title` and `aria-label`.
 * Delete asks first, in the row itself, naming the creation and saying it cannot be undone.
 */
function PastCreations({ past, opening, running, lang, t, onResume, onOpen, onEvolve, onReview, onPin, onDelete, actionError }: PastCreationsProps) {
  const [asking, setAsking] = useState<string | null>(null);
  if (past.kind === 'loading') return <p className="cs-muted cs-past-note" role="status">{t('creation.past.loading')}</p>;
  if (past.kind === 'error') return <p className="cs-error cs-past-note" role="alert">{t('creation.past.error', { error: past.error })}</p>;
  if (!past.creations.length) return null;
  return (
    <section className="cs-past" aria-label={t('creation.past.title')}>
      <h2 className="cs-past-head">{t('creation.past.title')}</h2>
      {opening && <p className={`cs-small ${opening.failed ? 'cs-bad' : 'cs-muted'}`} role="status">{opening.text}</p>}
      {actionError && <p className="cs-small cs-bad" role="alert">{actionError}</p>}
      <ul className="cs-past-list">
        {past.creations.map((c) => {
          const pinLabel = t(c.pinned ? 'creation.past.unpin' : 'creation.past.pin');
          const busy = running === c.slug;
          const deleteLabel = busy ? t('creation.past.deleteBusy', { name: c.name }) : t('creation.past.delete');
          return (
            <li key={c.slug} className={`cs-past-row${c.pinned ? ' is-pinned' : ''}`} data-creation={c.slug}>
              {asking === c.slug ? (
                <div className="cs-past-ask" role="alertdialog" aria-label={t('creation.past.deleteAsk', { name: c.name })}>
                  <span className="cs-past-ask-text">{t('creation.past.deleteAsk', { name: c.name })}</span>
                  <button type="button" className="cs-btn is-danger" onClick={() => { setAsking(null); onDelete({ slug: c.slug, name: c.name }); }}>{Icon.trash}<span>{t('creation.past.deleteYes')}</span></button>
                  <button type="button" className="cs-btn" autoFocus onClick={() => setAsking(null)}>{t('creation.past.deleteNo')}</button>
                </div>
              ) : (
                <>
                  <button
                    type="button" className={`cs-icon-btn cs-past-pin${c.pinned ? ' is-chosen' : ''}`} aria-pressed={c.pinned}
                    title={pinLabel} aria-label={pinLabel} onClick={() => onPin(c.slug, !c.pinned)}
                  >{c.pinned ? Icon.pinned : Icon.pin}</button>
                  <span className="cs-past-name">{c.name}</span>
                  <span className={`cs-sec-chip is-${PAST_TONE[c.status] ?? 'muted'}`}>{t(`creation.past.status.${c.status}`)}</span>
                  <span className="cs-muted cs-past-when">{whenOf(c.updatedAt, lang)}</span>
                  <PaidChip cloud={c.cloud ?? null} t={t} />
                  <span className="cs-past-actions">
                    {c.status === 'done'
                      ? c.appDir && <button type="button" className="cs-icon-btn" title={t('creation.openOnBoard')} aria-label={t('creation.openOnBoard')} onClick={() => onOpen({ slug: c.slug, appDir: c.appDir, pinned: c.pinned, name: c.name })}>{Icon.board}</button>
                      : <button type="button" className="cs-icon-btn" title={t('creation.resume')} aria-label={t('creation.resume')} onClick={() => onResume(c.slug)}>{Icon.play}</button>}
                    {c.status === 'done' && (
                      <button type="button" className="cs-icon-btn cs-evolve" title={t('creation.brief.evolve')} aria-label={t('creation.brief.evolve')} onClick={() => onEvolve({ slug: c.slug, name: c.name, cloud: c.cloud ?? null })}>{Icon.edit}</button>
                    )}
                    {c.status === 'done' && (
                      <button type="button" className="cs-icon-btn cs-review-open" title={t('creation.review.open')} aria-label={t('creation.review.open')} onClick={() => onReview({ slug: c.slug, name: c.name, cloud: c.cloud ?? null })}>{Icon.enlarge}</button>
                    )}
                    <button
                      type="button" className="cs-icon-btn cs-past-delete" disabled={busy}
                      title={deleteLabel} aria-label={deleteLabel} onClick={() => setAsking(c.slug)}
                    >{Icon.trash}</button>
                  </span>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// ── The screen ──────────────────────────────────────────────────────────────

/** The pane a narrow window shows (style-cartouche §12): a wide one shows them side by side. */
type Tab = 'follow' | 'app' | 'plan';

const NO_CALLS: LiveSnapshot['calls'] = [];

/**
 * The Création screen, mounted by App over the board. Opened with a request,
 * it starts that creation at once unless one already runs (one job at a
 * time, main says so). It never stops a job by closing: only its Stop does.
 *
 * Three views (Tony, 01/12: « impossible de revenir a une sorte de dashboard,
 * la ya plein info qui servent plus a rien »):
 *  - home: the prompt, « My memory as slides » (folded until clicked), the
 *    creations on disk. Where the screen opens when no job runs.
 *  - work: the job, alone (plan, now, sections, the app, the machine).
 *  - result: a finished app, large, with Open on the board, Change and New
 *    creation; how it was made (plan, sections, checked pages) folds under one
 *    button. The machine pane shows only while a job runs.
 * « ← Creations » in the header goes home from the job, always.
 *
 * Its hooks stay here in their order; what they do is in creationStudioActions,
 * what it draws in StudioHeader, StudioHome, StudioResult and StudioJob.
 */
export default function CreationStudio({ initialRequest, onClose }: CreationStudioProps) {
  const { t, lang } = useI18n();
  const { snap, error: liveError, rate } = useCreationLive();
  const [draft, setDraft] = useState(initialRequest ?? '');
  const [betaOpen, setBetaOpen] = useState(false);
  const closeBeta = useCallback(() => setBetaOpen(false), []);
  const [startError, setStartError] = useState<StartError | null>(null);
  const [starting, setStarting] = useState(false);
  /** The missing model fetched from the refusal line: its percent, null until the size is known. */
  const [modelDl, setModelDl] = useState<{ id: string; pct: number | null } | null>(null);
  const [modelDlError, setModelDlError] = useState<string | null>(null);
  /** The model just fetched from here, said once until the next refusal or start. */
  const [modelDlDone, setModelDlDone] = useState<string | null>(null);
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);
  const [labels, setLabels] = useState<Record<string, string>>({});
  /** The machine's advice per role (`creation:advice`); the models line is drawn from it and the cloud pick. */
  const [adviceLines, setAdviceLines] = useState<AdviceLine[]>([]);
  const [adviceError, setAdviceError] = useState<string | null>(null);
  /** The active cloud provider (Settings › API), null when none: the cloud tiles stay off. */
  const [cloudProvider, setCloudProvider] = useState<string | null>(null);
  /** The roles sent to the cloud, kept for the next time (creationCloudModel). */
  const [keptCloudPick, setCloudPick] = useState<CloudPick>(readCloudPick);
  // The pick on the active provider: a model typed for another provider is not shown nor sent.
  const cloudPick = useMemo(() => pickOn(keptCloudPick, cloudProvider), [keptCloudPick, cloudProvider]);
  const changeCloudPick = useCallback((pick: CloudPick) => {
    // The model is kept with the provider it was typed for.
    const kept = cloudProvider ? { ...pick, provider: cloudProvider } : pick;
    setCloudPick(kept);
    writeCloudPick(kept);
  }, [cloudProvider]);
  // The models line says what each role will really use: a role ticked for the cloud shows the cloud model.
  const models = useMemo(() => modelsText(adviceLines, cloudPick, cloudProvider, t), [adviceLines, cloudPick, cloudProvider, t]);
  const [opening, setOpening] = useState<Opening | null>(null);
  /** What the memory deck said: nothing added in the period, or the vaults it left out (doc 280 §17). */
  const [deckNote, setDeckNote] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('follow');
  /** Home or the job; null until chosen: the job while it runs, home otherwise. */
  const [view, setView] = useState<'home' | 'job' | null>(null);
  /** A finished app's « how it was made », folded by default. */
  const [details, setDetails] = useState(false);
  const [framed, setFramed] = useState<Framed>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const autoStarted = useRef(false);
  /** The close that follows a successful opening on the board; cancelled if the screen goes first. */
  const closeTimer = useRef<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => () => clearCloseTimer(closeTimer), []);

  const { running, jobKey } = jobKeyOf(snap);
  const labelOf = useCallback((id: string) => labels[id] ?? id, [labels]);

  // A new refusal forgets the last download's words.
  useEffect(() => { if (startError) { setModelDlError(null); setModelDlDone(null); } }, [startError]);

  // The percent of the missing model, also when its download was started from Settings › Models,
  // so the button never starts a second one on the same file.
  const missingId = missingIdOf(startError, modelDl);
  useEffect(() => {
    if (!missingId) return;
    return window.mnemo.model.onDownloadProgress((p) => onMissingModelProgress(p, missingId, { setModelDl, setStartError, setModelDlDone, labelOf }));
  }, [missingId, labelOf]);

  /** Fetches the model a refusal named; on success the refusal goes, and the next start finds it. */
  const downloadMissing = useCallback((id: string) => downloadMissingModel(id, {
    setModelDl, setModelDlError, setStartError, setModelDlDone, aliveRef, labelOf, t,
  }), [labelOf, t]);

  // The calls without their moving counters, and the plan as far as it is written: the slow
  // panes read these, so a streamed piece redraws the stream pane alone.
  const liveCalls = liveCallsOf(snap);
  const calls = useStable(callRefs(liveCalls), callsKey(liveCalls));
  const writer = currentCall({ calls });
  const draftNow = planDraftOf(snap, writer);
  const plan = useStable(draftNow, draftNow ? JSON.stringify(draftNow) : '');
  const planLines = useMemo(() => planAttemptLines(snap?.record ?? null, snap?.job ?? null, calls), [snap?.record, snap?.job, calls]);
  // The plan's tables and shared state: they appear while the plan is written, then stay (§14.13).
  const vars = useMemo(() => planVars(snap?.record ?? null, plan), [snap?.record, plan]);

  // A checked page framed in the app's pane; a narrow window shows that pane (style-cartouche §12).
  // While a job runs, the pane follows the last section that passed, so each new slide or section
  // shows itself as it is made. A click of the person's own (a page, the back cross) ends the
  // following for that job: what they chose to look at stays.
  const following = useRef(true);
  const onFrame = useCallback((section: string | null) => frameSection(section, { following, rootRef, setFramed, setTab }), []);
  const onBack = useCallback(() => { following.current = false; setFramed(null); }, []);
  const lastPassed = useMemo(() => lastPassedOf(snap?.checks), [snap?.checks]);
  // Only a pass seen live is followed: a screen opened in the middle of a job shows the app first.
  const followFrom = useRef<{ key: string | null; n: number }>({ key: null, n: 0 });
  useEffect(() => {
    followLastPassed({ followFrom, following, jobKey, running, lastPassed, setFramed });
  }, [jobKey, running, lastPassed]);
  const { framedUrl, framedLabel, framedSection } = framedPageOf(snap, framed, t);
  const framedPage = useMemo(() => (framedUrl ? { url: framedUrl, label: framedLabel, section: framedSection } : null), [framedUrl, framedLabel, framedSection]);

  // The models this machine would use, for the line under the prompt.
  useEffect(() => readAdvice({ setAdviceError, setCloudProvider, setLabels, setAdviceLines }), [t]);

  // The brief chat (doc 283): a step before the engine, in this same prompt, off in pro mode.
  const [proMode, setProMode] = useState(readProMode);
  const [resultView, setResultView] = useState<ResultView>(readResultView);
  /** The finished app a phase changes, chosen from the list or the finished screen. */
  const [evolve, setEvolve] = useState<Evolving | null>(null);
  /** True when the phase takes new models (the prompt's cloud choice); false: it keeps the creation's own. */
  const [reModel, setReModel] = useState(false);
  useEffect(() => { setReModel(false); }, [evolve?.slug]);
  /** The chat that runs, with the words it started from. */
  const [brief, setBrief] = useState<Brief | null>(null);

  /** Starts a new app (`creation:start`) or a phase of `evolve` (`creation:change`); true once started. */
  const launch = useCallback((request: string, target: { slug: string } | null): Promise<boolean> => launchCreation(request, target, {
    t, labelOf, cloudPick, cloudProvider, reModel, setStarting, setStartError, setModelDlDone, setDeckNote, setDraft, setBrief, setEvolve, setView,
  }), [t, labelOf, cloudPick, cloudProvider, reModel]);

  /** The finished app shown enlarged, where a click points at what to change (doc 283 §12). */
  const [review, setReview] = useState<Evolving | null>(null);
  /**
   * A pointed request leaves at once as a phase, with the creation's own models: no chat, no
   * confirmation (Tony's choice, doc 283 §12). Started, the view closes on the job.
   */
  const sendReview = useCallback((sentence: string): Promise<boolean> => sendReviewSentence(sentence, review, launch, setReview), [review, launch]);

  /** The prompt's words go to the chat first, or straight to the engine in pro mode. */
  const submit = useCallback((request: string) => submitWish(request, { proMode, evolve, launch, setStartError, setBrief }), [proMode, evolve, launch]);

  // Asked from the board's ask line: the chat opens on those words (the creation starts at once in
  // pro mode), unless a job already runs.
  useEffect(() => {
    autoStart({ autoStarted, snap, initialRequest, running, submit, setStartError, t });
  }, [snap, initialRequest, running, submit, t]);

  const stop = useCallback(() => stopJob(snap?.job), [snap?.job]);

  /** Builds creation `id` again from where it stopped: the shown one, or one of the list. */
  const resumeId = useCallback((id: string) => resumeCreation(id, { t, labelOf, setStartError, setView }), [t, labelOf]);
  const resume = useCallback(async () => {
    if (snap?.record) await resumeId(snap.record.slug);
  }, [snap?.record, resumeId]);

  /** Opens a finished app on the board: linked once as a cartridge of this machine, then launched. */
  const openOnBoard = useCallback((app: { slug: string; appDir: string | null; pinned?: boolean; name?: string }) => openCreationOnBoard(app, {
    t, setOpening, closeTimer, onClose,
  }), [onClose, t]);

  // Another job starts with its own checks: the app's pane goes back to the app, its details fold.
  useEffect(() => { following.current = true; setFramed(null); setDetails(false); }, [jobKey]);
  // A job seen running while the screen is open is followed, unless the person went home.
  useEffect(() => { followRunningJob(running, setView); }, [running]);

  // The creations on disk, read again when a job starts or ends: after a restart the hub is empty,
  // and this list is how a creation of before is resumed or opened (doc 270 §14.11).
  const [past, setPast] = useState<PastState>({ kind: 'loading' });
  /** Bumped after a pin or a delete: the list is read again from disk. */
  const [pastTick, setPastTick] = useState(0);
  const [pastError, setPastError] = useState<string | null>(null);
  const pastKey = pastKeyOf(jobKey, snap, pastTick);
  useEffect(() => readPast(setPast), [pastKey]);

  /**
   * Pins a creation to the top of the list. A finished one already installed as a cartridge goes in
   * the dock too (creationDock); unpinned, it leaves the dock.
   */
  const pinCreation = useCallback((slug: string, pinned: boolean) => pinPastCreation(slug, pinned, past, { t, setPastError, setPastTick }), [t, past]);

  /** Deletes a creation for good (the person said yes in its row): main unlinks its cartridge first. */
  const deleteCreation = useCallback((app: { slug: string; name: string }) => deletePastCreation(app, {
    t, setPastError, setPastTick, shownSlug: snap?.record?.slug, setEvolve, setReview, setView,
  }), [t, snap?.record?.slug]);

  // A build that ends green stays here, shown whole in the result: the person is reading it.
  // The board opens it on their click (« Open on the board »), never on its own: opening closed
  // this screen and the board took ~20 s to load the app the person was in the middle of reading.

  // The elapsed time of the job, once a second while it runs.
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(id);
  }, [running]);

  // Escape closes the beta note first, then the enlarged view, then the screen; the job, if one
  // runs, goes on (it is reopened from Ctrl+K).
  useEffect(() => listenEscape({ betaOpen, review, setBetaOpen, setReview, onClose }), [onClose, review, betaOpen]);

  const onPromptKey = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => promptKey(e, running || starting, () => submit(draft));

  const facts = jobFactsOf(snap, view, running, now, details);
  const tabs: { id: Tab; icon: ReactElement; label: string }[] = [
    { id: 'follow', icon: Icon.follow, label: t('creation.tab.follow') },
    { id: 'app', icon: Icon.app, label: t('creation.tab.app') },
    { id: 'plan', icon: Icon.plan, label: t('creation.tab.plan') },
  ];
  const changeApp = () => {
    if (!snap?.record) return;
    setBrief(null);
    setEvolve({ slug: snap.record.slug, name: snap.record.plan.name, cloud: cloudOfRoutes(snap.record.models?.routes) });
    setView('home');
  };
  const reviewApp = (record: CreationRecord) => {
    setStartError(null);
    setReview({ slug: record.slug, name: record.plan.name, cloud: cloudOfRoutes(record.models?.routes) });
  };
  const newCreation = () => {
    setBrief(null);
    setEvolve(null);
    setStartError(null);
    setView('home');
  };
  const startErrorLine = (
    <StartErrorLine
      startError={startError} modelDl={modelDl} modelDlError={modelDlError} modelDlDone={modelDlDone}
      labelOf={labelOf} downloadMissing={downloadMissing} onClose={onClose} t={t}
    />
  );
  const { showJob } = facts;
  const pane = jobPaneOf(snap, facts);

  return (
    <div ref={rootRef} className={`cs-root${running ? ' is-running' : ''}`} data-testid="creation-studio">
      <StudioHeader
        snap={snap} facts={facts} running={running} betaOpen={betaOpen} setBetaOpen={setBetaOpen} closeBeta={closeBeta}
        setView={setView} stop={stop} resume={resume} openOnBoard={openOnBoard} changeApp={changeApp} onClose={onClose} t={t}
      />

      {liveError && <p className="cs-error" role="alert">{t('creation.error.live', { error: liveError })}</p>}
      {!snap && !liveError && <p className="cs-muted cs-loading" role="status">{t('creation.loading')}</p>}

      {!showJob && (
        <StudioHome
          brief={brief} starting={starting} launch={launch} setBrief={setBrief} startErrorLine={startErrorLine}
          deckNote={deckNote} snap={snap} running={running}
          composer={{
            evolve, setEvolve, reModel, setReModel, draft, setDraft,
            onPromptKey, initialRequest, cloudProvider, cloudPick,
            changeCloudPick, starting, running, models, adviceError,
            proMode, setProMode, submit, setDeckNote, setView,
            startErrorLine, t,
          }}
          pastProps={{
            past, opening, lang, t,
            onResume: (id) => { void resumeId(id); }, onOpen: (app) => { void openOnBoard(app); },
            onEvolve: (app) => { setBrief(null); setEvolve(app); },
            onReview: (app) => { setStartError(null); setReview(app); },
            onPin: (slug, pinned) => { void pinCreation(slug, pinned); },
            onDelete: (app) => { void deleteCreation(app); }, actionError: pastError,
          }}
        />
      )}

      {pane.result && (
        <StudioResult
          snap={pane.result} opening={opening} snapRecord={facts.snapRecord} openOnBoard={openOnBoard} changeApp={changeApp}
          reviewApp={reviewApp} newCreation={newCreation} resultView={resultView} setResultView={setResultView}
          setDetails={setDetails} deckNote={deckNote} onBack={onBack} t={t} lang={lang}
        />
      )}

      {pane.work && (
        <StudioJob
          snap={pane.work} facts={facts} deckNote={deckNote} opening={opening} newCreation={newCreation} setDetails={setDetails}
          tab={tab} setTab={setTab} tabs={tabs} planLines={planLines} labelOf={labelOf} vars={vars} calls={calls} plan={plan}
          running={running} framed={framed} onFrame={onFrame} framedPage={framedPage} onBack={onBack} writer={writer}
          rate={rate} t={t} lang={lang}
        />
      )}

      {review && (
        <CreationReview
          key={review.slug} slug={review.slug} name={review.name}
          onSend={sendReview} error={startError?.text ?? null} busy={starting || running}
          onClose={() => setReview(null)}
        />
      )}
    </div>
  );
}

/** The chat that runs, with the words it started from. */
type Brief = { kind: 'new' | 'change'; id?: string; wish: string };

// ── What the screen's handlers do (called from its hooks, which stay in order above) ──

/** The close planned after an opening on the board, cancelled when the screen goes first. */
function clearCloseTimer(closeTimer: { current: number | null }): void {
  if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
}

/** A job seen running shows the job, unless a view was already chosen. */
function followRunningJob(running: boolean, setView: Dispatch<SetStateAction<'home' | 'job' | null>>): void {
  if (running) setView((v) => v ?? 'job');
}

/** A checked page framed, or unframed when it already is; a narrow window shows the app's pane. */
function frameSection(
  section: string | null,
  d: { following: { current: boolean }; rootRef: { current: HTMLDivElement | null }; setFramed: Dispatch<SetStateAction<Framed>>; setTab(tab: Tab): void },
): void {
  d.following.current = false;
  d.setFramed((f) => (f && f.section === section ? null : { section }));
  if ((d.rootRef.current?.clientWidth ?? Infinity) < 840) d.setTab('app');
}

/** A pointed request from the enlarged view: started, the view closes. */
async function sendReviewSentence(
  sentence: string, review: Evolving | null,
  launch: (request: string, target: { slug: string } | null) => Promise<boolean>,
  setReview: (r: Evolving | null) => void,
): Promise<boolean> {
  if (!review) return false;
  const ok = await launch(sentence, { slug: review.slug });
  if (ok) setReview(null);
  return ok;
}

/** The prompt's words go to the chat first, or straight to the engine in pro mode. */
function submitWish(
  request: string,
  d: {
    proMode: boolean; evolve: Evolving | null;
    launch(request: string, target: { slug: string } | null): Promise<boolean>;
    setStartError(e: StartError | null): void; setBrief(b: Brief | null): void;
  },
): void {
  const wish = request.trim();
  if (!wish) return;
  if (d.proMode) { void d.launch(wish, d.evolve); return; }
  d.setStartError(null);
  d.setBrief(d.evolve ? { kind: 'change', id: d.evolve.slug, wish } : { kind: 'new', wish });
}

/** The request asked from the board's ask line, once the first snapshot says whether a job runs. */
function autoStart(d: {
  autoStarted: { current: boolean }; snap: LiveSnapshot | null; initialRequest: string | null; running: boolean;
  submit(request: string): void; setStartError(e: StartError | null): void; t: T;
}): void {
  if (d.autoStarted.current || !d.snap || !d.initialRequest) return;
  d.autoStarted.current = true;
  if (d.running) { d.setStartError({ text: d.t('creation.error.busy'), models: false }); return; }
  d.submit(d.initialRequest);
}

/** Enter sends the prompt (Shift+Enter is a new line), unless a job runs or starts. */
function promptKey(e: ReactKeyboardEvent<HTMLTextAreaElement>, busy: boolean, send: () => void): void {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    if (!busy) send();
  }
}

// ── What the screen reads from the snapshot (pure) ──────────────────────────

/** Whether a job runs, and the key that names it. */
function jobKeyOf(snap: LiveSnapshot | null): { running: boolean; jobKey: string | null } {
  const running = !!snap?.job && snap.job.endedAt === null;
  const jobKey = snap?.job ? `${snap.job.id}:${snap.job.startedAt}` : null;
  return { running, jobKey };
}

/** The model whose percent the screen follows: the refusal's, or the one being fetched from here. */
function missingIdOf(startError: StartError | null, modelDl: { id: string } | null): string | null {
  return startError?.download ?? modelDl?.id ?? null;
}

function liveCallsOf(snap: LiveSnapshot | null): LiveSnapshot['calls'] {
  return snap?.calls ?? NO_CALLS;
}

/** The plan as far as it is written, while the plan call streams. */
function planDraftOf(snap: LiveSnapshot | null, writer: CallRef | null): PlanDraft | null {
  const planText = snap && !snap.record && writer?.role === 'plan' && snap.stream?.call === writer.n ? snap.stream.text : null;
  return planText === null ? null : readPlanDraft(splitThought(planText).answer);
}

/** The checked page framed in the app's pane: its url, its words, whether it is a section's. */
function framedPageOf(snap: LiveSnapshot | null, framed: Framed, t: T): { framedUrl: string | null; framedLabel: string; framedSection: boolean } {
  const framedPath = framed && snap ? lastPageOf(snap.checks, framed.section) : null;
  const slug = snap?.record?.slug ?? snap?.job?.id ?? null;
  const framedUrl = framedPath && slug ? checkPageUrl(slug, framedPath) : null;
  const framedLabel = framed ? (framed.section ? labelOfSection(snap?.record ?? null, framed.section) : t('creation.wholePage')) : '';
  const framedSection = !!framed && framed.section !== null;
  return { framedUrl, framedLabel, framedSection };
}

/** What makes the list of creations read again: a job that starts or ends, a pin, a delete. */
function pastKeyOf(jobKey: string | null, snap: LiveSnapshot | null, pastTick: number): string {
  return `${jobKey ?? ''}|${snap?.step.what === 'finished' ? snap.step.outcome.status : ''}|${pastTick}`;
}

/** What the header and the job views show, from the snapshot and the view chosen. */
interface JobFacts {
  hasJob: boolean;
  showJob: boolean;
  finished: string | null;
  canResume: boolean;
  elapsed: string | null;
  green: number;
  total: number;
  done: boolean;
  /** A finished app shows large, its making folded; any other job shows its work. */
  result: boolean;
  /** The record the job buttons act on: a const, so a click handler keeps its narrowed type. */
  snapRecord: CreationRecord | null;
}

/** The snapshot handed to the job pane shown: the finished app's result, or the work. */
function jobPaneOf(snap: LiveSnapshot | null, facts: JobFacts): { result: LiveSnapshot | null; work: LiveSnapshot | null } {
  if (!snap || !facts.showJob) return { result: null, work: null };
  return facts.result ? { result: snap, work: null } : { result: null, work: snap };
}

function jobFactsOf(snap: LiveSnapshot | null, view: 'home' | 'job' | null, running: boolean, now: number, details: boolean): JobFacts {
  const hasJob = !!snap?.job;
  const showJob = hasJob && (view ?? (running ? 'job' : 'home')) === 'job';
  const finished = snap?.step.what === 'finished' ? snap.step.outcome.status : null;
  const canResume = !running && !!snap?.record && (finished === 'stopped' || finished === 'blocked' || finished === 'failed' || finished === 'planned');
  const elapsed = snap?.job ? clock((snap.job.endedAt ?? now) - snap.job.startedAt) : null;
  const { green, total } = progressOf(snap?.record ?? null);
  const done = finished === 'done' && !!snap?.record;
  const result = showJob && done && !details;
  const snapRecord = snap?.record ?? null;
  return { hasJob, showJob, finished, canResume, elapsed, green, total, done, result, snapRecord };
}

// ── What the screen draws ───────────────────────────────────────────────────

interface StartErrorLineProps {
  startError: StartError | null;
  modelDl: { id: string; pct: number | null } | null;
  modelDlError: string | null;
  modelDlDone: string | null;
  labelOf(id: string): string;
  downloadMissing(id: string): Promise<void>;
  onClose(): void;
  t: T;
}

/** A refusal of the start in words, with the missing model's download or the way to Settings › Models. */
function StartErrorLine({ startError, modelDl, modelDlError, modelDlDone, labelOf, downloadMissing, onClose, t }: StartErrorLineProps) {
  const missing = startError?.download ?? null;
  const fetching = !!missing && modelDl?.id === missing;
  return startError ? (
    <p className="cs-error" role="alert">
      {startError.text}
      {missing && (
        <button type="button" className="cs-link" disabled={fetching} onClick={() => { void downloadMissing(missing); }}>
          {fetching && modelDl
            ? (modelDl.pct === null ? t('creation.download.starting') : t('creation.download.progress', { pct: modelDl.pct }))
            : t('creation.download.button', { model: labelOf(missing) })}
        </button>
      )}
      {missing && modelDlError && <span>{t('creation.download.failed', { error: modelDlError })}</span>}
      {startError.models && (
        <button type="button" className="cs-link" onClick={() => { openSettingsAt({ page: 'api', tab: 'model' }); onClose(); }}>{t('creation.openModels')}</button>
      )}
    </p>
  ) : modelDlDone && (
    <p className="cs-small cs-muted" role="status">{t('creation.download.done', { model: modelDlDone })}</p>
  );
}

interface StudioHeaderProps {
  snap: LiveSnapshot | null;
  facts: JobFacts;
  running: boolean;
  betaOpen: boolean;
  setBetaOpen(open: boolean): void;
  closeBeta(): void;
  setView(view: 'home' | 'job'): void;
  stop(): Promise<void>;
  resume(): Promise<void>;
  openOnBoard(app: CreationRecord): Promise<void>;
  changeApp(): void;
  onClose(): void;
  t: T;
}

/** The header: home or the brand, the beta note, the request, the job's buttons, close. */
function StudioHeader({ snap, facts, running, betaOpen, setBetaOpen, closeBeta, setView, stop, resume, openOnBoard, changeApp, onClose, t }: StudioHeaderProps) {
  const { showJob, hasJob, result, total, green, elapsed } = facts;
  return (
    <header className="cs-top">
      {showJob
        ? <button type="button" className="cs-btn cs-home-btn" onClick={() => setView('home')}>{Icon.back}<span>{t('creation.past.title')}</span></button>
        : <span className="cs-brand">{Icon.spark}<span>{t('creation.title')}</span></span>}
      <BetaNoticeBadge onOpen={() => setBetaOpen(true)} />
      {betaOpen && <BetaNoticeDialog feature={t('creation.title')} onClose={closeBeta} />}
      {showJob && snap?.job && <span className="cs-request" title={snap.job.request ?? ''}>{t('creation.quoted', { text: snap.job.request ?? snap.record?.request ?? '' })}</span>}
      <span className="cs-top-gap" />
      {!showJob && hasJob && (
        <button type="button" className="cs-btn" onClick={() => setView('job')}>{Icon.follow}<span>{t(running ? 'creation.follow' : 'creation.lastJob')}</span></button>
      )}
      {showJob && !result && total > 0 && <span className="cs-chip">{t('creation.sectionsDone', { green, total })}</span>}
      {showJob && elapsed && <span className="cs-chip cs-mono">{elapsed}</span>}
      {running && <button type="button" className="cs-btn is-danger" onClick={() => { void stop(); }}>{Icon.stop}<span>{t('creation.stop')}</span></button>}
      <JobHeaderButtons snap={snap} facts={facts} resume={resume} openOnBoard={openOnBoard} changeApp={changeApp} t={t} />
      <button type="button" className="cs-icon-btn cs-close" onClick={onClose} title={t('creation.close')} aria-label={t('creation.close')}>{Icon.close}</button>
    </header>
  );
}

/** The job's own buttons in the header: resume (with its cost), open on the board, change. */
function JobHeaderButtons({ snap, facts, resume, openOnBoard, changeApp, t }: Pick<StudioHeaderProps, 'snap' | 'facts' | 'resume' | 'openOnBoard' | 'changeApp' | 't'>) {
  const { showJob, canResume, done, result, snapRecord } = facts;
  return (
    <>
      {showJob && canResume && <button type="button" className="cs-btn" onClick={() => { void resume(); }}>{Icon.play}<span>{t('creation.resume')}</span></button>}
      {showJob && canResume && <PaidChip cloud={cloudOfRoutes(snap?.record?.models?.routes)} t={t} />}
      {showJob && done && !result && snapRecord?.appDir && (
        <button type="button" className="cs-btn is-primary" onClick={() => { void openOnBoard(snapRecord); }}>{t('creation.openOnBoard')}</button>
      )}
      {showJob && done && !result && (
        <button type="button" className="cs-btn" onClick={changeApp}>{t('creation.brief.evolve')}</button>
      )}
    </>
  );
}

interface StudioHomeProps {
  brief: Brief | null;
  starting: boolean;
  launch(request: string, target: { slug: string } | null): Promise<boolean>;
  setBrief(b: Brief | null): void;
  startErrorLine: ReactElement;
  deckNote: string | null;
  snap: LiveSnapshot | null;
  running: boolean;
  composer: StudioComposerProps;
  pastProps: Omit<PastCreationsProps, 'running'>;
}

/** Home: the brief chat or the prompt, the memory deck's note, and the creations on disk. */
function StudioHome({ brief, starting, launch, setBrief, startErrorLine, deckNote, snap, running, composer, pastProps }: StudioHomeProps) {
  return (
    <div className="cs-home">
      {brief ? (
        <div className="cs-composer">
          <CreationBrief
            key={`${brief.kind}|${brief.id ?? ''}|${brief.wish}`}
            kind={brief.kind} id={brief.id} wish={brief.wish} busy={starting}
            onValidate={async (text) => { await launch(text, brief.kind === 'change' && brief.id ? { slug: brief.id } : null); }}
            onCancel={() => setBrief(null)}
          />
          {startErrorLine}
        </div>
      ) : (
        <StudioComposer {...composer} />
      )}
      {deckNote && <p className="cs-muted cs-deck-note" role="status">{deckNote}</p>}
      {snap && (
        <PastCreations {...pastProps} running={running ? snap?.job?.id ?? null : null} />
      )}
    </div>
  );
}

interface StudioComposerProps {
  evolve: Evolving | null;
  setEvolve(e: Evolving | null): void;
  reModel: boolean;
  setReModel: Dispatch<SetStateAction<boolean>>;
  draft: string;
  setDraft(draft: string): void;
  onPromptKey(e: ReactKeyboardEvent<HTMLTextAreaElement>): void;
  initialRequest: string | null;
  cloudProvider: string | null;
  cloudPick: CloudPick;
  changeCloudPick(pick: CloudPick): void;
  starting: boolean;
  running: boolean;
  models: string | null;
  adviceError: string | null;
  proMode: boolean;
  setProMode: Dispatch<SetStateAction<boolean>>;
  submit(request: string): void;
  setDeckNote(note: string | null): void;
  setView(view: 'home' | 'job'): void;
  startErrorLine: ReactElement;
  t: T;
}

/** The prompt: the app being changed, the request, the cloud choice, the models, pro mode, start. */
function StudioComposer(p: StudioComposerProps) {
  const { evolve, setEvolve, reModel, setReModel, draft, setDraft, onPromptKey, initialRequest, cloudProvider, cloudPick, changeCloudPick, starting, running, t } = p;
  return (
    <div className="cs-composer">
      {evolve && (
        <div className="cs-composer-row">
          <span className="cs-chip">{t('creation.brief.evolving', { name: evolve.name })}</span>
          {!reModel && <PaidChip cloud={evolve.cloud} t={t} />}
          <button
            type="button" className={`cs-btn cs-remodel${reModel ? ' is-on' : ''}`} aria-pressed={reModel}
            title={t('creation.brief.reModelTitle')} onClick={() => setReModel((on) => !on)}
          >
            {t('creation.brief.reModel')}
          </button>
          <button type="button" className="cs-icon-btn" onClick={() => setEvolve(null)} title={t('creation.brief.evolveCancel')} aria-label={t('creation.brief.evolveCancel')}>{Icon.close}</button>
        </div>
      )}
      <textarea
        className="cs-prompt"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onPromptKey}
        placeholder={evolve ? t('creation.brief.evolvePlaceholder') : t('creation.placeholder')}
        rows={3}
        maxLength={2000}
        autoFocus={!initialRequest}
        aria-label={evolve ? t('creation.brief.evolvePlaceholder') : t('creation.placeholder')}
      />
      {/* A phase keeps the creation's own models unless « Change models » is on. */}
      {(!evolve || reModel) && <CreationCloudChoice provider={cloudProvider} pick={cloudPick} onChange={changeCloudPick} disabled={starting || running} />}
      <ComposerActions {...p} />
      {!evolve && <MemoryDeckStart disabled={running || starting} onNote={p.setDeckNote} onStarted={() => p.setView('job')} />}
      {p.startErrorLine}
    </div>
  );
}

/** Under the prompt: the models line (or why it is missing), pro mode, start. */
function ComposerActions({ evolve, reModel, draft, starting, running, models, adviceError, proMode, setProMode, submit, t }: StudioComposerProps) {
  return (
    <div className="cs-composer-row">
      {models && (!evolve || reModel) && <span className="cs-muted cs-models">{models}</span>}
      {!models && adviceError && <span className="cs-muted cs-models">{t('creation.error.advice', { error: adviceError })}</span>}
      <span className="cs-top-gap" />
      <button
        type="button" className={`cs-btn cs-pro${proMode ? ' is-on' : ''}`} aria-pressed={proMode}
        title={t('creation.brief.proTitle')} onClick={() => { setProMode((on) => { writeProMode(!on); return !on; }); }}
      >
        {t('creation.brief.pro')}
      </button>
      <button type="button" className="cs-btn is-primary" disabled={!draft.trim() || starting || running} title={t('creation.busyNote')} onClick={() => submit(draft)}>
        {Icon.spark}<span>{t(evolve ? 'creation.brief.evolve' : 'creation.start')}</span>
      </button>
    </div>
  );
}

interface StudioResultProps {
  snap: LiveSnapshot;
  opening: Opening | null;
  snapRecord: CreationRecord | null;
  openOnBoard(app: CreationRecord): Promise<void>;
  changeApp(): void;
  reviewApp(record: CreationRecord): void;
  newCreation(): void;
  resultView: ResultView;
  setResultView(v: ResultView): void;
  setDetails(open: boolean): void;
  deckNote: string | null;
  onBack(): void;
  t: T;
  lang: string;
}

/** A finished app, large: open on the board, change, enlarge, new, the view's size, how it was made. */
function StudioResult({ snap, opening, snapRecord, openOnBoard, changeApp, reviewApp, newCreation, resultView, setResultView, setDetails, deckNote, onBack, t, lang }: StudioResultProps) {
  return (
    <div className="cs-result">
      <OutcomeLine snap={snap} t={t} opening={opening} />
      <div className="cs-result-actions">
        {snapRecord?.appDir && (
          <button type="button" className="cs-btn is-primary" onClick={() => { void openOnBoard(snapRecord); }}>{t('creation.openOnBoard')}</button>
        )}
        <button type="button" className="cs-btn" onClick={changeApp}>{t('creation.brief.evolve')}</button>
        {snapRecord && (
          <button type="button" className="cs-btn" onClick={() => reviewApp(snapRecord)}>{t('creation.review.open')}</button>
        )}
        <button type="button" className="cs-btn" onClick={newCreation}>{Icon.spark}<span>{t('creation.newCreation')}</span></button>
        <span className="cs-top-gap" />
        <div className="cs-segmented" role="group" aria-label={t('creation.view.label')}>
          {RESULT_VIEWS.map((v) => (
            <button
              key={v} type="button" data-view={v}
              className={`cs-icon-btn${resultView === v ? ' is-chosen' : ''}`} aria-pressed={resultView === v}
              title={t(`creation.view.${v}`)} aria-label={t(`creation.view.${v}`)}
              onClick={() => { setResultView(v); writeResultView(v); }}
            >
              {Icon[v]}
            </button>
          ))}
        </div>
        <button type="button" className="cs-btn" aria-expanded={false} onClick={() => setDetails(true)}>{Icon.plan}<span>{t('creation.howMade')}</span></button>
      </div>
      {deckNote && <p className="cs-muted cs-deck-note" role="status">{deckNote}</p>}
      <div className={`cs-result-app is-${resultView}`}>
        <PreviewPanel
          slug={snap.record?.slug ?? null} version={snap.preview} name={snap.record?.plan.name ?? null}
          page={null} onBack={onBack} t={t} lang={lang}
        />
      </div>
    </div>
  );
}

interface StudioJobProps {
  snap: LiveSnapshot;
  facts: JobFacts;
  deckNote: string | null;
  opening: Opening | null;
  newCreation(): void;
  setDetails(open: boolean): void;
  tab: Tab;
  setTab(tab: Tab): void;
  tabs: { id: Tab; icon: ReactElement; label: string }[];
  planLines: PlanAttemptLine[];
  labelOf(id: string): string;
  vars: PlanVars;
  calls: CallRef[];
  plan: PlanDraft | null;
  running: boolean;
  framed: Framed;
  onFrame(section: string | null): void;
  framedPage: { url: string; label: string; section: boolean } | null;
  onBack(): void;
  writer: CallRef | null;
  rate: number | null;
  t: T;
  lang: string;
}

/** The job at work: its outcome, the tabs, then plan, now and sections, the app and the machine. */
function StudioJob(p: StudioJobProps) {
  const { snap, facts, deckNote, opening, newCreation, setDetails, tab, setTab, tabs, t } = p;
  const { finished, done } = facts;
  return (
    <>
      {deckNote && <p className="cs-muted cs-deck-note" role="status">{deckNote}</p>}
      <OutcomeLine snap={snap} t={t} opening={finished === 'done' ? opening : null} onMemoryDeck={newCreation} />
      {done && (
        <div className="cs-result-actions">
          <button type="button" className="cs-btn" aria-expanded={true} onClick={() => setDetails(false)}>{Icon.back}<span>{t('creation.backToResult')}</span></button>
        </div>
      )}
      <nav className="cs-tabs" role="tablist" aria-label={t('creation.title')}>
        {tabs.map((b) => (
          <button
            key={b.id}
            type="button"
            role="tab"
            data-tab={b.id}
            aria-selected={tab === b.id}
            className={`cs-tab${tab === b.id ? ' is-chosen' : ''}`}
            onClick={() => setTab(b.id)}
          >
            {b.icon}<span>{b.label}</span>
          </button>
        ))}
      </nav>
      <StudioJobBody {...p} />
    </>
  );
}

/** The three columns of the job: plan, now and sections, the app and the machine. */
function StudioJobBody({ snap, tab, planLines, labelOf, vars, calls, plan, running, framed, onFrame, framedPage, onBack, writer, rate, t, lang }: StudioJobProps) {
  return (
    <div className="cs-body" data-tab={tab}>
      <div className="cs-col cs-left">
        <PlanPane record={snap.record} job={snap.job} lines={planLines} log={snap.log} labelOf={labelOf} t={t} lang={lang} />
      </div>
      <div className="cs-col cs-center">
        <NowPanel snap={snap} vars={vars} labelOf={labelOf} t={t} lang={lang} />
        <SectionsPane
          record={snap.record} calls={calls} checks={snap.checks} step={snap.step} job={snap.job}
          draft={plan} running={running} framed={framed} onFrame={onFrame} labelOf={labelOf} t={t} lang={lang}
        />
      </div>
      <div className="cs-col cs-right">
        <PreviewPanel
          slug={snap.record?.slug ?? null} version={snap.preview} name={snap.record?.plan.name ?? null}
          page={framedPage} onBack={onBack} ended={snap.step.what === 'finished'} t={t} lang={lang}
        />
        {running && <MachinePanel model={writer?.model ?? null} rate={rate} active={running} t={t} />}
      </div>
    </div>
  );
}
