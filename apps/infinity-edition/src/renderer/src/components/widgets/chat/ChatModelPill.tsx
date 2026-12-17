// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatModelPill — on-the-fly model switcher in the chat scope row.
 *
 * Lists ONLY the intelligences the user can actually run right now:
 *   - cloud models whose provider has a key in the encrypted store
 *     (model:getCloudKeyStatus), plus Vertex when its JSON path is set;
 *   - local GGUF models that are installed AND ready.
 * Picking one saves the global model config (model:saveConfig {llmModel})
 * and hot-reloads it, so the NEXT question runs on the new model — ask,
 * switch, re-ask: side-by-side model comparison inside one conversation.
 * Broadcasts 'mnemo:modelChanged' so ChatWidget refreshes caps/limits.
 *
 * Hairline language (doc 59): wash+ring active states, opaque picker.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { localizeModelError } from '../../../lib/modelErrors';
import LocalLoadMemoryRoom from './LocalLoadMemoryRoom';
import {
  MNEMO_IDS, loadModelOptions, pillLabel, switchCloudModel, usd,
  type ModelConfigShape, type ModelOption,
} from './chatModelOptions';

export function ChatModelPill({ t }: { t: (key: string) => string }): JSX.Element | null {
  const [options, setOptions] = useState<ModelOption[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  /** Kept so the pill can name the model actually configured, not just its provider. */
  const [cfg, setCfg] = useState<ModelConfigShape>({});
  const [open, setOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  /**
   * True when the sealed key store EXISTS and refused to open.
   *
   * Without it, this pill is the same blank as a machine where nobody ever
   * saved a key — which is what a macOS user saw after updating the app, their
   * providers gone and nothing on screen saying why (2026-09-19).
   */
  const [keysUnreadable, setKeysUnreadable] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    try {
      const loaded = await loadModelOptions(t);
      setKeysUnreadable(loaded.keysUnreadable);
      setOptions(loaded.options);
      setCfg(loaded.cfg);
      setActiveId(loaded.activeId);
    } catch (err) {
      console.warn('[ChatModelPill] could not load model options:', err);
    }
  }, [t]);

  useEffect(() => { refresh(); }, [refresh]);
  // Keys can arrive after mount: the boot restore of doc 227 imports or lends
  // them ~8 s in and says so with model:configChanged. Without this the pill
  // kept the empty list it drew at mount (seen on the M1, 13/11).
  useEffect(() => {
    const off = window.mnemo?.model?.onConfigChanged?.(() => { void refresh(); });
    return () => { off?.(); };
  }, [refresh]);

  // Close on a press outside, or Escape. The hook owns the rule: pointerdown
  // in capture, never mousedown, which the canvas plane does not emit.
  useDismissOnOutside(open, () => setOpen(false), [rootRef]);

  // Reopening the picker re-reads keys/credits: a key added in Settings or a
  // topped-up balance shows up without reopening the chat.
  const openPicker = useCallback(() => {
    setOpen(o => {
      if (!o) refresh();
      return !o;
    });
  }, [refresh]);

  /** Local model being walked through the loading-ritual modal. */
  const [loadTarget, setLoadTarget] = useState<ModelOption | null>(null);

  const pick = useCallback(async function pickImpl(id: string) {
    if (switching || id === activeId) { setOpen(false); return; }
    const target = options.find(o => o.id === id);
    // Local = a real load ritual (RAM check → load → activate), not a toggle.
    if (target?.group === 'local') {
      setOpen(false);
      setLoadTarget(target);
      return;
    }
    setSwitching(true);
    try {
      await switchCloudModel(id);
      setActiveId(id);
    } catch (err) {
      console.error('[ChatModelPill] model switch failed:', err);
    } finally {
      setSwitching(false);
      setOpen(false);
    }
  }, [switching, activeId, options]);

  // Nothing configured → nothing to switch: stay out of the chrome entirely.
  // But an empty list because the key store would not OPEN is not "nothing
  // configured", and silence there reads as the app having forgotten the user's
  // providers. It says so, in the one place the absence is noticed.
  if (options.length === 0) {
    if (!keysUnreadable) return null;
    return (
      <div
        style={{
          marginLeft: 'auto', flexShrink: 0,
          padding: '3px 9px', borderRadius: 6,
          border: '1px solid var(--border-subtle)',
          fontSize: '9.5px', fontWeight: 600, lineHeight: 1.7,
          textTransform: 'uppercase', letterSpacing: '0.07em',
          color: 'var(--text-warning, var(--text-secondary))',
        }}
        title={t('chat.modelKeysUnreadableHint')}
      >
        {t('chat.modelKeysUnreadable')}
      </div>
    );
  }

  const active = options.find(o => o.id === activeId) ?? null;
  // The two Mnemosyne tiers get their own heading, which carries the balance
  // ONCE. Repeating the same figure on both rows would read as two purses of
  // equal size; carrying it on neither would drop the only number that says how
  // long either tier can keep answering.
  const mnemo = options.filter(o => MNEMO_IDS.includes(o.id));
  const walletUsdMicro = mnemo.find(o => o.creditsUsdMicro != null)?.creditsUsdMicro;
  const cloud = options.filter(o => o.group === 'cloud' && !MNEMO_IDS.includes(o.id));
  const local = options.filter(o => o.group === 'local');

  const groupLabel: CSSProperties = {
    fontSize: '8px', fontWeight: 600, letterSpacing: '0.09em', textTransform: 'uppercase',
    color: 'var(--text-muted)', padding: '5px 9px 2px',
  };

  return (
    <div ref={rootRef} style={{ position: 'relative', marginLeft: 'auto', flexShrink: 0 }}>
      <button
        type="button"
        onClick={openPicker}
        title={t('chat.modelPillTitle') || ''}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: '5px',
          padding: '3px 9px', borderRadius: 6, border: '1px solid var(--border-subtle)',
          background: 'transparent', cursor: switching ? 'wait' : 'pointer',
          fontSize: '9.5px', fontWeight: 600, lineHeight: 1.7,
          textTransform: 'uppercase', letterSpacing: '0.07em',
          color: 'var(--text-secondary)', maxWidth: 190,
          transition: 'color 150ms, border-color 150ms', opacity: switching ? 0.6 : 1,
        }}
        onMouseEnter={e => (e.currentTarget.style.color = 'var(--text-primary)')}
        onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-secondary)')}
      >
        {/* Model glyph — a tiny chip/die */}
        <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
          <rect x="2.6" y="2.6" width="6.8" height="6.8" rx="1.4" stroke="currentColor" strokeWidth="1.2" />
          <path d="M4.6 0.8v1.8M7.4 0.8v1.8M4.6 9.4v1.8M7.4 9.4v1.8M0.8 4.6h1.8M0.8 7.4h1.8M9.4 4.6h1.8M9.4 7.4h1.8" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
        </svg>
        <span
          title={pillLabel(cfg, active ?? undefined, t('chat.modelPillPick') || 'Model')}
          style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
        >
          {pillLabel(cfg, active ?? undefined, t('chat.modelPillPick') || 'Model')}
        </span>
        {active?.creditsUsdMicro != null && (
          <span style={{
            flexShrink: 0, fontVariantNumeric: 'tabular-nums', letterSpacing: 0,
            color: 'var(--accent-violet, #7c4dff)', opacity: 0.9,
          }}>
            {usd(active.creditsUsdMicro)}
          </span>
        )}
        <svg width="8" height="8" viewBox="0 0 10 10" fill="none" aria-hidden="true"
          style={{ flexShrink: 0, opacity: 0.7, transition: 'transform 150ms', transform: open ? 'rotate(180deg)' : 'none' }}>
          <path d="M2 3.5l3 3 3-3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open && (
        <div style={{
          position: 'absolute', top: '100%', right: 0, zIndex: 40, marginTop: 4,
          background: 'var(--bg-panel)', backdropFilter: 'blur(14px)',
          border: '1px solid var(--border-subtle)', borderRadius: 10, padding: 4,
          minWidth: 190, maxHeight: 240, overflowY: 'auto',
          boxShadow: '0 12px 32px rgba(0,0,0,0.45)',
        }}>
          {/* The key store refused to open while OTHER routes remain (credits,
              local models). The list then looks complete with the cloud providers
              simply gone (field check 2026-10-05: « where are my other models? »).
              FIRST in the list: it scrolls past 240 px, a last line goes unseen. */}
          {keysUnreadable && (
            <div
              role="status"
              data-testid="model-pill-keys-locked"
              style={{ padding: '5px 9px 6px', borderBottom: '1px solid var(--border-subtle)', marginBottom: 2 }}
            >
              <div style={{ ...groupLabel, padding: 0, color: 'var(--text-warning, var(--text-secondary))' }}>
                {t('chat.modelKeysUnreadable')}
              </div>
              <div style={{ marginTop: 2, fontSize: 9.5, lineHeight: 1.35, color: 'var(--text-muted)' }}>
                {t('chat.modelKeysUnreadableHint')}
              </div>
            </div>
          )}
          {mnemo.length > 0 && (
            <div style={{ ...groupLabel, display: 'flex', alignItems: 'baseline', gap: 6 }} title={t('chat.modelPillWalletHint')}>
              <span style={{ flex: 1, minWidth: 0 }}>{t('chat.modelPillWallet')}</span>
              {/* An unread balance shows nothing rather than $0.00 — "we could not
                  read the wallet" and "the wallet is empty" are different sentences. */}
              {walletUsdMicro != null && (
                <span style={{
                  letterSpacing: 0, fontVariantNumeric: 'tabular-nums',
                  color: 'var(--accent-violet, #7c4dff)',
                }}>{usd(walletUsdMicro)}</span>
              )}
            </div>
          )}
          {mnemo.map(o => <ModelRow key={o.id} option={o} selected={o.id === activeId} onPick={pick} showCredits={false} />)}
          {cloud.length > 0 && <div style={groupLabel}>{t('chat.modelPillCloud') || 'Cloud'}</div>}
          {cloud.map(o => <ModelRow key={o.id} option={o} selected={o.id === activeId} onPick={pick} />)}
          {local.length > 0 && <div style={groupLabel}>{t('chat.modelPillLocal') || 'Local'}</div>}
          {local.map(o => <ModelRow key={o.id} option={o} selected={o.id === activeId} onPick={pick} />)}
        </div>
      )}

      {loadTarget && (
        <LocalLoadModal
          option={loadTarget}
          t={t}
          onDone={(loadedId) => { setActiveId(loadedId); setLoadTarget(null); }}
          onClose={() => setLoadTarget(null)}
        />
      )}
    </div>
  );
}

