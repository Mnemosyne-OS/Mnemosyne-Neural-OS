// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NightTranslateWidget — the night translation's dev window (doc 195 §7).
 *
 * What the morning reads: the last pass, per language, its cost (0, local
 * only); the strings the checks flagged; a random check of N proposals the
 * checks let through; and « Apply », the only button that writes a locale
 * file. The pass itself runs in main (i18nNight/nightRunner); this window
 * polls its state and sends the human's decisions.
 *
 * @module widgets/NightTranslateWidget
 */
import { type CSSProperties, type RefObject, useCallback, useEffect, useState } from 'react';
import WidgetShell from './WidgetShell';
import type { WidgetRect } from '../../utils/snapUtils';
import type { WidgetId } from '../canvas/SpatialCanvas';
import { useI18n } from '../../i18n/useI18n';

interface Props {
  id: WidgetId;
  initialX: number;
  initialY: number;
  zIndex: number;
  canvasRef: RefObject<HTMLDivElement | null>;
  others: WidgetRect[];
  onFocus: () => void;
  onClose: () => void;
  onDragEnd: (x: number, y: number) => void;
  onResizeEnd: (w: number, h: number) => void;
  onGuide: (gx: number | null, gy: number | null) => void;
}

/** How often the window rereads the state: fast while a pass runs, slow otherwise. */
const POLL_RUNNING_MS = 4_000;
const POLL_IDLE_MS = 30_000;
/** Every IPC call gets a ceiling (rule 9): a main that never answers is an error on screen. */
const CALL_TIMEOUT_MS = 15_000;
const SPOT_N = 5;
const FLAG_PAGE = 50;
/** The rules a flagged proposal can carry, each with its own words. */
const FLAG_RULES = new Set(['same-as-source', 'length', 'newlines', 'brand']);

type Decision = 'accepted' | 'rejected' | 'fixed' | 'keep';

function withTimeout<T>(p: Promise<T>, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    p,
    new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`${label}: no answer after ${CALL_TIMEOUT_MS / 1000}s`)), CALL_TIMEOUT_MS); }),
  ]).finally(() => { if (timer) clearTimeout(timer); });
}

