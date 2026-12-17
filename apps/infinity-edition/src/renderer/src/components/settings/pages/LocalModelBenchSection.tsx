// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LocalModelBenchSection — the community bench of the person's local model,
 * Settings › Benchmarks (doc 291 §Local model).
 *
 * The app knows its models: the card names the active one, the person may
 * pick another model on disk (the active one is not changed), ticks the tests
 * (speed, notebook recall, tool calls) and starts. While it runs, one lane per
 * test fills case by case (a dot per case, the live tokens per second); then
 * one tile per test gives the number first. Send asks main to send ITS copy of
 * the result: the page never hands back what leaves the machine. Below, the
 * runs that ended on this machine, newest first, to compare models over time.
 *
 * States: loading (the model's status), error (the reason, in words), idle
 * (model + tests + Start), running (lanes + Stop), result (tiles + actions).
 */
import { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { Cpu, Gauge, BookOpen, Wrench } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { withDeadlineCode } from '../../../lib/ipcTimeout';
import { openSettingsAt } from '../../../lib/settingsDeepLink';
import { SettingsCard } from '../SettingsCard';
import './localModelBench.css';

/** Main gives the run 90 min (each case has its own deadline); the page waits that and a margin. */
const RUN_DEADLINE_MS = 92 * 60_000;
const KEYS: LocalBenchKey[] = ['speed', 'recall', 'tools'];
/** Cases per test in dataset v1, drawn before the first one finishes; main's `total` wins once known. */
const CASES: Record<LocalBenchKey, number> = { speed: 6, recall: 18, tools: 8 };
const ICON: Record<LocalBenchKey, typeof Gauge> = { speed: Gauge, recall: BookOpen, tools: Wrench };
const KNOWN_ERRORS = new Set([
  'NO_LOCAL_MODEL', 'MODEL_NOT_DOWNLOADED', 'MODEL_BUSY', 'OTHER_BENCH_RUNNING', 'ALREADY_RUNNING',
  'CANCELLED', 'LOAD_FAILED', 'LOAD_TIMEOUT', 'NO_BENCH_CHOSEN',
]);

type Item = NonNullable<LocalBenchProgress['item']>;

const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) / 2)] ?? null;
};

/** A ring that fills to `ratio` in the accent. */
function Ring({ ratio }: { ratio: number }) {
  const r = 18;
  const c = 2 * Math.PI * r;
  return (
    <svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true">
      <circle className="lmb-ring-track" cx="22" cy="22" r={r} fill="none" strokeWidth="5" />
      <circle className="lmb-ring-fill" cx="22" cy="22" r={r} fill="none" strokeWidth="5" strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - Math.max(0, Math.min(1, ratio)))} transform="rotate(-90 22 22)" />
    </svg>
  );
}

/** The runs that ended on this machine: one row each, the speed drawn against the fastest. */
function History({ lines }: { lines: LocalBenchHistoryEntry[] }) {
  const { t, lang } = useI18n();
  const fastest = Math.max(1, ...lines.map((l) => l.tokPerSec ?? 0));
  const when = (iso: string): string => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(lang, { dateStyle: 'short', timeStyle: 'short' });
  };
  const frac = (x: { correct: number; asked: number } | null): string => (x ? `${x.correct}/${x.asked}` : '—');
  return (
    <div className="lmb-history" data-testid="local-bench-history">
      <div className="lmb-history-title">{t('localBench.history.title')}</div>
      <div className="lmb-hrow lmb-hhead" aria-hidden="true">
        <span>{t('localBench.history.date')}</span>
        <span>{t('localBench.history.model')}</span>
        <span>{t('localBench.history.speed')}</span>
        <span>{t('localBench.history.recall')}</span>
        <span>{t('localBench.history.tools')}</span>
      </div>
      {lines.map((l) => (
        <div className="lmb-hrow" key={l.at}>
          <span className="lmb-hdate">{when(l.at)}</span>
          <span className="lmb-hmodel" title={l.model}>
            {l.model}
            {l.sentId && <span className="lmb-hsent" title={t('localBench.history.sent')} aria-label={t('localBench.history.sent')}>✓</span>}
          </span>
          <span className="lmb-hspeed">
            {l.tokPerSec !== null ? (
              <>
                <span className="lmb-hbar" aria-hidden="true"><span style={{ width: `${(l.tokPerSec / fastest) * 100}%` }} /></span>
                <span>{l.tokPerSec}</span>
              </>
            ) : '—'}
          </span>
          <span>{frac(l.recall)}</span>
          <span>{frac(l.tools)}</span>
        </div>
      ))}
    </div>
  );
}

