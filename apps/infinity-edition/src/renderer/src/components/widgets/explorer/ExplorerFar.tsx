// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ExplorerFar — the explorer once the board pulls away (doc 59 §6, doc 174 §21).
 *
 * Up close it is a tool: places, layouts, sizes, a preview. From a distance
 * those are grey smudges, and what still carries information is the folder's
 * name, what memory does with it, and what it holds. `farMode` decides which
 * of these this view draws:
 *  - the sounds of the folder as a playlist: a click plays one, and the
 *    window's player (ExplorerPlayer) then fills the view;
 *  - the contact sheet of its pictures and films. A click on a film plays it
 *    HERE, with the folder's other films beside it, and the next one follows;
 *  - a card per note, with its first lines, when the folder holds notes or
 *    documents (PDF, Word, PowerPoint) and no sound, picture or film. A
 *    document's card carries its format instead of lines.
 *    Those are the one thing fetched here (useNotePreviews), capped and kept.
 *    A click opens the note in a window of its own (ExplorerNoteWidget).
 *
 * A folder of sounds that also holds pictures or films shows both: the
 * playlist, the sheet under it. While music plays the player is the view;
 * its « folder » button brings this view back, and `onDeck` returns to it.
 *
 * The film plays in this view only: back up close it stops, the full view
 * (ExplorerLightbox) is where a film is watched up close.
 *
 * @module components/widgets/explorer/ExplorerFar
 */
import { useRef, useState } from 'react';
import { EyeOff, FileText, Film, Folder, ListMusic, Music, Play, X } from 'lucide-react';
import { mediaUrl, sayError, thumbUrl, type ExplorerFileRow, type FolderMemory } from './explorerView';
import { farDocFormat, farMode, farNotes, farSounds, farVideos, nextVideo, noteTitle } from './farView';
import { isNote } from './noteText';
import { useNotePreviews } from './useNotePreviews';
import { requestFileNoteWindow } from '../../../lib/noteDeepLink';
import { useReleaseMedia } from './useReleaseMedia';
import { filmHandlers, type FilmAt, type FilmLink } from './filmLink';
import { CHOSEN, glass, glassButton, iconButton, MEMORY, NEVER } from './explorerStyles';

interface Props {
  folderName: string | null;
  memory: FolderMemory | null;
  total: number | null;
  files: ExplorerFileRow[];
  mediaKey: string | null;
  /** The film playing in this view, `null` for none. */
  video: string | null;
  t: (key: string, params?: Record<string, string | number>) => string;
  onOpen: (path: string) => void;
  /** Plays the folder from its first sound. */
  onPlayAll: () => void;
  onVideo: (path: string | null) => void;
  /** Music is queued: the way back to the player. Absent when nothing plays. */
  onDeck?: () => void;
  /** The film tells the window it plays: the music waits. */
  film?: FilmLink;
  /** The film that played up close and the second it was at. */
  startAt?: FilmAt | null;
}

const SHEET_MAX = 24;
/** The sheet under a playlist: two rows, the playlist keeps the room. */
const SHEET_UNDER_SOUNDS = 12;

