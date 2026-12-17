// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CockpitCardView — the face of one cockpit card, shared by the two levels.
 *
 * The HUD layer wraps it in its own screen-space drag; the plane layer puts it
 * inside the ornament frame. What is painted is the same either way, so a card
 * moved from one level to the other is recognisably the same card.
 *
 * Honest lines, each absent rather than zero when unknown:
 *   - the title, with the module's mark in its own colour;
 *   - for an AGENT card, the state it DECLARED ("working", "waiting for you",
 *     "finished"…) — never inferred by the host;
 *   - the status line, and "seen N ago" from the stamp the module gave;
 *   - the mail count main measured, and a reply box that writes into the
 *     agent's mailbox (doc 110 §9) — only when the card carries a tree;
 *   - the silence line, ONLY once the module itself has stopped publishing.
 *     "declared working, updated 12 min ago, no news for 12 min" is exactly
 *     what a stalled agent should read like.
 */
import { useRetiring } from './cockpitRetire';
import { useCallback, useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import {
  CARD_W, elapsedSince, formatElapsed, justFinished,
  mutedFor, sessionSpan, stateIsDoubtful,
  type AgentStats, type CockpitCard, type ElapsedUnits, deadlineOnlyClosesOffer } from './cockpitModel';
import { chipFor, inkFor, glyphFor, type PaletteId } from './cockpitPalette';
import { useCockpitPalette } from './useCockpitPalette';
import { previewNote } from '../../../lib/noteDeepLink';
import { useCockpitFields } from './useCockpitFields';
import type { CockpitFieldPrefs } from './cockpitFields';
import type { CardBelonging } from './cockpitStack';
import { meterLit, type CardAction } from './cockpitModel';
import MeetingPrepRow from './MeetingPrepRow';
import MeetingLiveRow from './MeetingLiveRow';
import JournalRow from './JournalRow';
import ReplyBox from './ReplyBox';

export interface CockpitCardViewProps {
  card: CockpitCard;
  publishedAt: number;
  now: number;
  /** Rendered at the top-right of the header: the level's own controls. */
  controls?: React.ReactNode;
  /** The header is the drag handle at HUD level; the layer passes its handlers. */
  headerProps?: React.HTMLAttributes<HTMLDivElement>;
  /**
   * Folded to name + state + duration. A double-click on the TITLE toggles it
   * (`onToggleCollapsed`) — the title, not the header, because the header is
   * the drag handle and a double-click there is two presses of a drag.
   */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  /**
   * Which desktop this card belongs to. Absent = the level did not ask the
   * question (the plane card is standing on its own answer), and nothing is
   * drawn — never a chip saying "unknown".
   */
  belonging?: CardBelonging | null;
}

const TONE_ACCENT: Record<CockpitCard['tone'], string> = {
  live: 'var(--accent)',
  idle: 'var(--text-muted)',
  alert: 'var(--accent-danger)',
  neutral: 'var(--border-subtle)',
};

export default function CockpitCardView({
  card, publishedAt, now, controls, headerProps, collapsed = false, onToggleCollapsed, belonging = null,
}: CockpitCardViewProps) {
  const { t } = useI18n();
  // Leaving the board (cockpitRetire): the exit plays on this box, then the store forgets it.
  const retiring = useRetiring(card.id);
  // Which lines this person keeps. One choice for every card (doc 110 §11);
  // everything is ON until they say otherwise.
  const fields = useCockpitFields();
  // How this person's board paints a state. One choice for every card, like
  // the line switches; the accessible palettes also turn the glyphs on.
  const palette = useCockpitPalette();
  const units: ElapsedUnits = {
    s: t('cockpit.unit.s'), m: t('cockpit.unit.m'), h: t('cockpit.unit.h'), d: t('cockpit.unit.d'),
  };
  const {
    accent, proseClamp, seen, muted, seenText, mutedText, seenIsRedundant, doubtful, quiet, dim, canReply,
    stateLabel, stateGlyph, foldedSpan, litBlocks,
  } = deriveCardView(card, publishedAt, now, palette, t, units);

  return (
    <div
      data-cockpit-card={card.id}
      data-tone={card.tone}
      data-state={card.state ?? undefined}
      className={retiring ? 'cockpit-retiring' : card.attention && !quiet ? 'cockpit-attention' : undefined}
      style={{
        width: CARD_W,
        boxSizing: 'border-box',
        borderRadius: 12,
        background: 'var(--bg-panel)',
        border: '1px solid var(--border-subtle)',
        borderLeft: `4px solid ${accent}`,
        boxShadow: 'var(--shadow-widget)',
        display: 'flex', flexDirection: 'column', gap: 6,
        padding: '8px 10px 9px',
        color: 'var(--text-primary)',
      }}
    >
      <CardHeader card={card} collapsed={collapsed} palette={palette} t={t} doubtful={doubtful} stateGlyph={stateGlyph} dim={dim} muted={muted} headerProps={headerProps} accent={accent} onToggleCollapsed={onToggleCollapsed} stateLabel={stateLabel} foldedSpan={foldedSpan} controls={controls} />

      {/* The WORD is always what the agent declared; the host never re-declares
          it. The COLOUR is the host still vouching for that claim, and it is
          dropped once the claim has gone unconfirmed for long enough to be
          doubtful — never merely because the module is quiet. A finished
          session is quiet forever and is no less finished (STATE_DOUBT_MS and
          TERMINAL_STATES carry the reasoning). */}
      <StateChip card={card} collapsed={collapsed} fields={fields} palette={palette} doubtful={doubtful} stateGlyph={stateGlyph} stateLabel={stateLabel} />

      {/* Where this card belongs. 🎭 Two states with two readings, because a
          desktop that answers for the project and a project nobody has claimed
          are different situations and only one of them is finished: the named
          desktop reads as a home, the bare project reads as a project waiting
          for one, and the tooltip says which in words. */}
      <HomeChip collapsed={collapsed} fields={fields} t={t} belonging={belonging} />

      <StatusLine card={card} collapsed={collapsed} fields={fields} t={t} seen={seen} seenText={seenText} seenIsRedundant={seenIsRedundant} />

      <MeterRow card={card} collapsed={collapsed} fields={fields} litBlocks={litBlocks} />

      <LinesBlock card={card} collapsed={collapsed} fields={fields} proseClamp={proseClamp} />

      {!collapsed && card.meeting && <MeetingPrepRow meeting={card.meeting} title={card.title} />}

      {!collapsed && card.live && <MeetingLiveRow live={card.live} />}

      {!collapsed && card.journal && <JournalRow journal={card.journal} />}

      {!collapsed && card.stats && <StatsRow stats={card.stats} title={card.title} units={units} fields={fields} />}

      <MailLine card={card} collapsed={collapsed} fields={fields} t={t} />

      <MutedLine collapsed={collapsed} t={t} muted={muted} mutedText={mutedText} />

      {!collapsed && (card.actions.length > 0 || card.deadlineAt !== null) && (
        // Keyed on the question: a new deadline or a new set of answers is a
        // new row, so a taken answer or an old failure never sits under the
        // next question's buttons (sweep 2026-09-23).
        <ActionRow key={`${card.deadlineAt ?? ''}|${card.actions.map((a) => a.id).join(',')}`} session={card.id} actions={card.actions} deadlineAt={card.deadlineAt} />
      )}

      {!collapsed && canReply && <ReplyBox session={card.id} tree={card.tree} />}
    </div>
  );
}

/**
 * The answer buttons of a parked run (doc 123 lot 1), and the deadline the
 * asker set. The countdown ticks every second on its OWN clock — the board's
 * 10 s clock would show a deadline jumping by ten — and only while a
 * deadline is pending. Past it, the buttons go: the other side has decided
 * alone, and a button that still promises a say would be the card lying.
 * The id goes back to main untouched; the label is ours (`cockpit.action.*`).
 */
function ActionRow({ session, actions, deadlineAt }: { session: string; actions: CardAction[]; deadlineAt: string | null }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState<string | null>(null);
  /** The answer that was TAKEN: the buttons go, a line says which, until the
   *  module republishes (a second click used to answer NOT_PENDING about an
   *  answer that had been taken — sweep 2026-09-23). */
  const [taken, setTaken] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const inFlight = useRef(false);
  const deadline = deadlineAt !== null ? Date.parse(deadlineAt) : Number.NaN;
  const hasDeadline = Number.isFinite(deadline);
  // Rounded UP: the buttons stay until the deadline itself, not up to 999 ms before.
  const left = hasDeadline ? Math.max(0, Math.ceil((deadline - nowMs) / 1000)) : null;
  const expired = hasDeadline && left === 0;

  useEffect(() => {
    if (!hasDeadline || expired) return;
    // The clock was stale whenever no interval ran: a deadline that arrived
    // already past showed buttons for a second. Read the time on arming.
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasDeadline, expired, deadline]);

  const answer = useCallback(
    (actionId: string) => sendCardAction(actionId, { inFlight, taken, session, setBusy, setFailure, setTaken }),
    [session, taken],
  );

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  /**
   * Two rows, not one heap (field, 2026-09-23: « c'est fouilli »). The plain
   * yes and the plain no are BUTTONS on one line — yes in the theme's green
   * (an approval is a success colour, not the brand accent), no in red
   * outline. The standing grants ("this session", "always") are a quieter
   * line of text links under them: they are the rarer answer, and they
   * should look like it.
   */
  const main = actions.filter((a) => a.tone !== 'default');
  const rest = actions.filter((a) => a.tone === 'default');
  const press = (a: CardAction) => (e: React.MouseEvent) => { e.stopPropagation(); void answer(a.id); };
  const mainStyle = (tone: CardAction['tone']): React.CSSProperties => tone === 'primary'
    ? { background: 'var(--accent-success-bg)', color: 'var(--accent-success-text)', border: '1px solid var(--accent-success-text)' }
    : { background: 'transparent', color: 'var(--accent-danger, #e5484d)', border: '1px solid var(--accent-danger, #e5484d)' };

  return (
    <div data-cockpit-actions="" onPointerDown={stop} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
      <DeadlineLine session={session} expired={expired} left={left} hasDeadline={hasDeadline} t={t} />
      {taken && (
        <div data-cockpit-taken="" style={{ fontSize: 10, color: 'var(--accent-success-text)' }}>
          {t('cockpit.actionTaken', { action: t(`cockpit.action.${taken}`) })}
        </div>
      )}
      <MainButtons expired={expired} taken={taken} main={main} busy={busy} press={press} mainStyle={mainStyle} t={t} />
      <RestButtons expired={expired} taken={taken} rest={rest} busy={busy} press={press} t={t} />
      {failure && (
        <div style={{ fontSize: 10, color: 'var(--accent-danger, #e5484d)' }}>
          {t('cockpit.actionFailed')} <code>{failure}</code>
        </div>
      )}
    </div>
  );
}

/**
 * What a document chip is called: its file name, without the `.md` that every
 * one of them carries. Three characters back on a chip capped at 96px is a
 * visible word, and the row already says these are documents.
 *
 * ⚠️ Only `.md` is dropped. `.mdx` and `.markdown` keep theirs, so a folder
 * holding `notes.md` and `notes.mdx` still shows two different labels.
 */
function docLabel(path: string): string {
  const base = path.split(/[\\/]/).filter(Boolean).pop() ?? path;
  return base.replace(/\.md$/i, '');
}

/**
 * What the transcript measures, one glyph each, each absent when unread:
 * the session's wall-clock span (first → last event — a span, not "work"),
 * the files it wrote (a floor when the connector's cap bit), the subagents
 * it spawned.
 *
 * ⛔ No folder button. It was the last control here that left for the OS file
 * manager, and the field killed it twice: on 2026-09-09 (« les boutons ici ça
 * m'ouvre explorer », which sent the document to the host's own reader) and on
 * 2026-09-11 (« ce bouton sert à rien, on a pas besoin d'aller dans le dossier
 * juste lire les docs »).
 *
 * 🪤 It could not have worked then (before doc 170 taught it to reveal a
 * folder, 2026-10-23): `dialog:openInOS` gated on a FILE
 * extension whitelist read from the LAST dot in the whole path, and a folder
 * has no extension — a transcript folder under `…/.claude/projects/…` came
 * back refused for an "extension" of `.claude\projects\<slug>`. Removing
 * this button removes the only caller that ever handed that handler a
 * directory; every other caller passes a real file.
 */
function StatsRow({ stats, title, units, fields }: {
  stats: AgentStats; title: string; units: ElapsedUnits; fields: CockpitFieldPrefs;
}) {
  const { t } = useI18n();
  const span = sessionSpan(stats);
  const [error, setError] = useState<string | null>(null);
  const [exported, setExported] = useState<{ turns: number; skipped: number } | null>(null);
  const [busy, setBusy] = useState(false);

  const open = useCallback(async (target: string) => {
    try {
      const res = await window.mnemo.dialog.openInOS(target);
      setError(res?.success ? null : (res?.error ?? 'refused'));
    } catch (err) {
      console.error('[cockpit] could not open:', err);
      setError(String(err));
    }
  }, []);

  /**
   * Write the conversation as Markdown beside its transcript, then open it.
   * The document is REGENERATED on every press: the session is still running,
   * and a stale file would be the card lying about what was said.
   */
  const exportMd = useCallback(
    () => exportConversation({ transcript: stats.transcript, busy, setBusy, title, t, setError, setExported, open }),
    [stats.transcript, title, busy, t, open],
  );

  const cells = statCells(stats, span, fields, units, t);
  const showActions = fields.actions && !!stats.transcript;
  if (cells.length === 0 && !showActions) return null;

  const btn: React.CSSProperties = {
    fontSize: 10, padding: '2px 7px', borderRadius: 6, cursor: 'pointer', flexShrink: 0,
    background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
  };

  return (
    <div data-cockpit-stats="" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
      <span style={{
        display: 'flex', gap: 8, flexWrap: 'wrap', flex: 1, minWidth: 0,
        fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)',
        fontVariantNumeric: 'tabular-nums',
      }}>
        {cells.map(c => <span key={c}>{c}</span>)}
      </span>
      {showActions && (
        <>
          <button
            type="button"
            onPointerDown={e => e.stopPropagation()}
            onClick={e => { e.stopPropagation(); void exportMd(); }}
            disabled={busy}
            title={t('cockpit.stats.exportMd')}
            aria-label={t('cockpit.stats.exportMd')}
            style={{ ...btn, opacity: busy ? 0.5 : 1, cursor: busy ? 'wait' : 'pointer' }}
          >
            📄
          </button>
        </>
      )}
      {/* The generated documents, on a LINE OF THEIR OWN, as buttons.
          Field, 2026-09-11: « me faut une autre ligne avec les bouton des docs,
          un autre bouton, la conv est à part des docs md generée ».

          ⚖️ The conversation is NOT one of these and must not read as one. It
          is an ACTION — it writes the file and then opens it, and the file does
          not exist until the button is pressed — so it stays up in the action
          row with the counters. These already exist; pressing one only reads.
          Same destination for both (the note reader), two different acts.

          ⛔ Rendered only when there are some: a row with a glyph and nothing
          after it reads as a section that failed to load. */}
      <DocumentsList stats={stats} fields={fields} t={t} btn={btn} open={open} />

      {exported && (
        <span data-cockpit-exported="" style={{ fontSize: 10, color: 'var(--accent-success-text)', flexBasis: '100%' }}>
          {t('cockpit.stats.exported', { turns: String(exported.turns), skipped: String(exported.skipped) })}
        </span>
      )}
      {error && (
        <span data-cockpit-open-failed="" style={{ fontSize: 10, color: 'var(--accent-danger)', flexBasis: '100%' }}>
          {t('cockpit.stats.openFailed')} ({error})
        </span>
      )}
    </div>
  );
}

