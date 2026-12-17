// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AssistantConfirmCard — « Irina va faire : … » [Valider] [Refuser]
 * (doc 123 §10.2-10.4). Shared by the orb and the written chat.
 *
 * The card owns the whole hand-over once shown: the question, the
 * « ne plus demander » box (per kind, never for an action that leaves the
 * machine), then the start chain — install offered (never silent), gateway
 * started and waited for, run started. A trusted kind skips the question and
 * goes straight to the chain.
 *
 * The approval is a CLICK (doc 123 lot 5): nothing here listens to a voice.
 */
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import {
  classifyAssistantAction, ensureAssistantReady, failureLine, isTrustable, setKindTrusted, skipsConfirm,
  type AssistantDoors,
} from '../../../lib/assistantDelegate';
import { isImageCreation } from '../../../lib/imageDefault';
import { ImageForgeCard } from './ImageForgeCard';

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** How long an install may run before the card stops waiting for it. */
const INSTALL_MAX_MS = 20 * 60_000;
const INSTALL_POLL_MS = 2_000;

/** The run as runStart returns it — opaque here, the caller follows it. */
export type StartedRun = NonNullable<Awaited<ReturnType<Window['mnemo']['hermes']['runStart']>>['data']>;

export type AssistantOutcome =
  | { kind: 'started'; run: StartedRun }
  /** A picture drawn by the app's own forge (ImageForgeCard), never by the agent engine. */
  | { kind: 'image'; path: string; model: string; requestId?: number }
  /** `requestId` is set by the image card, whose end can land after another request replaced it. */
  | { kind: 'refused'; requestId?: number }
  | { kind: 'failed'; error: string; line: string; requestId?: number };

/**
 * Requests this window already answered, by request id, with the line the
 * card ended on. The card is drawn in more than one place (the orb has three
 * layouts) and a layout change REMOUNTS it: its own refs start over, the
 * question came back, and one person's « Valider » started the same task two
 * and three times (field 2026-10-04, 22:25:27 / 22:25:34 / 22:27:49, each run
 * billed). A known id comes back on its last line, never on the question.
 */
const answeredRequests = new Map<number, { line: string; error: boolean }>();
/** Bounded: a day of requests, not the window's life. */
const ANSWERED_MAX = 100;
/**
 * Requests whose start chain is running, by id. A card mounted meanwhile
 * waits on it and shows its outcome; it never asks the question again.
 */
const inFlightRequests = new Map<number, Promise<void>>();
/**
 * The cards currently on screen for a request, newest last. The chain goes on
 * through a remount, but only while SOME card for it is still shown (the orb
 * closed = nobody to start it for), and the outcome goes to the newest one.
 */
const mountedCards = new Map<number, Array<(o: AssistantOutcome) => void>>();

/** Test hook: forget every answered and in-flight request. */
export function resetAnsweredRequestsForTests(): void { answeredRequests.clear(); inFlightRequests.clear(); mountedCards.clear(); }

type Phase =
  | { at: 'confirm' }
  | { at: 'checking' }
  | { at: 'starting'; since: number }
  | { at: 'needsInstall' }
  | { at: 'installing'; since: number }
  | { at: 'done'; line: string; error?: boolean };

export interface AssistantConfirmCardProps {
  name: string;
  request: string;
  /** Identifies THIS request across remounts; a known id is never started again. */
  requestId?: number;
  t: Translate;
  locale?: string;
  onOutcome: (o: AssistantOutcome) => void;
  /**
   * The request came from the agent door, not the person's voice (doc 149
   * §18): the card asks even for a kind the person trusts.
   */
  alwaysAsk?: boolean;
  /** Tests inject fakes; the app uses `window.mnemo.hermes`. */
  doors?: AssistantDoors & Pick<Window['mnemo']['hermes'], 'managedInstall' | 'managedInstallStatus'>;
}

/**
 * A picture goes to the app's forge (doc 92), every other request to the agent
 * engine. Decided HERE, the one place the chat and the orb both hand over:
 * the agent engine went looking for « une image de chat » on the web and
 * failed (field 2026-11-13). Split into two components so the agent card's
 * start-on-mount never runs for a picture.
 */
export function AssistantConfirmCard(props: AssistantConfirmCardProps) {
  // A NEW picture only: « cherche une photo de Paris » stays with the agent,
  // and a picture also to be SENT is the agent's (isImageCreation says no).
  // Not the 'external' kind here: its word list reads « pay… » in « paysage »
  // and « post… » in « poster ».
  if (isImageCreation(props.request)) {
    return (
      <ImageForgeCard
        name={props.name}
        request={props.request}
        requestId={props.requestId}
        t={props.t}
        onOutcome={props.onOutcome}
        alwaysAsk={props.alwaysAsk}
      />
    );
  }
  return <AgentConfirmCard {...props} />;
}

