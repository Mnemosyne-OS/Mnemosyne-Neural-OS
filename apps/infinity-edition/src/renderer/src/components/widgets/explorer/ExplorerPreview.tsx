// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ExplorerPreview — the right-hand column of the explorer: the chosen file,
 * shown and played, with what was MEASURED about it (doc 174 §10, lot 1).
 *
 * The size and date come from main's stat; the picture's dimensions and a
 * clip's duration are read from the element once it has loaded. Nothing is
 * shown before it is known: `—` is a value nobody measured, never a zero.
 *
 * Several files chosen: the column says how many and offers what applies to
 * all of them (send the images to the chat), nothing per-file.
 *
 * @module components/widgets/explorer/ExplorerPreview
 */
import { useEffect, useRef, useState } from 'react';
import { Captions, ExternalLink, File, FileText, FolderSearch, Loader2, Maximize2, MessageSquareShare, Music, Play, Volume2 } from 'lucide-react';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { formatBytes, formatDate, formatDuration, mediaUrl, sayError, UNKNOWN, type ExplorerFileRow } from './explorerView';
import { useReleaseMedia } from './useReleaseMedia';
import { filmHandlers, type FilmLink } from './filmLink';
import { transcribeFile } from './transcribeFile';
import { openRecorder } from '../../../lib/recorderDeepLink';
import ExplorerAppButtons from './ExplorerAppButtons';
import { glass, glassButton, iconButton, MEMORY, NEVER, primaryButton } from './explorerStyles';

interface Props {
  file: ExplorerFileRow | null;
  chosenCount: number;
  chosenImages: number;
  /** False where the chat cannot read the image (outside its fence): the button is not offered. */
  canSendToChat: boolean;
  mediaKey: string;
  lang: string;
  t: (key: string, params?: Record<string, string | number>) => string;
  onFullscreen: () => void;
  onSendToChat: () => void;
  /** This sound is the one the music bar plays. */
  playing: boolean;
  onPlay: () => void;
  /** A note: open it in the explorer's own editor panel (§15). */
  onOpenHere?: () => void;
  /** A film tells the window it plays: the music waits, the far view picks it up. */
  film?: FilmLink;
  /** The film was clicked: it starts at once. Never on a keyboard pass or a return from afar. */
  autoPlay?: boolean;
}

type Busy = null | 'open' | 'reveal' | 'transcribe';

