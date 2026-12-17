// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PreparePanel — the "Prepare" step of a video (doc 244 §7): what it needs
 * before it leaves.
 *
 *  - Platforms (doc 244 §8): one toggle per platform, its logo and its name.
 *    The choice is the video's (its root), kept by main; the Publish step
 *    picks the matching Buffer channels.
 *  - Language: the person corrects what the agent or the file name said.
 *  - File: folder, copy to the clipboard, drag to another app (doc 196 §19),
 *    and the lighter copies the encoding queue made (doc 196 §20).
 *  - The thumbnail (doc 244 §9) sits first: it is what a platform shows.
 *
 * @module widgets/review/PreparePanel
 */
import { useState } from 'react';
import { formatBytes } from '../explorer/explorerView';
import { PlatformIcon } from './PlatformIcon';
import { ThumbMaker, type ThumbIdeaSeed } from './ThumbMaker';
import { ContentCard } from './ContentCard';
import { ReviewIcon } from './ReviewIcon';
import { copyFilm, dragFilmOut, openFilmFolder, type VideoMarks } from './filmActions';
import { cleanFilmName, langCode, platformName, PLATFORMS, type FilmVideo, type Platform } from './reviewFilms';
import { FILM_LANGS, filmLang, isVideo, langName, type FilmLang, type PanelReview } from './reviewPanelModel';

type T = (key: string, params?: Record<string, string | number>) => string;

/** What step 2 needs: the approved video, and the calls that mark it, copy it and redraw its root. */
export interface PreparePanelProps {
  video: FilmVideo;
  t: T;
  lang: string;
  /** Marks this video (its root); answers whether main kept it. */
  onMarkVideo: (marks: VideoMarks) => Promise<boolean>;
  /** Asks a lighter copy of the last version (doc 196 §20). */
  onEncode?: (review: PanelReview) => void;
  mkey: string | null;
  /** A root main rewrote (a new thumbnail): the window shows it at once. */
  onReview: (review: PanelReview) => void;
}

/**
 * Step 2 of a film's page (doc 244 §7): what the video says and its public
 * title (§16), the thumbnail, the platforms the video
 * goes to, its language, and its file (folder, copy, drag, lighter copies).
 * Nothing here publishes: that is step 3.
 */