export default function LocalModelBenchSection() {
  const { t } = useI18n();
  const [status, setStatus] = useState<LocalModelBenchStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Set<LocalBenchKey>>(() => new Set(KEYS));
  const [running, setRunning] = useState<LocalBenchKey[] | null>(null);
  const [phase, setPhase] = useState<LocalBenchProgress['phase'] | null>(null);
  const [totals, setTotals] = useState<Partial<Record<LocalBenchKey, number>>>({});
  const [items, setItems] = useState<Record<LocalBenchKey, Item[]>>({ speed: [], recall: [], tools: [] });
  const [result, setResult] = useState<LocalModelBenchResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  /** The model picked on the card; null = the active local model. */
  const [picked, setPicked] = useState<string | null>(null);
  const [history, setHistory] = useState<LocalBenchHistoryEntry[] | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const readHistory = useCallback(() => readHistoryInto(setHistory, setHistoryError), []);

  useEffect(() => { void readHistory(); }, [readHistory]);

  const readStatus = useCallback((modelId?: string | null) => readStatusInto(modelId, setStatus, setStatusError), []);

  useEffect(() => { void readStatus(); }, [readStatus]);

  useEffect(() => window.mnemo.localModelBench.onProgress((p) => onBenchProgress(p, setPhase, setTotals, setItems)), []);

  const toggle = (k: LocalBenchKey): void => {
    setChosen((prev) => toggledKeys(prev, k));
  };

  const run = useCallback(() => runBench(chosen, picked, {
    setRunning, setPhase, setTotals, setItems, setError, setResult, setSent, setSendError, setCopied, readStatus, readHistory,
  }), [chosen, picked, readStatus, readHistory]);

  const pick = (id: string): void => {
    setPicked(id);
    // A result belongs to the model it measured: a new pick starts clean.
    setResult(null);
    setError(null);
    setSent(null);
    setSendError(null);
    void readStatus(id);
  };

  const cancel = useCallback(() => cancelBench(), []);

  const send = useCallback(() => sendResult({ setSent, setSending, setSendError, readHistory }), [readHistory]);

  // Through main's clipboard: navigator.clipboard refuses without a word when
  // the settings window is not the focused document (seen 2026-12-04).
  const copy = useCallback(() => copyResult(result, setCopied, setCopyFailed), [result]);

  const scores = useMemo(() => scoresOf(result), [result]);

  if (!status && !statusError) {
    return (
      <SettingsCard wide title={t('localBench.title')}>
        <p className="lmb-note" role="status">{t('localBench.loading')}</p>
      </SettingsCard>
    );
  }

  const model = status?.model ?? null;
  const ready = model !== null && model.downloaded;
  // The status is read before a run: once the load phase is over, the model is in memory.
  const loaded = loadedOf(status, running, phase);

  return (
    <SettingsCard wide title={t('localBench.title')}>
      <div className="lmb">
        {statusError && <p className="lmb-warn" role="alert">{sayBenchError(statusError, t)}</p>}

        <ModelCard status={status} model={model} ready={ready} loaded={loaded} running={running} pick={pick} t={t} />

        {running ? (
          <RunLanes running={running} phase={phase} items={items} totals={totals} cancel={cancel} t={t} />
        ) : (
          <TestPicker chosen={chosen} toggle={toggle} ready={ready} status={status} run={run} t={t} />
        )}

        {error && <p className="lmb-warn" role="alert">{sayBenchError(error, t)}</p>}

        {result && scores && (
          <BenchResult
            result={result} scores={scores} sent={sent} sending={sending} send={send} copy={copy}
            copied={copied} copyFailed={copyFailed} sendError={sendError} t={t}
          />
        )}

        {historyError && <p className="lmb-warn" role="alert">{t('localBench.history.error', { code: historyError })}</p>}
        {history && history.length > 0 && <History lines={history} />}
      </div>
    </SettingsCard>
  );
}

// ── What the card's handlers do (called from its hooks, which stay in order above) ──

type T = ReturnType<typeof useI18n>['t'];
type Setter<S> = Dispatch<SetStateAction<S>>;
type Scores = NonNullable<ReturnType<typeof scoresOf>>;