/** GB with one decimal for the modal's memory readouts. */
function gb(v: number): string { return `${v.toFixed(1)} GB`; }

type LoadStage = 'check' | 'short' | 'load' | 'done' | 'error';

/**
 * Safety ceiling on the GGUF load — generous on purpose (a large local model
 * genuinely takes minutes), but not infinite: without this, warmLocal()
 * hanging (a stuck spawn, a corrupted weights file) left the modal on
 * 'load' forever — Close stays disabled until `finished`, there is no
 * backdrop-click or Escape dismissal, so a hang trapped the user with
 * literally no way out short of restarting the app.
 */
const LOAD_TIMEOUT_MS = 300_000;

/**
 * GiB the currently loaded local model gives back when it is replaced — its
 * weights on disk, the runtime registry's own figure. 0 when none is loaded,
 * when it is busy, or when the list cannot be read: never an invented room.
 */
async function readReclaimableGb(): Promise<number> {
  try {
    const res = await withIpcTimeout(window.mnemo.runtime.list(), 'runtime:list');
    const llm = res?.success ? res.data?.runtimes.find(r => r.kind === 'llm' && !r.busy) : undefined;
    return typeof llm?.approxBytes === 'number' && llm.approxBytes > 0 ? llm.approxBytes / 1024 ** 3 : 0;
  } catch (err) {
    console.warn('[LOCAL-LOAD] resident models unreadable — nothing counted as reclaimable', err);
    return 0;
  }
}

