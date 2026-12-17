// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cartridgeTutorialVideo — the video a cartridge points to for « how it
 * works », declared in its manifest as `tutorialVideo`, one link per language:
 *
 *   "tutorialVideo": { "en": "https://www.youtube.com/watch?v=GRJaKcXZS94", "fr": "…" }
 *
 * The window's title bar shows a ▶ button when one is declared; the video
 * plays in the window, over the app.
 *
 * - The person's language first, else English, else the first one declared:
 *   a video in another language still explains, and the player says which
 *   language it is in and asks YouTube for subtitles in the person's.
 * - 🔒 A manifest link never becomes a frame address. Only an 11-character
 *   YouTube id is kept, and the embed address is built here, always on
 *   `www.youtube-nocookie.com/embed/`. Anything else declares nothing.
 *
 * Pure, shared by main and the renderer.
 *
 * @module shared/plugins/cartridgeTutorialVideo
 */

export interface TutorialVideo {
  /** The YouTube video id, 11 characters. */
  videoId: string;
  /** The language the video speaks, as declared (two letters, lower case). */
  lang: string;
}

const ID_RE = /^[A-Za-z0-9_-]{11}$/;
const WATCH_HOSTS = new Set(['www.youtube.com', 'youtube.com', 'm.youtube.com', 'www.youtube-nocookie.com']);
const LINK_MAX = 300;

/** The video id in a YouTube link (`watch?v=`, `youtu.be/`, `/embed/`, `/shorts/`) or a bare id, else null. */
export function youtubeIdOf(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s || s.length > LINK_MAX) return null;
  if (ID_RE.test(s)) return s;
  let u: URL;
  try { u = new URL(s); } catch (err) {
    console.warn('[tutorial-video] not a YouTube link, the app declares no video:', err instanceof Error ? err.message : String(err));
    return null;
  }
  if (u.protocol !== 'https:') return null;
  let id: string | null = null;
  if (u.hostname === 'youtu.be') id = u.pathname.split('/')[1] ?? null;
  else if (WATCH_HOSTS.has(u.hostname)) {
    if (u.pathname === '/watch') id = u.searchParams.get('v');
    else {
      const m = /^\/(?:embed|shorts)\/([^/]+)$/.exec(u.pathname);
      id = m?.[1] ?? null;
    }
  }
  return id && ID_RE.test(id) ? id : null;
}

/** The video in `lang`, else in English, else the first declared; null when none is usable. */
export function tutorialVideoFromManifest(manifest: unknown, lang: string): TutorialVideo | null {
  const tv = manifest && typeof manifest === 'object' ? (manifest as { tutorialVideo?: unknown }).tutorialVideo : undefined;
  if (!tv || typeof tv !== 'object' || Array.isArray(tv)) return null;
  const usable = Object.entries(tv as Record<string, unknown>)
    .map(([code, link]) => ({ lang: code.slice(0, 2).toLowerCase(), videoId: youtubeIdOf(link) }))
    .filter((v): v is TutorialVideo => v.videoId !== null && /^[a-z]{2}$/.test(v.lang));
  const want = lang.slice(0, 2).toLowerCase();
  return usable.find((v) => v.lang === want) ?? usable.find((v) => v.lang === 'en') ?? usable[0] ?? null;
}

/**
 * The player address. The interface in the person's language; when the video
 * speaks another one, subtitles turned on and asked in the person's language
 * (YouTube shows them only if the video has such a track).
 */
export function tutorialEmbedUrl(video: TutorialVideo, lang: string): string {
  const want = lang.slice(0, 2).toLowerCase();
  const q = new URLSearchParams({ autoplay: '1', rel: '0', hl: want });
  if (video.lang !== want) {
    q.set('cc_load_policy', '1');
    q.set('cc_lang_pref', want);
  }
  return `https://www.youtube-nocookie.com/embed/${video.videoId}?${q.toString()}`;
}

/** The same video on youtube.com, for « open on YouTube ». */
export function tutorialWatchUrl(video: TutorialVideo): string {
  return `https://www.youtube.com/watch?v=${video.videoId}`;
}

/** A language code in the reader's own words (« anglais »), the code itself when the platform cannot name it. */
export function languageName(code: string, inLang: string): string {
  try {
    return new Intl.DisplayNames([inLang], { type: 'language' }).of(code) ?? code;
  } catch (err) {
    console.warn('[tutorial-video] language not named, showing its code:', err instanceof Error ? err.message : String(err));
    return code;
  }
}