const sayBenchError = (code: string, t: T): string =>
  KNOWN_ERRORS.has(code) ? t(`localBench.error.${code}`) : t('localBench.error.generic', { code });

/** The runs that ended on this machine, read again after a run or a send. */
async function readHistoryInto(setHistory: Setter<LocalBenchHistoryEntry[] | null>, setHistoryError: Setter<string | null>): Promise<void> {
  setHistoryError(null);
  try {
    const r = await withDeadlineCode(window.mnemo.localModelBench.history(), 'IPC_TIMEOUT');
    if (r.success && r.data) setHistory(r.data);
    else setHistoryError(r.error ?? 'UNKNOWN');
  } catch (err) {
    console.error('[LocalModelBenchSection] history failed:', err);
    setHistoryError(err instanceof Error ? err.message : String(err));
  }
}

/** The status of the model picked, or of the active one. */
async function readStatusInto(
  modelId: string | null | undefined, setStatus: Setter<LocalModelBenchStatus | null>, setStatusError: Setter<string | null>,
): Promise<void> {
  setStatusError(null);
  try {
    const r = await withDeadlineCode(window.mnemo.localModelBench.status(modelId ?? undefined), 'IPC_TIMEOUT');
    if (r.success && r.data) setStatus(r.data);
    else setStatusError(r.error ?? 'UNKNOWN');
  } catch (err) {
    console.error('[LocalModelBenchSection] status failed:', err);
    setStatusError(err instanceof Error ? err.message : String(err));
  }
}

/** One progress event of main's run: the phase, a test's total, a finished case. */
function onBenchProgress(
  p: LocalBenchProgress, setPhase: Setter<LocalBenchProgress['phase'] | null>,
  setTotals: Setter<Partial<Record<LocalBenchKey, number>>>, setItems: Setter<Record<LocalBenchKey, Item[]>>,
): void {
  setPhase(p.phase);
  if (p.phase === 'speed' || p.phase === 'recall' || p.phase === 'tools') {
    const key = p.phase;
    setTotals((prev) => (prev[key] === p.total ? prev : { ...prev, [key]: p.total }));
    if (p.item) {
      const item = p.item;
      setItems((prev) => ({ ...prev, [key]: [...prev[key], item] }));
    }
  }
}

function toggledKeys(prev: Set<LocalBenchKey>, k: LocalBenchKey): Set<LocalBenchKey> {
  const next = new Set(prev);
  if (next.has(k)) next.delete(k); else next.add(k);
  return next;
}

interface RunDeps {
  setRunning: Setter<LocalBenchKey[] | null>;
  setPhase: Setter<LocalBenchProgress['phase'] | null>;
  setTotals: Setter<Partial<Record<LocalBenchKey, number>>>;
  setItems: Setter<Record<LocalBenchKey, Item[]>>;
  setError: Setter<string | null>;
  setResult: Setter<LocalModelBenchResult | null>;
  setSent: Setter<string | null>;
  setSendError: Setter<string | null>;
  setCopied: Setter<boolean>;
  readStatus(modelId?: string | null): Promise<void>;
  readHistory(): Promise<void>;
}

/** Runs the tests ticked on the model picked; the status and the history are read again after. */
async function runBench(chosen: Set<LocalBenchKey>, picked: string | null, d: RunDeps): Promise<void> {
  const keys = KEYS.filter((k) => chosen.has(k));
  d.setRunning(keys);
  d.setPhase('load');
  d.setTotals({});
  d.setItems({ speed: [], recall: [], tools: [] });
  d.setError(null);
  d.setResult(null);
  d.setSent(null);
  d.setSendError(null);
  d.setCopied(false);
  try {
    const r = await withDeadlineCode(window.mnemo.localModelBench.run(keys, picked ?? undefined), 'IPC_TIMEOUT', RUN_DEADLINE_MS);
    if (r.success && r.data) d.setResult(r.data);
    else d.setError(r.error ?? 'UNKNOWN');
  } catch (err) {
    console.error('[LocalModelBenchSection] run failed:', err);
    d.setError(err instanceof Error ? err.message : String(err));
  } finally {
    d.setRunning(null);
    d.setPhase(null);
    void d.readStatus(picked);
    void d.readHistory();
  }
}

