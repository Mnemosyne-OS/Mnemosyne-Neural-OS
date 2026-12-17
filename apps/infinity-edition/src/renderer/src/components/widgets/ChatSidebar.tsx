// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DatabaseBackup, Loader, MessageSquareText, Mic, Zap, X as XIcon } from 'lucide-react';
import { useI18n, currentLang } from '../../i18n/useI18n';
import { useHoverTip } from './chat/useHoverTip';
import ChatSidebarRow from './chat/ChatSidebarRow';
import {
  splitHistory, groupByDay, dayLabel, timeLabel, readHistoryView, writeHistoryView,
  UNKNOWN_DAY, type HistoryView,
} from './chat/historyTimeline';

interface ChatSidebarProps {
  convList: ConversationMeta[];
  convId: string;
  onLoadConversation: (id: string) => void;
  onDeleteConversation: (id: string, forgetMemory?: boolean) => void;
  onRenameConversation: (id: string, newTitle: string) => void;
  onSetColor: (id: string, color: string | undefined) => void;
  onTogglePin: (id: string) => void;
  /**
   * True while the ACTIVE conversation is still receiving a reply. Its delete
   * control is disabled for that long: `deleteConversation` refuses the call
   * (the stream would otherwise write into whatever conversation replaces it),
   * and a confirmation that ends in nothing reads as a broken button.
   */
  isStreaming?: boolean;
}

/** Accent palette offered for color-tagging a conversation. */

const SIDEBAR_WIDTH_KEY = 'mnemo:chat_sidebar_w';
const MIN_WIDTH = 170;
const MAX_WIDTH = 420;
const DEFAULT_WIDTH = 230;

