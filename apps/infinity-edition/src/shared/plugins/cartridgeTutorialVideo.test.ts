// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, expect, it } from 'vitest';
import { tutorialEmbedUrl, tutorialVideoFromManifest, tutorialWatchUrl, youtubeIdOf } from './cartridgeTutorialVideo';

const ID = 'GRJaKcXZS94';

describe('youtubeIdOf', () => {
  it('reads the id from every YouTube link shape and a bare id', () => {
    for (const link of [
      ID,
      `https://www.youtube.com/watch?v=${ID}`,
      `https://youtube.com/watch?v=${ID}&t=42s`,
      `https://m.youtube.com/watch?v=${ID}`,
      `https://youtu.be/${ID}?si=abc`,
      `https://www.youtube.com/embed/${ID}`,
      `https://www.youtube-nocookie.com/embed/${ID}`,
      `https://www.youtube.com/shorts/${ID}`,
    ]) expect(youtubeIdOf(link), link).toBe(ID);
  });

  it('keeps nothing from another host, plain http, a playlist or a malformed id', () => {
    for (const link of [
      `https://evil.example/watch?v=${ID}`,
      `http://www.youtube.com/watch?v=${ID}`,
      'https://www.youtube.com/playlist?list=PL6qSg2I-7_koPbDnSMo0QeeHX_RknA2uv',
      'https://www.youtube.com/watch?v=short',
      `https://www.youtube.com/watch?v=${ID}"><script>`,
      'javascript:alert(1)',
      'not a link',
      '',
      42,
      null,
    ]) expect(youtubeIdOf(link), String(link)).toBeNull();
  });
});

describe('tutorialVideoFromManifest', () => {
  const both = { tutorialVideo: { en: `https://youtu.be/${ID}`, fr: 'https://youtu.be/abcdefghijk' } };

  it("the person's language first", () => {
    expect(tutorialVideoFromManifest(both, 'fr')).toEqual({ videoId: 'abcdefghijk', lang: 'fr' });
    expect(tutorialVideoFromManifest(both, 'fr-FR')).toEqual({ videoId: 'abcdefghijk', lang: 'fr' });
  });

  it('else English, else the first declared', () => {
    expect(tutorialVideoFromManifest(both, 'de')).toEqual({ videoId: ID, lang: 'en' });
    expect(tutorialVideoFromManifest({ tutorialVideo: { es: ID } }, 'fr')).toEqual({ videoId: ID, lang: 'es' });
  });

  it('a link that is not usable is skipped, not served', () => {
    expect(tutorialVideoFromManifest({ tutorialVideo: { fr: 'https://evil.example/x', en: ID } }, 'fr')).toEqual({ videoId: ID, lang: 'en' });
  });

  it('nothing declared, or the wrong shape, is no video', () => {
    expect(tutorialVideoFromManifest({}, 'fr')).toBeNull();
    expect(tutorialVideoFromManifest(null, 'fr')).toBeNull();
    expect(tutorialVideoFromManifest({ tutorialVideo: `https://youtu.be/${ID}` }, 'fr')).toBeNull();
    expect(tutorialVideoFromManifest({ tutorialVideo: [ID] }, 'fr')).toBeNull();
    expect(tutorialVideoFromManifest({ tutorialVideo: { english: ID } }, 'fr')).toEqual({ videoId: ID, lang: 'en' });
    expect(tutorialVideoFromManifest({ tutorialVideo: { '1x': ID } }, 'fr')).toBeNull();
  });
});

describe('tutorialEmbedUrl', () => {
  it('always the nocookie embed of the id', () => {
    const u = new URL(tutorialEmbedUrl({ videoId: ID, lang: 'en' }, 'en'));
    expect(u.origin).toBe('https://www.youtube-nocookie.com');
    expect(u.pathname).toBe(`/embed/${ID}`);
    expect(u.searchParams.get('hl')).toBe('en');
  });

  it("a video in another language asks for subtitles in the person's", () => {
    const u = new URL(tutorialEmbedUrl({ videoId: ID, lang: 'en' }, 'fr-FR'));
    expect(u.searchParams.get('cc_load_policy')).toBe('1');
    expect(u.searchParams.get('cc_lang_pref')).toBe('fr');
    expect(u.searchParams.get('hl')).toBe('fr');
  });

  it('a video in the same language turns no subtitles on', () => {
    const u = new URL(tutorialEmbedUrl({ videoId: ID, lang: 'fr' }, 'fr'));
    expect(u.searchParams.has('cc_load_policy')).toBe(false);
    expect(u.searchParams.has('cc_lang_pref')).toBe(false);
  });

  it('open on YouTube names the same video', () => {
    expect(tutorialWatchUrl({ videoId: ID, lang: 'en' })).toBe(`https://www.youtube.com/watch?v=${ID}`);
  });
});