async function cancelBench(): Promise<void> {
  try {
    await withDeadlineCode(window.mnemo.localModelBench.cancel(), 'IPC_TIMEOUT');
  } catch (err) {
    console.error('[LocalModelBenchSection] cancel failed:', err);
  }
}

/** Main sends ITS copy of the result: the page never hands back what leaves the machine. */
async function sendResult(d: {
  setSent: Setter<string | null>; setSending: Setter<boolean>; setSendError: Setter<string | null>; readHistory(): Promise<void>;
}): Promise<void> {
  d.setSendError(null);
  d.setSending(true);
  try {
    const r = await withDeadlineCode(window.mnemo.localModelBench.send(), 'IPC_TIMEOUT');
    if (r.success && r.data) {
      d.setSent(r.data.id);
      void d.readHistory();
    } else d.setSendError(r.error ?? 'UNKNOWN');
  } catch (err) {
    console.error('[LocalModelBenchSection] send failed:', err);
    d.setSendError(err instanceof Error ? err.message : String(err));
  } finally {
    d.setSending(false);
  }
}

async function copyResult(result: LocalModelBenchResult | null, setCopied: Setter<boolean>, setCopyFailed: Setter<boolean>): Promise<void> {
  if (!result) return;
  setCopyFailed(false);
  try {
    const r = await withDeadlineCode(window.mnemo.dialog.copyText(JSON.stringify(result, null, 2)), 'IPC_TIMEOUT');
    if (!r.success) throw new Error(r.error ?? 'COPY_FAILED');
    setCopied(true);
  } catch (err) {
    console.error('[LocalModelBenchSection] copy failed:', err);
    setCopyFailed(true);
  }
}

function scoresOf(result: LocalModelBenchResult | null) {
  if (!result) return null;
  const b = result.benches;
  const tps = (b.speed?.runs ?? []).map((r) => r.genTokPerSec).filter((x): x is number => x !== null);
  // The headline number is the median of the short case, like the public runner and the gate's list.
  const shortTps = (b.speed?.runs ?? []).filter((r) => r.case === 'short').map((r) => r.genTokPerSec).filter((x): x is number => x !== null);
  const ttft = (b.speed?.runs ?? []).filter((r) => r.case === 'short').map((r) => r.ttftMs).filter((x): x is number => x !== null);
  const count = (size: string) => {
    const cs = (b.recall?.cases ?? []).filter((c) => c.size === size);
    return { ok: cs.filter((c) => c.ok).length, n: cs.length };
  };
  return { tps, tpsMedian: median(shortTps), ttft: median(ttft), short: count('short'), long: count('long') };
}

function loadedOf(status: LocalModelBenchStatus | null, running: LocalBenchKey[] | null, phase: LocalBenchProgress['phase'] | null): boolean {
  return Boolean(status?.loaded) || (running !== null && phase !== null && phase !== 'load');
}

// ── What the card draws ─────────────────────────────────────────────────────

interface ModelCardProps {
  status: LocalModelBenchStatus | null;
  model: LocalModelBenchStatus['model'];
  ready: boolean;
  loaded: boolean;
  running: LocalBenchKey[] | null;
  pick(id: string): void;
  t: T;
}

/** The model the bench runs on: a picker when several are on disk, its badges, the way to Settings › Models. */
function ModelCard({ status, model, ready, loaded, running, pick, t }: ModelCardProps) {
  return (
    <div className="lmb-model" data-testid="local-bench-model">
      <span className="lmb-model-icon"><Cpu size={20} /></span>
      <div style={{ flex: 1, minWidth: 0 }}>
        {model ? (
          <>
            {(status?.models.length ?? 0) > 1 ? (
              <select className="lmb-select" aria-label={t('localBench.modelLabel')} value={status?.modelId ?? ''}
                disabled={running !== null} onChange={(e) => pick(e.target.value)}>
                {status?.models.map((m) => (
                  <option key={m.id} value={m.id}>{m.active ? `${m.name} · ${t('localBench.active')}` : m.name}</option>
                ))}
              </select>
            ) : (
              <div className="lmb-model-name">{model.name}</div>
            )}
            <div className="lmb-badges">
              {model.quant && <span className="lmb-badge">{model.quant}</span>}
              <span className={`lmb-badge${loaded ? ' on' : ''}`}>
                {loaded ? t('localBench.loaded') : t('localBench.notLoaded')}
              </span>
              <span className="lmb-badge">{status?.nativeTools ? t('localBench.toolsNative') : t('localBench.toolsPrompted')}</span>
              {!model.downloaded && <span className="lmb-badge">{t('localBench.notDownloaded')}</span>}
            </div>
          </>
        ) : (
          <div className="lmb-model-name">{t('localBench.noModel')}</div>
        )}
      </div>
      {!ready && (
        <button type="button" className="lmb-btn ghost" onClick={() => openSettingsAt({ page: 'api', tab: 'model' })}>
          {t('localBench.pickModel')}
        </button>
      )}
    </div>  );
}