// ── What the card computes and does ─────────────────────────────────────────

type T = ReturnType<typeof useI18n>['t'];
type Setter<S> = Dispatch<SetStateAction<S>>;

/** Everything the card derives from its snapshot, its publication time and the clock. */
function deriveCardView(card: CockpitCard, publishedAt: number, now: number, palette: PaletteId, t: T, units: ElapsedUnits) {
  const accent = card.mark?.tint ?? (card.state ? inkFor(palette, card.state) : TONE_ACCENT[card.tone]);
  /** The card is asking the human for something, so its lines are prose. */
  const asking = card.state === 'waiting' || card.state === 'blocked';
  /** Lines that are prose wrap, clamped: a question gets four. */
  const proseClamp = asking ? 4 : 0;
  const seen = elapsedSince(card.seenAt, now);
  // A dated measure does not go stale with its module (cockpitModel `snapshot`).
  const muted = card.snapshot ? null : mutedFor(publishedAt, now);
  /**
   * 🚨 "vu il y a 8 min" and "module muet depuis 8 min" are two different
   * facts — when the module last saw its subject, and when the host last heard
   * from the module — but on an agent's own card they are the same instant,
   * so the card printed one number twice in two different sentences (field,
   * 2026-09-06). When they round to the same thing, only the silence line is
   * kept: it is the one the HOST measured, and the one that carries the doubt.
   */
  const seenText = seen !== null ? formatElapsed(seen, units) : null;
  const mutedText = muted !== null ? formatElapsed(muted, units) : null;
  const seenIsRedundant = seenText !== null && seenText === mutedText;
  /**
   * Whether the host still repeats the agent's claim in confident colour.
   * NOT the same question as "is the module silent": a finished session is
   * silent forever and is no less finished for it (cockpitModel).
   */
  const doubtful = stateIsDoubtful(card.state, publishedAt, now);
  /**
   * When the host stops treating the card as LIVE — the title dims and the
   * pulse stops. For a card with a DECLARED state that moment is doubt (10
   * min), never the 30 s silence line: an agent that asked for the human and
   * stopped is silent BY NATURE, and tying the pulse to 30 s of quiet meant a
   * `waiting` card had stopped pulsing before anyone looked (Tony, 2026-09-26,
   * on the first « À regarder » of doc 110: « rien de pulse ») — the same
   * mistake the state colour paid on 2026-09-08, one step further. A card
   * with no state (a polling module) keeps the 30 s rule: there, quiet means
   * the loop stopped.
   */
  const quiet = card.state ? doubtful : muted !== null;
  const dim = card.tone === 'idle' || quiet;
  const canReply = card.tree !== null || card.replyable === true;

  /**
   * What the state pill says. `done` splits in two on a MEASURED basis: while
   * the update is fresh the card says the task was just finished, and after
   * that the same card simply says finished. The agent declares "done" once;
   * the host is the one that knows how long ago that was.
   */
  const fresh = justFinished(card, publishedAt, now);
  const stateLabel = card.state
    ? (fresh ? t('cockpit.state.justDone') : t(`cockpit.state.${card.state}`))
    : null;
  const stateGlyph = card.state && !doubtful ? glyphFor(palette, card.state) : null;
  /** Folded, the duration is the session span, or the silence when there is no span. */
  const span = sessionSpan(card.stats);
  const foldedSpan = span !== null ? formatElapsed(span, units) : null;
  /** Blocks lit on the gauge, computed once rather than per block. */
  const litBlocks = card.meter ? meterLit(card.meter) : 0;
  return {
    accent, asking, proseClamp, seen, muted, seenText, mutedText, seenIsRedundant, doubtful, quiet, dim, canReply,
    fresh, stateLabel, stateGlyph, span, foldedSpan, litBlocks,
  };
}

