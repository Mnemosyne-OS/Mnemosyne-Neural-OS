// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CartridgeTutorialVideo — « how it works »: the ▶ button a cartridge window
 * shows in its title bar when its manifest declares a `tutorialVideo`
 * (shared/plugins/cartridgeTutorialVideo), and the player it opens over the
 * app, inside the same window.
 *
 * Tony, 2026-12-08: « des widgets qui lancent une vidéo YouTube sur
 * l'explication de comment ça fonctionne », God's Eye View first, with
 * Bilawal's walkthrough in English: « si une seule langue existe, affichez la
 * langue dispo, peut-être des sous-titres existent ».
 *
 * - Nothing declared, no button: an app gets one by its manifest alone.
 * - The bar over the player names the video's language and, when it is not
 *   the person's, that subtitles were asked in theirs (YouTube shows them only
 *   when the video has such a track, so it says « when YouTube has them »).
 * - « Open on YouTube » stays on the bar: the error path when the player
 *   refuses (an embedding turned off by the owner shows its own message).
 * - The player frame exists only while open: closing it stops the sound.
 * - Only components here (Fast Refresh); the manifest read is useTutorialVideo.
 *
 * @module components/widgets/CartridgeTutorialVideo
 */
import { useI18n } from '../../i18n/useI18n';
import { languageName, tutorialEmbedUrl, tutorialWatchUrl, type TutorialVideo } from '../../../../shared/plugins/cartridgeTutorialVideo';

/** The play glyph, an inline SVG (style-cartouche §3: icons, never emoji). */
export function PlayIcon({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false" style={{ flexShrink: 0 }}>
      <path d="M4 2.5v11l9.5-5.5z" fill="currentColor" />
    </svg>
  );
}

/**
 * The ▶ in the title bar. Tinted with the app's accent, at rest too: Tony
 * asked for it « visible », and a grey outline on a grey bar was not.
 */
export function TutorialVideoButton({ onOpen, open }: { onOpen: () => void; open: boolean }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      data-tutorial-video-button=""
      aria-label={t('widget.tutorial.open')}
      aria-pressed={open}
      title={t('widget.tutorial.open')}
      onClick={onOpen}
      style={{
        height: 22, padding: '0 8px', borderRadius: 6, cursor: 'pointer',
        display: 'inline-flex', alignItems: 'center', gap: 5,
        fontSize: 11, fontFamily: 'var(--font-family)',
        fontWeight: 600, color: 'var(--accent)',
        background: open ? 'var(--accent-soft)' : 'color-mix(in srgb, var(--accent) 10%, transparent)',
        border: '1px solid color-mix(in srgb, var(--accent) 55%, transparent)',
      }}
    >
      <PlayIcon size={10} />
      {t('widget.tutorial.open')}
    </button>
  );
}

/** The player over the app, with the bar that says what is playing. */
export function TutorialVideoOverlay({ video, onClose, zIndex = 20 }: {
  video: TutorialVideo;
  onClose: () => void;
  /** Above whatever it covers: 20 over a cartridge frame, higher over a Hub page (30). */
  zIndex?: number;
}) {
  const { t, lang } = useI18n();
  const want = lang.slice(0, 2).toLowerCase();
  const other = video.lang !== want;
  const spoken = t('widget.tutorial.language', { language: languageName(video.lang, lang) });
  const line = other ? `${spoken} · ${t('widget.tutorial.captions', { language: languageName(want, lang) })}` : spoken;

  return (
    <div
      data-tutorial-video={video.videoId}
      style={{
        position: 'absolute', inset: 0, zIndex,
        display: 'flex', flexDirection: 'column',
        background: 'var(--bg-panel)',
      }}
    >
      <div style={{
        display: 'flex', alignItems: 'center', gap: 10, padding: '6px 10px',
        borderBottom: '1px solid var(--border-subtle)', fontSize: 12, color: 'var(--text-secondary)',
      }}>
        <span data-tutorial-video-language="" style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{line}</span>
        <button
          type="button"
          onClick={() => {
            window.mnemo.openExternal(tutorialWatchUrl(video))
              .then((res) => { if (!res?.success) console.warn('[tutorial-video] YouTube not opened:', res?.error); })
              .catch((err: unknown) => console.warn('[tutorial-video] YouTube not opened:', err));
          }}
          style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 12, padding: 2 }}
        >{t('widget.tutorial.openOnYoutube')}</button>
        <button
          type="button"
          aria-label={t('widget.tutorial.close')}
          title={t('widget.tutorial.close')}
          onClick={onClose}
          style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 14, padding: 2 }}
        >✕</button>
      </div>
      <iframe
        title={t('widget.tutorial.open')}
        src={tutorialEmbedUrl(video, lang)}
        style={{ flex: 1, width: '100%', border: 'none', display: 'block', background: 'var(--bg-panel)' }}
        allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
      />
    </div>
  );
}
