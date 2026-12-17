// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * hermesVoiceTurn — the pure half of "the orb pilots Hermes" (doc 123 lot 5,
 * 2026-09-23, "je veux que l'orbe comprenne et pilote Hermes sur ma demande").
 *
 * The orb hands a request to the local Hermes agent as a RUN (doc 123 lot 1:
 * a run waits for the human's approval, the chat refuses a guarded command
 * outright) and follows it by polling — main pushes no run event to the
 * window. What is spoken at each transition, what a receipt sounds like, and
 * which images a run left behind are decided here, with no React and no IPC,
 * so the rule is testable.
 *
 * Rules the orb keeps (doc 123 lot 5): the approval is a CLICK on the card,
 * never a spoken "yes"; a receipt is one thing read aloud, never the log; a
 * silence from Hermes is said as a silence, never as progress.
 */
import type { VoiceResult } from './voiceCommands';

/** One run as `hermes.runList` returns it — derived from the preload contract, never redeclared. */
export type HermesRunView = NonNullable<Awaited<ReturnType<Window['mnemo']['hermes']['runList']>>['data']>['runs'][number];

/** How often the orb re-reads the run while it follows one. */
export const RUN_POLL_MS = 1_500;
/** Longest receipt the orb reads aloud; the card on the board keeps the rest. */
export const RECEIPT_MAX_CHARS = 1_200;

export type RunStatus = HermesRunView['status'];

export interface FollowedRun {
  runId: string;
  status: RunStatus;
  stream: HermesRunView['stream'];
  startedAt: number;
  /** Whether the "lost" silence was already spoken (once per silence). */
  lostSaid: boolean;
}

export interface RunAnnouncement {
  /** What the orb says now, or null when nothing changed worth a sentence. */
  spoken: string | null;
  /** The run is over: stop following it. */
  terminal: boolean;
  /** Files the run produced (MEDIA tags and paths in its output) — for the capture door. */
  files: ProducedFile[];
  next: FollowedRun;
}

export type Translate = (key: string, vars?: Record<string, string | number>) => string;

export type ProducedKind = 'image' | 'document' | 'audio' | 'video';
export interface ProducedFile { path: string; name: string; kind: ProducedKind; mime: string }

