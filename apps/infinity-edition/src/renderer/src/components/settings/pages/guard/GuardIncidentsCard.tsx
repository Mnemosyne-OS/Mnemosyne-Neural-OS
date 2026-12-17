// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GuardIncidentsCard — what the Guard kept, and what it did with it
 * (doc 152 §7). Each incident says its time, its loudest level, whether it was
 * a rehearsal, and whether it left the machine (sent, failed with its code, or
 * not sent and why). The clip plays here; keep / delete per incident; delete
 * all asks twice and says how many.
 *
 * 2026-11-14 (sentinel-incidents): « Delete » on one incident asks twice too,
 * like « Delete all » (it erased the clip and the photos on the first click),
 * and a kept incident shows it: the accent and a tick, where « Keep » and
 * « Kept » only differed by their word.
 *
 * Three states (rule 11): loading, error, the list (or "nothing kept").
 *
 * @module settings/pages/guard/GuardIncidentsCard
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../../i18n/useI18n';
import { panelBtn, panelCard } from '../../panelStyles';
import { withGuardDeadline } from '../../../../lib/guard/guardState';
import { guardErrorText } from '../../../../lib/guard/guardMessages';

type Load = { kind: 'loading' } | { kind: 'error'; error: string } | { kind: 'ok'; list: GuardIncidentRecord[] };

const CONFIRM_MS = 10_000;

/** A kept incident: the app accent, as every chosen item of Settings. */
const keptBtn: React.CSSProperties = {
  ...panelBtn,
  color: 'var(--text-primary)',
  border: '1px solid var(--accent)',
  background: 'var(--accent-soft)',
};

/** « Delete » armed, waiting for its second click. */
const armedBtn: React.CSSProperties = { ...panelBtn, color: 'var(--accent-danger)', border: '1px solid var(--accent-danger)' };

/** The photos of one incident, read when its row is drawn (img-src allows data:). */
function IncidentPhotos({ id, count }: { id: string; count: number }) {
  const { t } = useI18n();
  const [srcs, setSrcs] = useState<(string | null)[] | null>(null);
  useEffect(() => {
    let alive = true;
    const api = window.mnemo?.guard;
    if (!api || count === 0) return;
    const files = (['photo-1.jpg', 'photo-2.jpg'] as const).slice(0, count);
    void Promise.all(files.map(async file => {
      try {
        const r = await withGuardDeadline('guard:readMedia', api.readMedia({ id, file }));
        return r.success && r.data ? r.data : null;
      } catch (err) {
        console.warn('[guard] photo unreadable:', err);
        return null;
      }
    })).then(list => { if (alive) setSrcs(list); });
    return () => { alive = false; };
  }, [id, count]);
  if (count === 0) return null;
  if (srcs === null) return <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>…</span>;
  return (
    <span style={{ display: 'flex', gap: 6, marginTop: 6 }}>
      {srcs.map((src, i) => (src
        ? <img key={i} src={src} alt={t('guard.inc.photoAlt', { n: String(i + 1) })} style={{ height: 72, borderRadius: 6, border: '1px solid var(--border-subtle)' }} />
        : <span key={i} style={{ fontSize: 12, color: 'var(--accent-warning)' }}>{t('guard.inc.photoUnreadable')}</span>))}
    </span>
  );
}

/** The CSP allows `blob:` media, not `data:`: the clip becomes a blob URL. */
function blobUrlOf(dataUrl: string): string {
  const comma = dataUrl.indexOf(',');
  const mime = /^data:([^;,]+)/.exec(dataUrl)?.[1] ?? 'application/octet-stream';
  const bin = atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: mime }));
}

function statusKey(r: GuardIncidentRecord): { key: string; vars?: Record<string, string> } {
  if (r.send) return r.send.ok ? { key: 'guard.inc.sent' } : { key: 'guard.inc.sendFailed', vars: { error: r.send.error ?? '—' } };
  if (r.notSent) return { key: `guard.inc.notSent.${r.notSent}` };
  return { key: 'guard.inc.pending' };
}

/** Reads the list; no bridge is an error the card says, not a load that never ends (rule 11). */
async function runReload(alive: { current: boolean }, setLoad: (v: Load) => void): Promise<void> {
  const api = window.mnemo?.guard;
  // No bridge is an error the card says, not a load that never ends (rule 11).
  if (!api) { setLoad({ kind: 'error', error: 'NO_BRIDGE' }); return; }
  try {
    const res = await withGuardDeadline('guard:listIncidents', api.listIncidents());
    if (!alive.current) return;
    setLoad(res.success ? { kind: 'ok', list: res.data ?? [] } : { kind: 'error', error: res.error ?? '—' });
  } catch (err) {
    if (alive.current) setLoad({ kind: 'error', error: err instanceof Error ? err.message : String(err) });
  }
}

/** What an action on the incidents reads and writes. */
interface ActionDeps {
  setActionError: (v: string | null) => void;
  setAudio: (v: { id: string; src: string } | null) => void;
  setVideo: (v: { id: string; src: string } | null) => void;
  reload: () => Promise<void>;
}