export default function ExplorerFar({ folderName, memory, total, files, mediaKey, video, t, onOpen, onPlayAll, onVideo, onDeck, film, startAt }: Props) {
  // The player draws the view while music plays; here, the queue never decides the mode.
  const mode = farMode(files, false, video);
  const notes = mode === 'notes' ? farNotes(files) : [];
  // Only a note has lines to show: a PDF or a Word file is not read as text.
  const textNotes = notes.filter(f => isNote(f.name));
  const previews = useNotePreviews(textNotes, mode === 'notes');
  // The page holds 120 files; the folder may hold more than what is drawn here.
  const partial = total !== null && files.length < total;
  const media = files.filter(f => f.kind === 'image' || f.kind === 'video');

  const sheet = (max: number, grow: boolean) => mediaKey && media.length > 0 && (
    <div style={{ ...(grow ? { flex: 1, minHeight: 0 } : { flex: '0 0 auto' }), display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '1.4cqi', alignContent: 'start', overflow: 'hidden' }}>
      {media.slice(0, max).map(f => (
        <button
          key={f.path}
          type="button"
          title={f.kind === 'video' ? t('explorer.far.playVideo', { name: f.name }) : f.name}
          // A film plays here at one click; a picture keeps the double-click to the full view.
          onClick={f.kind === 'video' ? () => onVideo(f.path) : undefined}
          onDoubleClick={f.kind === 'video' ? undefined : () => onOpen(f.path)}
          style={{ position: 'relative', aspectRatio: '1 / 1', padding: 0, border: 'none', borderRadius: '1.4cqi', overflow: 'hidden', background: 'var(--bg-void)', cursor: 'pointer' }}
        >
          <img
            src={thumbUrl(f.path, mediaKey, 192, f.mtime)}
            alt=""
            loading="lazy"
            draggable={false}
            onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }}
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
          {f.kind === 'video' && (
            <Play style={{ position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)', width: '4cqi', height: '4cqi', color: 'var(--text-primary)', filter: 'drop-shadow(0 0 4px var(--bg-void))' }} />
          )}
        </button>
      ))}
    </div>
  );

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', gap: '3cqi', padding: '4cqi', containerType: 'inline-size', boxSizing: 'border-box' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '2.5cqi', minWidth: 0 }}>
        <Folder style={{ width: '6cqi', height: '6cqi', color: 'var(--text-secondary)', flex: '0 0 auto' }} />
        <span style={{ fontSize: '6cqi', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {folderName ?? t('explorer.title')}
        </span>
        {memory === 'mem' && <span title={t('explorer.mem.mem')} style={{ color: MEMORY, fontSize: '6cqi' }}>∞</span>}
        {memory === 'excluded' && <EyeOff style={{ color: NEVER, width: '5cqi', height: '5cqi' }} />}
        <span style={{ flex: 1 }} />
        {total !== null && <span style={{ fontSize: '4.5cqi', color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>{total}</span>}
        {onDeck && (
          <button
            type="button"
            onClick={onDeck}
            title={t('explorer.far.showDeck')}
            aria-label={t('explorer.far.showDeck')}
            style={{ ...glassButton, height: 'auto', padding: '1.2cqi', borderRadius: '1.8cqi' }}
          ><ListMusic style={{ width: '4cqi', height: '4cqi', color: CHOSEN }} /></button>
        )}
      </div>

      {mode === 'video' && video && mediaKey && (
        <FarVideo video={video} videos={farVideos(files)} mediaKey={mediaKey} t={t} onVideo={onVideo} film={film} startAt={startAt} />
      )}

      {mode === 'sounds' && (
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: '2cqi' }}>
          <button type="button" onClick={onPlayAll} style={{ ...glassButton, alignSelf: 'flex-start', height: 'auto', padding: '1.6cqi 3cqi', gap: '1.6cqi', fontSize: '3.2cqi', borderRadius: '2cqi' }}>
            <Play style={{ width: '3.6cqi', height: '3.6cqi', color: CHOSEN }} />
            {t('explorer.far.playAll')}
          </button>
          <ol aria-label={t('explorer.far.playlist')} style={{ flex: 1, minHeight: 0, overflowY: 'auto', margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '0.5cqi' }}>
            {farSounds(files).map((f, i) => (
              <li key={f.path}>
                <button
                  type="button"
                  title={f.path}
                  onClick={() => onOpen(f.path)}
                  style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '2cqi', padding: '1.1cqi 2cqi', borderRadius: '1.4cqi', cursor: 'pointer', textAlign: 'left', fontSize: '3cqi', color: 'var(--text-secondary)', background: 'transparent', border: '1px solid transparent' }}
                >
                  <span style={{ width: '5cqi', flex: '0 0 auto', fontVariantNumeric: 'tabular-nums', color: 'var(--text-muted)' }}>{String(i + 1).padStart(2, '0')}</span>
                  <Music style={{ width: '3cqi', height: '3cqi', flex: '0 0 auto', color: MEMORY }} />
                  <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name}</span>
                </button>
              </li>
            ))}
          </ol>
          {partial && <span style={{ fontSize: '2.6cqi', color: 'var(--text-muted)' }}>{t('explorer.far.partial', { shown: files.length, total: total ?? 0 })}</span>}
          {sheet(SHEET_UNDER_SOUNDS, false)}
        </div>
      )}

      {mode === 'sheet' && sheet(SHEET_MAX, true)}

      {mode === 'notes' && (
        <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(30cqi, 1fr))', gridAutoRows: '22cqi', gap: '2cqi', alignContent: 'start', overflow: 'hidden' }}>
          {notes.map(f => {
            const p = previews.get(f.path);
            const doc = farDocFormat(f.name);
            return (
              <button
                key={f.path}
                type="button"
                title={f.path}
                // One click: a note or a PDF opens in a window of its own (a
                // note editable). Not through `onOpen` for those: the explorer's
                // panel is drawn up close only, so from afar it opened nowhere.
                // Word and PowerPoint have no editor here: `onOpen` hands them
                // to the application of the system, where they are edited.
                onClick={() => { if (doc && doc !== 'PDF') onOpen(f.path); else requestFileNoteWindow(f.path, f.name); }}
                style={{ ...glass, display: 'flex', flexDirection: 'column', gap: '1.2cqi', padding: '2.2cqi 2.6cqi', borderRadius: '2cqi', textAlign: 'left', cursor: 'pointer', minWidth: 0, minHeight: 0, overflow: 'hidden' }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '1.4cqi', minWidth: 0 }}>
                  <FileText style={{ width: '3.4cqi', height: '3.4cqi', flex: '0 0 auto', color: MEMORY }} />
                  <span style={{ fontSize: '3.2cqi', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{doc ? f.name.replace(/\.[^.]+$/, '') : noteTitle(f.name)}</span>
                </span>
                {doc && <span style={{ alignSelf: 'flex-start', fontSize: '2.2cqi', fontWeight: 600, letterSpacing: '0.08em', padding: '0.4cqi 1.2cqi', borderRadius: '1cqi', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}>{doc}</span>}
                {!doc && (!p || p.state === 'loading') && <span style={{ fontSize: '2.4cqi', color: 'var(--text-muted)' }}>{t('explorer.far.noteReading')}</span>}
                {p?.state === 'error' && <span role="status" style={{ fontSize: '2.4cqi', color: 'var(--accent-warning-text)' }}>{sayError(t, p.code)}</span>}
                {p?.state === 'ok' && (p.lines.length === 0
                  ? <span style={{ fontSize: '2.4cqi', color: 'var(--text-muted)' }}>{t('explorer.far.noteEmpty')}</span>
                  : (
                    <span style={{ display: 'flex', flexDirection: 'column', gap: '0.5cqi', fontSize: '2.4cqi', color: 'var(--text-secondary)', lineHeight: 1.35 }}>
                      {p.lines.map((l, i) => <span key={i} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l}</span>)}
                    </span>
                  ))}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface VideoProps {
  video: string;
  videos: ExplorerFileRow[];
  mediaKey: string;
  t: Props['t'];
  onVideo: (path: string | null) => void;
  film?: FilmLink;
  startAt?: FilmAt | null;
}

/** A film of the folder, read from afar, its siblings in a column beside it. */
function FarVideo({ video, videos, mediaKey, t, onVideo, film, startAt }: VideoProps) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useReleaseMedia(ref, video);
  /** The film the media element refused: said on screen, never a black frame. */
  const [failed, setFailed] = useState<string | null>(null);
  const name = videos.find(v => v.path === video)?.name ?? video;
  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', gap: '2cqi' }}>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '1.4cqi' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1.6cqi', minWidth: 0 }}>
          <Film style={{ width: '3.6cqi', height: '3.6cqi', flex: '0 0 auto', color: CHOSEN }} />
          <span style={{ fontSize: '3.4cqi', fontWeight: 600, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
          <button
            type="button"
            style={{ ...iconButton, width: '6cqi', height: '6cqi', borderRadius: '1.8cqi' }}
            title={t('explorer.far.videoClose')}
            aria-label={t('explorer.far.videoClose')}
            onClick={() => onVideo(null)}
          ><X style={{ width: '3.4cqi', height: '3.4cqi' }} /></button>
        </div>
        <video
          key={video}
          ref={ref}
          src={mediaUrl(video, mediaKey)}
          controls
          autoPlay
          {...filmHandlers(film, video)}
          // The film that played up close goes on from where it was.
          onLoadedMetadata={(e) => { if (startAt?.path === video && startAt.at > 0) e.currentTarget.currentTime = startAt.at; }}
          onEnded={() => { const n = nextVideo(videos, video); if (n) onVideo(n); }}
          onError={(e) => {
            console.warn(`[Explorer] far film unreadable: ${video} code ${e.currentTarget.error?.code ?? '?'}`);
            setFailed(video);
          }}
          style={{ flex: 1, minHeight: 0, width: '100%', background: 'var(--bg-void)', borderRadius: '1.6cqi', objectFit: 'contain', display: failed === video ? 'none' : 'block' }}
        />
        {failed === video && <div role="status" style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '3cqi', color: 'var(--accent-warning-text)' }}>{t('explorer.unplayable')}</div>}
      </div>
      {videos.length > 1 && (
        <ol aria-label={t('explorer.far.videos')} style={{ width: '26cqi', flex: '0 0 auto', overflowY: 'auto', margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '1.2cqi' }}>
          {videos.map(v => {
            const on = v.path === video;
            return (
              <li key={v.path}>
                <button
                  type="button"
                  aria-current={on ? 'true' : undefined}
                  title={v.name}
                  onClick={() => { if (!on) onVideo(v.path); }}
                  style={{ width: '100%', padding: 0, borderRadius: '1.4cqi', overflow: 'hidden', cursor: 'pointer', background: 'var(--bg-void)', display: 'block',
                    border: on ? `2px solid ${CHOSEN}` : '2px solid transparent' }}
                >
                  <img src={thumbUrl(v.path, mediaKey, 192, v.mtime)} alt="" loading="lazy" draggable={false}
                    onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }}
                    style={{ width: '100%', aspectRatio: '16 / 9', objectFit: 'cover', display: 'block' }} />
                  <span style={{ display: 'block', padding: '0.8cqi 1.2cqi', fontSize: '2.2cqi', textAlign: 'left', color: on ? 'var(--text-primary)' : 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v.name}</span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
