// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatImportWidget — an exported conversation, read on screen, then kept.
 * Doc 118 §11.
 *
 * ONE window for the six connectors, not one per source. The source is already
 * DATA: every connector carries its own badge (`mark`, a short code and a
 * colour), so "shown as Telegram" costs nothing and a seventh connector needs
 * no new window. ⛔ What it is NOT is a copy of Telegram's interface: drawing a
 * vendor's chrome under its name is the same fabricated brand asset the
 * connector files already refuse.
 *
 * ── Three states, and the middle one is the feature ────────────────────────
 *
 *   nothing picked  — the window says what it can read.
 *   read, not kept  — the counts, what was skipped and WHY, and the
 *                     conversation itself. Nothing has been written.
 *   kept            — what landed where.
 *
 * The middle state exists because measuring the first real file found that
 * 27.5 % of a provider export is what the human typed: dropping a year of
 * conversation into memory unseen is worse than not importing it. Doc 118 §3.3.
 *
 * 🚨 The window never reads the file itself. Main reads it, counts it, and
 * hands back a bounded page — a year of messages does not cross the bridge so
 * that somebody can decide whether to keep it.
 *
 * ⛔ No watcher, no schedule, no standing rule: one human press, one import.
 *
 * @module widgets/ChatImportWidget
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type Dispatch, type RefObject, type SetStateAction } from 'react';
import WidgetShell from './WidgetShell';
import type { WidgetRect } from '../../utils/snapUtils';
import type { WidgetId } from '../canvas/SpatialCanvas';
import { useI18n } from '../../i18n/useI18n';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import {
  accountingVerdict, byDay, canImport, clockOf, daySpan,
  humanBytes, importErrorKey, showsRawCode,
} from './chatimport/importModel';
import ScanPanel, { CopyReportButton } from './chatimport/ScanPanel';
import './chatimport/conversationBrowser.css';
import MiniMarkdown from './MiniMarkdown';
import ImportLanding from './chatimport/ImportLanding';
import {
  IMPORT_VAULT_TARGET, NEW_VAULT, readsMarkdown, resolveDestination, type Destination, type DestVault,
} from './chatimport/destinationModel';
import { createWatchedVault } from '../../lib/createWatchedVault';
import ProvisionalVaultCard from './chatimport/ProvisionalVaultCard';
import { DEFAULT_GAP, GAP_CHOICES, gapLabel } from './chatimport/scanModel';
import { useGalleryDropZone } from './galleryDropZone';
import { filePathOf } from '../../lib/filePathOf';
import { OPEN_CHAT_IMPORT_EVENT, takePendingChatImportPath } from './chatimport/exportHandoff';

/**
 * Every call that may READ the export: main's worker may take 5 min before it
 * is stopped, so the window waits a little longer. `bursts` and `ingest` go
 * through the same read when the file changed on disk since it was opened; a
 * shorter wait there printed a raw timeout on work that then went on.
 */
const INSPECT_MS = 330_000;
/** Where the scan's folded state is remembered (a per-person convenience). */
const SCAN_FOLDED_KEY = 'mnemo:chat-import:scan-folded';
/** The code a timed-out call is reported under (shown raw: no sentence invents a cause). */
const IPC_TIMEOUT = 'IPC_TIMEOUT';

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

export const CHAT_IMPORT_INIT_W = 940;
export const CHAT_IMPORT_INIT_H = 720;

/** What the picker offers. The file's NAME never decides what it is — main
 *  tries the readers — but a picker has to filter on something. */
const FILE_FILTERS = [{ name: 'Conversation export', extensions: ['zip', 'json', 'txt', 'md'] }];

/** How many bursts one page asks for. */
const PAGE = 8;

type Inspect = NonNullable<Awaited<ReturnType<Window['mnemo']['chatImport']['inspect']>>['data']>;
type Ingested = NonNullable<Awaited<ReturnType<Window['mnemo']['chatImport']['ingest']>>['data']>;
type Vault = DestVault;

const row: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' };
const muted: CSSProperties = { color: 'var(--text-secondary)', fontSize: 11 };

const button = (primary = false, disabled = false): CSSProperties => ({
  all: 'unset',
  cursor: disabled ? 'default' : 'pointer',
  opacity: disabled ? 0.45 : 1,
  padding: '5px 12px',
  borderRadius: 6,
  fontSize: 12,
  color: 'var(--text-primary)',
  // The main action is TINTED with the accent, never a solid block (style-cartouche §1).
  background: primary ? 'var(--accent-soft)' : 'var(--bg-surface)',
  border: `1px solid ${primary ? 'var(--accent)' : 'var(--border-subtle)'}`,
});

/** The connector's badge: its own two letters in its own colour. */
function SourceMark({ mark }: { mark: { label: string; tint: string | null } }): JSX.Element {
  return (
    <span
      data-testid="chatimport-mark"
      style={{
        fontSize: 10, fontWeight: 700, letterSpacing: 0.5, padding: '2px 6px', borderRadius: 5,
        color: 'var(--bg-void)', background: mark.tint ?? 'var(--text-secondary)',
      }}
    >
      {mark.label}
    </span>
  );
}

/**
 * One message, on the side of who said it: the person on the right, the model
 * or the contact on the left, each NAMED. A provider archive signs the person
 * `User` (that is what the vault file says, for the assistant reading it
 * later); on screen the person reads their own name instead.
 */