const mono: CSSProperties = { fontFamily: 'var(--font-mono)', fontSize: 10, letterSpacing: '0.16em', textTransform: 'uppercase', color: 'var(--text-muted)' };
const btn: CSSProperties = {
  padding: '4px 10px', fontSize: 12, cursor: 'pointer', borderRadius: 0, background: 'transparent',
  border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
};
const primaryBtn: CSSProperties = { ...btn, borderColor: 'var(--accent-success-text)', color: 'var(--accent-success-text)' };
const section: CSSProperties = { borderTop: '1px solid var(--border-subtle)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 8 };

/** One proposal: English, translation, and the four answers. */
function PairRow({ p, onDecide }: { p: I18nNightProposal; onDecide: (p: I18nNightProposal, d: Decision, fixedText?: string) => void }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(p.text);
  const rules = p.rules.filter((r) => FLAG_RULES.has(r));
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '44px 1fr', gap: '2px 10px', padding: '6px 0', borderBottom: '1px solid var(--border-subtle)' }}>
      <span style={{ ...mono, paddingTop: 2 }}>{p.lang}</span>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
        <span style={{ ...mono, textTransform: 'none', letterSpacing: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={p.key}>{p.key}</span>
        <span style={{ color: 'var(--text-secondary)', fontSize: 12 }}>{p.source}</span>
        {editing
          ? <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={2} style={{ fontSize: 13, background: 'transparent', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)', borderRadius: 0 }} />
          : <span style={{ color: 'var(--text-primary)', fontSize: 13 }}>{p.text}</span>}
        {(rules.length > 0 || (p.selfCheck && !p.selfCheck.same)) && (
          <span style={{ fontSize: 11, color: 'var(--accent-warning-text)' }}>
            {[...rules.map((r) => t(`nightTranslate.rule.${r}`)), ...(p.selfCheck && !p.selfCheck.same ? [t('nightTranslate.rule.selfCheck', { why: p.selfCheck.why ?? '—' })] : [])].join(' · ')}
          </span>
        )}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
          {editing ? (
            <>
              <button type="button" style={primaryBtn} onClick={() => { onDecide(p, 'fixed', draft); setEditing(false); }}>{t('nightTranslate.saveFix')}</button>
              <button type="button" style={btn} onClick={() => { setDraft(p.text); setEditing(false); }}>{t('nightTranslate.cancel')}</button>
            </>
          ) : (
            <>
              <button type="button" style={primaryBtn} onClick={() => onDecide(p, 'accepted')}>{t('nightTranslate.accept')}</button>
              <button type="button" style={btn} onClick={() => setEditing(true)}>{t('nightTranslate.fix')}</button>
              <button type="button" style={btn} onClick={() => onDecide(p, 'rejected')}>{t('nightTranslate.reject')}</button>
              {p.rules.includes('same-as-source') && <button type="button" style={btn} onClick={() => onDecide(p, 'keep')}>{t('nightTranslate.keep')}</button>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

type Translate = ReturnType<typeof useI18n>['t'];
type Spot = { seed: number; items: I18nNightProposal[] };
type Flagged = { total: number; items: I18nNightProposal[] };
type Act = (label: string, call: () => Promise<{ success: boolean; error?: string }>, ok?: string) => Promise<void>;
type Decide = (p: I18nNightProposal, d: Decision, fixedText?: string) => Promise<void>;

/** One read of main's state, then (a folder set) of the flagged proposals still pending. */
async function readNightState(
  setState: (s: I18nNightState) => void,
  setError: (e: string | null) => void,
  setFlagged: (f: Flagged) => void,
): Promise<void> {
  try {
    const r = await withTimeout(window.mnemo.i18nNight.getState(), 'getState');
    if (!r.success || !r.data) throw new Error(r.error ?? 'no data');
    setState(r.data);
    setError(null);
    if (r.data.config.localesDir) {
      const f = await withTimeout(window.mnemo.i18nNight.proposals({ check: 'flag', decision: 'pending', limit: FLAG_PAGE }), 'proposals');
      if (f.success && f.data) setFlagged(f.data);
      else console.warn('[NIGHT-TRANSLATE] flagged list unreadable:', f.error);
    }
  } catch (err) {
    setError(err instanceof Error ? err.message : String(err));
  }
}

/** The folder, the switch, the model and the run buttons. */
function SetupPanel({ t, state, folder, setFolder, running, note, act }: {
  t: Translate; state: I18nNightState; folder: string; setFolder: (f: string) => void; running: boolean; note: string | null; act: Act;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <label style={mono} htmlFor="night-translate-folder">{t('nightTranslate.folder')}</label>
      <div style={{ display: 'flex', gap: 6 }}>
        <input id="night-translate-folder" value={folder} onChange={(e) => setFolder(e.target.value)} placeholder={t('nightTranslate.folderHint')}
          style={{ flex: 1, minWidth: 0, fontSize: 12, padding: '4px 8px', background: 'transparent', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)', borderRadius: 0 }} />
        <button type="button" style={btn} disabled={running || folder === state.config.localesDir}
          onClick={() => act('setConfig', () => window.mnemo.i18nNight.setConfig({ localesDir: folder.trim() }))}>{t('nightTranslate.save')}</button>
      </div>
      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-primary)' }}>
        <input type="checkbox" checked={state.config.enabled} disabled={running || !state.config.localesDir}
          onChange={(e) => act('setConfig', () => window.mnemo.i18nNight.setConfig({ enabled: e.target.checked }))} />
        {t('nightTranslate.enabled')}
        <span style={{ color: 'var(--text-muted)' }}>· {t('nightTranslate.window', { start: state.config.startHour, end: state.config.endHour, idle: state.config.minIdleMinutes })}</span>
      </label>
      <span style={{ fontSize: 12, color: state.model ? 'var(--text-secondary)' : 'var(--accent-warning-text)' }}>
        {state.model ? t('nightTranslate.model', { model: state.model }) : t('nightTranslate.noModel')}
      </span>
      {state.interrupted && <span style={{ fontSize: 12, color: 'var(--accent-warning-text)' }}>{t('nightTranslate.interrupted')}</span>}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {running ? (
          <button type="button" style={btn} onClick={() => act('stop', () => window.mnemo.i18nNight.stop())}>{t('nightTranslate.stop')}</button>
        ) : (
          <>
            <button type="button" style={primaryBtn} disabled={!state.model || !state.config.localesDir}
              onClick={() => act('run', () => window.mnemo.i18nNight.run({ trial: true }))}>{t('nightTranslate.trial', { n: state.config.trialSize })}</button>
            <button type="button" style={btn} disabled={!state.model || !state.config.localesDir}
              onClick={() => act('run', () => window.mnemo.i18nNight.run({ trial: false }))}>{t('nightTranslate.runAll')}</button>
          </>
        )}
      </div>
      {state.progress && (
        <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
          {t('nightTranslate.running', { lang: state.progress.lang, batch: state.progress.batch, batches: state.progress.batches, proposed: state.progress.proposed, failed: state.progress.failed })}
        </span>
      )}
      {note && <span role="status" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{note}</span>}
    </div>
  );
}

/** The last pass, per language, its cost and what it spared. */
function ReportPanel({ t, state, report }: { t: Translate; state: I18nNightState; report: I18nNightState['report'] }) {
  return (
    <div style={section}>
      {report ? (
        <>
          <span style={mono}>{t('nightTranslate.lastPass', { date: new Date(report.finishedAt).toLocaleString() })} · {report.stoppedBy ? t('nightTranslate.stoppedBy', { why: report.stoppedBy }) : t('nightTranslate.finished')}</span>
          <table style={{ fontSize: 12, borderCollapse: 'collapse', color: 'var(--text-primary)' }}>
            <thead>
              <tr style={{ ...mono, textAlign: 'left' }}>
                <th>{t('nightTranslate.colLang')}</th><th>{t('nightTranslate.colProposed')}</th><th>{t('nightTranslate.colFlagged')}</th><th>{t('nightTranslate.colFailed')}</th><th>{t('nightTranslate.colPending')}</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(report.langs).map(([lang, r]) => (
                <tr key={lang}>
                  <td style={mono}>{lang}</td>
                  <td>{r.error ? r.error : r.proposed}</td>
                  <td>{r.flagged}</td>
                  <td>{r.failed}</td>
                  <td>{state.tally.find((x) => x.lang === lang)?.pending ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {/* Written only when the pass says its one road was local: a property of the road, never a bill read as zero. */}
          {report.route === 'local' && <span style={{ fontSize: 12, color: 'var(--accent-success-text)' }}>{t('nightTranslate.cost')}</span>}
          {/* An estimate, and the line says so; no count (an older report) = no line, never « 0 ». */}
          {typeof state?.savedTokens === 'number' && <span style={{ fontSize: 12, color: 'var(--accent-success-text)' }}>{t('nightTranslate.saved', { n: state.savedTokens.toLocaleString() })}</span>}
          {report.firstPass && <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('nightTranslate.firstPass')}</span>}
        </>
      ) : <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('nightTranslate.noReport')}</span>}
    </div>
  );
}

/** The random check of proposals the checks let through. */
function SpotPanel({ t, state, spot, draw, decideOne }: { t: Translate; state: I18nNightState; spot: Spot | null; draw: () => Promise<void>; decideOne: Decide }) {
  return (
    <div style={section}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={mono}>{t('nightTranslate.spotTitle')}</span>
        <button type="button" style={btn} disabled={!state.config.localesDir} onClick={draw}>{t('nightTranslate.spotDraw', { n: SPOT_N })}</button>
        {spot && <span style={mono}>{t('nightTranslate.spotSeed', { seed: spot.seed })}</span>}
      </div>
      {spot && spot.items.length === 0 && <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('nightTranslate.spotEmpty')}</span>}
      {spot?.items.map((p) => <PairRow key={`${p.lang}:${p.key}`} p={p} onDecide={decideOne} />)}
    </div>
  );
}

/** The strings the checks flagged, and « keep all » for those left as the English. */
function FlaggedPanel({ t, flagged, sameAsSource, act, decideOne }: { t: Translate; flagged: Flagged | null; sameAsSource: I18nNightProposal[]; act: Act; decideOne: Decide }) {
  return (
    <div style={section}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={mono}>{t('nightTranslate.flaggedTitle', { n: flagged?.total ?? 0 })}</span>
        {sameAsSource.length > 1 && (
          <button type="button" style={btn} onClick={() => act('decide', () => window.mnemo.i18nNight.decide(sameAsSource.map((p) => ({ lang: p.lang, key: p.key, decision: 'keep' as const }))))}>
            {t('nightTranslate.keepAllSame', { n: sameAsSource.length })}
          </button>
        )}
      </div>
      {flagged && flagged.total === 0 && <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('nightTranslate.flaggedEmpty')}</span>}
      {flagged?.items.map((p) => <PairRow key={`${p.lang}:${p.key}`} p={p} onDecide={decideOne} />)}
    </div>
  );
}

/** « Apply », the only button that writes a locale file, behind a second click. */
function ApplyPanel({ t, confirmApply, setConfirmApply, toApply, running, applyNow }: {
  t: Translate; confirmApply: boolean; setConfirmApply: (on: boolean) => void; toApply: number; running: boolean; applyNow: () => Promise<void>;
}) {
  return (
    <div style={{ ...section, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }}>
      {confirmApply ? (
        <>
          <span style={{ fontSize: 12, color: 'var(--text-primary)' }}>{t('nightTranslate.applyConfirm', { n: toApply })}</span>
          <button type="button" style={primaryBtn} onClick={applyNow}>{t('nightTranslate.applyYes')}</button>
          <button type="button" style={btn} onClick={() => setConfirmApply(false)}>{t('nightTranslate.cancel')}</button>
        </>
      ) : (
        <button type="button" style={primaryBtn} disabled={running || toApply <= 0} onClick={() => setConfirmApply(true)}>{t('nightTranslate.apply', { n: Math.max(0, toApply) })}</button>
      )}
    </div>
  );
}

/** The dev window: polls main's state and sends only the human's decisions. */
export default function NightTranslateWidget(props: Props) {
  const { t } = useI18n();
  const [state, setState] = useState<I18nNightState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [folder, setFolder] = useState('');
  const [spot, setSpot] = useState<Spot | null>(null);
  const [flagged, setFlagged] = useState<Flagged | null>(null);
  const [confirmApply, setConfirmApply] = useState(false);

  const refresh = useCallback(() => readNightState(setState, setError, setFlagged), []);

  // The poll: its pace follows whether a pass runs; the timer dies with the window.
  const running = state?.running ?? false;
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => { void refresh(); }, running ? POLL_RUNNING_MS : POLL_IDLE_MS);
    return () => clearInterval(timer);
  }, [refresh, running]);

  useEffect(() => { if (state && !folder) setFolder(state.config.localesDir); }, [state, folder]);

  const act = async (label: string, call: () => Promise<{ success: boolean; error?: string }>, ok?: string) => {
    try {
      const r = await withTimeout(call(), label);
      setNote(r.success ? (ok ?? null) : t('nightTranslate.refused', { why: r.error ?? '—' }));
    } catch (err) {
      setNote(t('nightTranslate.refused', { why: err instanceof Error ? err.message : String(err) }));
    }
    await refresh();
  };

  const decideOne = async (p: I18nNightProposal, d: Decision, fixedText?: string) => {
    try {
      const r = await withTimeout(window.mnemo.i18nNight.decide([{ lang: p.lang, key: p.key, decision: d, ...(fixedText !== undefined ? { fixedText } : {}) }]), 'decide');
      const refused = r.data?.refused[0];
      setNote(!r.success ? t('nightTranslate.refused', { why: r.error ?? '—' }) : refused ? t('nightTranslate.fixRefused', { why: refused.why }) : null);
      if (r.success && !refused) setSpot((s) => (s ? { ...s, items: s.items.filter((x) => x.lang !== p.lang || x.key !== p.key) } : s));
    } catch (err) {
      setNote(t('nightTranslate.refused', { why: err instanceof Error ? err.message : String(err) }));
    }
    await refresh();
  };

  const draw = async () => {
    try {
      const r = await withTimeout(window.mnemo.i18nNight.spotCheck({ n: SPOT_N }), 'spotCheck');
      if (r.success && r.data) setSpot(r.data);
      else setNote(t('nightTranslate.refused', { why: r.error ?? '—' }));
    } catch (err) {
      setNote(t('nightTranslate.refused', { why: err instanceof Error ? err.message : String(err) }));
    }
  };

  const applyNow = async () => {
    setConfirmApply(false);
    try {
      const r = await withTimeout(window.mnemo.i18nNight.apply(), 'apply');
      setNote(r.success && r.data
        ? [t('nightTranslate.applied', { n: r.data.applied, files: r.data.files.length, kept: r.data.kept }), ...(r.data.refused.length ? [t('nightTranslate.refusedN', { n: r.data.refused.length })] : [])].join(' · ')
        : t('nightTranslate.refused', { why: r.error ?? '—' }));
    } catch (err) {
      setNote(t('nightTranslate.refused', { why: err instanceof Error ? err.message : String(err) }));
    }
    await refresh();
  };

  const sameAsSource = flagged?.items.filter((p) => p.rules.includes('same-as-source')) ?? [];
  const toApply = state ? state.tally.reduce((n, x) => n + x.accepted + x.fixed + x.keep - x.applied, 0) : 0;
  const report = state?.report ?? null;

  return (
    <WidgetShell {...props} icon="☾" title={t('nightTranslate.title').toUpperCase()} initW={720} initH={560} minW={420} minH={320} canMaximize canResize>
      <div style={{ height: '100%', overflowY: 'auto', padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 12, boxSizing: 'border-box' }}>
        {error && <div role="alert" style={{ color: 'var(--accent-danger-text)', fontSize: 12 }}>{t('nightTranslate.error', { error })}</div>}
        {!state && !error && <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>{t('nightTranslate.loading')}</div>}
        {state && (
          <>
            <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)' }}>{t('nightTranslate.intro')}</p>

            <SetupPanel t={t} state={state} folder={folder} setFolder={setFolder} running={running} note={note} act={act} />

            <ReportPanel t={t} state={state} report={report} />

            <SpotPanel t={t} state={state} spot={spot} draw={draw} decideOne={decideOne} />

            <FlaggedPanel t={t} flagged={flagged} sameAsSource={sameAsSource} act={act} decideOne={decideOne} />

            <ApplyPanel t={t} confirmApply={confirmApply} setConfirmApply={setConfirmApply} toApply={toApply} running={running} applyNow={applyNow} />
          </>
        )}
      </div>
    </WidgetShell>
  );
}