const MEDIA_TAG_RE = /MEDIA:\s*(?:"([^"\n]+)"|'([^'\n]+)'|([^\s"']+))/g;
/** A path the agent QUOTED (backticks or quotes): spaces allowed inside. */
const QUOTED_PATH_RE = /[`"']((?:[A-Za-z]:[\\/]|\/)[^`"'\n]+?\.[A-Za-z0-9]{2,5})[`"']/g;
/** A bare absolute path in prose: Windows drive or POSIX root, no spaces, a known extension. */
const PROSE_PATH_RE = /(?<![A-Za-z0-9:/.])(?:[A-Za-z]:[\\/]|\/)[^\s"'<>()[\]`]+?\.([A-Za-z0-9]{2,5})(?=$|[\s"'<>()[\]`.,;:!?])/gm;

/** What a run can hand the person: the extension says the kind and the MIME the picker needs. */
const PRODUCED: Record<string, { kind: ProducedKind; mime: string }> = {
  png: { kind: 'image', mime: 'image/png' }, jpg: { kind: 'image', mime: 'image/jpeg' }, jpeg: { kind: 'image', mime: 'image/jpeg' },
  gif: { kind: 'image', mime: 'image/gif' }, webp: { kind: 'image', mime: 'image/webp' }, bmp: { kind: 'image', mime: 'image/bmp' },
  md: { kind: 'document', mime: 'text/markdown' }, markdown: { kind: 'document', mime: 'text/markdown' }, mdx: { kind: 'document', mime: 'text/markdown' },
  txt: { kind: 'document', mime: 'text/plain' }, csv: { kind: 'document', mime: 'text/csv' }, json: { kind: 'document', mime: 'application/json' },
  html: { kind: 'document', mime: 'text/html' }, pdf: { kind: 'document', mime: 'application/pdf' },
  docx: { kind: 'document', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  xlsx: { kind: 'document', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  mp3: { kind: 'audio', mime: 'audio/mpeg' }, wav: { kind: 'audio', mime: 'audio/wav' }, ogg: { kind: 'audio', mime: 'audio/ogg' }, m4a: { kind: 'audio', mime: 'audio/mp4' },
  mp4: { kind: 'video', mime: 'video/mp4' }, webm: { kind: 'video', mime: 'video/webm' }, mov: { kind: 'video', mime: 'video/quicktime' },
};

function produced(raw: string): ProducedFile | null {
  const p = raw.trim().replace(/[.,;:!?)]+$/, '');
  if (!p) return null;
  const ext = p.split('.').pop()?.toLowerCase() ?? '';
  const spec = PRODUCED[ext];
  if (!spec) return null;
  return { path: p, name: p.split(/[\\/]/).pop() || p, kind: spec.kind, mime: spec.mime };
}

/**
 * The files a run's output points at — a MEDIA tag, a quoted path, a bare
 * path in prose — of every kind the person can sort (image, document, audio,
 * video), in order, deduplicated. Whether a path EXISTS is the reader's
 * business: the orb reads each one and drops what it cannot read, saying so.
 */
export function productionsIn(output: string): ProducedFile[] {
  const out: ProducedFile[] = [];
  const seen = new Set<string>();
  const add = (raw: string) => {
    const f = produced(raw);
    if (!f) return;
    const key = f.path.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(f);
  };
  for (const m of output.matchAll(MEDIA_TAG_RE)) add(m[1] ?? m[2] ?? m[3] ?? '');
  const rest = output.replace(MEDIA_TAG_RE, ' ');
  for (const m of rest.matchAll(QUOTED_PATH_RE)) add(m[1] ?? '');
  for (const m of rest.matchAll(PROSE_PATH_RE)) add(m[0]);
  return out;
}

/**
 * What a voice reads out of a run's output: no MEDIA tags, no code, no
 * tables, no URLs, no markdown marks, and never past RECEIPT_MAX_CHARS —
 * cut at a sentence end when one is near.
 */
export function spokenReceipt(output: string): string {
  let t = output;
  t = t.replace(/```[\s\S]*?```/g, ' ');
  t = t.replace(MEDIA_TAG_RE, ' ');
  t = t.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ');
  t = t.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  t = t.replace(/https?:\/\/\S+/g, ' ');
  t = t.replace(/^\s*\|.*\|\s*$/gm, ' ');
  t = t.replace(/^#{1,6}\s+/gm, '');
  t = t.replace(/^\s*[-*+]\s+/gm, '');
  t = t.replace(/^\s*\d+\.\s+/gm, '');
  t = t.replace(/[*_`~>#]+/g, '');
  t = t.replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '. ').replace(/\.\s*\./g, '.').trim();
  // A leading line break became a leading full stop: « Hermes a terminé. . Voici »
  // (field 2026-09-23 21:50). A receipt starts with a word.
  t = t.replace(/^[.\s]+/, '');
  if (t.length > RECEIPT_MAX_CHARS) {
    const head = t.slice(0, RECEIPT_MAX_CHARS);
    const cut = Math.max(head.lastIndexOf('. '), head.lastIndexOf('! '), head.lastIndexOf('? '));
    t = (cut > RECEIPT_MAX_CHARS / 2 ? head.slice(0, cut + 1) : head).trim();
  }
  return t;
}

export function followedRun(view: HermesRunView, now: number): FollowedRun {
  return { runId: view.runId, status: view.status, stream: view.stream, startedAt: now, lostSaid: false };
}

/**
 * The sentence for one poll. Compares the fresh view with what was last
 * spoken about this run and speaks only a TRANSITION: parked on an approval,
 * finished (with its receipt), failed, cancelled, or gone silent. The same
 * status seen twice says nothing — a voice that repeats "still working" every
 * poll is the taskbar, not an assistant.
 */
export function announceRun(prev: FollowedRun, view: HermesRunView | null, t: Translate): RunAnnouncement {
  if (!view) {
    // The registry forgot the run (it keeps 20): nothing left to follow.
    return { spoken: prev.lostSaid ? null : t('voiceAgent.hermes.lost'), terminal: true, files: [], next: { ...prev, lostSaid: true } };
  }
  const next: FollowedRun = { ...prev, status: view.status, stream: view.stream };
  const files = productionsIn(view.output);

  if (view.status === 'completed' && prev.status !== 'completed') {
    const receipt = spokenReceipt(view.output);
    const spoken = receipt
      ? t('voiceAgent.hermes.doneWith', { receipt })
      : t('voiceAgent.hermes.done');
    return { spoken, terminal: true, files, next };
  }
  if (view.status === 'failed' && prev.status !== 'failed') {
    return { spoken: failureLine(view.error, t), terminal: true, files, next };
  }
  if (view.status === 'cancelled' && prev.status !== 'cancelled') {
    return { spoken: t('voiceAgent.hermes.stopped'), terminal: true, files, next };
  }
  if (view.status === 'waiting_for_approval' && prev.status !== 'waiting_for_approval') {
    return { spoken: t('voiceAgent.hermes.waiting'), terminal: false, files: [], next };
  }
  if (view.stream === 'lost' && !prev.lostSaid) {
    return { spoken: t('voiceAgent.hermes.lost'), terminal: false, files: [], next: { ...next, lostSaid: true } };
  }
  return { spoken: null, terminal: false, files: [], next };
}

/**
 * Why a run failed, in one sentence the person can act on. Field 2026-09-23
 * 22:37: « Hermes n'a pas réussi » over three 429s from the brain proxy — the
 * day's token cap (doc 81 §2b), a setting one tab away. A cap, a refused key
 * and a gateway that died are three different next steps; the generic line
 * is for what nothing here recognises, with the error's first words.
 */
export function failureLine(error: string | null | undefined, t: Translate): string {
  const e = (error ?? '').trim();
  // Verifier pass, doc 123 (2026-09-27): every 429 read as « the token cap »
  // and every key word as « the gateway refused its key ». The proxy names its
  // two caps in words (hermesProxy.ts, TOKEN_CAP_MESSAGE / CALL_CAP_MESSAGE),
  // a provider's own rate limit is neither — it keeps its own words — and a
  // refused GATEWAY key fails at start (startRefusal), never inside a run, so
  // a key refused during a run is the BRAIN's.
  if (/daily token cap/i.test(e)) return t('voiceAgent.hermes.failedCap');
  if (/daily call cap/i.test(e)) return t('voiceAgent.hermes.failedCallCap');
  if (/api key|\b401\b|\b403\b|unauthori[sz]ed/i.test(e)) return t('voiceAgent.hermes.failedAuth');
  if (!e) return t('voiceAgent.hermes.failed');
  return t('voiceAgent.hermes.failedWith', { reason: e.replace(/\s+/g, ' ').slice(0, 140) });
}

/** The refusal the orb speaks when a run could not even start. */
export function startRefusal(error: string | undefined, t: Translate): string {
  switch (error) {
    case 'GATEWAY_NOT_RUNNING': return t('voiceAgent.hermes.noGateway');
    case 'NOT_INSTALLED': return t('voiceAgent.hermes.notInstalled');
    default: return t('voiceAgent.hermes.refused');
  }
}

/** The router's verdict is a Hermes request. Narrowing helper for the orb. */
export function isHermesRequest(r: VoiceResult): r is Extract<VoiceResult, { kind: 'hermes' }> {
  return r.kind === 'hermes';
}