export default function ChatSidebar({
  convList,
  convId,
  onLoadConversation,
  onDeleteConversation,
  onRenameConversation,
  onSetColor,
  onTogglePin,
  isStreaming = false,
}: ChatSidebarProps) {
  const { t } = useI18n();
  const tip = useHoverTip();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [colorPickerId, setColorPickerId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  // Governance: unchecked by default — deleting the conversation does NOT
  // silently delete its memorized mirror; forgetting is the explicit opt-in.
  const [deleteForgetMemory, setDeleteForgetMemory] = useState(false);

  // ── Written list / voice timeline / command history ─────────────────────────
  // What is said to the orb used to land in this list between the written
  // conversations, and the orb used only to open apps is not a conversation at
  // all (field 2026-10-14). Three halves, shown apart; the chosen one is
  // remembered. The backfill below still counts and acts on
  // EVERY conversation: it memorizes the whole history, not the half on screen.
  const [view, setViewState] = useState<HistoryView>(readHistoryView);
  const setView = useCallback((next: HistoryView) => {
    setViewState(next);
    writeHistoryView(next);
  }, []);
  const { written, voice, commands } = useMemo(() => splitHistory(convList), [convList]);
  const spokenDays = useMemo(
    () => (view === 'commands' ? groupByDay(commands) : view === 'voice' ? groupByDay(voice) : []),
    [view, voice, commands],
  );
  const lang = currentLang();

  // ── [LIVE-MEMORY] Human-gated history backfill ──────────────────────────────
  // Old conversations sit in 'disabled' because of the historical default, not
  // by choice — only this explicit confirmation promotes them into memory.
  // In-app modal (confirm → progress → result), not the native window.confirm.
  type BackfillPhase = 'confirm' | 'running' | 'done' | 'error';
  const [backfillOpen, setBackfillOpen]   = useState(false);
  const [backfillPhase, setBackfillPhase] = useState<BackfillPhase>('confirm');
  const [backfillResult, setBackfillResult] = useState<{ updated: number; unchanged: number; failed: number; facts: number } | null>(null);
  const [backfillError, setBackfillError] = useState('');

  const openBackfill = useCallback(() => {
    setBackfillPhase('confirm');
    setBackfillResult(null);
    setBackfillError('');
    setBackfillOpen(true);
  }, []);

  const runBackfill = useCallback(async () => {
    setBackfillPhase('running');
    try {
      const res = await window.mnemo.conversation.backfill();
      setBackfillResult({ updated: res.updated, unchanged: res.unchanged, failed: res.failed, facts: res.facts });
      setBackfillPhase('done');
    } catch (err) {
      setBackfillError(err instanceof Error ? err.message : String(err));
      setBackfillPhase('error');
    }
  }, []);

  const backfillRunning = backfillPhase === 'running';

  // ── Resizable width (persisted) ─────────────────────────────────────────────
  const [width, setWidth] = useState<number>(readSavedWidth);
  const resizeState = useRef<{ startX: number; startW: number } | null>(null);

  const onResizeMove = useCallback((e: PointerEvent) => {
    if (!resizeState.current) return;
    const delta = e.clientX - resizeState.current.startX;
    const next = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, resizeState.current.startW + delta));
    setWidth(next);
  }, []);

  /**
   * Stops the resize gesture in flight: the three window listeners, the state,
   * and itself. Filled by `onResizeStart`, a no-op the rest of the time.
   *
   * A ref rather than three `useCallback`s that remove each other: the end and
   * the cancel handler each need to remove the OTHER, and two callbacks that
   * name each other cannot both be declared first.
   */
  const stopResize = useRef<() => void>(() => {});

  const onResizeStart = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    // 🚨 Release the gesture already in flight before taking the slot — the
    // pattern this sweep found in five other places on 2026-09-04.
    stopResize.current();

    const startW = width;
    resizeState.current = { startX: e.clientX, startW };

    /** The human let go: this width is the one they chose. */
    const end = () => {
      stopResize.current();
      setWidth(w => {
        localStorage.setItem(SIDEBAR_WIDTH_KEY, String(w));
        return w;
      });
    };

    /**
     * 🚨 The browser took the pointer back; no `pointerup` will follow.
     *
     * NOT `end` under another name: that one PERSISTS the width. A width nobody
     * settled on has no business surviving the session, so the sidebar goes
     * back to what it was when the handle was grabbed and nothing is written.
     */
    const cancel = () => {
      stopResize.current();
      setWidth(startW);
    };

    stopResize.current = () => {
      resizeState.current = null;
      window.removeEventListener('pointermove', onResizeMove);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', cancel);
      stopResize.current = () => {};
    };

    window.addEventListener('pointermove', onResizeMove);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', cancel);
  }, [width, onResizeMove]);

  // Safety cleanup if the sidebar unmounts mid-drag
  useEffect(() => () => stopResize.current(), []);

  /** One conversation row, the same in both halves; only what follows the count differs. */
  const renderRow = (c: ConversationMeta, dateLabel?: string) => (
    <ChatSidebarRow
      key={c.id}
      c={c}
      isActive={c.id === convId}
      deleteDisabled={isStreaming && c.id === convId}
      editingId={editingId}
      setEditingId={setEditingId}
      editTitle={editTitle}
      setEditTitle={setEditTitle}
      colorPickerId={colorPickerId}
      setColorPickerId={setColorPickerId}
      setConfirmDeleteId={setConfirmDeleteId}
      setDeleteForgetMemory={setDeleteForgetMemory}
      onLoadConversation={onLoadConversation}
      onRenameConversation={onRenameConversation}
      onSetColor={onSetColor}
      onTogglePin={onTogglePin}
      tip={tip}
      t={t}
      dateLabel={dateLabel}
    />
  );

  return (
    <div
      onPointerDown={e => e.stopPropagation()}
      style={{
        width: `${width}px`,
        flexShrink: 0,
        position: 'relative',
        borderRight: '1px solid var(--border-subtle)',
        overflow: 'hidden',
        background: 'var(--bg-panel, var(--bg-surface))',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Sidebar header */}
      <div style={{
        padding: '6px 8px',
        fontSize: '10px',
        fontWeight: 600,
        color: 'var(--text-muted)',
        textTransform: 'uppercase',
        letterSpacing: '0.5px',
        borderBottom: '1px solid var(--border-subtle)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '6px',
      }}>
        <span>{t('chat.history')}</span>
        <button
          onClick={openBackfill}
          disabled={backfillRunning || convList.length === 0}
          title={t('chat.backfillHistory')}
          style={{
            display: 'flex',
            alignItems: 'center',
            background: 'transparent',
            border: 'none',
            cursor: backfillRunning || convList.length === 0 ? 'default' : 'pointer',
            color: backfillRunning ? 'var(--synapse-cyan, #00f0ff)' : 'var(--text-muted)',
            padding: '0 2px',
            lineHeight: 1,
          }}
        >
          {backfillRunning
            ? <Loader size={12} className="spin-animation" />
            : <DatabaseBackup size={12} />}
        </button>
      </div>

      {/* Written / voice / commands — three halves of one history, each with
          its count. Icon + count fit three abreast in the narrowest sidebar;
          the word is the button's name and its hover tip. */}
      <HistoryTabs view={view} setView={setView} counts={{ text: written.length, voice: voice.length, commands: commands.length }} tip={tip} t={t} />

      {/* Conversation list */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '4px 6px' }}>
        {view === 'text' ? (
          written.length === 0 ? (
            <div style={{ color: 'var(--text-muted)', fontSize: '10px', textAlign: 'center', padding: '16px 4px' }}>
              {t('chat.noHistory')}
            </div>
          ) : (
            written.map(c => renderRow(c))
          )
        ) : spokenDays.length === 0 ? (
          <div style={{ color: 'var(--text-muted)', fontSize: '10px', textAlign: 'center', padding: '16px 4px', lineHeight: 1.5 }}>
            {t(view === 'commands' ? 'chat.noCommandHistory' : 'chat.noVoiceHistory')}
          </div>
        ) : (
          spokenDays.map(day => <DaySection key={day.key} day={day} lang={lang} renderRow={renderRow} t={t} />)
        )}
      </div>

      {/* Resize handle (drag the right edge to widen/narrow the history panel) */}
      <div
        onPointerDown={onResizeStart}
        style={{
          position: 'absolute',
          top: 0,
          right: 0,
          width: '6px',
          height: '100%',
          cursor: 'col-resize',
          zIndex: 2,
        }}
        onMouseEnter={e => { e.currentTarget.style.background = 'color-mix(in srgb, var(--accent-violet, #7c4dff) 25%, transparent)'; tip.show(e, t('chat.resizeHistory'), 'top'); }}
        onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; tip.hide(); }}
      />

      {/* Themed delete-confirmation modal (replaces the native window.confirm) */}
      {confirmDeleteId && (
        <div
          onClick={e => { e.stopPropagation(); setConfirmDeleteId(null); }}
          onPointerDown={e => e.stopPropagation()}
          style={{
            position: 'fixed', inset: 0, zIndex: 13000,
            background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)',
              borderRadius: 14, padding: 22, width: 320, maxWidth: '86vw',
              boxShadow: '0 16px 48px rgba(0,0,0,0.55)',
              display: 'flex', flexDirection: 'column', gap: 18,
            }}
          >
            <div style={{ fontSize: 13.5, color: 'var(--text-primary)', lineHeight: 1.5 }}>
              {t('chat.deleteConfirm')}
            </div>
            {/* [LIVE-MEMORY] Forget the mirrored chronicle too — explicit opt-in,
                the memory outlives the conversation unless the human says otherwise. */}
            <label
              style={{
                display: 'flex', alignItems: 'flex-start', gap: 8, cursor: 'pointer',
                fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.45,
              }}
            >
              <input
                type="checkbox"
                checked={deleteForgetMemory}
                onChange={e => setDeleteForgetMemory(e.target.checked)}
                style={{ marginTop: 2, accentColor: 'hsla(0,70%,60%,1)', cursor: 'pointer', flexShrink: 0 }}
              />
              <span>
                {t('chat.deleteForgetMemory')}
                <span style={{ display: 'block', fontSize: 10.5, color: 'var(--text-muted)', marginTop: 2 }}>
                  {t('chat.deleteForgetMemoryHint')}
                </span>
              </span>
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                onClick={() => setConfirmDeleteId(null)}
                style={{
                  padding: '7px 16px', borderRadius: 8, cursor: 'pointer', fontSize: 12.5,
                  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >{t('chat.cancel')}</button>
              <button
                onClick={() => { const id = confirmDeleteId; setConfirmDeleteId(null); onDeleteConversation(id, deleteForgetMemory); }}
                style={{
                  padding: '7px 16px', borderRadius: 8, cursor: 'pointer', fontSize: 12.5, fontWeight: 600,
                  background: 'rgba(239,68,68,0.14)', border: '1px solid rgba(239,68,68,0.45)',
                  color: 'hsla(0,75%,68%,1)',
                }}
              >{t('chat.delete')}</button>
            </div>
          </div>
        </div>
      )}

      {/* [LIVE-MEMORY] Themed history-backfill modal (confirm → progress → result) */}
      {backfillOpen && (
        <div
          onClick={e => { e.stopPropagation(); if (!backfillRunning) setBackfillOpen(false); }}
          onPointerDown={e => e.stopPropagation()}
          style={{
            position: 'fixed', inset: 0, zIndex: 13000,
            background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)',
              borderRadius: 14, padding: 22, width: 380, maxWidth: '86vw',
              boxShadow: '0 16px 48px rgba(0,0,0,0.55)',
              display: 'flex', flexDirection: 'column', gap: 16,
            }}
          >
            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{
                width: 34, height: 34, borderRadius: 9, flexShrink: 0,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: 'rgba(56,189,248,0.12)', border: '1px solid rgba(56,189,248,0.35)',
                color: 'var(--synapse-cyan, #38bdf8)',
              }}>
                <DatabaseBackup size={17} />
              </div>
              <div style={{ flex: 1, fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>
                {t('chat.backfillTitle')}
              </div>
              {!backfillRunning && (
                <button
                  onClick={() => setBackfillOpen(false)}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 2 }}
                >
                  <XIcon size={15} />
                </button>
              )}
            </div>

            {/* Body */}
            <BackfillPhaseBody phase={backfillPhase} convCount={convList.length} result={backfillResult} error={backfillError} t={t} />

            {/* Footer */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              {backfillPhase === 'confirm' && (
                <>
                  <button
                    onClick={() => setBackfillOpen(false)}
                    style={{
                      padding: '7px 16px', borderRadius: 8, cursor: 'pointer', fontSize: 12.5,
                      background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >{t('chat.cancel')}</button>
                  <button
                    onClick={runBackfill}
                    style={{
                      padding: '7px 16px', borderRadius: 8, cursor: 'pointer', fontSize: 12.5, fontWeight: 600,
                      background: 'rgba(56,189,248,0.14)', border: '1px solid rgba(56,189,248,0.45)',
                      color: 'var(--synapse-cyan, #38bdf8)',
                    }}
                  >{t('chat.backfillRun')}</button>
                </>
              )}
              {(backfillPhase === 'done' || backfillPhase === 'error') && (
                <button
                  onClick={() => setBackfillOpen(false)}
                  style={{
                    padding: '7px 16px', borderRadius: 8, cursor: 'pointer', fontSize: 12.5,
                    background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >{t('chat.backfillClose')}</button>
              )}
            </div>
          </div>
        </div>
      )}

      {tip.node}
    </div>
  );
}

/** The width the person last settled on, when it is a width the sidebar can take. */
function readSavedWidth(): number {
  const saved = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY));
  return Number.isFinite(saved) && saved >= MIN_WIDTH && saved <= MAX_WIDTH ? saved : DEFAULT_WIDTH;
}