/** Physical memory, honest reader (os.freemem/totalmem). null = could not read. */
async function readSystemRam(): Promise<{ freeGb: number; totalGb: number } | null> {
  try {
    const r = await withIpcTimeout(window.mnemo.model.getSystemRam(), 'model:getSystemRam');
    return typeof r?.freeGb === 'number' && Number.isFinite(r.freeGb)
      && typeof r?.totalGb === 'number' && Number.isFinite(r.totalGb)
      ? { freeGb: r.freeGb, totalGb: r.totalGb }
      : null;
  } catch (err) {
    console.warn('[LOCAL-LOAD] free memory unreadable — the load is not blocked on it', err);
    return null;
  }
}

/**
 * The local-model loading ritual: memory check → GGUF load into the llama
 * worker (model:warmLocal, can take minutes) → activation with the
 * occupied/available memory readout. Portal to <body>, opaque panel (doc 59).
 *
 * Field report 2026-09-27 rewrote the check. It compared FREE memory to the
 * registry's `minRamGb` — a floor on the machine's TOTAL — and refused
 * Ministral 3 3B (2.1 GB of weights) for having 4.7 GB free against « 5 GB ».
 * And the refusal was final: Close was the only button. Now:
 *
 *  - free memory is read through `model:getSystemRam` (os.freemem), never
 *    `metrics:get`, whose total fell back to a hardcoded 16 GB when its probe
 *    failed;
 *  - it is compared to the WEIGHT of the file, a floor the catalogue declares
 *    (« at least »), and an undeclared weight or an unreadable reading lets the
 *    load through — unknown is not a refusal;
 *  - short of room is a WARNING, never a wall (the orb's rule, doc 31 §8): the
 *    dialog shows what holds the memory and the levers to free it
 *    (LocalLoadMemoryRoom), re-checks after each, and « load anyway » is always
 *    there. The machine may swap; the person read the numbers and chose.
 */
