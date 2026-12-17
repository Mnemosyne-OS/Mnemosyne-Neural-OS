// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LibraryTiles — the library in a wide window: folders on the left, tiles on
 * the right (doc 112 §18).
 *
 * The list view keeps one long column, which in a full-screen window left the
 * middle of the screen empty and every folder far from the recording being
 * moved. Here every folder stays in view in the sidebar while the grid
 * scrolls, so a tile can always be dropped on any folder.
 *
 * Three things the pane can show, decided in one place:
 *  - a search or a filter: one flat grid across every folder, each tile saying
 *    which folder it is in (the rule of the list: a result is a flat list);
 *  - the library: the folders as tiles, then the recordings outside any folder;
 *  - one folder: its header (vault, transcribe the rest, free the space,
 *    delete) and its recordings.
 *
 * 🚨 Every drop target carries `data-rec-folder`. The pane of a search and the
 * sidebar itself carry an EMPTY one: a drop between two results, in the gap
 * between two sidebar entries or on « New folder » must not quietly take a
 * recording out of its folder. Only the entries are targets.
 *
 * @module widgets/recorder/LibraryTiles
 */
import { type ReactNode, useMemo } from 'react';
import { FileAudio, Folder, FolderPlus, Library } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { RenameField } from './RenameField';
import { ROOT_FOLDER, batchStats, folderTarget, sessionsIn } from './batchModel';
import { formatDuration } from './recorderModel';

interface Props {
  /** Every recording: what the counts are made of. */
  sessions: RecordingSession[];
  /** What the search and the filter leave, in list order. */
  visible: RecordingSession[];
  /** A search or a filter is narrowing the library. */
  narrowed: boolean;
  /** Every folder, already in the order the sidebar prints them. */
  folders: RecorderBatch[];
  /** The folder shown, or null for the library. */
  folder: string | null;
  onFolder: (id: string | null) => void;
  /** A folder's name, or its date when nobody named it (🎭 never an invented name). */
  titleOf: (batch: RecorderBatch) => string;
  renderTile: (session: RecordingSession, folderName?: string) => ReactNode;
  /** The header of the folder shown: the widget's folder card, as a header. */
  renderHeader: (batch: RecorderBatch, members: RecordingSession[]) => ReactNode;
  /** The drop target under a dragged recording. */
  over: string | null;
  /** « Outside every folder » lights only for recordings that ARE in a folder (the list's rule). */
  rootLit: boolean;
  zoneRef: (el: HTMLElement | null) => void;
  creating: boolean;
  onCreateStart: () => void;
  onCreateDone: (name: string | null) => void;
}