/** One answer to the card's question, sent to main (see `ActionRow`). */
async function sendCardAction(actionId: string, d: {
  inFlight: MutableRefObject<boolean>; taken: string | null; session: string;
  setBusy: Setter<string | null>; setFailure: Setter<string | null>; setTaken: Setter<string | null>;
}): Promise<void> {
  const { inFlight, taken, session, setBusy, setFailure, setTaken } = d;
  // A ref, not the state: two clicks in one frame both saw busy === null.
  if (inFlight.current || taken) return;
  inFlight.current = true;
  setBusy(actionId);
  setFailure(null);
  try {
    const res = await window.mnemo.cockpit.cardAction({ session, actionId });
    if (res?.success) setTaken(actionId);
    else setFailure(res?.error ?? 'NO_ANSWER');
  } catch (err) {
    console.error('[COCKPIT] card action failed:', err);
    setFailure(String(err));
  } finally {
    inFlight.current = false;
    setBusy(null);
  }
}

/**
 * Write the conversation as Markdown beside its transcript, then open it (see
 * the note at `exportMd`).
 */
async function exportConversation(d: {
  transcript: string | null; busy: boolean; setBusy: Setter<boolean>; title: string; t: T;
  setError: Setter<string | null>; setExported: Setter<{ turns: number; skipped: number } | null>; open(target: string): Promise<void>;
}): Promise<void> {
  const { transcript, busy, setBusy, title, t, setError, setExported, open } = d;
  if (!transcript || busy) return;
  setBusy(true);
  try {
    const res = await window.mnemo.cockpit.exportMarkdown({
      transcript: transcript,
      title,
      who: { human: t('cockpit.md.human'), assistant: t('cockpit.md.assistant') },
    });
    if (res?.success && res.data) {
      setError(null);
      setExported({ turns: res.data.turns, skipped: res.data.skipped });
      /**
       * 🚨 In the NOTES app, not in Windows (field, 2026-09-09: « les
       * boutons ici ça m'ouvre explorer »). The document is a `.md`, and the
       * host has a reader for those with its toolbar, its outline and its
       * properties panel — sending it to whatever the OS has registered for
       * `.md` was the app declining to use itself.
       *
       * `openInOS` is the fallback and not the destination: it runs only if
       * Notes cannot render the file, which for a `.md` it always can. A
       * press that opened nothing would be worse than a press that opened
       * Notepad.
       */
      if (!previewNote(res.data.file, { title })) void open(res.data.file);
    } else {
      setExported(null);
      setError(res?.error ?? 'refused');
    }
  } catch (err) {
    console.error('[cockpit] export failed:', err);
    setExported(null);
    setError(String(err));
  } finally {
    setBusy(false);
  }
}

