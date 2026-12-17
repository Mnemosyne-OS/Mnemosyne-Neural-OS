// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PublishBox — the "Publish" step of a video (doc 196 §7, doc 244 §7).
 *
 *  - Two gestures of the person, never an approval read as an order: host the
 *    approved version on Cloudinary, then make Buffer drafts on the channels
 *    picked.
 *  - The channels whose service is one of the video's platforms (doc 244 §8)
 *    are picked when the list arrives; the person can untick any of them. A
 *    channel that already has a draft says so and starts unticked: ticked
 *    again, it gets a NEW draft (`again`), never silently nothing (Tony,
 *    2026-11-17: « rien ne se passe »).
 *  - The post text is the video's own (`caption` on its root), saved when the
 *    field is left and before drafts are made: it is never typed twice.
 *
 * @module widgets/review/PublishBox
 */
import { useState, type Dispatch, type SetStateAction } from 'react';
import { HOST_MS, withDeadline, type PanelReview } from './reviewPanelModel';
import type { Platform } from './reviewFilms';

type T = (key: string, params?: Record<string, string | number>) => string;
type Channel = { id: string; name: string; service: string; organization: string };
/** Who sees a YouTube video (main's `YOUTUBE_PRIVACIES`, Buffer's `YoutubePrivacy`). */
const YOUTUBE_PRIVACIES = ['private', 'unlisted', 'public'] as const;
type YoutubePrivacy = (typeof YOUTUBE_PRIVACIES)[number];

/** The channels a video's platforms pick at once (Buffer's `service` is the platform id), minus those already drafted. */
function picksOf(channels: readonly Channel[], platforms: readonly Platform[], drafted: ReadonlySet<string>): Set<string> {
  return new Set(channels.filter((c) => (platforms as readonly string[]).includes(c.service) && !drafted.has(c.id)).map((c) => c.id));
}

type Publish = PanelReview['publish'];

/** Whether the film is on Cloudinary: hosted, queued, or failed after hosting. */
function isHosted(p: Publish): boolean {
  return !!p && (p.step === 'hosted' || p.step === 'queued' || (p.step === 'failed' && !!p.url));
}

/** The posts already made. The panel's failed state carries no posts in its type, main's does (posts made before the failure). */
function postsOf(p: Publish): { channelId: string }[] {
  return p?.step === 'queued' ? p.posts
    : p?.step === 'failed' ? ((p as { posts?: { channelId: string }[] }).posts ?? []) : [];
}

/** The two steps: hosting, then the drafts (their buttons while not done). */
function PublishSteps({ p, hosted, busy, hasChannels, onHost, onChannels, t }: {
  p: Publish; hosted: boolean; busy: boolean; hasChannels: boolean; onHost: () => void; onChannels: () => void; t: T;
}) {
  return (
    <ol className="rv-steps">
      <li className={hosted ? 'done' : ''}>
        <span>01</span>{hosted ? t('review.publish.hosted') : t('review.publish.host')}
        {!hosted && <button disabled={busy} onClick={onHost}>{t('review.publish.hostBtn')}</button>}
        {!hosted && <span className="lab">{t('review.publish.publicNote')}</span>}
        {hosted && p && 'url' in p && p.url && <a href={p.url} target="_blank" rel="noreferrer">{t('review.publish.link')}</a>}
      </li>
      <li className={p?.step === 'queued' ? 'done' : ''}>
        <span>02</span>{p?.step === 'queued' ? t('review.publish.queued', { count: p.posts.length }) : t('review.publish.queue')}
        {hosted && !hasChannels && <button disabled={busy} onClick={onChannels}>{t('review.publish.channels')}</button>}
      </li>
    </ol>
  );
}

/** The channels to pick, YouTube's privacy when YouTube is picked, the post text and the drafts button. */
function PublishChannels({ channels, picked, setPicked, drafted, ytPrivacy, setYtPrivacy, caption, setCaption, onCaptionLeave, busy, onQueue, t }: {
  channels: Channel[]; picked: Set<string>; setPicked: Dispatch<SetStateAction<Set<string>>>; drafted: ReadonlySet<string>;
  ytPrivacy: YoutubePrivacy; setYtPrivacy: (v: YoutubePrivacy) => void; caption: string; setCaption: (v: string) => void;
  onCaptionLeave: () => void; busy: boolean; onQueue: () => void; t: T;
}) {
  return (
    <>
      <div className="rv-chips">
        {channels.map((c) => (
          <button key={c.id} className={`chip-tile${picked.has(c.id) ? ' chosen' : ''}`} aria-pressed={picked.has(c.id)}
            onClick={() => setPicked((s) => { const n = new Set(s); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; })}>
            {c.service} · {c.name}
            {drafted.has(c.id) && <span className="lab"> · {t('review.publish.alreadyIn')}</span>}
          </button>
        ))}
      </div>
      {channels.some((c) => c.service === 'youtube' && picked.has(c.id)) && (
        <div className="rv-row rv-chips" role="radiogroup" aria-label={t('review.publish.ytPrivacy')}>
          <span className="lab">{t('review.publish.ytPrivacy')}</span>
          {YOUTUBE_PRIVACIES.map((v) => (
            <button key={v} role="radio" aria-checked={ytPrivacy === v} className={`chip-tile${ytPrivacy === v ? ' chosen' : ''}`}
              onClick={() => setYtPrivacy(v)}>
              {t(`review.publish.privacy.${v}`)}
            </button>
          ))}
        </div>
      )}
      <textarea value={caption} onChange={(e) => setCaption(e.target.value)} onBlur={onCaptionLeave} rows={6}
        aria-label={t('review.publish.caption')} />
      <button className="primary" disabled={busy || picked.size === 0} onClick={onQueue}>
        {t('review.publish.queueBtn', { count: picked.size })}
      </button>
    </>
  );
}