export default function LibraryTiles(p: Props) {
  const { t } = useI18n();
  const { folders, sessions, titleOf } = p;
  const known = useMemo(() => new Set(folders.map(b => b.id)), [folders]);
  const nameById = useMemo(() => new Map(folders.map(b => [b.id, titleOf(b)])), [folders, titleOf]);
  const members = useMemo(() => {
    const m = new Map<string | null, RecordingSession[]>();
    for (const b of folders) m.set(b.id, sessionsIn(sessions, b.id, known));
    m.set(null, sessionsIn(sessions, null, known));
    return m;
  }, [sessions, folders, known]);
  const shown = p.folder === null ? null : folders.find(b => b.id === p.folder) ?? null;
  const loose = members.get(null) ?? [];

  const sideItem = (id: string | null, icon: ReactNode, label: string, count: number) => {
    const target = id ?? ROOT_FOLDER;
    const chosen = p.folder === id && !p.narrowed;
    const lit = id === null ? p.rootLit : p.over === target;
    return (
      <button
        key={target}
        type="button"
        {...folderTarget(target)}
        data-testid={`side-${target}`}
        aria-current={chosen ? 'true' : undefined}
        className={`rec-side-item${chosen ? ' rec-side-chosen' : ''}${lit ? ' rec-drop-over' : ''}`}
        onClick={() => p.onFolder(id)}
        title={label}
      >
        {icon}
        <span className="rec-side-name">{label}</span>
        <span className="rec-side-count">{count}</span>
      </button>
    );
  };

  const grid = (list: RecordingSession[], withFolder: boolean) => (
    <div className="rec-tile-grid">
      {list.map(s => p.renderTile(s, withFolder && s.batch ? nameById.get(s.batch) : undefined))}
    </div>
  );

  return (
    <div className="rec-tiles" ref={p.zoneRef} {...folderTarget(ROOT_FOLDER)} data-testid="library-tiles">
      {/* 🚨 An empty target: only the ENTRIES take a drop. A miss in the gaps,
          on the label or on « New folder » is not « outside every folder ». */}
      <nav className="rec-side rec-glass" aria-label={t('recorder.folder.folders')} {...folderTarget('')}>
        {sideItem(null, <Library size={14} />, t('recorder.folder.library'), loose.length)}
        <div className="rec-side-label">{t('recorder.folder.folders')}</div>
        {folders.map(b => sideItem(b.id, <Folder size={14} />, p.titleOf(b), members.get(b.id)?.length ?? 0))}
        {p.creating ? (
          <div className="rec-side-create">
            <RenameField
              initial=""
              placeholder={t('recorder.folder.namePlaceholder')}
              label={t('recorder.folder.new')}
              testId="folder-create-input"
              onDone={p.onCreateDone}
            />
          </div>
        ) : (
          <button type="button" className="rec-side-item rec-side-new" data-testid="folder-create" onClick={p.onCreateStart}>
            <FolderPlus size={14} />
            <span className="rec-side-name">{t('recorder.folder.new')}</span>
          </button>
        )}
      </nav>

      <div className="rec-pane" data-testid="tiles-pane">
        {p.narrowed ? (
          // 🚨 An empty target: a drop between two results changes nothing.
          <div {...folderTarget('')}>{grid(p.visible, true)}</div>
        ) : shown ? (
          <div {...folderTarget(shown.id)} className="rec-pane-folder" data-testid={`pane-${shown.id}`}>
            {p.renderHeader(shown, members.get(shown.id) ?? [])}
            {(members.get(shown.id) ?? []).length > 0
              ? grid(members.get(shown.id) ?? [], false)
              : <div className={`rec-empty${p.over === shown.id ? ' rec-drop-over' : ''}`}>{t('recorder.folder.dropHere')}</div>}
          </div>
        ) : (
          <>
            {folders.length > 0 && (
              <section className="rec-pane-section">
                <h3 className="rec-pane-title">{t('recorder.folder.folders')}</h3>
                <div className="rec-tile-grid">
                  {folders.map((b) => {
                    const list = members.get(b.id) ?? [];
                    const st = batchStats(list);
                    return (
                      <button
                        key={b.id}
                        type="button"
                        {...folderTarget(b.id)}
                        data-testid={`folder-tile-${b.id}`}
                        className={`rec-folder-tile rec-glass${p.over === b.id ? ' rec-drop-over' : ''}`}
                        onClick={() => p.onFolder(b.id)}
                      >
                        <span className="rec-folder-icon" aria-hidden><Folder size={22} /></span>
                        <span className="rec-folder-name" title={p.titleOf(b)}>{p.titleOf(b)}</span>
                        <span className="rec-row-meta">
                          {st.files === 0
                            ? <span>{t('recorder.folder.empty')}</span>
                            : (
                              <>
                                <span className="rec-badge"><FileAudio size={11} /> {st.files}</span>
                                <span>{formatDuration(st.durationMs)}</span>
                                <span className={st.transcribed === st.files ? 'rec-pill rec-pill-ok' : 'rec-pill'}>
                                  {t('recorder.batch.transcribed', { done: String(st.transcribed), n: String(st.files) })}
                                </span>
                              </>
                            )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
            <section className="rec-pane-section">
              <h3 className="rec-pane-title">{t('recorder.folder.loose')}</h3>
              {loose.length > 0 ? grid(loose, false) : <div className="rec-line">{t('recorder.folder.allFiled')}</div>}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