/** The counters a stats row shows, in their order. */
function statCells(stats: AgentStats, span: number | null, fields: CockpitFieldPrefs, units: ElapsedUnits, t: T): string[] {
  const cells: string[] = [];
  if (span !== null && fields.span) cells.push(`⏱ ${formatElapsed(span, units)}`);
  if (stats.files !== null && fields.files) cells.push(`📝 ${t('cockpit.stats.files', { n: `${stats.files}${stats.filesCapped ? '+' : ''}` })}`);
  if (stats.subagents !== null && fields.subagents) cells.push(`🤖 ${t('cockpit.stats.subagents', { n: String(stats.subagents) })}`);
  return cells;
}

// ── What the card draws ─────────────────────────────────────────────────────

/** The header: the mark, the dot, the title (the drag handle), the folded state, the controls. */
function CardHeader({ card, collapsed, palette, t, doubtful, stateGlyph, dim, muted, headerProps, accent, onToggleCollapsed, stateLabel, foldedSpan, controls }: { card: CockpitCard; collapsed: boolean; palette: PaletteId; t: T; doubtful: boolean; stateGlyph: string | null; dim: boolean; muted: number | null; headerProps: React.HTMLAttributes<HTMLDivElement> | undefined; accent: string; onToggleCollapsed: (() => void) | undefined; stateLabel: string | null; foldedSpan: string | null; controls: React.ReactNode }) {
  return (
    <div
      {...headerProps}
      style={{
        display: 'flex', alignItems: 'center', gap: 8,
        ...(headerProps?.style ?? {}),
      }}
    >
      {/* The module's real logo when it published one, its letters otherwise.
          Which agent a card belongs to is the thing you want from across the
          plane, and two mono letters do not survive that distance.
          `d` is an ATTRIBUTE — the string never becomes markup, and
          cockpitModel already refused anything that is not path grammar. */}
      {card.mark?.svg ? (
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          style={{
            width: 14, height: 14, flexShrink: 0,
            fill: card.mark.tint ?? 'var(--text-muted)',
          }}
        >
          <path d={card.mark.svg} />
        </svg>
      ) : card.mark ? (
        <span style={{
          fontSize: 9, fontFamily: 'var(--font-mono)', fontWeight: 700,
          letterSpacing: '0.14em', color: card.mark.tint ?? 'var(--text-muted)',
          flexShrink: 0,
        }}>
          {card.mark.label}
        </span>
      ) : null}
      <span
        aria-hidden="true"
        style={{
          width: 7, height: 7, borderRadius: '50%', flexShrink: 0,
          /* When the card DECLARED a state, this dot is the one thing that
             reads at plane zoom, and the mark's logo/letters beside it
             already say which module this is — so identity keeps the mark
             and the dot carries the state. Silence greys it out: an
             unconfirmed state is not painted as a live one. */
          background: card.state
            ? inkFor(palette, card.state)
            : muted === null && card.tone === 'live' ? accent : 'var(--border-subtle)',
          // Unconfirmed reads as a RING rather than as a dimmer dot: the
          // distinction is a shape, never a loss of legibility.
          boxShadow: doubtful ? 'inset 0 0 0 1.5px var(--bg-panel)' : undefined,
        }}
      />
      <span
        onDoubleClick={onToggleCollapsed ? (e => { e.stopPropagation(); onToggleCollapsed(); }) : undefined}
        title={onToggleCollapsed ? `${card.title} — ${t('cockpit.foldHint')}` : card.title}
        style={{
          flex: 1, minWidth: 0,
          fontSize: 12.5, lineHeight: 1.3, fontWeight: 600,
          color: dim ? 'var(--text-secondary)' : 'var(--text-primary)',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' as const,
          cursor: onToggleCollapsed ? 'pointer' : undefined,
        }}
      >
        {card.title}
      </span>
      {/* Folded, the state and the duration ride the header line: the whole
          point is one line, and they are what the person kept it for. */}
      {collapsed && stateLabel && (
        <span data-cockpit-fold-state={card.state ?? undefined} style={{
          fontSize: 9.5, fontFamily: 'var(--font-mono)', fontWeight: 700,
          letterSpacing: '0.08em', textTransform: 'uppercase', flexShrink: 0,
          color: card.state ? inkFor(palette, card.state) : 'var(--text-muted)',
        }}>
          {stateGlyph ? `${stateGlyph} ` : ''}{stateLabel}
        </span>
      )}
      {collapsed && foldedSpan && (
        <span style={{
          fontSize: 9.5, fontFamily: 'var(--font-mono)', flexShrink: 0,
          color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums',
        }}>
          ⏱ {foldedSpan}
        </span>
      )}
      {controls}
    </div>
  );
}

