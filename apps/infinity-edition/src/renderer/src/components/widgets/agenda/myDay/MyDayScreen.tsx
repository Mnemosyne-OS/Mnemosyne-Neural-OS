// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MyDayScreen — the My Day screen (doc 282): a full view above the board, made
 * of the modules the person chose, with the days before it one arrow away.
 *
 * - « Ma journée » is the morning briefing (`buildBriefing`, doc 154 lot 3),
 *   composed HERE from the stores as they read now. This file itself calls no
 *   model and no web (`briefingNoModel.drift.test.ts` reads its text): the
 *   watch is read by main, and the model passes are judgeRun's, started by a
 *   click on a module and confirmed with what they will call.
 * - The other modules read main's store (myDayClient) and the cockpit.
 * - Today is frozen into a file as it is shown (doc 282 §7); ‹ reads the days
 *   before, never recomputed.
 * - « New » is « since the last visit »: the previous visit is read once when
 *   the screen opens, then this opening becomes the last visit.
 *
 * Échap, ✕ or a click on the empty area closes; « Écouter » asks the canvas to
 * read the briefing with the orb's voice (lib/briefingSpeech).
 *
 * @module widgets/agenda/myDay/MyDayScreen
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ListChecks, Plus, Rss, Volume2, X } from 'lucide-react';
import { ErrorBoundary } from '../../../ui/ErrorBoundary';
import CostLine from '../../../model/CostLine';
import { useI18n } from '../../../../i18n/useI18n';
import { useAgendaStore } from '../agendaStore';
import { useTodoStore } from '../../todo/todoStore';
import { useCockpit } from '../../../canvas/cockpit/cockpitStore';
import { buildBriefing, type BriefingInput } from '../briefingModel';
import { STORE_WAIT_MS, storeRead } from '../useMorningBriefing';
import { readBoard, readMail } from '../briefingPublish';
import { useBriefingStatus } from '../briefingStatus';
import { useMasonryGrid } from './useMasonryGrid';
import { requestBriefingSpeech } from '../../../../lib/briefingSpeech';
import { openAgendaWidget, openTodoWidget } from '../../../../lib/plannerDeepLink';
import { withIpcTimeout } from '../../../../lib/ipcTimeout';
import type { AgendaEvent } from '../agendaShared';
import { dayKey, type TodoData } from '../../todo/todoShared';
import type { FrozenDay, FrozenModule, KeptItem, MyDayModule } from '../../../../../../shared/myDay/myDayTypes';
import { readMyDayClient, reloadFeeds, reloadState, saveModules, saveSettings, setLiked, useMyDayClient } from './myDayClient';
import { addFavorite, removeFavorite, type FavVault } from './favorites';
import { articlesOf, groupHeadlines, proposeTopics } from './watchModel';
import { JUDGE_BATCH, orderByVerdict } from './judgeModel';
import { JUDGE_MAX, RETAIN_GROUPS, creditRefusalOfPass, runJudge, runRetain } from './judgeRun';
import SourcesPanel from './SourcesPanel';
import { patchWatchDay, seedFromFrozen, useWatchDay } from './watchDay';
import BriefingModule from './BriefingModule';
import WatchModule, { type Gestures } from './WatchModule';
import RetainModule from './RetainModule';
import { AppCardModule, FavoritesModule } from './BoardModules';
import { FilmsModule, NewsletterModule } from './LocalModules';
import AddModuleDialog from './AddModuleDialog';
import { FrozenDayView, VaultPick } from './DayParts';
import type { FrameActions } from './ModuleFrame';
import { moveModule } from './myDayModel';
import { BetaNoticeBadge, BetaNoticeDialog } from '../../../ui/BetaNotice';
import './myDay.css';

/** The clock the screen reads its day with; appointments past their end leave the list. */
const CLOCK_MS = 60_000;
/** Today is written this long after the last change it shows. */
const FREEZE_AFTER_MS = 2_500;

type MailState = { status: 'loading' } | { status: 'done'; read: BriefingInput['mail'] };

/**
 * @param onClose Called by ✕, Échap, a click on the empty area, and a section link.
 * @param now     Test seam for the clock.
 */