export default function ExplorerPreview({ file, chosenCount, chosenImages, canSendToChat, mediaKey, lang, t, onFullscreen, onSendToChat, playing, onPlay, onOpenHere, film, autoPlay = false }: Props) {
  const [dims, setDims] = useState<{ path: string; w: number; h: number } | null>(null);
  const [duration, setDuration] = useState<{ path: string; sec: number } | null>(null);
  const [mediaFailed, setMediaFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  /** The file went to the Recorder: said here, the progress is shown there. */
  const [sent, setSent] = useState(false);
  const mediaRef = useRef<HTMLMediaElement | null>(null);
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);
  // A sound plays in the music bar (§14): the preview has no player of its own.
  const src = file && (file.kind === 'image' || file.kind === 'video') ? mediaUrl(file.path, mediaKey) : null;
  useReleaseMedia(mediaRef, src);

  if (chosenCount > 1) {
    return (
      <aside style={{ ...glass, borderRadius: 14, padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 15, fontWeight: 600 }}>{t('explorer.chosenCount', { count: chosenCount })}</div>
        {chosenImages > 0 && canSendToChat && (
          <button type="button" style={glassButton} onClick={onSendToChat}>
            <MessageSquareShare size={13} />{t('explorer.sendToChatN', { count: chosenImages })}
          </button>
        )}
      </aside>
    );
  }
  if (!file) return null;

  // A sound or a film goes to the Recorder, which transcribes it and shows the text.
  const transcribe = async () => {
    setBusy('transcribe');
    setError(null);
    setSent(false);
    const res = await transcribeFile(file.path);
    if (!aliveRef.current) return;
    setBusy(null);
    if (res.ok) {
      setSent(true);
      openRecorder();
    } else {
      setError(res.reason === 'failed'
        ? t('explorer.transcribe.failed', { error: res.error })
        : t(`explorer.transcribe.${res.reason}`));
      if (res.reason !== 'failed') openRecorder();
    }
  };

  const run = async (what: Exclude<Busy, null | 'transcribe'>) => {
    setBusy(what);
    setError(null);
    try {
      const res = await withIpcTimeout(
        what === 'open' ? window.mnemo.explorer.openFile({ path: file.path }) : window.mnemo.explorer.reveal({ path: file.path }),
        `explorer.${what}`,
      );
      if (aliveRef.current && !res?.success) setError(sayError(t, res?.error));
    } catch (err) {
      console.error(`[Explorer] ${what} failed:`, err);
      if (aliveRef.current) setError(sayError(t, err instanceof Error ? err.message : String(err)));
    } finally {
      if (aliveRef.current) setBusy(null);
    }
  };

  const myDims = dims && dims.path === file.path ? dims : null;
  const myDuration = duration && duration.path === file.path ? duration.sec : null;
  const failed = mediaFailed === file.path;
  const Icon = file.kind === 'doc' ? FileText : File;
  const row = (label: string, value: string) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 12 }}>
      <span style={{ color: 'var(--text-muted)' }}>{label}</span>
      <span style={{ fontVariantNumeric: 'tabular-nums', textAlign: 'right', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{value}</span>
    </div>
  );

  return (
    <aside style={{ ...glass, borderRadius: 14, padding: 12, display: 'flex', flexDirection: 'column', gap: 10, minHeight: 0 }}>
      <div style={{
        position: 'relative', borderRadius: 10, overflow: 'hidden', background: 'var(--bg-void)',
        minHeight: 160, display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        {file.kind === 'image' && src && !failed && (
          <img
            key={file.path}
            src={src}
            alt={file.name}
            draggable={false}
            onLoad={(e) => setDims({ path: file.path, w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            onError={() => setMediaFailed(file.path)}
            onDoubleClick={onFullscreen}
            style={{ width: '100%', maxHeight: 320, objectFit: 'contain', display: 'block', cursor: 'zoom-in' }}
          />
        )}
        {file.kind === 'video' && src && !failed && (
          <video
            key={file.path}
            ref={(el) => { mediaRef.current = el; }}
            src={src}
            controls
            // A click on a film plays it; the music waits (filmLink).
            autoPlay={autoPlay}
            preload="metadata"
            {...filmHandlers(film, file.path)}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              setDuration({ path: file.path, sec: v.duration });
              if (v.videoWidth > 0) setDims({ path: file.path, w: v.videoWidth, h: v.videoHeight });
            }}
            onError={() => setMediaFailed(file.path)}
            style={{ width: '100%', maxHeight: 320, display: 'block', background: 'var(--bg-void)' }}
          />
        )}
        {file.kind === 'audio' && (
          <div style={{ padding: 22, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, color: MEMORY }}>
            {playing ? <Volume2 size={34} /> : <Music size={34} />}
            <button type="button" style={primaryButton} onClick={onPlay} disabled={playing}>
              {playing ? t('explorer.player.nowPlaying') : <><Play size={13} />{t('explorer.player.play')}</>}
            </button>
          </div>
        )}
        {(failed || (!src && file.kind !== 'audio')) && (
          <div style={{ padding: 24, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, color: 'var(--text-muted)', textAlign: 'center' }}>
            <Icon size={34} />
            {failed && <span style={{ fontSize: 11.5 }}>{t('explorer.unplayable')}</span>}
          </div>
        )}
      </div>

      <div style={{ fontSize: 13, fontWeight: 600, wordBreak: 'break-word' }}>{file.name}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {row(t('explorer.size'), formatBytes(file.size, lang))}
        {row(t('explorer.modified'), formatDate(file.mtime, lang))}
        {(file.kind === 'image' || file.kind === 'video') && row(t('explorer.dimensions'), myDims ? `${myDims.w} × ${myDims.h}` : UNKNOWN)}
        {file.kind === 'video' && row(t('explorer.duration'), formatDuration(myDuration))}
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 12 }}>
          <span style={{ color: 'var(--text-muted)' }}>{t('explorer.memory')}</span>
          <span style={{ color: file.memory === 'mem' ? MEMORY : file.memory === 'excluded' ? NEVER : 'var(--text-secondary)' }}>
            {t(`explorer.mem.${file.memory}`)}
          </span>
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {(file.kind === 'image' || file.kind === 'video') && !failed && (
          <button type="button" style={glassButton} onClick={onFullscreen}><Maximize2 size={13} />{t('explorer.fullscreen')}</button>
        )}
        {file.kind === 'image' && canSendToChat && (
          <button type="button" style={glassButton} onClick={onSendToChat}><MessageSquareShare size={13} />{t('explorer.sendToChat')}</button>
        )}
        {onOpenHere && (
          <button type="button" style={primaryButton} onClick={onOpenHere}><FileText size={13} />{t('explorer.note.openHere')}</button>
        )}
        {(file.kind === 'audio' || file.kind === 'video') && (
          <button type="button" style={glassButton} disabled={!!busy} onClick={() => { void transcribe(); }}>
            {busy === 'transcribe' ? <Loader2 size={13} className="mnemo-spin" /> : <Captions size={13} />}
            {t(busy === 'transcribe' ? 'explorer.transcribe.busy' : 'explorer.transcribe.button')}
          </button>
        )}
        <ExplorerAppButtons path={file.path} t={t} onError={setError} />
        {/* Inside Mnemosyne first; the program of the OS is the icon beside (§15). */}
        <button
          type="button"
          style={iconButton}
          title={t('explorer.openWith')}
          aria-label={t('explorer.openWith')}
          disabled={!!busy}
          onClick={() => { void run('open'); }}
        >{busy === 'open' ? <Loader2 size={14} className="mnemo-spin" /> : <ExternalLink size={14} />}</button>
        <button
          type="button"
          style={iconButton}
          title={t('explorer.reveal')}
          aria-label={t('explorer.reveal')}
          disabled={!!busy}
          onClick={() => { void run('reveal'); }}
        >{busy === 'reveal' ? <Loader2 size={14} className="mnemo-spin" /> : <FolderSearch size={14} />}</button>
      </div>
      {sent && <div role="status" style={{ fontSize: 11.5, color: 'var(--accent-success-text)' }}>{t('explorer.transcribe.sent')}</div>}
      {error && <div role="alert" style={{ fontSize: 11.5, color: 'var(--accent-danger-text)' }}>{error}</div>}
    </aside>
  );
}