export function PreparePanel({ video, t, lang, mkey, onMarkVideo, onEncode, onReview }: PreparePanelProps) {
  const head = video.head;
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** A thumbnail idea from the proposals (doc 244 §18): the generator opens with it. */
  const [idea, setIdea] = useState<ThumbIdeaSeed | null>(null);
  const say = (ok: string | null, bad: string | null) => { setNotice(ok); setError(bad); };

  const togglePlatform = async (p: Platform) => {
    const next = video.platforms.includes(p) ? video.platforms.filter((x) => x !== p) : [...video.platforms, p];
    setBusy(true);
    say(null, null);
    await onMarkVideo({ platforms: next });
    setBusy(false);
  };
  const setLang = async (value: string) => {
    say(null, null);
    await onMarkVideo({ lang: value === '' ? null : value });
  };
  const folder = async (copy?: string) => {
    const res = await openFilmFolder({ id: head.id, ...(copy ? { copy } : {}) });
    say(null, res.ok ? null : t('review.folder.failed', { error: res.error }));
  };
  const copy = async (file?: string) => {
    const res = await copyFilm({ id: head.id, ...(file ? { copy: file } : {}) });
    if (res.ok) say(t(res.data === 'file' ? 'review.share.copiedFile' : 'review.share.copiedPath'), null);
    else say(null, t('review.share.failed', { error: res.error }));
  };
  const dragError = (code: string) => say(null, t('review.share.failed', { error: code }));
  const isFilm = isVideo(head.file) && !head.missing;
  const langs: string[] = [...FILM_LANGS];
  if (video.lang && !langs.includes(video.lang)) langs.push(video.lang);
  // The language set on the video itself, and the one it falls back to without
  // it (the agent's on a retake, else the file name's): the empty choice says
  // which, never "no language" while the file name gives one (doc 244 §4).
  const setOnVideo = langCode(video.first.lang);
  const fallback = (head.id !== video.first.id ? langCode(head.lang) : null) ?? filmLang(head.file, head.title);

  return (
    <div className="rv-prepare">
      {/* Two columns when the window is wide (Tony, 2026-11-18: no long scroll, no lost space):
          what the video says on one side, what it needs before it leaves on the other. */}
      <div className="rv-prepare-col">
        {/* What a film says: a still picture has no words to transcribe. */}
        {isVideo(head.file) && (
          <ContentCard video={video} t={t} lang={lang} onMarkVideo={onMarkVideo} onThumbIdea={(idea) => {
            // The picture model writes the words itself (doc 244 §18.4): they ride in the
            // sentence, without the asterisks. An old idea with no words takes the public title.
            // The working title is cleaned first: written raw, a file name ends up on the picture.
            const words = idea.words.replace(/\*/g, '').trim() || video.first.postTitle || cleanFilmName(head.title);
            // The accent of the idea rides too: its colour by name, and the word the idea starred.
            // An idea with no starred word leaves the choice of the key word to the picture model.
            const key = /\*([^*]+)\*/.exec(idea.words)?.[1]?.trim() ?? '';
            const said = { idea: idea.picture.replace(/[.\s]+$/, ''), words, accent: t(`review.thumb.accents.${idea.accent}`) };
            setIdea({
              prompt: key ? t('review.thumb.ideaPrompt', { ...said, key }) : t('review.thumb.ideaPromptNoKey', said),
              words: idea.words, template: idea.template, accent: idea.accent, n: Date.now(),
            });
          }} />
        )}
      </div>

      <div className="rv-prepare-col">
      <ThumbMaker video={video} mkey={mkey} t={t} lang={lang} onReview={onReview} idea={idea} />

      <section className="hud rv-card" aria-label={t('review.platform.label')}>
        <h4 className="rv-card-title">{t('review.platform.label')}</h4>
        <div role="group" aria-label={t('review.platform.label')} className="rv-chips rv-platform-toggles">
          {PLATFORMS.map((p) => {
            const on = video.platforms.includes(p);
            return (
              <button key={p} className={`chip-tile${on ? ' chosen' : ''}`} aria-pressed={on} disabled={busy}
                onClick={() => void togglePlatform(p)}>
                <PlatformIcon platform={p} size={16} /> {platformName(p)}
              </button>
            );
          })}
        </div>
      </section>

      <section className="hud rv-card">
        <label className="rv-row">
          <span className="rv-card-title rv-grow">{t('review.lang.set')}</span>
          <select value={setOnVideo ?? ''} onChange={(e) => void setLang(e.target.value)} aria-label={t('review.lang.set')}>
            <option value="">{fallback ? t('review.lang.auto', { lang: langName(fallback as FilmLang, lang) }) : t('review.lang.none')}</option>
            {langs.map((l) => <option key={l} value={l}>{langName(l as FilmLang, lang)}</option>)}
          </select>
        </label>
      </section>

      <section className="hud rv-card" aria-label={t('review.prepare.file')}>
        <h4 className="rv-card-title">{t('review.prepare.file')}
          {head.fileBytes !== undefined && <span className="lab"> · {formatBytes(head.fileBytes, lang)}</span>}
        </h4>
        {head.missing && <p className="rv-error">{t('review.lib.missing')}</p>}
        <div className="rv-row">
          <button onClick={() => void folder()} title={t('review.folder.hint')}><ReviewIcon name="folder" /> {t('review.folder.open')}</button>
          <button onClick={() => void copy()} title={t('review.share.copyHint')}><ReviewIcon name="copy" /> {t('review.prepare.copy')}</button>
          <span className="rv-icon rv-drag-out" role="img" draggable aria-label={t('review.share.drag')} title={t('review.share.drag')}
            onDragStart={(e) => dragFilmOut(e, { id: head.id }, dragError)}>
            <ReviewIcon name="drag" />
          </span>
          {onEncode && isFilm && <button onClick={() => onEncode(head)}><ReviewIcon name="shrink" /> {t('review.encode.open')}</button>}
        </div>
        {(head.copies ?? []).length > 0 && (
          <div className="rv-copies" role="group" aria-label={t('review.copies.label')}>
            <span className="lab">{t('review.copies.label')}</span>
            {(head.copies ?? []).map((c) => (
              <div key={c.file} className="rv-row rv-copy">
                <span className={`lab rv-grow${c.bytes > c.targetMB * 1_048_576 ? ' rv-warn' : ''}`}>
                  {t('review.copies.item', { size: formatBytes(c.bytes, lang), mb: c.targetMB })}{c.height ? ` · ${c.height}p` : ''}
                </span>
                <button className="rv-icon" aria-label={t('review.folder.hint')} title={t('review.folder.hint')} onClick={() => void folder(c.file)}>
                  <ReviewIcon name="folder" />
                </button>
                <button className="rv-icon" aria-label={t('review.copies.copy', { mb: c.targetMB })} title={t('review.copies.copy', { mb: c.targetMB })}
                  onClick={() => void copy(c.file)}>
                  <ReviewIcon name="copy" />
                </button>
                <span className="rv-icon rv-drag-out" role="img" draggable aria-label={t('review.share.drag')} title={t('review.share.drag')}
                  onDragStart={(e) => dragFilmOut(e, { id: head.id, copy: c.file }, dragError)}>
                  <ReviewIcon name="drag" />
                </span>
              </div>
            ))}
          </div>
        )}
        {notice && <p className="lab rv-ok" role="status">{notice}</p>}
        {error && <p className="rv-error" role="alert">{error}</p>}
      </section>
      </div>
    </div>
  );
}