// Exported for LocalLoadModal.test.tsx — otherwise the timeout-unstick fix
// (LOAD_TIMEOUT_MS) and the rest of its state machine have no test surface
// at all, since ChatModelPill.test.ts only reaches the pure helpers.
export function LocalLoadModal({ option, t, onDone, onClose, persist = true, onSettled }: {
  option: ModelOption;
  t: (key: string) => string;
  onDone: (id: string) => void;
  onClose: () => void;
  /**
   * [DOC-214 D1] false = load for the CALLER only (the Translator): the model
   * config is not saved, `mnemo:modelChanged` is not announced, so the chat
   * keeps its own model. The llama worker holds one model, so the chat's is
   * replaced in memory and reloads on its next question; the caller says so.
   */
  persist?: boolean;
  /** Told once the load ended: loaded, or the error shown. Not called on a cancel. */
  onSettled?: (result: { loaded: boolean; error: string | null }) => void;
}): JSX.Element {
  const [stage, setStage] = useState<LoadStage>('check');
  const [error, setError] = useState<string>('');
  const [freeGb, setFreeGb] = useState<number | null>(null);
  const [usedGb, setUsedGb] = useState<number | null>(null);
  /**
   * The local model already loaded, which this load will REPLACE — its weights
   * come back when the new one starts. Counting them as occupied warned on
   * every switch between two local models (cold verification T7). A busy or
   * unreadable one counts as nothing reclaimable.
   */
  const [reclaimGb, setReclaimGb] = useState(0);

  const aliveRef = useRef(true);
  const doneTimerRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      if (doneTimerRef.current) window.clearTimeout(doneTimerRef.current);
    };
  }, []);

  const needGb = option.weightsGb ?? null;

  /** Re-read memory; returns the free figure (null = unknown). */
  const readMem = useCallback(async function readMemImpl(): Promise<number | null> {
    const ram = await readSystemRam();
    if (!aliveRef.current) return null;
    setFreeGb(ram ? ram.freeGb : null);
    setUsedGb(ram ? Math.max(0, ram.totalGb - ram.freeGb) : null);
    return ram ? ram.freeGb : null;
  }, []);

  const load = useCallback(async function loadImpl() {
    setStage('load');
    try {
      const model = window.mnemo.model as unknown as {
        saveConfig(cfg: unknown): Promise<unknown>;
        reloadConfig?: () => Promise<unknown>;
        warmLocal(id?: string): Promise<{ success: boolean; loaded?: boolean; error?: string }>;
      };
      if (persist) {
        await model.saveConfig({ llmModel: option.id });
        await model.reloadConfig?.();
      }
      const timedOut = Symbol('load-timeout');
      let timer: ReturnType<typeof setTimeout> | undefined;
      const res = await Promise.race([
        model.warmLocal(option.id),
        new Promise<typeof timedOut>(resolve => { timer = setTimeout(() => resolve(timedOut), LOAD_TIMEOUT_MS); }),
      ]).finally(() => { if (timer) clearTimeout(timer); });
      if (!aliveRef.current) return;
      if (res === timedOut) throw new Error(t('chat.modelLoadTimeout') || 'Timed out waiting for the model to load.');
      if (!res?.success) throw new Error(res?.error ?? 'load failed');
    } catch (e) {
      const message = localizeModelError(e instanceof Error ? e.message : String(e), t);
      onSettled?.({ loaded: false, error: message });
      if (aliveRef.current) { setError(message); setStage('error'); }
      return;
    }

    onSettled?.({ loaded: true, error: null });
    // Activated: broadcast (only when the choice became the app's) + fresh
    // occupied/available readout.
    if (persist) window.dispatchEvent(new CustomEvent('mnemo:modelChanged', { detail: { llmModel: option.id } }));
    await readMem();
    if (!aliveRef.current) return;
    setStage('done');
    // Let the 'done' state actually render (React batches setStage+onDone
    // into one commit, unmounting the modal before the ✓ and the memory
    // readout ever show) — hold the ritual's final frame, then close.
    doneTimerRef.current = window.setTimeout(() => onDone(option.id), 1600);
  }, [option.id, onDone, readMem, t, persist, onSettled]);

  useEffect(function checkThenLoadImpl() {
    // Per-RUN cancellation, not the component-wide `aliveRef`: React runs this
    // effect twice in development (mount, cleanup, mount), and `aliveRef` is
    // re-armed by the second mount — so both runs saw « alive » and each called
    // warmLocal. Two spawns of the same GGUF 2 ms apart; the second superseded
    // the first, and the dialog showed ERR_LLM_LOAD_SUPERSEDED on a load that
    // was fine (field report 2026-09-27, found in the log).
    let cancelled = false;
    void (async () => {
      const [free, reclaim] = await Promise.all([readMem(), readReclaimableGb()]);
      if (cancelled || !aliveRef.current) return;
      setReclaimGb(reclaim);
      if (free !== null && needGb !== null && free + reclaim < needGb) {
        setStage('short');
        return;
      }
      void load();
    })();
    return () => { cancelled = true; };
    // Runs once per opened modal — option is fixed for its lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const recheck = useCallback(() => { void readMem(); }, [readMem]);


  const { checkState, loadState, doneState } = stepStatesOf(stage);
  const finished = stage === 'done' || stage === 'error';
  const enough = freeGb !== null && needGb !== null && freeGb + reclaimGb >= needGb;

  return createPortal(
    <div
      onPointerDown={e => e.stopPropagation()}
      style={{
        position: 'fixed', inset: 0, zIndex: 12000,
        background: 'rgba(0,0,0,0.45)', display: 'flex',
        alignItems: 'center', justifyContent: 'center',
      }}
    >
      <div style={{
        width: stage === 'short' ? 400 : 320, maxWidth: '92vw', maxHeight: '86vh', overflowY: 'auto',
        background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
        borderRadius: 12, padding: '14px 16px',
        boxShadow: '0 18px 48px rgba(0,0,0,0.55)',
      }}>
        <div style={{
          fontSize: '9px', fontWeight: 600, letterSpacing: '0.09em', textTransform: 'uppercase',
          color: 'var(--text-muted)', marginBottom: 4,
        }}>{t('chat.modelLoadTitle') || 'Loading local model'}</div>
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 10 }}>
          {option.label}
        </div>

        <div style={stepStyle(checkState)}>
          {dot(checkState)} {t('chat.modelLoadCheck') || 'Memory check'}
          {needGb !== null ? <span style={{ marginLeft: 'auto', fontSize: 10, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>≥ {gb(needGb)}</span> : null}
        </div>
        <div style={stepStyle(loadState)}>
          {dot(loadState)} {t('chat.modelLoadLoad') || 'Loading the model'}
        </div>
        <div style={stepStyle(doneState)}>
          {dot(doneState)} {t('chat.modelLoadActivate') || 'Activation'}
        </div>

        {stage === 'short' && (
          <ShortNotice enough={enough} needGb={needGb} freeGb={freeGb} recheck={recheck} t={t} />
        )}
        {stage === 'error' && (
          <div style={{ marginTop: 10, fontSize: 11, lineHeight: 1.5, color: 'var(--accent-danger-text, #f87171)' }}>
            {error}
          </div>
        )}
        {(usedGb != null && freeGb != null && stage !== 'short' && stage !== 'error') && (
          <MemoryReadout usedGb={usedGb} freeGb={freeGb} t={t} />
        )}

        <LoadFooter stage={stage} enough={enough} finished={finished} load={load} onClose={onClose} onDone={onDone} optionId={option.id} t={t} />
      </div>
    </div>,
    document.body,
  );
}

type StepState = 'pending' | 'running' | 'ok' | 'ko' | 'warn';

/** The three steps of the ritual (check, load, activation) for one stage of it. */
function stepStatesOf(stage: LoadStage): { checkState: StepState; loadState: StepState; doneState: StepState } {
  const checkState = stage === 'check' ? 'running' : stage === 'short' ? 'warn' : 'ok';
  const loadState = stage === 'load' ? 'running' : stage === 'error' ? 'ko'
    : (stage === 'done' ? 'ok' : 'pending');
  const doneState = stage === 'done' ? 'ok' : 'pending';
  return { checkState, loadState, doneState };
}

/** One step's line: muted when pending, coloured once it ran. */
function stepStyle(state: StepState): CSSProperties {
  return {
    display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0',
    fontSize: 11.5,
    color: state === 'pending' ? 'var(--text-muted)'
      : state === 'ko' ? 'var(--accent-danger-text, #f87171)'
      : state === 'warn' ? 'var(--accent-warning-text)'
      : state === 'ok' ? 'var(--text-secondary)' : 'var(--text-primary)',
  };
}

/** The step's dot: violet once done, red on failure, amber on a warning, pulsing while it runs. */
function dot(state: StepState): JSX.Element {
  return (
    <span style={{
      width: 7, height: 7, borderRadius: '50%', flexShrink: 0,
      background: state === 'ok' ? 'var(--accent-violet, #7c4dff)'
        : state === 'ko' ? 'var(--accent-danger-text, #f87171)'
        : state === 'warn' ? 'var(--accent-warning-text)'
        : state === 'running' ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 55%, transparent)'
        : 'var(--border-active)',
      boxShadow: state === 'running' ? '0 0 8px color-mix(in srgb, var(--accent-violet, #7c4dff) 60%, transparent)' : 'none',
      animation: state === 'running' ? 'mnemoTipFade 900ms ease-in-out infinite alternate' : 'none',
    }} />
  );
}