/** The state the agent declared (see the note where it is drawn). */
function StateChip({ card, collapsed, fields, palette, doubtful, stateGlyph, stateLabel }: { card: CockpitCard; collapsed: boolean; fields: CockpitFieldPrefs; palette: PaletteId; doubtful: boolean; stateGlyph: string | null; stateLabel: string | null }) {
  if (!(!collapsed && card.state && fields.state)) return null;
  return (
    <div
      data-cockpit-state={card.state}
      data-cockpit-state-stale={doubtful ? '' : undefined}
      style={{
        display: 'inline-flex', alignSelf: 'flex-start', alignItems: 'center', gap: 6,
        fontSize: 10, fontFamily: 'var(--font-mono)', fontWeight: 700,
        letterSpacing: '0.1em', textTransform: 'uppercase',
        /**
         * 🚨 An unconfirmed state keeps its COLOUR and gains a DASHED
         * outline (field, 2026-09-09: « pourquoi j'ai des en cours qui
         * ont pas la couleur »). It used to be greyed, and greying is
         * paying for a distinction in legibility — the same mistake the
         * cartridge's "changed while it ran" chips made. The card can say
         * both things at once: the agent declared this, and nobody has
         * confirmed it since. The dashes carry the doubt, the silence line
         * underneath says for how long, and the word stays readable.
         */
        color: chipFor(palette, card.state).text,
        padding: '2px 7px', borderRadius: 999,
        background: doubtful ? 'transparent' : chipFor(palette, card.state).bg,
        border: `1px ${doubtful ? 'dashed' : 'solid'} ${chipFor(palette, card.state).border}`,
      }}
    >
      {/* The second channel. A shape survives the zoom the board is read
          at, where the word is ~5px of screen, and it is the only part of
          the pill a dichromat can rely on when two states land on the same
          collapsed hue. Drawn only by the palettes that declare it. */}
      {stateGlyph && <span aria-hidden="true" style={{ fontSize: 9 }}>{stateGlyph}</span>}
      {stateLabel}
    </div>
  );
}