function AgentConfirmCard({ name, request, requestId, t, locale, onOutcome, doors, alwaysAsk = false }: AssistantConfirmCardProps) {
  const hermes = doors ?? window.mnemo.hermes;
  const kind = classifyAssistantAction(request);
  const [phase, setPhase] = useState<Phase>(() => initialPhase(requestId, kind, alwaysAsk));
  const [remember, setRemember] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [, tick] = useState(0);
  const alive = useRef(true);
  const launched = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  // This card's place in the request's list of shown cards.
  const sinkRef = useRef(onOutcome);
  sinkRef.current = onOutcome;
  useEffect(() => joinShownCards(requestId, sinkRef), [requestId]);

  // Mounted while ANOTHER instance runs this request's chain: wait for it and
  // show where it ended, without starting anything.
  useEffect(() => waitForOtherCard(requestId, { launched, alive, setPhase }), [requestId]);

  const finish = useCallback(
    (o: AssistantOutcome, line: string, error = false) => finishRequest(o, line, error, { requestId, alive, onOutcome, setPhase }),
    [onOutcome, requestId],
  );

  const runChain = useCallback(
    () => runStartChain({ launched, requestId, hermes, locale, alive, setPhase, request, name, t, finish }),
    [hermes, locale, request, requestId, name, t, finish],
  );

  // A trusted kind skips the question: the chain starts on mount.
  useEffect(() => {
    if (phase.at === 'checking' && !launched.current) void runChain();
  }, [phase.at, runChain]);

  // The elapsed seconds while starting or installing: an anchor that moves.
  const counting = phase.at === 'starting' || phase.at === 'installing';
  useEffect(() => {
    if (!counting) return;
    const id = window.setInterval(() => tick(n => n + 1), 1000);
    return () => window.clearInterval(id);
  }, [counting]);

  const validate = () => {
    if (remember && isTrustable(kind)) setSaveFailed(!setKindTrusted(kind, true));
    setPhase({ at: 'checking' });
  };
  const refuse = () => finish({ kind: 'refused' }, t('assistant.refused'));

  const install = () => runInstall({ hermes, locale, alive, setPhase, finish, t });

  const seconds = counting ? Math.max(0, Math.floor((Date.now() - phase.since) / 1000)) : 0;

  return (
    <div style={BOX} role="group" aria-label={t('assistant.willDo', { name })}>
      <div>
        <span style={{ fontWeight: 600 }}>{t('assistant.willDo', { name })}</span>{' '}
        <span style={{ color: 'var(--text-secondary)' }}>{request}</span>
      </div>

      {phase.at === 'confirm' && confirmBlock({ t, name, kind, remember, setRemember, validate, refuse })}

      {phase.at === 'checking' && <div style={MUTED}>{t('assistant.checking', { name })}</div>}
      {phase.at === 'starting' && <div style={MUTED}>{t('assistant.starting', { name, seconds })}</div>}

      {phase.at === 'needsInstall' && installOffer({ t, name, install, refuse })}
      {phase.at === 'installing' && <div style={MUTED}>{t('assistant.installing', { seconds })}</div>}

      {phase.at === 'done' && (
        <div style={{ ...MUTED, color: phase.error ? 'var(--accent-danger-text)' : 'var(--text-secondary)' }}>{phase.line}</div>
      )}
      {saveFailed && <div style={{ ...MUTED, color: 'var(--accent-warning-text)' }}>{t('assistant.saveFailed')}</div>}
    </div>
  );
}

type Setter<V> = React.Dispatch<React.SetStateAction<V>>;
type Doors = AssistantDoors & Pick<Window['mnemo']['hermes'], 'managedInstall' | 'managedInstallStatus'>;
type Finish = (o: AssistantOutcome, line: string, error?: boolean) => void;

/** What recording an answer reads and sets. */
interface FinishDeps {
  requestId: number | undefined;
  alive: MutableRefObject<boolean>;
  onOutcome: (o: AssistantOutcome) => void;
  setPhase: Setter<Phase>;
}

/** What the start chain reads and sets. */
interface ChainDeps {
  launched: MutableRefObject<boolean>;
  requestId: number | undefined;
  hermes: Doors;
  locale: string | undefined;
  alive: MutableRefObject<boolean>;
  setPhase: Setter<Phase>;
  request: string;
  name: string;
  t: Translate;
  finish: Finish;
}

/** What the install reads and sets. */
interface InstallDeps {
  hermes: Doors;
  locale: string | undefined;
  alive: MutableRefObject<boolean>;
  setPhase: Setter<Phase>;
  finish: Finish;
  t: Translate;
}