function Bubble({ turn, selfName, t, onFull }: {
  turn: ChatImportTurn;
  selfName: string;
  t: (k: string, v?: Record<string, string | number>) => string;
  /** Asks main for the whole text of a cut answer (doc 118 §22). */
  onFull?: () => void;
}): JSX.Element {
  const mine = turn.role === 'self';
  const clock = clockOf(turn.at);
  const who = mine && turn.speaker === ARCHIVE_SELF ? selfName : turn.speaker;
  return (
    <div className={`cib-turn${mine ? ' self' : ''}`} data-testid="chat-import-turn" data-role={turn.role}>
      <div className="cib-bubble">
        <div className="cib-who">
          {who}
          {/* 🎭 A time nobody wrote is absent, never 00:00. */}
          {clock ? ` · ${clock}` : ''}
          {turn.forwardedFrom ? ` · ${t('chatImport.forwarded', { name: turn.forwardedFrom })}` : ''}
          {turn.media ? ` · [${turn.media}]` : ''}
        </div>
        {/* The house renderer of the chat (tables, lists, bold, code): a model's
            answer was written in markdown, and shown raw its tables were a
            wall of pipes (field 2026-11-19). */}
        {turn.text ? <MiniMarkdown text={turn.text} /> : null}
        {turn.cut && onFull ? (
          <button type="button" className="cib-btn cib-full" data-testid="chat-import-show-full" onClick={onFull}>
            {t('chatImport.showFull')}
          </button>
        ) : null}
        {turn.links.map(link => (
          <div key={link} className="cib-link">🔗 {link}</div>
        ))}
      </div>
    </div>
  );
}

/**
 * The conversations an import actually wrote: the ticked ones, less those kept
 * as they were at another pause (named in `gapConflicts`). What the landing
 * view lays out (doc 118 §23).
 */
function landedConversations(
  all: readonly ChatImportConversation[], selected: readonly string[], conflicts: readonly { name: string }[],
): ChatImportConversation[] {
  const ticked = new Set(selected);
  const kept = new Set(conflicts.map(c => c.name));
  return all.filter(c => ticked.has(c.id) && !kept.has(c.name ?? c.id));
}

/** How main signs the person in a provider archive (read.ts, ARCHIVE_HUMAN). */
const ARCHIVE_SELF = 'User';

type Translate = (k: string, v?: Record<string, string | number>) => string;

/** What the read itself says: an unproven connector, or a file of turns without conversations. */
function ReadNotes({ file, t }: { file: Inspect; t: Translate }): JSX.Element {
  return (
    <>
      {/* 🚨 A connector nobody has run over a real file is a BELIEF about a
          format. Saying so is the difference between this window being
          trustworthy and it being confident. */}
      {!file.verified ? (
        <p data-testid="chat-import-unverified" style={{ ...muted, color: 'var(--accent-warning-text)' }}>
          {t('chatImport.unverified')}
        </p>
      ) : null}
      {file.note === 'turnsOnly' ? <p style={muted}>{t('chatImport.turnsOnly')}</p> : null}
    </>
  );
}

/** The pick button, the source's badge, size, and the scan's fold. */
function ImportHead({ busy, pick, file, scanFolded, toggleScan, t }: {
  busy: boolean;
  pick: () => Promise<void>;
  file: Inspect | null;
  scanFolded: boolean;
  toggleScan: () => void;
  t: Translate;
}): JSX.Element {
  return (
    <div style={row}>
      <button type="button" style={button(true, busy)} disabled={busy} onClick={() => void pick()}>
        {busy ? t('chatImport.reading') : t('chatImport.pick')}
      </button>
      {file ? <SourceMark mark={file.mark} /> : null}
      {file ? <span style={muted}>{file.sourceLabel} · {humanBytes(file.bytes)}</span> : null}
      {file ? (
        // Folds the scan away to give the conversation the room (remembered).
        <button
          type="button"
          className="cif-fold"
          aria-expanded={!scanFolded}
          title={t(scanFolded ? 'chatImport.scanShow' : 'chatImport.scanHide')}
          aria-label={t(scanFolded ? 'chatImport.scanShow' : 'chatImport.scanHide')}
          data-testid="chat-import-scan-fold"
          onClick={() => toggleScan()}
        >
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <path d={scanFolded ? 'M4 6l4 4 4-4' : 'M4 10l4-4 4 4'} />
          </svg>
        </button>
      ) : null}
    </div>
  );
}

/** What was read out of a zip, the files a drop left, the intro, and a refusal with its report. */
function FileNotices({ file, droppedExtra, error, errorReport, t }: {
  file: Inspect | null;
  droppedExtra: number;
  error: string | undefined;
  errorReport: ChatImportShapeReport | null;
  t: Translate;
}): JSX.Element {
  return (
    <>
      {/* What was read out of a zip: one file, or the parts of a split export. */}
      {file && (file.members ?? []).length > 0 ? (
        <span style={muted} data-testid="chat-import-members" title={(file.members ?? []).join('\n')}>
          {t('chatImport.zipMembers', { n: (file.members ?? []).length })}
        </span>
      ) : null}
      {droppedExtra > 0 ? (
        <span style={{ ...muted, color: 'var(--accent-warning-text)' }} data-testid="chat-import-dropped-extra">
          {t('chatImport.droppedExtra', { n: droppedExtra })}
        </span>
      ) : null}

      {!file && !error ? <p style={muted}>{t('chatImport.intro')}</p> : null}

      {error ? (
        <p data-testid="chat-import-error" style={{ ...muted, color: 'var(--accent-danger-text)' }}>
          {t(importErrorKey(error))}
          {showsRawCode(error) ? <code style={{ marginLeft: 6, opacity: 0.7 }}>{error}</code> : null}
        </p>
      ) : null}
      {error && errorReport ? <CopyReportButton report={errorReport} /> : null}
    </>
  );
}