/** Where this card belongs (see the note where it is drawn). */
function HomeChip({ collapsed, fields, t, belonging }: { collapsed: boolean; fields: CockpitFieldPrefs; t: T; belonging: CardBelonging | null }) {
  if (!(!collapsed && belonging && fields.home)) return null;
  return (
    <div
      data-cockpit-home={belonging.desktop ?? ''}
      title={belonging.desktop
        ? t('cockpit.homeOn', { name: belonging.desktop })
        : t('cockpit.homeNone', { project: belonging.project })}
      style={{
        display: 'inline-flex', alignSelf: 'flex-start', alignItems: 'center', gap: 4,
        maxWidth: '100%', minWidth: 0,
        fontSize: 9.5, fontFamily: 'var(--font-mono)', letterSpacing: '0.04em',
        padding: '1px 6px', borderRadius: 999,
        color: belonging.desktop ? 'var(--text-secondary)' : 'var(--text-muted)',
        // `--bg-surface-hover`, not `--bg-hover`: the latter is defined
        // nowhere and carried no fallback, so the fill that makes the
        // named desktop read as a home resolved to nothing and the two
        // states differed by their border alone.
        background: belonging.desktop ? 'var(--bg-surface-hover)' : 'transparent',
        border: `1px ${belonging.desktop ? 'solid' : 'dashed'} var(--border-subtle)`,
      }}
    >
      <span aria-hidden="true">{belonging.desktop ? '\u{1F4CC}' : '\u{25CC}'}</span>
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {belonging.desktop ?? belonging.project}
      </span>
    </div>
  );
}