export default function MyDayScreen({ onClose, now: nowSeam }: { onClose: () => void; now?: () => number }) {
  const { t, lang } = useI18n();
  const agenda = useAgendaStore();
  const todo = useTodoStore();
  // Re-renders when a card on the board changes: agents waiting, MnemoClima, app cards.
  useCockpit();
  const client = useMyDayClient();
  const nowFn = nowSeam ?? Date.now;
  const [now, setNow] = useState(nowFn);
  const openedAt = useRef(now);
  const [mail, setMail] = useState<MailState>({ status: 'loading' });
  const [viewDay, setViewDay] = useState<string | null>(null);
  const [frozen, setFrozen] = useState<FrozenDay | null | 'reading' | { error: string }>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'judge' | 'retain' | null>(null);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [days, setDays] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [topicsOpen, setTopicsOpen] = useState(false);
  const [pendingStar, setPendingStar] = useState<Omit<KeptItem, 'at'> | null>(null);
  const [pickVaultOnly, setPickVaultOnly] = useState(false);
  const [betaOpen, setBetaOpen] = useState(false);
  const closeBeta = useCallback(() => setBetaOpen(false), []);
  const dialogOpenRef = useRef(false);
  const closeDialogsRef = useRef<() => void>(() => {});
  const [gestureError, setGestureError] = useState<string | null>(null);
  const previousVisit = useRef<string | null | undefined>(undefined);
  const masonryRef = useMasonryGrid();
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  // Read by the mount-only day listing: a language change must not list the days again.
  const tRef = useRef(t);
  tRef.current = t;

  const today = dayKey(now);
  const state = client.state.status === 'ready' ? client.state.data : null;
  const feeds = client.feeds.status === 'ready' ? client.feeds.data : null;
  const watch = useWatchDay(today);

  useEffect(() => {
    const id = window.setInterval(() => setNow(nowFn()), CLOCK_MS);
    return () => window.clearInterval(id);
  }, [nowFn]);

  // The inbox is read once per opening: one IMAP connection, never one per render.
  useEffect(function readInbox() {
    let alive = true;
    readMail()
      .then((read) => { if (alive) setMail({ status: 'done', read }); })
      .catch((err: unknown) => {
        console.warn('[MY-DAY] inbox not read:', err instanceof Error ? err.message : err);
        if (alive) setMail({ status: 'done', read: { status: 'unread' } });
      });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      // A dialog open on the screen closes first; Échap again closes the screen.
      if (dialogOpenRef.current) { closeDialogsRef.current(); return; }
      onCloseRef.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  // The previous visit, fixed during the render that first has the state (an
  // effect would set it after that render, and nothing would draw « new » until
  // something else moved); then this opening is written as the last visit.
  if (state && previousVisit.current === undefined) previousVisit.current = state.settings.lastVisitAt;
  const visitSaved = useRef(false);
  useEffect(function saveVisit() {
    if (!state || visitSaved.current) return;
    visitSaved.current = true;
    void saveSettings({ lastVisitAt: new Date(openedAt.current).toISOString() });
  }, [state]);

  // The days that have a file, and today's results restored from today's file.
  useEffect(function readDaysAndToday() {
    let alive = true;
    withIpcTimeout(window.mnemo.myDay.listDays(), 'myDay.listDays')
      .then((res) => {
        if (!alive) return;
        if (res?.success && res.data) setDays(res.data);
        else setNotice(tRef.current('myDay.day.listError', { error: res?.error ?? 'NO_ANSWER' }));
      })
      .catch((err: unknown) => {
        console.warn('[MY-DAY] days not listed:', err instanceof Error ? err.message : err);
        if (alive) setNotice(tRef.current('myDay.day.listError', { error: err instanceof Error ? err.message : String(err) }));
      });
    withIpcTimeout(window.mnemo.myDay.readDay(dayKey(openedAt.current)), 'myDay.readDay')
      .then((res) => { if (alive && res?.success && res.data) seedFromFrozen(res.data); })
      .catch((err: unknown) => console.warn('[MY-DAY] today not read back:', err instanceof Error ? err.message : err));
    return () => { alive = false; };
  }, []);

  // A past day, read from its file.
  useEffect(function readPastDay() {
    if (!viewDay) { setFrozen(null); return; }
    let alive = true;
    setFrozen('reading');
    withIpcTimeout(window.mnemo.myDay.readDay(viewDay), 'myDay.readDay')
      .then((res) => {
        if (!alive) return;
        // « Not opened that day » and « its file is broken » are two answers.
        if (res?.success) setFrozen(res.data ?? null);
        else setFrozen({ error: res?.error ?? 'NO_ANSWER' });
      })
      .catch((err: unknown) => {
        console.warn('[MY-DAY] day not read:', err instanceof Error ? err.message : err);
        if (alive) setFrozen({ error: err instanceof Error ? err.message : String(err) });
      });
    return () => { alive = false; };
  }, [viewDay]);

  // ── Freezing today ─────────────────────────────────────────────────────────
  const reported = useRef(new Map<string, FrozenModule>());
  const freezeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const orderRef = useRef<string[]>([]);
  /**
   * The day the reported modules belong to. A screen left open past midnight
   * wrote the new day's modules into the day it was opened (cold review,
   * 2026-12-01): the turn of the day now flushes the old day first, then the
   * new one is written to its own file.
   */
  const freezeDay = useRef(dayKey(openedAt.current));
  const flush = useCallback(function flushImpl() {
    if (freezeTimer.current) { clearTimeout(freezeTimer.current); freezeTimer.current = null; }
    const modules = orderRef.current.map((id) => reported.current.get(id)).filter((m): m is FrozenModule => !!m);
    if (modules.length === 0) return;
    const day = freezeDay.current;
    withIpcTimeout(window.mnemo.myDay.writeDay({ day, snapshot: { modules } }), 'myDay.writeDay')
      .then((res) => {
        if (!res?.success) console.warn('[MY-DAY] day not written:', day, res?.error);
        else setDays((d) => (d.includes(day) ? d : [day, ...d].sort().reverse()));
      })
      .catch((err: unknown) => console.warn('[MY-DAY] day not written:', day, err instanceof Error ? err.message : err));
  }, []);
  useEffect(function rollDay() {
    if (freezeDay.current === today) return;
    flush();
    reported.current.clear();
    freezeDay.current = today;
  }, [today, flush]);
  const report = useCallback(function reportImpl(m: FrozenModule) {
    reported.current.set(m.id, m);
    if (freezeTimer.current) clearTimeout(freezeTimer.current);
    freezeTimer.current = setTimeout(flush, FREEZE_AFTER_MS);
  }, [flush]);
  useEffect(() => () => flush(), [flush]);

  // ── The briefing (lot 1) ───────────────────────────────────────────────────
  // A store still loading after STORE_WAIT_MS is said as unread, never as empty
  // and never as « loading » for ever (the briefing hook's own rule).
  const waitedEnough = now - openedAt.current >= STORE_WAIT_MS;
  const agendaRead = storeRead<readonly AgendaEvent[]>(agenda.status, agenda.data.events) ?? (waitedEnough ? { status: 'unread' as const } : null);
  const todoRead = storeRead<TodoData>(todo.status, todo.data) ?? (waitedEnough ? { status: 'unread' as const } : null);
  const mailRead = mail.status === 'done' ? mail.read : null;
  const briefing = agendaRead && todoRead
    ? buildBriefing({ now, lang, agenda: agendaRead, todo: todoRead, ...readBoard(), ...(mailRead ? { mail: mailRead } : {}) }, t)
    : null;
  const status = useBriefingStatus(today);
  const dateLine = new Date(viewDay ? `${viewDay}T12:00:00` : now).toLocaleDateString(lang, { weekday: 'long', day: 'numeric', month: 'long' });

  const go = (target: 'agenda' | 'todo') => {
    if (target === 'agenda') openAgendaWidget();
    else openTodoWidget(undefined, 'today');
    onCloseRef.current();
  };

  // ── The watch ──────────────────────────────────────────────────────────────
  const groups = useMemo(
    () => (feeds ? orderByVerdict(groupHeadlines(articlesOf(feeds.sources, feeds.items, ['rss', 'hn-algolia']), now), watch.verdicts) : []),
    [feeds, now, watch.verdicts],
  );
  const subjects = state?.settings.subjects;
  const topics = useMemo(() => subjects ?? [], [subjects]);

  const judged = groups.slice(0, JUDGE_MAX);
  const judge = async () => {
    setConfirm(null);
    if (topics.length === 0 || groups.length === 0) return;
    patchWatchDay(today, { running: 'judge', error: null, credit: null });
    try {
      const res = await runJudge(judged, topics);
      patchWatchDay(today, {
        verdicts: res.verdicts, judgeCost: res.cost, running: null,
        credit: res.credit ? { pass: 'judge', reason: res.credit } : null,
      });
    } catch (err) {
      patchWatchDay(today, { running: null, error: t('myDay.judge.failed', { error: err instanceof Error ? err.message : String(err) }) });
    }
  };
  const retain = async () => {
    setConfirm(null);
    if (groups.length === 0) return;
    patchWatchDay(today, { running: 'retain', error: null, credit: null });
    try {
      const res = await runRetain(groups, lang);
      patchWatchDay(today, { retain: res.points, withheld: res.withheld, retainCost: res.cost, running: null });
    } catch (err) {
      const credit = creditRefusalOfPass(err);
      patchWatchDay(today, {
        running: null,
        error: t('myDay.retain.failed', { error: err instanceof Error ? err.message : String(err) }),
        credit: credit ? { pass: 'retain', reason: credit } : null,
      });
    }
  };

  // ── Gestures: ♡ and ★ ──────────────────────────────────────────────────────
  const liked = useMemo(() => new Set((state?.likes ?? []).map((l) => l.key)), [state?.likes]);
  const starred = useMemo(() => new Set((state?.favorites ?? []).map((f) => f.key)), [state?.favorites]);
  const starWith = useCallback(async function starWithImpl(item: Omit<KeptItem, 'at'>, vault: FavVault) {
    const err = await addFavorite(item, vault, lang, t, nowFn());
    setGestureError(err ? t('myDay.fav.failed', { error: err }) : null);
    await reloadState();
  }, [lang, t, nowFn]);
  const gestures: Gestures = useMemo(() => ({
    liked, starred,
    like: (item, on) => { void setLiked(item, on).then((err) => setGestureError(err ? t('myDay.likeFailed', { error: err }) : null)); },
    star: (item, on) => {
      if (!on) {
        void removeFavorite(item.key).then(async (err) => { setGestureError(err ? t('myDay.fav.failed', { error: err }) : null); await reloadState(); });
        return;
      }
      const s = state?.settings;
      if (s?.favVaultId && s.favVaultName) void starWith(item, { workspaceId: s.favVaultId, name: s.favVaultName, protection: null });
      else setPendingStar(item);
    },
  }), [liked, starred, state?.settings, starWith, t]);

  // ── Modules ────────────────────────────────────────────────────────────────
  const modules = state?.modules ?? [];
  const visible = modules.filter((m) => !m.hidden);
  const hidden = modules.filter((m) => m.hidden);
  orderRef.current = visible.map((m) => m.id);

  const save = (next: MyDayModule[]) => {
    void saveModules(next).then((err) => setNotice(err ? t('myDay.saveFailed', { error: err }) : null));
  };
  /** Removing a watch module also removes its source when no other module reads it. */
  const removeModule = (m: MyDayModule) => {
    const rest = modules.filter((x) => x.id !== m.id);
    save(rest);
    const src = m.config.sourceId;
    if (src && !rest.some((x) => x.config.sourceId === src)) {
      void withIpcTimeout(window.mnemo.myDay.feedRemove(src), 'myDay.feedRemove')
        .then((res) => { if (!res?.success) setNotice(t('myDay.feedSources.removeFailed', { error: res?.error ?? 'NO_ANSWER' })); else void reloadFeeds(); })
        .catch((err: unknown) => setNotice(t('myDay.feedSources.removeFailed', { error: err instanceof Error ? err.message : String(err) })));
    }
  };

  const frameFor = (m: MyDayModule): FrameActions => ({
    move: (dir) => {
      const i = modules.findIndex((x) => x.id === m.id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= modules.length) return;
      const next = [...modules];
      const a = next[i];
      const b = next[j];
      if (!a || !b) return;
      next[i] = b;
      next[j] = a;
      save(next);
    },
    dropFrom: (fromId) => { const next = moveModule(modules, fromId, m.id); if (next) save(next); },
    patch: (p) => { save(modules.map((x) => (x.id === m.id ? { ...x, ...p } : x))); },
    remove: () => removeModule(m),
  });

  const renderModule = (m: MyDayModule, i: number) => {
    const common = { module: m, frame: frameFor(m), first: i === 0, last: i === visible.length - 1, report };
    switch (m.type) {
      case 'briefing':
        return <BriefingModule key={m.id} {...common} briefing={briefing} mailLoading={mail.status === 'loading'} go={go} />;
      case 'feed': case 'hf': case 'models': case 'headlines':
        if (!feeds) return <ModulePlaceholder key={m.id} m={m} error={client.feeds.status === 'error' ? client.feeds.error : null} />;
        return (
          <WatchModule key={m.id} {...common} feeds={feeds} lastVisitAt={previousVisit.current ?? null} day={today} now={now}
            gestures={gestures} topicsCount={topics.length}
            onRefresh={(ids) => {
              void withIpcTimeout(window.mnemo.myDay.feedRefresh(ids), 'myDay.feedRefresh', 180_000)
                .then((res) => setNotice(res?.success ? null : t('myDay.refreshFailed', { error: res?.error ?? 'NO_ANSWER' })))
                .catch((err: unknown) => setNotice(t('myDay.refreshFailed', { error: err instanceof Error ? err.message : String(err) })));
            }}
            judgedCount={judged.length}
            onJudge={m.type === 'headlines' && topics.length > 0 ? () => setConfirm('judge') : undefined} />
        );
      case 'retain':
        return <RetainModule key={m.id} {...common} day={today} groups={groups} onWrite={() => setConfirm('retain')} />;
      case 'appCard':
        return <AppCardModule key={m.id} {...common} />;
      case 'favorites':
        return (
          <FavoritesModule key={m.id} {...common} favorites={state?.favorites ?? []} vaultName={state?.settings.favVaultName ?? null}
            onChangeVault={() => setPickVaultOnly(true)}
            onUnstar={(key) => gestures.star({ key, title: '', source: '' }, false)} />
        );
      case 'films':
        return <FilmsModule key={m.id} {...common} />;
      case 'newsletter':
        return <NewsletterModule key={m.id} {...common} gestures={gestures} />;
    }
  };

  // ── Day navigation ─────────────────────────────────────────────────────────
  const shownDay = viewDay ?? today;
  const older = days.filter((d) => d < shownDay).sort().reverse()[0] ?? null;
  const newer = viewDay ? (days.filter((d) => d > viewDay && d < today).sort()[0] ?? null) : null;
  /** Calendar days between the day shown and the next one that has a file: the arrow jumped them (doc 282 §7.1). */
  const skipped = viewDay ? Math.max(0, Math.round((Date.parse(`${newer ?? today}T12:00:00`) - Date.parse(`${viewDay}T12:00:00`)) / 86_400_000) - 1) : 0;
  dialogOpenRef.current = betaOpen || adding || !!pendingStar || pickVaultOnly || confirm !== null;
  closeDialogsRef.current = () => { setBetaOpen(false); setAdding(false); setPendingStar(null); setPickVaultOnly(false); setConfirm(null); };

  const proposals = useMemo(() => proposeTopics(state?.likes ?? [], topics, now), [state?.likes, topics, now]);
  const confirmCost = confirm === 'judge' ? watch.judgeCost : watch.retainCost;

  return (
    <div
      className="my-day"
      role="dialog"
      aria-modal="true"
      aria-label={t('myDay.title')}
      data-testid="my-day"
      onClick={(e) => { if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.myDayEmpty !== undefined) onCloseRef.current(); }}
    >
      <header className="my-day-bar" data-my-day-empty="">
        <button type="button" className="my-day-icon-btn" disabled={!older} aria-label={t('myDay.day.before')} title={t('myDay.day.before')}
          data-testid="my-day-prev" onClick={() => setViewDay(older)}>
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
        <div className="my-day-heading" data-my-day-empty="">
          <h1 className="my-day-title">
            {t('myDay.title')} · {dateLine}{' '}
            <BetaNoticeBadge onOpen={() => setBetaOpen(true)} />
          </h1>
          {betaOpen && <BetaNoticeDialog feature={t('myDay.title')} onClose={closeBeta} />}
          {viewDay && frozen && frozen !== 'reading' && !('error' in frozen) && (
            <span className="my-day-status" data-testid="my-day-seen-at">
              {t('myDay.day.seenAt', { time: new Date(frozen.writtenAt).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' }) })}
            </span>
          )}
          {!viewDay && status && <span className="my-day-status" data-testid="my-day-status">{status}</span>}
        </div>
        <button type="button" className="my-day-icon-btn" disabled={!viewDay} aria-label={t('myDay.day.after')} title={t('myDay.day.after')}
          data-testid="my-day-next" onClick={() => setViewDay(newer)}>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
        {!viewDay && (
          <>
            <button type="button" className="my-day-icon-btn" aria-pressed={topicsOpen} aria-label={t('myDay.topics.title')} title={t('myDay.topics.title')}
              data-testid="my-day-topics-open" onClick={() => setTopicsOpen((v) => !v)}>
              <ListChecks size={18} aria-hidden="true" />
            </button>
            <button type="button" className="my-day-icon-btn" aria-pressed={sourcesOpen} aria-label={t('myDay.feedSources.title')} title={t('myDay.feedSources.title')}
              data-testid="my-day-sources-open" onClick={() => setSourcesOpen((v) => !v)}>
              <Rss size={18} aria-hidden="true" />
            </button>
            <button type="button" className="my-day-icon-btn" aria-label={t('myDay.add.title')} title={t('myDay.add.title')}
              data-testid="my-day-add-open" disabled={!state} onClick={() => setAdding(true)}>
              <Plus size={18} aria-hidden="true" />
            </button>
            {briefing && (
              <button type="button" className="my-day-btn" data-testid="my-day-listen" onClick={() => requestBriefingSpeech(briefing.day)}>
                <Volume2 size={16} aria-hidden="true" /> {t('briefing.listen')}
              </button>
            )}
          </>
        )}
        <button ref={closeRef} type="button" className="my-day-close" data-testid="my-day-close" onClick={() => onCloseRef.current()} aria-label={t('myDay.close')} title={t('myDay.close')}>
          <X size={16} aria-hidden="true" />
        </button>
      </header>
      <div className="my-day-body" data-my-day-empty="">
        {gestureError && <p className="my-day-error" role="alert" data-testid="my-day-gesture-error">{gestureError}</p>}
        {notice && <p className="my-day-error" role="alert" data-testid="my-day-notice">{notice}</p>}
        {confirm && !viewDay && (
          <div className="my-day-card my-day-card-full my-day-confirm" data-testid="my-day-confirm">
            <p className="my-day-item" style={{ margin: 0 }}>
              {confirm === 'judge'
                ? t('myDay.pass.judge', { subjects: judged.length, calls: Math.ceil(judged.length / JUDGE_BATCH) })
                : t('myDay.pass.retain', { subjects: Math.min(groups.length, RETAIN_GROUPS) })}
              {' '}{t('myDay.pass.cost')}
            </p>
            {confirmCost && (
              <CostLine cost={confirmCost} testId="my-day-confirm-last-cost" />
            )}
            <div className="my-day-dialog-actions">
              <button type="button" className="my-day-link" onClick={() => setConfirm(null)}>{t('myDay.pass.cancel')}</button>
              <button type="button" className="my-day-btn" data-testid="my-day-confirm-run"
                onClick={() => { if (confirm === 'judge') void judge(); else void retain(); }}>{t('myDay.pass.run')}</button>
            </div>
          </div>
        )}
        {viewDay ? (
          frozen === 'reading' ? <p className="my-day-note">{t('myDay.reading')}</p>
            : frozen && 'error' in frozen ? <p className="my-day-error" data-testid="my-day-day-error">{t('myDay.day.unreadable', { error: frozen.error })}</p>
              : frozen ? (
                <>
                  {skipped > 0 && <p className="my-day-more" data-testid="my-day-skipped">{t('myDay.day.skipped', { count: skipped })}</p>}
                  <FrozenDayView day={frozen} starred={starred} onStar={gestures.star} />
                </>
              )
                : <p className="my-day-note" data-testid="my-day-no-day">{t('myDay.day.none')}</p>
        ) : (
          <>
            {topicsOpen && state && (
              <TopicsEditor topics={topics} proposals={proposals} onSave={(subjects) => { void saveSettings({ subjects }); }} />
            )}
            {client.state.status === 'error' && <p className="my-day-error" data-testid="my-day-state-error">{t('myDay.stateError', { error: client.state.error })}</p>}
            {client.state.status === 'loading' && <p className="my-day-note">{t('myDay.loading')}</p>}
            <div className="my-day-grid" data-my-day-empty="" ref={masonryRef}>
              {visible.map((m, i) => (
                <ErrorBoundary key={m.id} fallbackLabel={`MyDay:${m.type}`} surface={`myDay:${m.type}`}>
                  {renderModule(m, i)}
                </ErrorBoundary>
              ))}
            </div>
            {sourcesOpen && feeds && <SourcesPanel feeds={feeds} onError={setNotice} />}
            {state && visible.length === 0 && <p className="my-day-note" data-testid="my-day-no-module">{t('myDay.noModule')}</p>}
            {hidden.length > 0 && (
              <p className="my-day-more" data-testid="my-day-hidden">
                {t('myDay.hidden')}{' '}
                {hidden.map((m) => (
                  <button key={m.id} type="button" className="my-day-link" onClick={() => frameFor(m).patch({ hidden: false })}>{t(`myDay.mod.${m.type}`)}</button>
                ))}
              </p>
            )}
          </>
        )}
      </div>
      {adding && state && (
        <AddModuleDialog modules={modules} feeds={feeds} onClose={() => setAdding(false)}
          onAdd={async (m) => {
            const err = await saveModules([...readModules(), m]);
            if (err) throw new Error(err);
          }} />
      )}
      {(pendingStar || pickVaultOnly) && (
        <VaultPick onClose={() => { setPendingStar(null); setPickVaultOnly(false); }} onPick={(v) => {
          const item = pendingStar;
          setPendingStar(null);
          setPickVaultOnly(false);
          void saveSettings({ favVaultId: v.workspaceId, favVaultName: v.name }).then(async (err) => {
            if (err) { setNotice(t('myDay.saveFailed', { error: err })); return; }
            await reloadState();
            if (item) await starWith(item, v);
          });
        }} />
      )}
    </div>
  );
}

/** The modules as they are now in the client: an add made from the dialog sees the one before it. */
function readModules(): MyDayModule[] {
  const s = readMyDayClient().state;
  return s.status === 'ready' ? s.data.modules : [];
}

function ModulePlaceholder({ m, error }: { m: MyDayModule; error: string | null }) {
  const { t } = useI18n();
  return (
    <section className={`my-day-card${m.width === 'full' ? ' my-day-card-full' : ''}`} data-testid={`my-day-module-${m.id}`}>
      <header className="my-day-card-head"><h2 className="my-day-source">{t(`myDay.mod.${m.type}`)}</h2></header>
      {error ? <p className="my-day-error">{t('myDay.feedsError', { error })}</p> : <p className="my-day-note">{t('myDay.reading')}</p>}
    </section>
  );
}

/** « Mes sujets »: one per line, in the person's words, and the ones the likes propose. */
function TopicsEditor({ topics, proposals, onSave }: { topics: readonly string[]; proposals: readonly string[]; onSave: (t: string[]) => void }) {
  const { t } = useI18n();
  const [text, setText] = useState(topics.join('\n'));
  const lines = () => text.split('\n').map((s) => s.trim()).filter(Boolean);
  return (
    <section className="my-day-card my-day-card-full" data-testid="my-day-topics">
      <header className="my-day-card-head"><h2 className="my-day-source">{t('myDay.topics.title')}</h2></header>
      <textarea className="my-day-input my-day-textarea" rows={4} value={text} onChange={(e) => setText(e.target.value)}
        placeholder={t('myDay.topics.placeholder')} data-testid="my-day-topics-text" />
      {proposals.length > 0 && (
        <p className="my-day-more" data-testid="my-day-topics-proposed">
          {t('myDay.topics.proposed')}{' '}
          {proposals.map((p) => (
            <button key={p} type="button" className="my-day-link" onClick={() => setText((x) => (x.trim() ? `${x.trim()}\n${p}` : p))}>{p}</button>
          ))}
        </p>
      )}
      <div className="my-day-dialog-actions">
        <button type="button" className="my-day-btn" data-testid="my-day-topics-save" onClick={() => onSave(lines())}>{t('myDay.topics.save')}</button>
      </div>
    </section>
  );
}