/** What the question reads. */
interface ConfirmCtx {
  t: Translate;
  name: string;
  kind: ReturnType<typeof classifyAssistantAction>;
  remember: boolean;
  setRemember: Setter<boolean>;
  validate: () => void;
  refuse: () => void;
}

/** Where a card starts: a known request on its last line, one in flight waiting, else the question or the chain. */
function initialPhase(requestId: number | undefined, kind: ReturnType<typeof classifyAssistantAction>, alwaysAsk: boolean): Phase {
  const known = requestId !== undefined ? answeredRequests.get(requestId) : undefined;
  if (known) return { at: 'done', line: known.line, error: known.error };
  if (requestId !== undefined && inFlightRequests.has(requestId)) return { at: 'checking' };
  return skipsConfirm(kind) && !alwaysAsk ? { at: 'checking' } : { at: 'confirm' };
}

/** This card's place in the request's list of shown cards. */
function joinShownCards(requestId: number | undefined, sinkRef: MutableRefObject<(o: AssistantOutcome) => void>): (() => void) | undefined {
  if (requestId === undefined) return;
  const sink = (o: AssistantOutcome) => sinkRef.current(o);
  mountedCards.set(requestId, [...(mountedCards.get(requestId) ?? []), sink]);
  return () => {
    const rest = (mountedCards.get(requestId) ?? []).filter(s => s !== sink);
    if (rest.length > 0) mountedCards.set(requestId, rest); else mountedCards.delete(requestId);
  };
}

/** Mounted while ANOTHER instance runs this request's chain: wait for it and show where it ended. */
function waitForOtherCard(requestId: number | undefined, d: { launched: MutableRefObject<boolean>; alive: MutableRefObject<boolean>; setPhase: Setter<Phase> }): void {
  const { launched, alive, setPhase } = d;
  if (requestId === undefined || launched.current) return;
  const pending = inFlightRequests.get(requestId);
  if (!pending) return;
  launched.current = true;
  void pending.then(() => {
    const known = answeredRequests.get(requestId);
    if (alive.current) setPhase(known ? { at: 'done', line: known.line, error: known.error } : { at: 'confirm' });
    if (!known) launched.current = false;
  });
}

/** Records the answer, tells the newest card shown (or this one), and shows the line. */
function finishRequest(o: AssistantOutcome, line: string, error: boolean, d: FinishDeps): void {
  const { requestId, alive, onOutcome, setPhase } = d;
  // Recorded even when this instance is gone: the request WAS answered, and
  // the next mount must not ask it again.
  if (requestId !== undefined) {
    answeredRequests.set(requestId, { line, error });
    while (answeredRequests.size > ANSWERED_MAX) {
      const oldest = answeredRequests.keys().next().value;
      if (oldest === undefined) break;
      answeredRequests.delete(oldest);
    }
  }
  // The outcome is told even if this instance was unmounted mid-chain: the
  // orb follows the run from it, and a run nobody follows is a run whose
  // result is never said.
  const shown = requestId !== undefined ? mountedCards.get(requestId) : undefined;
  const newest = shown?.[shown.length - 1];
  if (newest) newest(o);
  else if (requestId === undefined && alive.current) onOutcome(o);
  if (alive.current) setPhase({ at: 'done', line, error });
}

/** The start chain: ready (or the install offered), then the run started with the memory the chat would read. */
async function runStartChain(d: ChainDeps): Promise<void> {
  const { launched, requestId, hermes, locale, alive, setPhase, request, name, t, finish } = d;
  if (launched.current) return;
  if (requestId !== undefined && (inFlightRequests.has(requestId) || answeredRequests.has(requestId))) return;
  launched.current = true;
  let settle: () => void = () => {};
  if (requestId !== undefined) inFlightRequests.set(requestId, new Promise<void>(res => { settle = res; }));
  try {
    const ready = await ensureAssistantReady(hermes, {
      locale,
      onPhase: p => { if (alive.current) setPhase(p === 'starting' ? { at: 'starting', since: Date.now() } : { at: 'checking' }); },
    });
    // No card left on screen for this request (the orb or the chat closed):
    // nobody to start it for. Without an id, this instance is the only card.
    const shownNow = requestId !== undefined ? (mountedCards.get(requestId)?.length ?? 0) > 0 : alive.current;
    if (!shownNow) return;
    if (!ready.ok) {
      if (ready.error === 'NOT_INSTALLED') { launched.current = false; if (alive.current) setPhase({ at: 'needsInstall' }); return; }
      const line = failureLine(ready.error, name, t);
      window.mnemo.logs?.note?.(`[assistant] not ready: ${ready.error}`);
      finish({ kind: 'failed', error: ready.error, line }, line, true);
      return;
    }
    // The run starts with the memory the chat would read for these words
    // (main searches, governed like a cloud chat turn): without it Hermes
    // only reads the vaults if its model thinks of calling the MCP tool.
    const r = await hermes.runStart({ input: request, memory: true });
    window.mnemo.logs?.note?.(`[assistant] run start: ${r.success ? 'ok' : `refused (${r.error ?? 'unknown'})`}`);
    if (r.success && r.data) {
      finish({ kind: 'started', run: r.data as StartedRun }, t('assistant.started', { name }));
    } else {
      const error = r.error ?? 'unknown';
      const line = failureLine(error, name, t);
      finish({ kind: 'failed', error, line }, line, true);
    }
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    console.error('[assistant] start chain failed:', err);
    const line = failureLine(error, name, t);
    finish({ kind: 'failed', error, line }, line, true);
  } finally {
    if (requestId !== undefined) inFlightRequests.delete(requestId);
    settle();
  }
}