/** The status and when the agent was last seen. */
function StatusLine({ card, collapsed, fields, t, seen, seenText, seenIsRedundant }: { card: CockpitCard; collapsed: boolean; fields: CockpitFieldPrefs; t: T; seen: number | null; seenText: string | null; seenIsRedundant: boolean }) {
  if (!(!collapsed && ((card.status && fields.status) || (seen !== null && !seenIsRedundant && fields.seen)))) return null;
  return (
    <div style={{
      display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8,
      fontSize: 10.5, lineHeight: 1.35, fontFamily: 'var(--font-mono)',
      color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums',
    }}>
      <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {fields.status ? (card.status ?? '') : ''}
      </span>
      {seen !== null && !seenIsRedundant && fields.seen && (
        <span style={{ flexShrink: 0 }}>{t('cockpit.seenAgo', { delay: seenText ?? '' })}</span>
      )}
    </div>
  );
}

/** The gauge. */
function MeterRow({ card, collapsed, fields, litBlocks }: { card: CockpitCard; collapsed: boolean; fields: CockpitFieldPrefs; litBlocks: number }) {
  if (!(!collapsed && card.meter && fields.detail)) return null;
  return (
    <div
      data-testid="cockpit-meter"
      role="img"
      aria-label={`${card.meter.done}/${card.meter.total}`}
      style={{ display: 'flex', gap: 2 }}
    >
      {Array.from({ length: card.meter.blocks }, (_, i) => {
        const on = i < litBlocks;
        return (
          <span
            key={i}
            data-on={on ? '1' : '0'}
            style={{
              width: 9, height: 9, borderRadius: 2,
              background: on ? 'var(--accent)' : 'color-mix(in srgb, var(--text-primary) 8%, transparent)',
              boxShadow: on ? '0 0 6px color-mix(in srgb, var(--accent) 55%, transparent)' : 'none',
            }}
          />
        );
      })}
    </div>
  );
}

/** The lines: prose while the card asks, a list otherwise. */
function LinesBlock({ card, collapsed, fields, proseClamp }: { card: CockpitCard; collapsed: boolean; fields: CockpitFieldPrefs; proseClamp: number }) {
  if (!(!collapsed && card.lines.length > 0 && fields.detail)) return null;
  return (
    <div style={{
      display: 'flex', flexDirection: 'column', gap: 2,
      fontSize: 10.5, lineHeight: 1.35, fontFamily: 'var(--font-mono)',
      color: 'var(--text-secondary)',
    }}>
      {/* 🚨 A card that is ASKING has prose in here, and prose on one clipped
          line is not readable — « Regarde maintenan… » was the whole
          report. So the lines WRAP while the human is being asked, and
          stay on one line the rest of the time, where they carry short
          measured facts (the project, the model, "5 files") and a card
          that grew for them would be noise.

          🎭 Clamped rather than unbounded: four lines, and the browser's
          own ellipsis says there is more. A card is a glance with a
          destination, not the place a long question is read in full. */}
      {card.lines.map((l, i) => (
        <span
          key={i}
          data-cockpit-line-clamp={proseClamp || undefined}
          style={proseClamp > 0
            ? {
              overflow: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
              display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: proseClamp,
            }
            : { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
        >
          {l}
        </span>
      ))}
    </div>
  );
}

/** Mail waiting for the agent. */
function MailLine({ card, collapsed, fields, t }: { card: CockpitCard; collapsed: boolean; fields: CockpitFieldPrefs; t: T }) {
  if (!(!collapsed && card.pendingMail !== null && card.pendingMail > 0 && fields.mail)) return null;
  return (
    <div data-cockpit-mail="" style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)' }}>
      📬 {t('cockpit.mail', { n: String(card.pendingMail) })}
    </div>
  );
}

/** The module has gone quiet. */
function MutedLine({ collapsed, t, muted, mutedText }: { collapsed: boolean; t: T; muted: number | null; mutedText: string | null }) {
  if (!(!collapsed && muted !== null)) return null;
  return (
    <div
      data-cockpit-muted=""
      style={{
        fontSize: 10, lineHeight: 1.3, fontFamily: 'var(--font-mono)',
        color: 'var(--accent-warning, var(--text-muted))',
      }}
    >
      {t('cockpit.muted', { delay: mutedText ?? '' })}
    </div>
  );
}

/** The countdown, and what happens when it reaches zero. */
function DeadlineLine({ session, expired, left, hasDeadline, t }: { session: string; expired: boolean; left: number | null; hasDeadline: boolean; t: T }) {
  if (!(hasDeadline)) return null;
  return (
    <div data-cockpit-deadline="" style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: expired ? 'var(--text-muted)' : 'var(--accent-warning, var(--text-secondary))' }}>
      {deadlineOnlyClosesOffer(session)
        ? (expired ? t('cockpit.deadlineOfferPassed') : t('cockpit.deadlineOffer', { s: String(left) }))
        : (expired ? t('cockpit.deadlinePassed') : t('cockpit.deadline', { s: String(left) }))}
    </div>
  );
}