type LoadT = (key: string) => string;

/** Short of room: what is needed against what is free, and the levers to free it. */
function ShortNotice({ enough, needGb, freeGb, recheck, t }: {
  enough: boolean; needGb: number | null; freeGb: number | null; recheck: () => void; t: LoadT;
}): JSX.Element {
  return (
    <>
      <div style={{ marginTop: 10, fontSize: 11, lineHeight: 1.5, color: enough ? 'var(--accent-success-text)' : 'var(--accent-warning-text)' }}>
        {enough
          ? t('chat.memoryRoom.enough')
          : t('chat.modelLoadShort')
            .replace('{req}', needGb !== null ? gb(needGb) : '—')
            .replace('{free}', freeGb !== null ? gb(freeGb) : '—')}
      </div>
      <LocalLoadMemoryRoom t={t} onChanged={recheck} />
    </>
  );
}

/** The occupied / available memory readout. */
function MemoryReadout({ usedGb, freeGb, t }: { usedGb: number; freeGb: number; t: LoadT }): JSX.Element {
  return (
    <div style={{
      marginTop: 10, fontSize: 10.5, color: 'var(--text-muted)',
      fontVariantNumeric: 'tabular-nums', display: 'flex', gap: 12,
    }}>
      <span>{t('chat.modelLoadOccupied') || 'Occupied'}: <span style={{ color: 'var(--text-secondary)' }}>{gb(usedGb)}</span></span>
      <span>{t('chat.modelLoadAvailable') || 'Available'}: <span style={{ color: 'var(--text-secondary)' }}>{gb(freeGb)}</span></span>
    </div>
  );
}