/** The silence that closes one exchange: each exchange becomes one memory, and the count is what the pause changes. */
function GapPicker({ file, gapMinutes, busy, changeGap, t }: {
  file: Inspect;
  gapMinutes: number;
  busy: boolean;
  changeGap: (gap: number) => void;
  t: Translate;
}): JSX.Element {
  return (
    <div style={{ ...row, gap: 6 }} role="group" aria-label={t('chatImport.gap')} data-testid="chat-import-gap">
      <span style={muted}>{t('chatImport.gap')}</span>
      {GAP_CHOICES.map(g => (
        <button
          key={g}
          type="button"
          aria-pressed={g === gapMinutes}
          disabled={busy}
          onClick={() => { if (g !== gapMinutes) changeGap(g); }}
          style={{
            ...button(g === gapMinutes, busy),
            padding: '2px 9px',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {gapLabel(g)}
        </button>
      ))}
      {/* Each exchange becomes one memory: the count is what the pause changes. */}
      <span style={muted} data-testid="chat-import-exchanges">{t('chatImport.exchanges', { n: file.conversations.reduce((n, c) => n + c.bursts, 0) })}</span>
    </div>
  );
}

/** The conversations of the file: a tick to keep each, a press to read it. */
function ConversationList({ file, openId, selected, setSelected, path, gapMinutes, openConversation, t }: {
  file: Inspect;
  openId: string | null;
  selected: string[];
  setSelected: Dispatch<SetStateAction<string[]>>;
  path: string | null;
  gapMinutes: number;
  openConversation: (filePath: string, conversationId: string, gap: number) => Promise<void>;
  t: Translate;
}): JSX.Element {
  return (
    <div className="cib-list" data-testid="chat-import-list">
      {file.conversations.map(c => {
        const span = daySpan(c.startedAt, c.endedAt);
        const when = span ? (span[0] === span[1] ? span[0] : `${span[0]} → ${span[1]}`) : t('chatImport.noDates');
        const isOpen = openId === c.id;
        return (
          <div key={c.id} className={`cib-row${isOpen ? ' open' : ''}`}>
            <input
              type="checkbox"
              aria-label={t('chatImport.keep')}
              checked={selected.includes(c.id)}
              onChange={e => setSelected(prev => (
                e.target.checked ? [...prev, c.id] : prev.filter(x => x !== c.id)
              ))}
            />
            <button
              type="button"
              className="cib-row-main"
              aria-current={isOpen ? 'true' : undefined}
              title={c.name ?? c.id}
              onClick={() => { if (path) void openConversation(path, c.id, gapMinutes); }}
            >
              <span className="cib-row-title">{c.name ?? c.id}</span>
              <span className="cib-row-meta">{when} · {t('chatImport.turns', { n: c.turns })}</span>
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** The open conversation: its head (wide, keep), its days and bursts, and the next page. */
function Reader({ file, openId, wide, setWide, selected, setSelected, sections, selfName, showFull, page, nextPage, t }: {
  file: Inspect;
  openId: string;
  wide: boolean;
  setWide: Dispatch<SetStateAction<boolean>>;
  selected: string[];
  setSelected: Dispatch<SetStateAction<string[]>>;
  sections: ReturnType<typeof byDay<ChatImportBurst>>;
  selfName: string;
  showFull: (burst: ChatImportBurst) => void;
  page: ChatImportPage;
  nextPage: () => void;
  t: Translate;
}): JSX.Element {
  return (
    <div className="cib-reader" data-testid="chat-import-reader">
      {(() => {
        const open = file.conversations.find(c => c.id === openId);
        return (
          <div className="cib-reader-head">
            <span className="cib-reader-title" title={open?.name ?? openId}>{open?.name ?? openId}</span>
            {/* Read in large: the list steps aside, the conversation takes the room. */}
            <button
              type="button"
              className="cif-fold"
              data-testid="chat-import-wide"
              aria-pressed={wide}
              title={t(wide ? 'chatImport.readNarrow' : 'chatImport.readWide')}
              aria-label={t(wide ? 'chatImport.readNarrow' : 'chatImport.readWide')}
              onClick={() => setWide(w => !w)}
            >
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={wide ? 'M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4' : 'M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4'} />
              </svg>
            </button>
            {/* Tick or untick the conversation being read, without going back to the list. */}
            <label className="cib-keep">
              <input
                type="checkbox"
                data-testid="chat-import-keep-open"
                checked={selected.includes(openId)}
                onChange={e => setSelected(prev => (
                  e.target.checked ? [...new Set([...prev, openId])] : prev.filter(x => x !== openId)
                ))}
              />
              {t('chatImport.keep')}
            </label>
          </div>
        );
      })()}
      {sections.map((section, i) => (
        <div key={`${section.day ?? 'undated'}-${i}`} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="cib-day">{section.day ?? t('chatImport.undated')}</div>
          {section.bursts.map((burst, j) => (
            <div key={`${burst.startedAt ?? j}`} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {burst.turns.map((turn, k) => (
                <Bubble key={k} turn={turn} selfName={selfName} t={t} onFull={() => showFull(burst)} />
              ))}
            </div>
          ))}
        </div>
      ))}
      {page.offset + page.bursts.length < page.total ? (
        <button
          type="button"
          style={button(false)}
          onClick={nextPage}
        >
          {t('chatImport.more', { n: page.total - page.offset - page.bursts.length })}
        </button>
      ) : null}
    </div>
  );
}

/** Where the import goes (the platform's vault, or the person's pick) and the Import button. */
function DestinationBar({ destMode, setDestMode, destination, platformName, expertChoice, setExpertChoice, vaults, newName, setNewName, newProvisional, setNewProvisional, selected, busy, runImport, t }: {
  destMode: 'assisted' | 'expert';
  setDestMode: (m: 'assisted' | 'expert') => void;
  destination: Destination;
  platformName: string;
  expertChoice: string;
  setExpertChoice: (v: string) => void;
  vaults: Vault[] | null;
  newName: string;
  setNewName: (v: string) => void;
  newProvisional: boolean;
  setNewProvisional: (v: boolean) => void;
  selected: string[];
  busy: boolean;
  runImport: () => Promise<void>;
  t: Translate;
}): JSX.Element {
  return (
    <div style={row} data-testid="chat-import-destination">
      <span style={{ fontSize: 12 }}>{t('chatImport.vault')}</span>
      {destMode === 'assisted' ? (
        <>
          {/* The platform's own vault: named, and said NEW and PROVISIONAL when it will be created. */}
          <strong style={{ fontSize: 12 }} data-testid="chat-import-dest-name">
            {destination.kind === 'existing' ? destination.vault.name : platformName}
          </strong>
          {destination.kind === 'create' ? (
            <span style={muted} data-testid="chat-import-dest-new">{t('chatImport.destNewProvisional')}</span>
          ) : destination.kind === 'existing' && destination.vault.sandbox ? (
            <span style={muted}>{t('chatImport.destProvisional')}</span>
          ) : null}
          <button type="button" style={{ ...button(false), padding: '2px 8px' }} onClick={() => setDestMode('expert')} data-testid="chat-import-dest-expert">
            {t('chatImport.destChooseOther')}
          </button>
        </>
      ) : (
        <>
          <select
            value={expertChoice}
            data-testid="chat-import-dest-select"
            onChange={e => setExpertChoice(e.target.value)}
            style={{ fontSize: 12, background: 'var(--bg-surface)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)', borderRadius: 6, padding: '3px 6px' }}
          >
            {/* 🚨 Nothing pre-selected: an empty choice cannot import. */}
            <option value="">{t('chatImport.destPick')}</option>
            {(vaults ?? []).map(v => (
              <option key={v.workspaceId} value={v.workspaceId}>{v.name}{v.sandbox ? ` · ${t('chatImport.destProvisional')}` : ''}</option>
            ))}
            <option value={NEW_VAULT}>{t('chatImport.destNew')}</option>
          </select>
          {expertChoice === NEW_VAULT ? (
            <>
              <input
                type="text"
                value={newName}
                data-testid="chat-import-dest-new-name"
                placeholder={platformName}
                aria-label={t('chatImport.destNewName')}
                onChange={e => setNewName(e.target.value)}
                style={{ fontSize: 12, background: 'var(--bg-surface)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)', borderRadius: 6, padding: '3px 6px', minWidth: 160 }}
              />
              <label style={{ ...row, gap: 4, fontSize: 12 }}>
                <input type="checkbox" checked={newProvisional} onChange={e => setNewProvisional(e.target.checked)} data-testid="chat-import-dest-provisional" />
                {t('chatImport.destProvisionalToggle')}
              </label>
            </>
          ) : null}
          <button type="button" style={{ ...button(false), padding: '2px 8px' }} onClick={() => setDestMode('assisted')}>
            {t('chatImport.destBackToSuggested')}
          </button>
        </>
      )}
      <button
        type="button"
        data-testid="chat-import-run"
        style={button(true, !canImport(selected, busy, destination.kind === 'none' ? null : 'ok'))}
        disabled={!canImport(selected, busy, destination.kind === 'none' ? null : 'ok')}
        onClick={() => void runImport()}
      >
        {busy ? t('chatImport.importing') : t('chatImport.import')}
      </button>
    </div>
  );
}

/** What the import did: the counts, the provisional vault to keep or drop, and what was kept as it was. */
function ImportOutcome({ done, landed, landedNote, setLandedNote, setLanded, refreshVaults, t }: {
  done: Ingested | null;
  landed: Vault | null;
  landedNote: string | null;
  setLandedNote: (v: string | null) => void;
  setLanded: (v: Vault | null) => void;
  refreshVaults: () => Promise<Vault[]>;
  t: Translate;
}): JSX.Element {
  return (
    <>
      {done ? (
        <p data-testid="chat-import-done" style={muted}>
          {done.written > 0
            ? t('chatImport.done', { files: done.written, bursts: done.bursts })
            : t('chatImport.doneNothing')}
          {done.missing.length > 0 ? ` · ${t('chatImport.partial', { n: done.missing.length })}` : ''}
          {done.capped ? ` · ${t('chatImport.capped')}` : ''}
          {done.failed.length > 0 ? ` · ${t('chatImport.failed', { n: done.failed.length })}` : ''}
        </p>
      ) : null}
      {/* Step 3: the vault the import landed in, while it is still
          provisional: keep it for good, or drop it. */}
      {landed && done && done.written > 0 ? (
        <ProvisionalVaultCard
          vault={landed}
          onChanged={(outcome) => {
            setLandedNote(outcome === 'kept'
              ? t('chatImport.provisional.kept', { name: landed.name })
              : t('chatImport.provisional.dropped', { name: landed.name }));
            setLanded(null);
            void refreshVaults().catch((err: unknown) => console.warn('[chat-import] could not list vaults:', err));
          }}
        />
      ) : null}
      {landedNote ? <p style={muted} data-testid="chat-import-landed-note">{landedNote}</p> : null}
      {/* 🚨 Kept as they were: already in memory at another pause. Said with
          the pause they were kept at, which is the one that updates them. */}
      {done && (done.gapConflicts ?? []).length > 0 ? (
        <p data-testid="chat-import-gap-conflicts" style={{ ...muted, color: 'var(--accent-warning-text)' }}>
          {t('chatImport.gapConflict', {
            n: done.gapConflicts.length,
            gap: gapLabel(done.gapConflicts[0]?.gapMinutes ?? 0),
          })}
        </p>
      ) : null}
    </>
  );
}

export default function ChatImportWidget({
  id, initialX, initialY, zIndex, canvasRef, others,
  onFocus, onClose, onDragEnd, onResizeEnd, onGuide,
}: Props): JSX.Element {
  const { t } = useI18n();
  const [path, setPath] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const [file, setFile] = useState<Inspect | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [page, setPage] = useState<ChatImportPage | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [vaults, setVaults] = useState<Vault[] | null>(null);
  /** Assisted (the platform's own vault) or expert (the person names it). Doc 118 §19. */
  const [destMode, setDestMode] = useState<'assisted' | 'expert'>('assisted');
  /** Expert only: a vault's id, NEW_VAULT, or '' (no choice: no import). */
  const [expertChoice, setExpertChoice] = useState('');
  const [newName, setNewName] = useState('');
  const [newProvisional, setNewProvisional] = useState(true);
  /** The vault the last import went into, for keeping or dropping it (step 3). */
  const [landed, setLanded] = useState<Vault | null>(null);
  /**
   * The scan folded away, to give the conversation the room. Folded until the
   * person opens it: the list is what they came for (doc 118 §21). Remembered
   * per person (a convenience only: localStorage, read and written in try/catch).
   */
  const [scanFolded, setScanFolded] = useState<boolean>(() => {
    try { return localStorage.getItem(SCAN_FOLDED_KEY) !== '0'; } catch (err) {
      console.warn('[chat-import] could not read the scan fold:', err);
      return true;
    }
  });
  const toggleScan = useCallback(function toggleScanImpl() {
    setScanFolded(prev => {
      const next = !prev;
      try { localStorage.setItem(SCAN_FOLDED_KEY, next ? '1' : '0'); } catch (err) {
        console.warn('[chat-import] could not keep the scan fold:', err);
      }
      return next;
    });
  }, []);
  /** What became of that vault once kept or dropped, said once. */
  const [landedNote, setLandedNote] = useState<string | null>(null);
  const [done, setDone] = useState<Ingested | null>(null);
  /** The landing view stands in the middle band until the person goes back to the list (doc 118 §23). */
  const [landing, setLanding] = useState(false);
  /** The vault's name as it was when the import landed: the card may keep or drop it after. */
  const [landingName, setLandingName] = useState('');
  /** The shape report of a file main could not read: what the person can send. */
  const [errorReport, setErrorReport] = useState<ChatImportShapeReport | null>(null);
  /** The silence that closes one exchange (doc 118 §11.2), in minutes. */
  const [gapMinutes, setGapMinutes] = useState<number>(DEFAULT_GAP);
  /** Files dropped beyond the first one, which were NOT read. */
  const [droppedExtra, setDroppedExtra] = useState(0);
  /**
   * The person's own first name (Settings › Profile), read once: the reader
   * shows it on their messages. Display only, never written into the vault.
   * Absent or unreadable, the reader says « You » instead.
   */
  const [profileName, setProfileName] = useState<string | null>(null);
  useEffect(function readProfileNameImpl() {
    void withIpcTimeout(window.mnemo.profile.get(), 'profile.get')
      .then((p: unknown) => {
        const name = (p as { userName?: unknown } | null)?.userName;
        if (alive.current && typeof name === 'string' && name.trim()) setProfileName(name.trim());
      })
      .catch((err: unknown) => console.warn('[chat-import] could not read the profile name:', err));
  }, []);

  /** The open conversation, readable from a callback without re-creating it. */
  const openIdRef = useRef<string | null>(null);
  useEffect(() => { openIdRef.current = openId; }, [openId]);
  /** The file as last read, so a re-count can carry the ticks across sessions. */
  const fileRef = useRef<Inspect | null>(null);
  /** Whether a read or a write is running, for the drop zone's own refusal. */
  const busyRef = useRef(false);
  useEffect(() => { busyRef.current = busy; }, [busy]);

  /**
   * 🚨 Re-armed on every mount, never assigned once in a cleanup: React
   * unmounts and remounts effects when it hides and reveals a subtree, and a
   * ref left `false` throws away every later answer in silence
   * (`aliveRefDrift.test.ts`).
   */
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  /**
   * Rule 9: every call to main is bounded, or a handler that never answers
   * leaves the button busy forever with nothing said (conventions pass,
   * 2026-09-25). Every call that may read the export gets INSPECT_MS; the
   * vault list gets the shared 15 s. The file picker is never bounded: it
   * stays open as long as the person is choosing.
   */

  /**
   * The vaults that turn `.md` into memory, read again whenever one may have
   * appeared or changed (created, kept, dropped). 🚨 Nothing is pre-selected
   * from this list any more (doc 118 §19): it pre-selected « Agent Memory ».
   */
  const refreshVaults = useCallback(async function refreshVaultsImpl(): Promise<Vault[]> {
    const res = await withIpcTimeout(window.mnemo.capture.destinations(), 'capture.destinations');
    const list = ((res?.data?.vaults ?? []) as Vault[]).filter(readsMarkdown);
    if (alive.current) setVaults(list);
    return list;
  }, []);

  useEffect(function listVaultsImpl() {
    void (async () => {
      try {
        await refreshVaults();
      } catch (err) {
        console.warn('[chat-import] could not list vaults:', err);
        if (alive.current) setVaults([]);
      }
    })();
  }, [refreshVaults]);

  const openConversation = useCallback(async function openConversationImpl(filePath: string, conversationId: string, gap: number) {
    try {
      const res = await withIpcTimeout(window.mnemo.chatImport.bursts({ path: filePath, conversationId, limit: PAGE, gapMinutes: gap }), 'chatImport.bursts', INSPECT_MS);
      if (!alive.current) return;
      if (res.success && res.data) { setOpenId(conversationId); setPage(res.data); }
      else setError(res.error);
    } catch (err) {
      console.warn('[chat-import] bursts failed:', err);
      if (alive.current) setError(IPC_TIMEOUT);
    }
  }, []);

  /**
   * Read one file (picked, or dropped on the window) at the chosen gap.
   * The gap is passed every time: main caches the parse, so a new gap is a
   * cheap re-count, never a re-read.
   */
  const inspect = useCallback(async function inspectImpl(chosen: string, gap: number, recount = false) {
    setError(undefined);
    setDone(null);
    setLanding(false);
    setErrorReport(null);
    setBusy(true);
    try {
      const res = await withIpcTimeout(window.mnemo.chatImport.inspect({ path: chosen, gapMinutes: gap }), 'chatImport.inspect', INSPECT_MS);
      if (!alive.current) return;
      if (!res.success || !res.data) {
        setFile(null); setPath(null); setPage(null); setOpenId(null);
        fileRef.current = null;
        setError(res.error ?? 'unknown');
        // A refusal AFTER the file was read carries its shape (UNKNOWN_FORMAT).
        setErrorReport((res.data as { report?: ChatImportShapeReport } | undefined)?.report ?? null);
        return;
      }
      const data = res.data;
      const before = fileRef.current;
      setPath(chosen);
      setFile(data);
      fileRef.current = data;
      const ids = new Set(data.conversations.map(c => c.id));
      const open = openIdRef.current;
      // 🚨 A new gap is a re-count of the SAME file: the person's ticks and
      // the conversation they are reading stay. Re-ticking everything here
      // would import the fifty they had just unticked, permanently.
      const keepTicksAndReader = (): void => {
        if (data.note === 'turnsOnly' && before) {
          // Sessions are re-stitched at the new pause and get new ids
          // (doc 118 §21): an unticked EXCHANGE stays out, so a session that
          // holds one is unticked, and every other session stays ticked.
          setSelected(prev => {
            const kept = new Set(prev);
            const out = new Set(before.conversations.filter(c => !kept.has(c.id)).flatMap(c => c.exchanges ?? []));
            return data.conversations.filter(c => !(c.exchanges ?? []).some(x => out.has(x))).map(c => c.id);
          });
        } else {
          setSelected(prev => prev.filter(x => ids.has(x)));
        }
        const first = data.conversations[0];
        if (open && ids.has(open)) void openConversation(chosen, open, gap);
        else if (!data.preview && first) void openConversation(chosen, first.id, gap);
        else { setPage(data.preview ?? null); setOpenId(data.preview ? (first?.id ?? null) : null); }
      };
      if (recount) {
        keepTicksAndReader();
        return;
      }
      setSelected(res.data.conversations.map(c => c.id));
      setPage(res.data.preview ?? null);
      setOpenId(res.data.preview ? (res.data.conversations[0]?.id ?? null) : null);
      // The reader never stands empty beside a list: the first conversation
      // opens, so the person sees at once who said what (doc 118 §18).
      const first = res.data.conversations[0];
      if (!res.data.preview && first) void openConversation(chosen, first.id, gap);
    } catch (err) {
      console.warn('[chat-import] inspect failed:', err);
      if (alive.current) setError(IPC_TIMEOUT);
    } finally {
      if (alive.current) {
        setBusy(false);
        // A drop refused DURING this read was about this read: once it is over
        // the refusal no longer says anything true.
        setError(prev => (prev === 'BUSY' ? undefined : prev));
      }
    }
  }, [openConversation]);

  /**
   * An export dropped on the BOARD (doc 118 §16): the plane already asked main
   * and opened this window. Taken once at mount, and on the event when the
   * window was already open; main's cache makes this read instant.
   */
  const gapRef = useRef(gapMinutes);
  useEffect(() => { gapRef.current = gapMinutes; }, [gapMinutes]);
  useEffect(() => {
    const take = () => {
      const p = takePendingChatImportPath();
      if (p) { setDroppedExtra(0); void inspect(p, gapRef.current); }
    };
    take();
    window.addEventListener(OPEN_CHAT_IMPORT_EVENT, take);
    return () => window.removeEventListener(OPEN_CHAT_IMPORT_EVENT, take);
  }, [inspect]);

  const pick = useCallback(async function pickImpl() {
    const chosen = await window.mnemo.dialog.selectFile(FILE_FILTERS);
    // A cancel says nothing at all.
    if (!chosen || !alive.current) return;
    setDroppedExtra(0);
    await inspect(chosen, gapMinutes);
  }, [inspect, gapMinutes]);

  /**
   * 🚨 A file dropped on the window: the house zone (native listeners, the
   * canvas's own `drop` sits below React). One file at a time; a drop of
   * several reads the first and SAYS the others were left (doc 118 §14).
   */
  const takeDrop = useCallback(function takeDropImpl(files: File[]) {
    // 🚨 The zone stays ON while a file is read: switched off, a second drop
    // fell through to the board, which took it as a capture of its own
    // (verifier pass, 2026-11-18). Taken here, it is refused in words.
    if (busyRef.current) { setError('BUSY'); return; }
    const paths = files.map(f => filePathOf(f)).filter((p): p is string => p !== null);
    const [first] = paths;
    if (!first) { setError('NO_PATH'); setErrorReport(null); return; }
    setDroppedExtra(paths.length - 1);
    void inspect(first, gapMinutes);
  }, [inspect, gapMinutes]);
  const [dropZone, setDropZone] = useState<HTMLElement | null>(null);
  const dragOver = useGalleryDropZone(dropZone, { enabled: true, onFiles: takeDrop });

  const changeGap = useCallback((gap: number) => {
    setGapMinutes(gap);
    if (path) void inspect(path, gap, true);
  }, [inspect, path]);

  const platformName = file ? t('chatImport.platformVault', { platform: file.platform }) : '';
  const destination = resolveDestination({
    mode: destMode, vaults: vaults ?? [], platformName, expertChoice, newName, newProvisional,
  });

  /**
   * The vault to write into: the chosen one, or a new one created now and
   * found again in the list by its name (the capture's own recipe: create and
   * attach are awaited, so it answers almost at once).
   */
  const ensureVault = useCallback(async function ensureVaultImpl(dest: Destination): Promise<Vault> {
    if (dest.kind === 'existing') return dest.vault;
    if (dest.kind === 'none') throw new Error(dest.why === 'noName' ? 'NO_VAULT_NAME' : 'NO_VAULT');
    const before = new Set((vaults ?? []).map(v => v.workspaceId));
    await createWatchedVault({
      name: dest.name, caller: 'ChatImport',
      target: { ...IMPORT_VAULT_TARGET, extensions: [...IMPORT_VAULT_TARGET.extensions] }, watchOwnFolder: true,
      provisional: dest.provisional, icon: '💬',
    });
    for (let tries = 0; tries < 5; tries++) {
      const list = await refreshVaults();
      const mine = list.find(v => !before.has(v.workspaceId) && v.name === dest.name);
      if (mine) return mine;
      await new Promise(r => setTimeout(r, 400));
    }
    throw new Error('VAULT_NOT_READY');
  }, [vaults, refreshVaults]);

  const runImport = useCallback(async function runImportImpl() {
    if (!path || destination.kind === 'none') return;
    setBusy(true);
    setError(undefined);
    try {
      const target = await ensureVault(destination);
      const res = await withIpcTimeout(window.mnemo.chatImport.ingest({
        path, workspaceId: target.workspaceId, conversationIds: selected, gapMinutes,
      }), 'chatImport.ingest', INSPECT_MS);
      if (!alive.current) return;
      if (res.success && res.data) {
        setDone(res.data); setLanded(target); setLandedNote(null);
        setLanding(res.data.written > 0);
        setLandingName(target.name);
      }
      else setError(res.error ?? 'unknown');
    } catch (err) {
      // ⚠️ Main may still be writing: a ceiling stops the WAIT, not the work.
      console.warn('[chat-import] ingest failed:', err);
      if (alive.current) setError(err instanceof Error && /^[A-Z_]+$/.test(err.message) ? err.message : IPC_TIMEOUT);
    } finally {
      if (alive.current) setBusy(false);
    }
  }, [path, destination, ensureVault, selected, gapMinutes]);

  const sections = useMemo(() => byDay(page?.bursts ?? []), [page]);

  /** The list stepped aside to read in large (doc 118 §22). */
  const [wide, setWide] = useState(false);

  /**
   * One burst again, its texts whole: an answer longer than the wire's cap
   * came cut, and 323 answers of a real Gemini Takeout were (doc 118 §22).
   */
  const showFull = useCallback(function showFullImpl(burst: ChatImportBurst) {
    if (!path || !openId || !page) return;
    const at = page.bursts.indexOf(burst);
    if (at < 0) return;
    void (async () => {
      try {
        const res = await withIpcTimeout(window.mnemo.chatImport.bursts({
          path, conversationId: openId, offset: page.offset + at, limit: 1, gapMinutes, fullText: true,
        }), 'chatImport.bursts', INSPECT_MS);
        if (!alive.current) return;
        const whole = res.success ? res.data?.bursts[0] : undefined;
        if (!whole) { setError(res.error ?? 'unknown'); return; }
        setPage(prev => (prev ? { ...prev, bursts: prev.bursts.map(b => (b === burst ? whole : b)) } : prev));
      } catch (err) {
        console.warn('[chat-import] full text failed:', err);
        if (alive.current) setError(IPC_TIMEOUT);
      }
    })();
  }, [path, openId, page, gapMinutes]);
  /** The next page of the open conversation; a page that did not come is SAID, not a button that did nothing. */
  const nextPage = (): void => {
    if (!path || !openId || !page) return;
    void (async () => {
      try {
        const res = await withIpcTimeout(window.mnemo.chatImport.bursts({
          path, conversationId: openId, offset: page.offset + page.bursts.length, limit: PAGE, gapMinutes,
        }), 'chatImport.bursts', INSPECT_MS);
        if (!alive.current) return;
        // A page that did not come is SAID, not a button that did nothing.
        if (!res.success || !res.data) { setError(res.error ?? 'unknown'); return; }
        setPage({ ...res.data, offset: page.offset, bursts: [...page.bursts, ...res.data.bursts] });
      } catch (err) {
        console.warn('[chat-import] next page failed:', err);
        if (alive.current) setError(IPC_TIMEOUT);
      }
    })();
  };
  const selfName = profileName ?? t('chatImport.you');
  const verdict = file ? accountingVerdict(file.totals.seen, file.totals.accountedFor) : 'unmeasured';

  return (
    <WidgetShell
      id={id}
      title={t('chatImport.title')}
      icon="💬"
      initialX={initialX}
      initialY={initialY}
      initW={CHAT_IMPORT_INIT_W}
      initH={CHAT_IMPORT_INIT_H}
      minW={380}
      minH={360}
      zIndex={zIndex}
      canvasRef={canvasRef}
      others={others}
      onFocus={onFocus}
      onClose={onClose}
      onDragEnd={onDragEnd}
      onResizeEnd={onResizeEnd}
      onGuide={onGuide}
    >
      <div
        ref={setDropZone}
        data-testid="chat-import-body"
        data-drag-over={dragOver ? 'true' : undefined}
        // 🚨 The window itself never scrolls (field 2026-11-19: « le bouton en
        // bas du scroll, pas UX friendly »). Three bands: the top (header, scan,
        // pause), the list beside the conversation taking every pixel left
        // (each of the two scrolls on its own), and the bottom bar with the
        // vault and Import, always in sight. See conversationBrowser.css.
        className="cif"
        style={{
          // The whole window is the drop zone; it says so only while a file is over it.
          outline: dragOver ? '2px dashed var(--accent)' : 'none', outlineOffset: -6,
          background: dragOver ? 'var(--accent-soft)' : undefined,
        }}
      >
        <ImportHead busy={busy} pick={pick} file={file} scanFolded={scanFolded} toggleScan={toggleScan} t={t} />

        <FileNotices file={file} droppedExtra={droppedExtra} error={error} errorReport={errorReport} t={t} />

        {file ? (
          <>
            <ReadNotes file={file} t={t} />

            <div className="cif-top">
            {/* The scan: who is kept, what is set aside and WHY (a large
                `no-prefix` is the sign of a wrong guess about the file, doc 118
                §7), when it happened. Re-keyed per file so it lights up once
                for each file read, and never on a re-render. */}
            {scanFolded ? null : <ScanPanel key={`${file.fileName}-${file.bytes}`} file={file} selfName={selfName} />}

            {/* The silence that closes one exchange: each exchange becomes one memory. */}
            <GapPicker file={file} gapMinutes={gapMinutes} busy={busy} changeGap={changeGap} t={t} />

            {/* 🎭 Said only when something is MISSING from the count: the
                balanced and the unmeasured cases printed a line nobody could
                read (field 2026-11-19, « c'est incompréhensible »), and what
                was set aside is already in the scan, in words. */}
            {verdict === 'short' ? (
              <p style={{ ...muted, color: 'var(--accent-warning-text)' }} data-testid="chat-import-short">
                {t('chatImport.short', { seen: file.totals.seen ?? 0, kept: file.totals.accountedFor ?? 0 })}
              </p>
            ) : null}
            </div>

            <div className="cib-scope">
              {landing && done && file ? (
                <ImportLanding
                  vaultName={landingName}
                  conversations={landedConversations(file.conversations, selected, done.gapConflicts ?? [])}
                  messages={done.turns}
                  onClose={() => setLanding(false)}
                />
              ) : (
              <div className={`cib${wide ? ' wide' : ''}`}>
                <ConversationList file={file} openId={openId} selected={selected} setSelected={setSelected} path={path} gapMinutes={gapMinutes} openConversation={openConversation} t={t} />

            {page && openId ? (
              <Reader file={file} openId={openId} wide={wide} setWide={setWide} selected={selected} setSelected={setSelected} sections={sections} selfName={selfName} showFull={showFull} page={page} nextPage={nextPage} t={t} />
            ) : null}
              </div>
              )}
            </div>

            <div className="cif-bottom">
            <DestinationBar
              destMode={destMode} setDestMode={setDestMode} destination={destination} platformName={platformName}
              expertChoice={expertChoice} setExpertChoice={setExpertChoice} vaults={vaults} newName={newName}
              setNewName={setNewName} newProvisional={newProvisional} setNewProvisional={setNewProvisional}
              selected={selected} busy={busy} runImport={runImport} t={t}
            />

            <ImportOutcome
              done={done} landed={landed} landedNote={landedNote} setLandedNote={setLandedNote}
              setLanded={setLanded} refreshVaults={refreshVaults} t={t}
            />
            </div>
          </>
        ) : null}
      </div>
    </WidgetShell>
  );
}