type Translate = ReturnType<typeof useI18n>['t'];

/**
 * Written / voice / commands: three halves of one history, each with its count.
 * Icon + count fit three abreast in the narrowest sidebar; the word is the
 * button's name and its hover tip.
 */
function HistoryTabs({ view, setView, counts, tip, t }: {
  view: HistoryView;
  setView: (next: HistoryView) => void;
  counts: Record<HistoryView, number>;
  tip: ReturnType<typeof useHoverTip>;
  t: Translate;
}): JSX.Element {
  return (
    <div role="group" style={{ display: 'flex', gap: 4, padding: '5px 6px', borderBottom: '1px solid var(--border-subtle)' }}>
      {([
        { id: 'text' as const, label: t('chat.historyWritten'), count: counts.text, Icon: MessageSquareText },
        { id: 'voice' as const, label: t('chat.historyVoice'), count: counts.voice, Icon: Mic },
        { id: 'commands' as const, label: t('chat.historyCommands'), count: counts.commands, Icon: Zap },
      ]).map(({ id, label, count, Icon }) => {
        const on = view === id;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={on}
            aria-label={`${label} ${count}`}
            onClick={() => setView(id)}
            onMouseEnter={e => tip.show(e, label, 'top')}
            onMouseLeave={() => tip.hide()}
            style={{
              flex: 1, minWidth: 0,
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4,
              padding: '3px 4px', borderRadius: 6, cursor: 'pointer',
              fontSize: '10px', fontWeight: on ? 600 : 500,
              background: on ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 16%, transparent)' : 'transparent',
              border: `1px solid ${on ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 45%, transparent)' : 'var(--border-subtle)'}`,
              color: on ? 'var(--text-primary)' : 'var(--text-muted)',
            }}
          >
            <Icon size={12} style={{ flexShrink: 0 }} />
            <span style={{ opacity: 0.8, flexShrink: 0 }}>{count}</span>
          </button>
        );
      })}
    </div>
  );
}