/** Keep, unkeep, delete one or all; the clips go with a delete; the list is read again. */
async function runAction(op: 'keep' | 'unkeep' | 'delete' | 'deleteAll', id: string | undefined, d: ActionDeps): Promise<void> {
  const { setActionError, setAudio, setVideo, reload } = d;
  const api = window.mnemo?.guard;
  if (!api) return;
  setActionError(null);
  try {
    const res = await withGuardDeadline('guard:incidentAction', api.incidentAction({ op, ...(id ? { id } : {}) }));
    if (!res.success) setActionError(res.error ?? '—');
  } catch (err) {
    setActionError(err instanceof Error ? err.message : String(err));
  }
  if (op !== 'keep' && op !== 'unkeep') { setAudio(null); setVideo(null); }
  await reload();
}

/** Reads one clip of an incident as a blob URL, or says why it could not. */
async function readClip(
  id: string,
  file: 'clip.wav' | 'clip.mp4' | 'clip.webm',
  setClip: (v: { id: string; src: string }) => void,
  setActionError: (v: string | null) => void,
): Promise<void> {
  const api = window.mnemo?.guard;
  if (!api) return;
  try {
    const res = await withGuardDeadline('guard:readMedia', api.readMedia({ id, file }));
    if (res.success && res.data) setClip({ id, src: blobUrlOf(res.data) });
    else setActionError(res.error ?? '—');
  } catch (err) {
    setActionError(err instanceof Error ? err.message : String(err));
  }
}

/** What the parts of the card read. */
interface IncidentsView {
  t: ReturnType<typeof useI18n>['t'];
  lang: string;
  play: (id: string) => Promise<void>;
  watch: (id: string, kind: 'mp4' | 'webm') => Promise<void>;
  act: (op: 'keep' | 'unkeep' | 'delete' | 'deleteAll', id?: string) => Promise<void>;
  keptLabel: string;
  confirmId: string | null;
  onDeleteClick: (id: string) => void;
  audio: { id: string; src: string } | null;
  video: { id: string; src: string } | null;
  confirmAll: boolean;
  onDeleteAll: () => void;
}

/** One incident: its line, its buttons, its photos, and its clip when played. */
function incidentRow(r: GuardIncidentRecord, view: IncidentsView): JSX.Element {
  const { t, lang, play, watch, act, keptLabel, confirmId, onDeleteClick, audio, video } = view;
  const st = statusKey(r);
  return (
    <li key={r.id} data-testid="guard-incident" style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 8 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 12 }}>
        <span style={{ color: 'var(--text-primary)' }}>{new Date(r.startedAt).toLocaleString(lang)}</span>
        <span style={{ color: 'var(--text-secondary)' }}>{t('guard.inc.peak', { db: r.peakDb.toFixed(1) })}</span>
        {r.rehearsal && <span style={{ color: 'var(--text-muted)' }}>{t('guard.inc.rehearsal')}</span>}
        {r.source && r.source !== 'sound' && <span style={{ color: 'var(--text-secondary)' }}>{t(`guard.screen.source.${r.source}`)}</span>}
        {r.videoNote && <span style={{ color: 'var(--accent-warning)' }}>{t('guard.inc.videoNote', { why: r.videoNote })}</span>}
        <span style={{ color: r.send && !r.send.ok ? 'var(--accent-warning)' : 'var(--text-muted)' }}>{t(st.key, st.vars)}</span>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
        {r.clipMs > 0
          ? <button type="button" style={panelBtn} onClick={() => { void play(r.id); }}>{t('guard.inc.play')}</button>
          : <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('guard.inc.noClip')}</span>}
        {r.video && (
          <button type="button" style={panelBtn} data-testid="guard-incident-video" onClick={() => { if (r.video) void watch(r.id, r.video); }}>{t('guard.inc.watchVideo')}</button>
        )}
        <button type="button" style={r.keep ? keptBtn : panelBtn} aria-pressed={r.keep} onClick={() => { void act(r.keep ? 'unkeep' : 'keep', r.id); }}>
          {r.keep && <span aria-hidden style={{ marginRight: 4 }}>✓</span>}
          {r.keep ? keptLabel : t('guard.inc.keep')}
        </button>
        <button type="button" style={confirmId === r.id ? armedBtn : panelBtn} onClick={() => onDeleteClick(r.id)}>
          {confirmId === r.id ? t('guard.deleteOneConfirm') : t('guard.inc.delete')}
        </button>
      </div>
      <IncidentPhotos id={r.id} count={r.photos} />
      {audio?.id === r.id && <audio controls autoPlay src={audio.src} style={{ marginTop: 6, width: '100%' }} />}
      {video?.id === r.id && <video controls autoPlay src={video.src} style={{ marginTop: 6, width: '100%', maxHeight: 320, borderRadius: 6 }} />}
    </li>
  );
}