interface RunLanesProps {
  running: LocalBenchKey[];
  phase: LocalBenchProgress['phase'] | null;
  items: Record<LocalBenchKey, Item[]>;
  totals: Partial<Record<LocalBenchKey, number>>;
  cancel(): Promise<void>;
  t: T;
}

/** While it runs: one lane per test, a dot per case, and Stop. */
function RunLanes({ running, phase, items, totals, cancel, t }: RunLanesProps) {
  return (
    <>
      <div className="lmb-lanes" role="status" aria-live="polite">
      {phase === 'load' && (
        <div className="lmb-lane">
          <span className="lmb-lane-name">{t('localBench.phase.load')}</span>
          <div className="lmb-bar"><span /></div>
          <span className="lmb-lane-live" />
        </div>
      )}
        {running.map((k) => <BenchLane key={k} k={k} phase={phase} items={items} totals={totals} t={t} />)}
      </div>
      <div className="lmb-actions">
        <button type="button" className="lmb-btn ghost" onClick={cancel}>{t('localBench.cancel')}</button>
      </div>
    </>
  );
}

function BenchLane({ k, phase, items, totals, t }: { k: LocalBenchKey } & Omit<RunLanesProps, 'running' | 'cancel'>) {
  const Icon = ICON[k];
  const done = items[k];
  const total = totals[k] ?? CASES[k];
  const active = phase === k;
  const lastSpeed = k === 'speed' ? [...done].reverse().find((i) => i.tokPerSec != null)?.tokPerSec : undefined;
  return (
    <div className="lmb-lane" data-testid={`local-bench-lane-${k}`}>
      <span className={`lmb-lane-name${!active && done.length === 0 ? ' waiting' : ''}`}>
        <Icon size={14} />{t(`localBench.test.${k}`)}
      </span>
      <div className="lmb-dots">
        {Array.from({ length: total }, (_, i) => {
          const it = done[i];
          const cls = it ? (it.ok ? 'ok' : 'ko') : active && i === done.length ? 'now' : '';
          return <span key={i} className={`lmb-dot ${cls}${k === 'recall' && (it?.size ?? (i >= 12 ? 'long' : 'short')) === 'long' ? ' long' : ''}`} />;
        })}
      </div>
      <span className="lmb-lane-live">
        {k === 'speed' && lastSpeed != null
          ? t('localBench.tokPerSec', { value: lastSpeed })
          : `${done.length}/${total}`}
      </span>
    </div>
  );
}

interface TestPickerProps {
  chosen: Set<LocalBenchKey>;
  toggle(k: LocalBenchKey): void;
  ready: boolean;
  status: LocalModelBenchStatus | null;
  run(): Promise<void>;
  t: T;
}

/** Before a run: the tests to tick, and Start. */
function TestPicker({ chosen, toggle, ready, status, run, t }: TestPickerProps) {
  return (
    <>
      <div className="lmb-tests" role="group" aria-label={t('localBench.testsLabel')}>
        {KEYS.map((k) => {
          const Icon = ICON[k];
          const on = chosen.has(k);
          return (
            <button key={k} type="button" className={`lmb-test${on ? ' chosen' : ''}`} aria-pressed={on}
              disabled={!ready} onClick={() => toggle(k)}>
              <Icon size={18} className="lmb-test-icon" />
              <span>
                <span className="lmb-test-name">{t(`localBench.test.${k}`)}</span>
                <span className="lmb-test-sub" style={{ display: 'block' }}>{t(`localBench.testSub.${k}`)}</span>
              </span>
            </button>
          );
        })}
      </div>
      <div className="lmb-actions">
        <button type="button" className="lmb-btn" onClick={run} disabled={!ready || chosen.size === 0 || status?.busy}>
          {t('localBench.run')}
        </button>
        {status?.busy && <span className="lmb-note">{t('localBench.busy')}</span>}
        {ready && !status?.busy && !status?.loaded && <span className="lmb-note">{t('localBench.willLoad')}</span>}
      </div>
    </>
  );
}