/** Short of room: cancel or load anyway. Otherwise one button, Close once the load ended. */
function LoadFooter({ stage, enough, finished, load, onClose, onDone, optionId, t }: {
  stage: LoadStage; enough: boolean; finished: boolean; load: () => Promise<void>;
  onClose: () => void; onDone: (id: string) => void; optionId: string; t: LoadT;
}): JSX.Element {
  return (
    stage === 'short' ? (
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
        <button type="button" onClick={onClose} style={modalBtn(false)}>
          {t('chat.memoryRoom.cancel')}
        </button>
        {/* Never a wall: the person read the numbers and chooses. */}
        <button type="button" onClick={() => void load()} style={modalBtn(true)}>
          {enough ? t('chat.memoryRoom.load') : t('chat.memoryRoom.loadAnyway')}
        </button>
      </div>
    ) : (
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
        <button
          type="button"
          onClick={() => (stage === 'done' ? onDone(optionId) : onClose())}
          disabled={!finished}
          style={{ ...modalBtn(finished), cursor: finished ? 'pointer' : 'wait' }}
        >
          {finished ? (t('chat.modelLoadClose') || 'Close') : (t('chat.modelLoadWorking') || 'Working…')}
        </button>
      </div>
    )
  );
}

/** The dialog's buttons: accent when it is the action to take, outline otherwise. */
function modalBtn(accent: boolean): CSSProperties {
  return {
    padding: '4px 12px', borderRadius: 6, border: 'none',
    fontSize: 10.5, fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase',
    cursor: 'pointer',
    background: accent
      ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 14%, transparent)'
      : 'transparent',
    boxShadow: accent
      ? 'inset 0 0 0 1px color-mix(in srgb, var(--accent-violet, #7c4dff) 40%, transparent)'
      : 'inset 0 0 0 1px var(--border-subtle)',
    color: accent ? 'var(--accent-violet, #7c4dff)' : 'var(--text-muted)',
    transition: 'background 150ms, box-shadow 150ms, color 150ms',
  };
}