/** What the last gesture said: done, the failed publish, the text not kept, a refusal. */
function PublishNotices({ notice, p, captionError, error, t }: { notice: string | null; p: Publish; captionError: string | null; error: string | null; t: T }) {
  return (
    <>
      {notice && <p className="lab rv-ok" role="status">{notice}</p>}
      {p?.step === 'failed' && <p className="rv-error">{t('review.publish.failed', { stage: p.stage, error: p.error })}</p>}
      {captionError && <p className="rv-error" role="alert">{t('review.publish.captionFailed', { error: captionError })}</p>}
      {error && <p className="rv-error" role="alert">{t('review.publish.error', { error })}</p>}
    </>
  );
}

/**
 * Step 3 of a film's page (doc 196 §7, doc 244 §8): hosting and the Buffer
 * drafts are two gestures, never one click. Buffer keeps a draft, nothing
 * goes online from here.
 */
export function PublishBox({ review, root, platforms = [], t }: {
  review: PanelReview;
  /** The video's first version: its post text lives there. */
  root: PanelReview;
  platforms?: readonly Platform[];
  t: T;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** The text could not be kept on the video: said apart from a Buffer refusal. */
  const [captionError, setCaptionError] = useState<string | null>(null);
  const [channels, setChannels] = useState<Channel[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  /**
   * Who sees the YouTube video: private by default, so the thumbnail can be
   * set in YouTube Studio before it goes public (Buffer cannot set it, Tony, 2026-11-17).
   */
  const [ytPrivacy, setYtPrivacy] = useState<YoutubePrivacy>('private');
  // The public title before the review's own (doc 244 §16.4): the agent's words to Tony never leave as a post.
  const [caption, setCaption] = useState(root.caption ?? root.postTitle ?? review.title);
  const [savedCaption, setSavedCaption] = useState(root.caption ?? root.postTitle ?? review.title);
  const p = review.publish;
  const hosted = isHosted(p);
  const posts = postsOf(p);
  const drafted = new Set<string>(posts.map((x) => x.channelId));

  const run = async (fn: () => Promise<{ success: boolean; error?: string; detail?: string }>, ms = 15_000): Promise<boolean> => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await withDeadline(fn(), ms);
      if (!res.success) setError(res.detail ? `${res.error}: ${res.detail}` : res.error ?? 'FAILED');
      return res.success;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  /** Keeps the text on the video; true when it is kept (or had not changed). */
  const saveCaption = async (): Promise<boolean> => {
    if (caption === savedCaption) return true;
    setCaptionError(null);
    try {
      const res = await withDeadline(window.mnemo.review.flags({ id: root.id, caption: caption.trim() ? caption : null }));
      if (!res.success) { setCaptionError(res.error ?? 'FAILED'); return false; }
      setSavedCaption(caption);
      return true;
    } catch (err) {
      setCaptionError(err instanceof Error ? err.message : String(err));
      return false;
    }
  };

  const loadChannels = () => run(async () => {
    const res = await window.mnemo.review.bufferChannels();
    if (res.success && res.data) {
      setChannels(res.data);
      setPicked(picksOf(res.data, platforms, drafted));
    }
    return res;
  });

  const queue = async () => {
    if (!channels) return;
    if (!(await saveCaption())) return;
    const chosen = channels.filter((c) => picked.has(c.id));
    const again = chosen.filter((c) => drafted.has(c.id)).map((c) => c.id);
    const count = chosen.length;
    const ok = await run(() => window.mnemo.review.queue({
      id: review.id, text: caption, channels: chosen.map((c) => ({ id: c.id, service: c.service })),
      ...(again.length > 0 ? { again } : {}),
      ...(chosen.some((c) => c.service === 'youtube') ? { youtubePrivacy: ytPrivacy } : {}),
    }), 60_000);
    if (ok) {
      setNotice(t('review.publish.drafted', { count }));
      setPicked(new Set());
    }
  };

  return (
    <div className="rv-publish hud">
      <span className="lab">{t('review.publish.label')}</span>
      <PublishSteps p={p} hosted={hosted} busy={busy} hasChannels={!!channels} onHost={() => void run(() => window.mnemo.review.host({ id: review.id }), HOST_MS)} onChannels={() => void loadChannels()} t={t} />
      {hosted && channels && <PublishChannels channels={channels} picked={picked} setPicked={setPicked} drafted={drafted} ytPrivacy={ytPrivacy} setYtPrivacy={setYtPrivacy} caption={caption} setCaption={setCaption} onCaptionLeave={() => void saveCaption()} busy={busy} onQueue={() => void queue()} t={t} />}
      <PublishNotices notice={notice} p={p} captionError={captionError} error={error} t={t} />
    </div>
  );
}