interface BenchResultProps {
  result: LocalModelBenchResult;
  scores: Scores;
  sent: string | null;
  sending: boolean;
  send(): Promise<void>;
  copy(): Promise<void>;
  copied: boolean;
  copyFailed: boolean;
  sendError: string | null;
  t: T;
}

/** After a run: one tile per test, the number first, then what would be sent and the actions. */
function BenchResult({ result, scores, sent, sending, send, copy, copied, copyFailed, sendError, t }: BenchResultProps) {
  return (
    <>
      <div className="lmb-scores" data-testid="local-bench-scores">
        {result.benches.speed && <SpeedTile scores={scores} t={t} />}
        {result.benches.recall && <RecallTile recall={result.benches.recall} scores={scores} t={t} />}
        {result.benches.tools && <ToolsTile tools={result.benches.tools} t={t} />}
      </div>
      {result.benches.recall?.truncatedSuspected && <p className="lmb-warn">{t('localBench.truncated')}</p>}
      <details>
        <summary className="lmb-note" style={{ cursor: 'pointer' }}>{t('localBench.showJson')}</summary>
        <pre className="lmb-pre">{JSON.stringify(result, null, 2)}</pre>
      </details>
      <div className="lmb-actions">
        <button type="button" className="lmb-btn" onClick={send} disabled={sent !== null || sending}>
          {sending ? t('localBench.sending') : t('localBench.send')}
        </button>
        <button type="button" className="lmb-btn ghost" onClick={copy}>{copied ? t('localBench.copied') : t('localBench.copy')}</button>
      </div>
      {copyFailed && <p className="lmb-warn" role="alert">{t('localBench.copyFailed')}</p>}
      {sent && <p className="lmb-note" role="status">{t('localBench.sent', { id: sent })}</p>}
      {sendError && <p className="lmb-warn" role="alert">{t('localBench.error.send', { code: sendError })}</p>}
    </>
  );
}

function SpeedTile({ scores, t }: { scores: Scores; t: T }) {
  return (
    <div className="lmb-score">
      <div className="lmb-score-head"><span>{t('localBench.test.speed')}</span><Gauge size={14} /></div>
      <div className="lmb-big">
        {scores.tpsMedian ?? '—'}<span className="lmb-unit">{t('localBench.tokPerSecUnit')}</span>
      </div>
      <div className="lmb-spark" aria-hidden="true">
        {scores.tps.map((v, i) => (
          <span key={i} style={{ height: `${Math.max(8, (v / Math.max(...scores.tps)) * 100)}%` }} />
        ))}
      </div>
      {scores.ttft !== null && <span className="lmb-note">{t('localBench.firstToken', { ms: scores.ttft })}</span>}
    </div>
  );
}

function RecallTile({ recall, scores, t }: { recall: NonNullable<LocalModelBenchResult['benches']['recall']>; scores: Scores; t: T }) {
  return (
    <div className="lmb-score">
      <div className="lmb-score-head"><span>{t('localBench.test.recall')}</span><BookOpen size={14} /></div>
      <div className="lmb-score-main">
        <Ring ratio={recall.correct / Math.max(1, recall.asked)} />
        <span className="lmb-big">{recall.correct}<span className="lmb-unit">/ {recall.asked}</span></span>
      </div>
      <span className="lmb-note">
        {t('localBench.recallSplit', { short: scores.short.ok, shortN: scores.short.n, long: scores.long.ok, longN: scores.long.n })}
      </span>
    </div>
  );
}

function ToolsTile({ tools, t }: { tools: NonNullable<LocalModelBenchResult['benches']['tools']>; t: T }) {
  return (
    <div className="lmb-score">
      <div className="lmb-score-head"><span>{t('localBench.test.tools')}</span><Wrench size={14} /></div>
      <div className="lmb-score-main">
        <Ring ratio={tools.correct / Math.max(1, tools.asked)} />
        <span className="lmb-big">{tools.correct}<span className="lmb-unit">/ {tools.asked}</span></span>
      </div>
      <span className="lmb-note">
        {tools.mode === 'native' ? t('localBench.toolsNative') : t('localBench.toolsPrompted')}
      </span>
    </div>
  );
}