/** One day of the voice or command timeline: its heading, then its conversations at their time. */
function DaySection({ day, lang, renderRow, t }: {
  day: ReturnType<typeof groupByDay>[number];
  lang: ReturnType<typeof currentLang>;
  renderRow: (c: ConversationMeta, dateLabel?: string) => JSX.Element;
  t: Translate;
}): JSX.Element {
  const heading = day.key === UNKNOWN_DAY || day.dayStart === null
    ? t('chat.historyUnknownDay')
    : dayLabel(day.dayStart, Date.now(), lang);
  return (
    <section aria-label={heading}>
      <div style={{
        padding: '8px 4px 3px', fontSize: '9px', fontWeight: 600, letterSpacing: '0.4px',
        textTransform: 'uppercase', color: 'var(--text-muted)',
      }}>
        {heading}
      </div>
      {day.entries.map(e => renderRow(e.conv, timeLabel(e.at, lang)))}
    </section>
  );
}

/** The backfill modal's body for its phase: the question, the run, the counts, or the refusal. */
function BackfillPhaseBody({ phase, convCount, result, error, t }: {
  phase: 'confirm' | 'running' | 'done' | 'error';
  convCount: number;
  result: { updated: number; unchanged: number; failed: number; facts: number } | null;
  error: string;
  t: Translate;
}): JSX.Element {
  return (
    <>
      {phase === 'confirm' && (
        <>
          <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
            {t('chat.backfillConfirm')}
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            {t('chat.backfillCount').replace('{count}', String(convCount))}
          </div>
        </>
      )}
      {phase === 'running' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', fontSize: 12.5, color: 'var(--text-secondary)' }}>
          <Loader size={15} className="spin-animation" style={{ color: 'var(--synapse-cyan, #38bdf8)', flexShrink: 0 }} />
          {t('chat.backfillRunning')}
        </div>
      )}
      {phase === 'done' && result && (
        <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
          <span style={{ color: 'hsla(160,60%,55%,1)', marginRight: 6 }}>✓</span>
          {t('chat.backfillDone')
            .replace('{updated}', String(result.updated))
            .replace('{unchanged}', String(result.unchanged))
            .replace('{facts}', String(result.facts))
            .replace('{failed}', String(result.failed))}
        </div>
      )}
      {phase === 'error' && (
        <div style={{
          fontSize: 12, lineHeight: 1.5, padding: '8px 10px', borderRadius: 8,
          color: 'hsla(0,75%,68%,1)', background: 'rgba(239,68,68,0.10)',
          border: '1px solid rgba(239,68,68,0.35)', wordBreak: 'break-word',
        }}>
          {t('chat.backfillFailed').replace('{error}', error)}
        </div>
      )}
    </>
  );
}
