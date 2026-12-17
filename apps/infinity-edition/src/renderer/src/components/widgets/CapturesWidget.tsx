// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CapturesWidget — the Captures window (doc 220 §8): the annotated screen
 * captures the person prepared for coding agents.
 *
 *  - Bar: Capture (same as the hotkey), the hotkey and whether the OS gave it
 *    to us, the status filter, `?` for the floating card of shortcuts.
 *  - Left the folders, centre the tiles (marked picture, newest first),
 *    right the capture opened: comments editable, folder, agent, status, bin.
 *  - Far view: the burst (CapturesFar).
 *  - A save in the veil or an agent reading arrives as `captures:changed`:
 *    the window re-reads, no poll. Every call has a 15 s deadline.
 *
 * @module widgets/CapturesWidget
 */
import { useMemo, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { Camera, Copy, Keyboard, Trash2 } from 'lucide-react';
import WidgetShell, { type WidgetShellProps } from './WidgetShell';
import { useI18n } from '../../i18n/useI18n';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { mediaUrl, thumbUrl } from './explorer/explorerView';
import CaptureShortcutsCard from '../captures/CaptureShortcutsCard';
import { acceleratorTokens } from '../captures/captureVeilModel';
import CapturesFar from './captures/CapturesFar';
import { filterCaptures, folderLabel, headlineOf, picturePath, rewindWhy, whenOf, type CaptureItem, type StatusFilter } from './captures/capturesModel';
import { errorOf, useCaptureList, useKeyAndShortcut, useOfferedAgents, useRewindState, type Load } from './captures/useCapturesWindow';
import './captures/captures.css';
import type { CapturePatch, FolderSummary } from '../../../../shared/types/captures/captureStore';
import type { OfferedAgent } from '../../../../shared/types/captures/captureAgents';
import type { RewindState as CaptureRewindState } from '../../../../shared/types/captures/rewindHost';

type Props = Omit<WidgetShellProps, 'title' | 'icon' | 'children'>;
type Translate = ReturnType<typeof useI18n>['t'];
type Act = (run: () => Promise<{ success: boolean; error?: string }>) => Promise<boolean>;

const STATUSES: StatusFilter[] = ['all', 'new', 'seen', 'done'];

/** A key of the hotkey as the person reads it (`@space` → its name in their language). */
const keyWordOf = (t: Translate, k: string): string => (k.startsWith('@') ? t(`captures.keyNames.${k.slice(1)}`) : k);

interface BarProps {
  t: Translate;
  shortcut: { accelerator: string; registered: boolean } | null;
  rewind: CaptureRewindState | null;
  status: StatusFilter;
  setStatus: (s: StatusFilter) => void;
  helpBtn: RefObject<HTMLButtonElement>;
  helpOpen: boolean;
  setHelpOpen: Dispatch<SetStateAction<boolean>>;
  capture: () => Promise<void>;
  switchRewind: () => Promise<void>;
}

/** The bar: Capture, the hotkey, the rewind switch, the status filter and the card of shortcuts. */
function CapturesBar({ t, shortcut, rewind, status, setStatus, helpBtn, helpOpen, setHelpOpen, capture, switchRewind }: BarProps) {
  const keyWord = (k: string): string => keyWordOf(t, k);
  return (
    <div className="cap-bar">
      <button type="button" className="cap-btn primary" onClick={() => void capture()}>
        <Camera size={14} /> {t('captures.capture')}
      </button>
      {shortcut ? (
        shortcut.registered ? (
          <span className="cap-muted">{acceleratorTokens(shortcut.accelerator).map((k) => <span key={k} className="cap-kbd" style={{ marginRight: 3 }}>{keyWord(k)}</span>)}</span>
        ) : (
          <span className="cap-warn">{t('captures.shortcutTaken', { keys: acceleratorTokens(shortcut.accelerator).map(keyWord).join('+') })}</span>
        )
      ) : null}
      <button
        type="button"
        className="cap-btn"
        aria-pressed={!!rewind?.on}
        title={t('captures.rewind.hint')}
        onClick={() => void switchRewind()}
        style={rewind?.on ? { borderColor: 'var(--accent-danger-border)', color: 'var(--accent-danger-text)' } : undefined}
      >
        {rewind?.on ? '● ' : '⏪ '}{rewind?.on ? t('captures.rewind.on', { screen: rewind.display?.label ?? '' }) : t('captures.rewind.off')}
      </button>
      <span className="cap-spacer" />
      {STATUSES.map((s) => (
        <button key={s} type="button" className="cap-chip" aria-pressed={status === s} onClick={() => setStatus(s)}>{t(`captures.status.${s}`)}</button>
      ))}
      <button ref={helpBtn} type="button" className="cap-btn" aria-label={t('captures.keys.title')} onClick={() => setHelpOpen((o) => !o)}><Keyboard size={14} /></button>
      <CaptureShortcutsCard open={helpOpen} onClose={() => setHelpOpen(false)} triggerRef={helpBtn} accelerator={shortcut?.accelerator ?? null} style={{ right: 10, top: 44 }} />
    </div>
  );
}

/** What the rewind is doing: its readout while on, why it stopped once off. */
function RewindLine({ t, lang, rewind }: { t: Translate; lang: string; rewind: CaptureRewindState | null }) {
  return rewind?.on ? (
    <div className="cap-muted" data-testid="rewind-readout" style={{ padding: '4px 10px' }}>
      {rewind.stats && rewind.stats.frames > 0
        ? t('captures.rewind.readout', {
          fps: rewind.stats.fps ?? '–',
          ms: rewind.stats.msPerFrame ?? '–',
          mb: (rewind.stats.bytes / 1048576).toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
          size: rewind.stats.width && rewind.stats.height ? `${rewind.stats.width}×${rewind.stats.height}` : '–',
          frames: rewind.stats.frames,
        })
        : t('captures.rewind.starting')}
    </div>
  ) : rewind?.stopped ? (
    <div className="cap-warn" role="status" style={{ padding: '4px 10px' }}>{t('captures.rewind.stopped', { why: t(`captures.rewind.why.${rewindWhy(rewind.stopped)}`) })}</div>
  ) : null;
}

/** The folders, « all » first, each with its count and its fresh ones. */
function FolderNav({ t, all, folders, folder, setFolder }: { t: Translate; all: CaptureItem[]; folders: FolderSummary[]; folder: string | null; setFolder: (f: string | null) => void }) {
  return (
    <nav className="cap-folders" aria-label={t('captures.folders')}>
      <button type="button" className="cap-folder" aria-pressed={folder === null} onClick={() => setFolder(null)}>
        <span>{t('captures.allFolders')}</span>
        <span className="cap-muted">{all.length}</span>
      </button>
      {folders.map((f) => (
        <button key={f.slug} type="button" className="cap-folder" aria-pressed={folder === f.slug} onClick={() => setFolder(f.slug)} title={f.slug}>
          <span className="cap-head">{folderLabel(f, t('captures.inbox'))}</span>
          <span>{f.fresh ? <span className="cap-fresh">{f.fresh} · </span> : null}<span className="cap-muted">{f.count}</span></span>
        </button>
      ))}
    </nav>
  );
}

interface GridProps {
  t: Translate;
  lang: string;
  items: Load<CaptureItem[]>;
  all: CaptureItem[];
  shown: CaptureItem[];
  selected: string | null;
  mkey: string | null;
  pick: (c: CaptureItem) => void;
}

/** The tiles, newest first, or what stands in their place (reading, refused, none). */
function CaptureGrid({ t, lang, items, all, shown, selected, mkey, pick }: GridProps) {
  return (
    <div className="cap-grid">
      {items.state === 'reading' && <p className="cap-muted">{t('captures.loading')}</p>}
      {items.state === 'error' && <p className="cap-error" role="alert">{t('captures.loadFailed', { error: items.error })}</p>}
      {items.state === 'ready' && shown.length === 0 && (
        <p className="cap-muted">{all.length === 0 ? t('captures.emptyHint') : t('captures.emptyFilter')}</p>
      )}
      {shown.map((c) => (
        <button key={c.id} type="button" className={`cap-tile${c.status === 'new' ? ' is-new' : ''}`} aria-pressed={c.id === selected} onClick={() => pick(c)}>
          {mkey ? <img className="cap-thumb" src={thumbUrl(picturePath(c), mkey, 384, c.createdAt)} alt="" draggable={false} /> : <div className="cap-thumb" />}
          <span className="cap-head">{headlineOf(c) || t('captures.untitled')}</span>
          <span className="cap-line">
            <span className={`cap-pill ${c.status}`}>{t(`captures.status.${c.status}`)}</span>
            {c.marks.length ? <span className="cap-pill">{t('captures.marksCount', { n: c.marks.length })}</span> : null}
            {c.forAgent ? <span className="cap-pill" title={c.forAgent.cwd ?? ''}>→ {c.forAgent.label}</span> : null}
            <span className="cap-muted">{whenOf(c.createdAt, Date.now(), lang)}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

/** The Captures window of the board (doc 220 §8). */
export default function CapturesWidget(props: Props) {
  const { t, lang } = useI18n();
  const helpBtn = useRef<HTMLButtonElement>(null);
  const [folder, setFolder] = useState<string | null>(null);
  const [status, setStatus] = useState<StatusFilter>('all');
  const [selected, setSelected] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [zoom, setZoom] = useState(false);
  const [note, setNote] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const { mkey, shortcut } = useKeyAndShortcut();

  // The rewind (doc 220 §9): off at every launch, switched here.
  const { rewind, setRewind } = useRewindState();
  const switchRewind = async () => {
    const on = !rewind?.on;
    try {
      const r = await withIpcTimeout(window.mnemo.captures.rewind({ on }), 'captures');
      if (r.success && r.data) setRewind(r.data);
      else setNote({ kind: 'error', text: t('captures.actionFailed', { error: r.error ?? 'UNKNOWN' }) });
    } catch (err) {
      setNote({ kind: 'error', text: t('captures.actionFailed', { error: errorOf(err) }) });
    }
  };

  const { items, folders } = useCaptureList();

  const all = useMemo(() => (items.state === 'ready' ? items.data : []), [items]);
  const shown = useMemo(() => filterCaptures(all, folder, status), [all, folder, status]);
  const current = all.find((c) => c.id === selected) ?? null;

  // The agents are read when a capture is opened (they change while one works).
  const agents = useOfferedAgents(current?.id ?? null);

  const capture = async () => {
    setNote(null);
    try {
      const r = await withIpcTimeout(window.mnemo.captures.begin(), 'captures');
      if (!r.success) setNote({ kind: 'error', text: t('captures.beginFailed', { error: r.error ?? 'UNKNOWN' }) });
    } catch (err) {
      setNote({ kind: 'error', text: t('captures.beginFailed', { error: errorOf(err) }) });
    }
  };

  /** One edit of a capture; true when it was done, its refusal shown otherwise. */
  const act = async (run: () => Promise<{ success: boolean; error?: string }>): Promise<boolean> => {
    try {
      const r = await withIpcTimeout(run(), 'captures');
      if (r.success) return true;
      setNote({ kind: 'error', text: t('captures.actionFailed', { error: r.error ?? 'UNKNOWN' }) });
    } catch (err) {
      setNote({ kind: 'error', text: t('captures.actionFailed', { error: errorOf(err) }) });
    }
    return false;
  };

  const pick = (c: CaptureItem) => { setSelected(c.id === selected ? null : c.id); setZoom(false); };

  return (
    <WidgetShell {...props} icon="📸" title={t('captures.title').toUpperCase()} initW={1180} initH={760} minW={520} minH={380} canMaximize hasFarView>
      <div className="cap-root" data-testid="captures-widget">
        <CapturesFar id={props.id} items={all} mkey={mkey} />
        <CapturesBar t={t} shortcut={shortcut} rewind={rewind} status={status} setStatus={setStatus} helpBtn={helpBtn} helpOpen={helpOpen} setHelpOpen={setHelpOpen} capture={capture} switchRewind={switchRewind} />
        {note ? <div className={note.kind === 'error' ? 'cap-error' : 'cap-muted'} role={note.kind === 'error' ? 'alert' : 'status'} style={{ padding: '4px 10px' }}>{note.text}</div> : null}
        <RewindLine t={t} lang={lang} rewind={rewind} />

        <div className={`cap-body${current ? ' has-detail' : ''}`}>
          <FolderNav t={t} all={all} folders={folders} folder={folder} setFolder={setFolder} />

          <CaptureGrid t={t} lang={lang} items={items} all={all} shown={shown} selected={selected} mkey={mkey} pick={pick} />

          {current ? (
            <CaptureDetail
              key={current.id}
              c={current}
              mkey={mkey}
              folders={folders}
              agents={agents}
              onZoom={() => setZoom(true)}
              act={act}
              onTrashed={() => setSelected(null)}
            />
          ) : null}
        </div>

        {zoom && current && mkey ? (
          <div className="cap-zoom" role="button" tabIndex={0} aria-label={t('captures.close')} onClick={() => setZoom(false)} onKeyDown={(e) => { if (e.key === 'Escape') setZoom(false); }}>
            <img src={mediaUrl(picturePath(current), mkey)} alt="" />
          </div>
        ) : null}
      </div>
    </WidgetShell>
  );
}

interface DetailProps {
  c: CaptureItem;
  mkey: string | null;
  folders: FolderSummary[];
  agents: OfferedAgent[];
  onZoom: () => void;
  act: Act;
  onTrashed: () => void;
}

type Patch = (p: CapturePatch) => Promise<boolean>;

/** One mark's comment: saved on blur; a note written ON the picture is read-only. */
function MarkComment({ t, m, comments, setComments, patch }: {
  t: Translate; m: CaptureItem['marks'][number]; comments: Record<number, string>;
  setComments: (f: (x: Record<number, string>) => Record<number, string>) => void; patch: Patch;
}) {
  return (
    <div className="cap-mark">
      <span className="cap-num" style={{ background: m.color }}>{m.n}</span>
      <div style={{ flex: 1 }}>
        <textarea
          className="cap-input"
          rows={2}
          value={comments[m.n] ?? ''}
          placeholder={t('captures.commentPlaceholder')}
          // A note is written ON the picture: edited here, the text and the
          // picture the agent reads would say two different things.
          readOnly={m.kind === 'text'}
          onChange={(e) => setComments((x) => ({ ...x, [m.n]: e.target.value }))}
          onBlur={() => { if (m.kind !== 'text' && (comments[m.n] ?? '') !== m.comment) void patch({ comments: { [m.n]: comments[m.n] ?? '' } }); }}
        />
        {m.kind === 'text' ? <span className="cap-muted">{t('captures.noteOnPicture')}</span> : null}
        {m.target ? <span className="cap-muted">{t('captures.onWindow', { window: m.target.widgetType })}</span> : null}
      </div>
    </div>
  );
}

/** The status chips, who closed it and who has seen it. */
function DetailStatus({ t, lang, c, patch }: { t: Translate; lang: string; c: CaptureItem; patch: Patch }) {
  return (
    <div>
      <div className="cap-section-label">{t('captures.status.label')}</div>
      <div className="cap-chips">
        {(['new', 'seen', 'done'] as const).map((s) => (
          <button key={s} type="button" className="cap-chip" aria-pressed={c.status === s} onClick={() => { if (s !== c.status) void patch({ status: s }); }}>{t(`captures.status.${s}`)}</button>
        ))}
      </div>
      {c.done ? <p className="cap-muted" style={{ margin: '4px 0 0' }}>{t('captures.doneBy', { who: c.done.by, when: whenOf(c.done.at, Date.now(), lang) })}{c.done.note ? `: ${c.done.note}` : ''}</p> : null}
      {c.seenBy.length ? <p className="cap-muted" style={{ margin: '4px 0 0' }}>{t('captures.seenBy', { who: c.seenBy.map((s) => s.by).join(', ') })}</p> : null}
    </div>
  );
}

/** The agent chips: any agent, the one it is for, the ones offered. */
function DetailAgents({ t, c, offered, patch }: { t: Translate; c: CaptureItem; offered: OfferedAgent[]; patch: Patch }) {
  return (
    <div>
      <div className="cap-section-label">{t('captures.forAgent')}</div>
      <div className="cap-chips">
        <button type="button" className="cap-chip" aria-pressed={c.forAgent === null} onClick={() => { if (c.forAgent) void patch({ forAgent: null }); }}>{t('captures.anyAgent')}</button>
        {offered.map((a) => (
          <button key={a.sessionId} type="button" className="cap-chip" aria-pressed={c.forAgent?.sessionId === a.sessionId} title={a.cwd ?? ''}
            onClick={() => { if (c.forAgent?.sessionId !== a.sessionId) void patch({ forAgent: { sessionId: a.sessionId, harness: a.harness, label: a.label, cwd: a.cwd } }); }}>
            {a.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** One capture opened: edits are saved when a field loses the focus. */
function CaptureDetail({ c, mkey, folders, agents, onZoom, act, onTrashed }: DetailProps) {
  const { t, lang } = useI18n();
  const [title, setTitle] = useState(c.title);
  const [noteText, setNoteText] = useState(c.note);
  const [comments, setComments] = useState<Record<number, string>>(() => Object.fromEntries(c.marks.map((m) => [m.n, m.comment])));
  const [showPlain, setShowPlain] = useState(false);
  const [trashArmed, setTrashArmed] = useState(false);
  const [copied, setCopied] = useState(false);

  const patch = (p: CapturePatch) => act(() => window.mnemo.captures.update({ id: c.id, patch: p }));
  const offered = c.forAgent && !agents.some((a) => a.sessionId === c.forAgent?.sessionId) ? [c.forAgent as OfferedAgent, ...agents] : agents;

  return (
    <aside className="cap-detail" aria-label={t('captures.detail')}>
      {mkey ? <img src={mediaUrl(picturePath(c, !showPlain), mkey)} alt="" onClick={onZoom} /> : null}
      <div className="cap-line">
        <button
          type="button"
          className="cap-btn"
          title={t('captures.copyHint')}
          onClick={() => { setCopied(false); void act(() => window.mnemo.captures.copy({ id: c.id })).then((done) => setCopied(done)); }}
        >
          <Copy size={13} /> {t('captures.copy')}
        </button>
        {copied ? <span className="cap-muted" role="status">{t('captures.copied')}</span> : null}
        {c.hasMarked ? (
          <label className="cap-muted" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <input type="checkbox" checked={showPlain} onChange={(e) => setShowPlain(e.target.checked)} /> {t('captures.showPlain')}
          </label>
        ) : null}
      </div>
      <input className="cap-input" value={title} placeholder={t('captures.titlePlaceholder')} onChange={(e) => setTitle(e.target.value)} onBlur={() => { if (title !== c.title) void patch({ title }); }} />
      {c.marks.map((m) => (
        <MarkComment key={m.n} t={t} m={m} comments={comments} setComments={setComments} patch={patch} />
      ))}
      <textarea className="cap-input" rows={2} value={noteText} placeholder={t('captures.generalNote')} onChange={(e) => setNoteText(e.target.value)} onBlur={() => { if (noteText !== c.note) void patch({ note: noteText }); }} />

      <DetailStatus t={t} lang={lang} c={c} patch={patch} />

      <div>
        <div className="cap-section-label">{t('captures.folder')}</div>
        <div className="cap-chips">
          {folders.map((f) => (
            <button key={f.slug} type="button" className="cap-chip" aria-pressed={c.folder === f.slug} onClick={() => { if (f.slug !== c.folder) void act(() => window.mnemo.captures.move({ id: c.id, folder: f.slug })); }}>{folderLabel(f, t('captures.inbox'))}</button>
          ))}
        </div>
      </div>

      <DetailAgents t={t} c={c} offered={offered} patch={patch} />

      <p className="cap-muted" style={{ margin: 0, wordBreak: 'break-all' }}>{c.dir}</p>

      <button
        type="button"
        className="cap-btn danger"
        onClick={() => {
          if (!trashArmed) { setTrashArmed(true); return; }
          void act(() => window.mnemo.captures.trash({ id: c.id })).then((done) => { if (done) onTrashed(); });
        }}
        onBlur={() => setTrashArmed(false)}
      >
        <Trash2 size={14} /> {trashArmed ? t('captures.trashConfirm') : t('captures.trash')}
      </button>
    </aside>
  );
}