/** The list, and « Delete all » with its count. */
function listBlock(list: GuardIncidentRecord[], view: IncidentsView): JSX.Element {
  const { t, confirmAll, onDeleteAll } = view;
  return (
    <>
      <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 10px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        {list.map(r => incidentRow(r, view))}
      </ul>
      <button
        type="button"
        style={{ ...panelBtn, color: confirmAll ? 'var(--accent-danger)' : panelBtn.color }}
        onClick={onDeleteAll}
      >
        {confirmAll ? t('guard.inc.deleteAllConfirm', { n: String(list.length) }) : t('guard.inc.deleteAll')}
      </button>
    </>
  );
}

export default function GuardIncidentsCard({ refreshKey, onListed }: {
  refreshKey: unknown;
  /**
   * How many incidents the list holds once read, `null` when it could not be
   * read. The page's dot and status line need it: main's count since the
   * arming never goes down, so it outlives « Delete all ».
   */
  onListed?: (count: number | null) => void;
}) {
  const { t, lang } = useI18n();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [audio, setAudio] = useState<{ id: string; src: string } | null>(null);
  const [video, setVideo] = useState<{ id: string; src: string } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The one incident whose « Delete » is armed, and the timer that disarms it.
  // Same delay as « Delete all », so the card has one rhythm.
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const rowTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (confirmTimer.current) clearTimeout(confirmTimer.current);
      if (rowTimer.current) clearTimeout(rowTimer.current);
    };
  }, []);

  // Each clip URL is released when replaced or when the card goes away.
  useEffect(() => {
    const src = audio?.src;
    return () => {
      if (src) URL.revokeObjectURL(src);
    };
  }, [audio]);
  useEffect(() => {
    const src = video?.src;
    return () => {
      if (src) URL.revokeObjectURL(src);
    };
  }, [video]);

  const reload = useCallback(() => runReload(alive, setLoad), []);

  useEffect(() => { void reload(); }, [reload, refreshKey]);

  // Said to the page each time the list is read (or fails to be).
  useEffect(() => {
    if (load.kind === 'loading') return;
    onListed?.(load.kind === 'ok' ? load.list.length : null);
  }, [load, onListed]);

  const act = (op: 'keep' | 'unkeep' | 'delete' | 'deleteAll', id?: string): Promise<void> =>
    runAction(op, id, { setActionError, setAudio, setVideo, reload });

  /** First click arms this incident's « Delete », the second (within CONFIRM_MS) deletes it. */
  const onDeleteClick = (id: string): void => {
    if (confirmId !== id) {
      setConfirmId(id);
      if (rowTimer.current) clearTimeout(rowTimer.current);
      rowTimer.current = setTimeout(() => setConfirmId(null), CONFIRM_MS);
      return;
    }
    if (rowTimer.current) clearTimeout(rowTimer.current);
    rowTimer.current = null;
    setConfirmId(null);
    void act('delete', id);
  };

  // The tick is drawn here: the word carries none in any language (the German
  // one did, « Behalten ✓ », until 2026-11-14).
  const keptLabel = t('guard.inc.kept');

  const play = (id: string): Promise<void> => readClip(id, 'clip.wav', setAudio, setActionError);

  /** The incident's video clip (doc 152 §21.5), as a blob URL like the sound. */
  const watch = (id: string, kind: 'mp4' | 'webm'): Promise<void> =>
    readClip(id, kind === 'mp4' ? 'clip.mp4' : 'clip.webm', setVideo, setActionError);

  /** First click arms « Delete all », the second (within CONFIRM_MS) deletes every incident. */
  const onDeleteAll = (): void => {
    if (!confirmAll) {
      setConfirmAll(true);
      if (confirmTimer.current) clearTimeout(confirmTimer.current);
      confirmTimer.current = setTimeout(() => setConfirmAll(false), CONFIRM_MS);
      return;
    }
    setConfirmAll(false);
    void act('deleteAll');
  };

  const view: IncidentsView = { t, lang, play, watch, act, keptLabel, confirmId, onDeleteClick, audio, video, confirmAll, onDeleteAll };

  return (
    <div style={{ ...panelCard, gridColumn: '1 / -1' }} data-testid="guard-incidents">
      <div style={{ fontSize: 13, color: 'var(--text-primary)', marginBottom: 4 }}>{t('guard.inc.title')}</div>
      <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '0 0 10px' }}>{t('guard.inc.telegramCopy')}</p>

      {load.kind === 'loading' && <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>…</p>}
      {load.kind === 'error' && (
        <p role="alert" style={{ fontSize: 12, color: 'var(--accent-warning)' }}>{t('guard.inc.loadError', { error: guardErrorText(load.error, t) })}</p>
      )}
      {load.kind === 'ok' && load.list.length === 0 && (
        <p style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{t('guard.inc.empty')}</p>
      )}
      {actionError && <p role="alert" style={{ fontSize: 12, color: 'var(--accent-warning)' }}>{actionError}</p>}

      {load.kind === 'ok' && load.list.length > 0 && listBlock(load.list, view)}
    </div>
  );
}