/** The answers that matter, as buttons. */
function MainButtons({ expired, taken, main, busy, press, mainStyle, t }: { expired: boolean; taken: string | null; main: CardAction[]; busy: string | null; press: (a: CardAction) => (e: React.MouseEvent) => void; mainStyle: (tone: CardAction['tone']) => React.CSSProperties; t: T }) {
  if (!(!expired && !taken && main.length > 0)) return null;
  return (
    <div style={{ display: 'flex', gap: 6 }}>
      {main.map((a) => (
        <button
          key={a.id}
          type="button"
          data-cockpit-action={a.id}
          disabled={busy !== null}
          onClick={press(a)}
          style={{
            flex: a.tone === 'primary' ? 1 : undefined,
            fontSize: 11, fontWeight: 600, padding: '5px 10px', borderRadius: 6,
            cursor: busy ? 'wait' : 'pointer', opacity: busy && busy !== a.id ? 0.5 : 1,
            ...mainStyle(a.tone),
          }}
        >
          {t(`cockpit.action.${a.id}`)}
        </button>
      ))}
    </div>
  );
}

/** The other answers, as links. */
function RestButtons({ expired, taken, rest, busy, press, t }: { expired: boolean; taken: string | null; rest: CardAction[]; busy: string | null; press: (a: CardAction) => (e: React.MouseEvent) => void; t: T }) {
  if (!(!expired && !taken && rest.length > 0)) return null;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 2, fontSize: 10, color: 'var(--text-muted)' }}>
      {rest.map((a, i) => (
        <span key={a.id} style={{ display: 'inline-flex', alignItems: 'center' }}>
          {i > 0 && <span aria-hidden style={{ margin: '0 4px' }}>·</span>}
          <button
            type="button"
            data-cockpit-action={a.id}
            disabled={busy !== null}
            onClick={press(a)}
            style={{
              background: 'none', border: 'none', padding: 0, fontSize: 10,
              color: 'var(--text-secondary)', textDecoration: 'underline dotted',
              cursor: busy ? 'wait' : 'pointer', opacity: busy && busy !== a.id ? 0.5 : 1,
            }}
          >
            {t(`cockpit.action.${a.id}`)}
          </button>
        </span>
      ))}
    </div>
  );
}

/** The generated documents (see the note where they are drawn). */
function DocumentsList({ stats, fields, t, btn, open }: { stats: AgentStats; fields: CockpitFieldPrefs; t: T; btn: React.CSSProperties; open: (target: string) => Promise<void> }) {
  if (!(stats.documents && fields.documents)) return null;
  return (
    /**
     * 🚨 FOLDED by default, and that is the whole point of the element.
     * Field, 2026-09-11, once the row finally worked: « MAIS FAIT UN TRUC
     * QUI EVITE D'AVOIR UNE TUILE a rallonge ». Six documents as six chips
     * is six lines on a 280px card — a status tile that has to be scrolled
     * has stopped being a status tile.
     *
     * ⚖️ `<details>` rather than a piece of React state: the card re-renders
     * every time its module publishes, and native disclosure state lives on
     * the DOM node, so a row the human opened STAYS open across updates
     * without anything having to remember it. It also costs no hook, which
     * matters on a component that is mounted while the app is running.
     */
    <details
      className="cockpit-docs"
      data-cockpit-documents=""
      style={{ margin: 0 }}
    >
      <summary
        onPointerDown={e => e.stopPropagation()}
        title={t('cockpit.stats.documents')}
        aria-label={t('cockpit.stats.documents')}
        style={{
          ...btn, display: 'inline-flex', alignItems: 'center', gap: 4,
          listStyle: 'none', width: 'fit-content', userSelect: 'none',
        }}
      >
        📎 {stats.documents.length}
      </summary>
      <ul className="cockpit-docs-list" style={{
        // 🚨 The full width belongs to the LIST, never to the <details>:
        // the element holds the summary too, and the summary must stay up
        // on the action row beside the conversation button.
        flexBasis: '100%',
        listStyle: 'none', margin: '4px 0 0', padding: 0,
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4,
      }}>
        {stats.documents.map(path => (
          <li key={path} style={{ minWidth: 0 }}>
            <button
              type="button"
              title={path}
              onPointerDown={e => e.stopPropagation()}
              onClick={e => { e.stopPropagation(); if (!previewNote(path)) void open(path); }}
              style={{
                ...btn,
                fontFamily: 'var(--font-mono)',
                // 🪤 Two chips per line on a 280px card, which is what turns
                // six documents into three lines instead of six. The full
                // path is still one hover away, on `title`.
                maxWidth: 96, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              }}
            >
              {docLabel(path)}
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