function ModelRow({ option, selected, onPick, showCredits = true }: {
  option: ModelOption; selected: boolean; onPick: (id: string) => void;
  /** False when a group heading above already carries the balance for this row. */
  showCredits?: boolean;
}): JSX.Element {
  return (
    <button
      type="button"
      onClick={() => onPick(option.id)}
      title={option.title}
      style={{
        display: 'flex', alignItems: 'center', gap: 7,
        width: '100%', textAlign: 'left', padding: '5px 9px',
        borderRadius: 6, border: 'none', cursor: 'pointer', fontSize: 11.5,
        background: selected ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 14%, transparent)' : 'transparent',
        color: selected ? 'var(--accent-violet, #7c4dff)' : 'var(--text-secondary)',
      }}
      onMouseEnter={e => { if (!selected) e.currentTarget.style.background = 'var(--bg-surface)'; }}
      onMouseLeave={e => { if (!selected) e.currentTarget.style.background = 'transparent'; }}
    >
      <span style={{
        width: 5, height: 5, borderRadius: '50%', flexShrink: 0,
        background: selected ? 'var(--accent-violet, #7c4dff)' : 'var(--border-active)',
      }} />
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {option.label}
        </span>
        {/* What the row is FOR. A tier picked on its name alone is picked blind —
            which is how "Powerful" got chosen for questions that never needed it. */}
        {option.hint && (
          <span style={{
            display: 'block', marginTop: 1, fontSize: 9.5, lineHeight: 1.35,
            color: 'var(--text-muted)', whiteSpace: 'normal',
          }}>{option.hint}</span>
        )}
      </span>
      {showCredits && option.creditsUsdMicro != null && (
        <span style={{
          flexShrink: 0, fontSize: 10, fontVariantNumeric: 'tabular-nums',
          color: selected ? 'var(--accent-violet, #7c4dff)' : 'var(--text-muted)',
        }}>
          {usd(option.creditsUsdMicro)}
        </span>
      )}
    </button>
  );
}