/** The install, offered never silent: started, then polled until it ends or runs out of time. */
async function runInstall(d: InstallDeps): Promise<void> {
  const { hermes, locale, alive, setPhase, finish, t } = d;
  const since = Date.now();
  setPhase({ at: 'installing', since });
  try {
    const r = await hermes.managedInstall({ locale });
    if (!r.success && r.error !== 'ALREADY_RUNNING') {
      const error = r.error ?? 'unknown';
      finish({ kind: 'failed', error, line: t('assistant.installFailed', { error }) }, t('assistant.installFailed', { error }), true);
      return;
    }
    while (alive.current && Date.now() - since < INSTALL_MAX_MS) {
      await new Promise(res => setTimeout(res, INSTALL_POLL_MS));
      const st = await hermes.managedInstallStatus();
      if (!st.success || !st.data) continue;
      if (st.data.running) continue;
      if (st.data.installed && !st.data.error) { if (alive.current) setPhase({ at: 'checking' }); return; }
      const error = st.data.cancelled ? 'CANCELLED' : (st.data.error ?? 'unknown');
      finish({ kind: 'failed', error, line: t('assistant.installFailed', { error }) }, t('assistant.installFailed', { error }), true);
      return;
    }
    if (alive.current) {
      finish({ kind: 'failed', error: 'INSTALL_TIMEOUT', line: t('assistant.installFailed', { error: 'INSTALL_TIMEOUT' }) }, t('assistant.installFailed', { error: 'INSTALL_TIMEOUT' }), true);
    }
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    console.error('[assistant] install failed:', err);
    finish({ kind: 'failed', error, line: t('assistant.installFailed', { error }) }, t('assistant.installFailed', { error }), true);
  }
}

/** The question: remember this kind (or why it always asks), validate, refuse. */
function confirmBlock(c: ConfirmCtx): JSX.Element {
  const { t, name, kind, remember, setRemember, validate, refuse } = c;
  return (
    <>
      {isTrustable(kind) ? (
        <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', ...MUTED, cursor: 'pointer' }}>
          <input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} />
          <span>{t(`assistant.remember.${kind}`)}</span>
        </label>
      ) : kind === 'external' ? (
        <div style={MUTED}>{t('assistant.alwaysAsks', { name })}</div>
      ) : null}
      {remember && isTrustable(kind) && (
        <div style={{ ...MUTED, color: 'var(--accent-warning-text)' }}>{t('assistant.rememberWarning', { name })}</div>
      )}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" style={btnStyle(true)} onClick={validate}>{t('assistant.validate')}</button>
        <button type="button" style={btnStyle(false)} onClick={refuse}>{t('assistant.refuse')}</button>
      </div>
    </>
  );
}

/** The engine is not installed: install it, or later. */
function installOffer(c: { t: Translate; name: string; install: () => Promise<void>; refuse: () => void }): JSX.Element {
  const { t, name, install, refuse } = c;
  return (
    <>
      <div style={MUTED}>{t('assistant.needsInstall', { name })}</div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" style={btnStyle(true)} onClick={() => { void install(); }}>{t('assistant.install')}</button>
        <button type="button" style={btnStyle(false)} onClick={refuse}>{t('assistant.later')}</button>
      </div>
    </>
  );
}

/** The card's frame, its buttons and its quiet lines. */
const BOX: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: 10, padding: '12px 14px', borderRadius: 10,
  background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
  fontSize: 13, lineHeight: 1.45, maxWidth: 520,
};
const btnStyle = (primary: boolean): React.CSSProperties => ({
  padding: '6px 14px', borderRadius: 7, cursor: 'pointer', fontSize: 12.5,
  border: `1px solid ${primary ? 'var(--accent)' : 'var(--border-subtle)'}`,
  background: primary ? 'var(--accent)' : 'transparent',
  color: primary ? 'var(--bg-void)' : 'var(--text-secondary)',
});
const MUTED: React.CSSProperties = { fontSize: 11.5, color: 'var(--text-muted)' };
