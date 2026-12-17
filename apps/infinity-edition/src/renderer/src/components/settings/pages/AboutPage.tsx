// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AboutPage — Dynamic version info + architecture overview
 *
 * All version data is fetched from the main process via IPC (version:get).
 * Zero hardcoded version strings.
 */
import { useState, useEffect, useRef, Suspense } from 'react';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { Wrench, Sparkles } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { useDevMode, setDevMode, DEV_MODE_TAPS } from '../../../lib/devMode';
import { openSettingsAt } from '../../../lib/settingsDeepLink';
import InfinityLoader from '../../shell/InfinityLoader';
import AboutAgentPort from './AboutAgentPort';
import AboutUpdateChannel from './AboutUpdateChannel';

// The notes modal is lazy: About is a settings page, the notes are not part of it.
const WhatsNewModal = lazyWithRetry(() => import('../../whatsNew/WhatsNewModal'), { name: 'WhatsNewModal' });

/**
 * Where to find us. Same URLs and 24×24 brand glyphs as the public site's
 * SocialLinks component (`Mnemosyne_Web_LME/src/components/SocialLinks.astro`),
 * minus Reddit, whose link no longer leads to the community (see
 * `walletShared.ts`).
 * TikTok is left out, as on the site.
 *
 * Brand marks are the official ones and are NOT redrawn in the house glyph
 * style: a half-recognisable X or Discord logo helps nobody. Doc 59's no-emoji
 * rule is about emoji, not about third-party identity marks.
 */
const SOCIALS: { name: string; href: string; path: string }[] = [
  { name: 'Discord', href: 'https://mnemosyne-os.io/discord', path: 'M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z' },
  { name: 'X', href: 'https://x.com/MNEMOSYNE_OS', path: 'M14.234 10.162 22.977 0h-2.072l-7.591 8.824L7.251 0H.258l9.168 13.343L.258 24H2.33l8.016-9.318L16.749 24h6.993zm-2.837 3.299-.929-1.329L3.076 1.56h3.182l5.965 8.532.929 1.329 7.754 11.09h-3.182z' },
  { name: 'YouTube', href: 'https://www.youtube.com/@MNEMOSYNE-OS', path: 'M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z' },
  { name: 'LinkedIn', href: 'https://www.linkedin.com/in/tony-t-19544650/', path: 'M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z' },
];

export default function AboutPage() {
  const { t, tArray, lang } = useI18n();
  const [info, setInfo] = useState<{
    app: string; core: string; electron: string;
    node: string; chrome: string; platform: string; arch: string;
  } | null>(null);

  /** Set when `version:get` refused. An ellipsis that never resolves reads as
   *  "still loading" forever; a dash says nobody could read it. */
  const [versionUnknown, setVersionUnknown] = useState(false);

  useEffect(() => {
    let alive = true;
    window.mnemo?.version?.get()
      .then(v => { if (alive) setInfo(v); })
      .catch(err => {
        console.warn('[AboutPage] version:get failed:', err);
        if (alive) setVersionUnknown(true);
      });
    return () => { alive = false; };
  }, []);

  const appVersion = info?.app ?? (versionUnknown ? '—' : '…');
  const coreVersion = info?.core ?? (versionUnknown ? '—' : '…');

  // ── "What's new": reopen the running version's notes.
  // `notes` stays null until main answers; a failed call is logged, and the
  // row then shows nothing rather than a control that would do nothing.
  const [notes, setNotes] = useState<WhatsNewStatus | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const [notesError, setNotesError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    window.mnemo?.whatsNew?.status(lang)
      .then(r => {
        if (!alive) return;
        if (r.success) setNotes(r.data);
        else { setNotesError(r.error); console.warn('[whats-new] status failed:', r.error); }
      })
      .catch(err => { if (alive) { setNotesError(String(err)); console.warn('[whats-new] status failed:', err); } });
    return () => { alive = false; };
  }, [lang]);

  // Closing from here records the version as seen too: the notes were read.
  const closeNotes = (): void => {
    setNotesOpen(false);
    window.mnemo.whatsNew.update({ markSeen: true })
      .then(r => {
        if (r.success) setNotes(prev => (prev ? { ...prev, seenVersion: r.data.seenVersion, show: false } : prev));
        else console.warn('[whats-new] update failed:', r.error);
      })
      .catch(err => console.warn('[whats-new] update failed:', err));
  };

  // 🛠️ Dev mode — tap the version card DEV_MODE_TAPS times to unlock (Android
  // build-number pattern). Reveals demo affordances (e.g. the wallet's "simulate
  // unlicensed" toggle) so apps can be tested with or without a license.
  const devMode = useDevMode();
  // Only the SETTER is used: the streak is read through the functional update
  // below and never rendered. Binding the value just to ignore it is what the
  // unused-var warning was pointing at.
  const [, setTaps] = useState(0);
  const [flash, setFlash] = useState<string | null>(null);
  const tapTimer = useRef<number | null>(null);
  const flashTimer = useRef<number | null>(null);

  useEffect(() => () => {
    if (tapTimer.current) clearTimeout(tapTimer.current);
    if (flashTimer.current) clearTimeout(flashTimer.current);
  }, []);

  const showFlash = (msg: string, ms = 2200) => {
    setFlash(msg);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlash(null), ms);
  };

  const onVersionTap = () => {
    if (devMode) { showFlash(t('about.devMode.alreadyOn')); return; }
    setTaps(prev => {
      const n = prev + 1;
      if (n >= DEV_MODE_TAPS) {
        setDevMode(true);
        showFlash(t('about.devMode.enabled'), 4000);
        openSettingsAt({ page: 'developer' }); // jump straight to the options page
        return 0;
      }
      const remaining = DEV_MODE_TAPS - n;
      if (remaining <= 4) showFlash(`${remaining} ${t('about.devMode.stepsLeft')}`);
      if (tapTimer.current) clearTimeout(tapTimer.current);
      tapTimer.current = window.setTimeout(() => setTaps(0), 2500); // reset the streak on pause
      return n;
    });
  };


  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '28px' }}>
      {/* Header */}
      <div style={{ textAlign: 'center', padding: '24px 0 8px' }}>
        {/* Orb — the shell's animated ∞ rather than the character, so the page
            that introduces the product opens on the product's own mark moving.
            Same component the app boots on; `flow` is its calm variant. */}
        <div style={{
          width: '64px', height: '64px', borderRadius: '50%', margin: '0 auto 16px',
          background: 'var(--bg-surface-hover)',
          border: '1px solid var(--border-focus)',
          boxShadow: 'var(--shadow-orb)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          overflow: 'hidden',
        }}>
          {/* No `color` here on purpose: `flow` draws its own multicolour
              gradient and ignores the prop — passing one would only read as if
              it did something. */}
          <InfinityLoader size={56} variant="flow" speed={0.6} />
        </div>
        <h1 style={{ fontSize: '22px', color: 'var(--text-primary)', fontWeight: 300, letterSpacing: '0.08em' }}>
          {t('about.title')}
        </h1>
        <p style={{ fontSize: '11px', color: 'var(--text-muted)', letterSpacing: '0.15em', textTransform: 'uppercase', marginTop: '4px' }}>
          {t('about.edition')}
        </p>
        <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: '12px', lineHeight: 1.5 }}>
          {t('about.tagline')}
        </p>
      </div>

      {/* Versions — dynamic from package.json. The version card is the hidden
          dev-mode unlock: tap it DEV_MODE_TAPS times. */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
        <InfoCard label={t('about.version')} value={info ? `${appVersion}-infinity` : appVersion} onClick={onVersionTap} />
        <InfoCard label={t('about.core')} value={coreVersion} />
      </div>

      {/* Who answers the agents on 7799 — this process, or a leftover daemon.
          Lives here because About is the page someone opens when the app is
          behaving oddly, and this is the one fault that leaves no trace on
          screen at all. */}
      <AboutAgentPort />

      {/* Stable or beta: which releases this install is offered (doc 91 §10). */}
      <AboutUpdateChannel />

      {/* "What's new" — the notes the update modal showed, one click away
          again. No switch: the modal comes up at every update (2026-10-23).
          Nothing is drawn until main has answered: a button that would open
          nothing reads as a broken button. */}
      {notes && (
        <div
          data-testid="about-whats-new"
          style={{
            display: 'flex', flexDirection: 'column', gap: '10px', padding: '14px 16px',
            background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '10px',
          }}
        >
          <div>
            <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
              {t('whatsNew.aboutAuto')}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.45, marginTop: '3px' }}>
              {t('whatsNew.aboutAutoDesc')}
            </div>
          </div>
          {/* Only the RUNNING version's notes: main may hand over a newer
              page for the dev preview, and About must not present it as this
              version's. */}
          {notes.page && notes.pageVersion === notes.version ? (
            <button
              type="button"
              onClick={() => setNotesOpen(true)}
              data-testid="about-whats-new-open"
              style={{
                display: 'inline-flex', alignItems: 'center', gap: '8px', alignSelf: 'flex-start',
                fontSize: '12px', fontWeight: 600, padding: '7px 12px', borderRadius: '8px', cursor: 'pointer',
                background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
                fontFamily: 'inherit',
              }}
            >
              <Sparkles size={13} />
              {t('whatsNew.aboutButton')}
            </button>
          ) : (
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('whatsNew.aboutNoNotes')}</div>
          )}
          {notesError && (
            <div style={{ fontSize: '11px', color: 'var(--accent-error-text)' }}>{notesError}</div>
          )}
        </div>
      )}
      {notesOpen && notes?.page && notes.pageVersion === notes.version && (
        <Suspense fallback={null}>
          <WhatsNewModal
            page={notes.page}
            pageLocale={notes.pageLocale ?? lang}
            askedLocale={lang}
            folder={notes.folder}
            onClose={closeNotes}
          />
        </Suspense>
      )}

      {/* Dev-mode unlock feedback (Android build-number easter egg). When on, the
          "Developer" page appears in the settings nav (this jumps to it on unlock). */}
      {flash && (
        <p style={{ textAlign: 'center', fontSize: '11px', color: 'var(--accent)', margin: '-16px 0 0', fontFamily: 'monospace' }}>
          {flash}
        </p>
      )}
      {devMode && !flash && (
        <p style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px', fontSize: '10px', color: 'var(--text-muted)', margin: '-16px 0 0' }}>
          <Wrench size={10} /> {t('about.devMode.navHint')}
        </p>
      )}

      {/* Runtime — only show when info is loaded */}
      {info && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
          <InfoCard label="Electron" value={info.electron} />
          <InfoCard label="Node.js" value={info.node} />
          <InfoCard label="Chrome" value={info.chrome} />
        </div>
      )}

      {/* Architecture */}
      <div>
        <p style={{ fontSize: '10px', color: 'var(--text-muted)', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: '10px' }}>
          {t('about.architecture')}
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {tArray('about.archItems').map((item, i) => {
            const PRIMES = [2, 3, 5, 7, 11, 13];
            return (
              <div key={i} style={{
                display: 'flex', alignItems: 'center', gap: '12px',
                padding: '8px 12px', borderRadius: '8px',
                background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
              }}>
                <span style={{ fontSize: '10px', color: 'var(--text-muted)', fontFamily: 'monospace', flexShrink: 0 }}>
                  {PRIMES[i] ?? i + 1}
                </span>
                <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{item}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Platform info */}
      {info && (
        <div style={{
          display: 'flex', justifyContent: 'center', gap: '16px',
          fontSize: '10px', color: 'var(--text-muted)', fontFamily: 'monospace',
        }}>
          <span>{info.platform}</span>
          <span>·</span>
          <span>{info.arch}</span>
        </div>
      )}

      {/* Where the community is. Plain <a target="_blank">: the shell's
          window-open handler sends allowlisted http(s) to the OS browser and
          denies everything else (main/index.ts + ipc/urlGuard), so no IPC of our
          own is needed and none of these can navigate the app away. */}
      <div style={{ display: 'flex', justifyContent: 'center', gap: '10px', paddingTop: '4px' }}>
        {SOCIALS.map(s => (
          <a
            key={s.name}
            href={s.href}
            target="_blank"
            rel="noreferrer"
            title={s.name}
            aria-label={s.name}
            className="mnemo-social"
            style={{
              width: '34px', height: '34px', borderRadius: '9px',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
              color: 'var(--text-muted)', textDecoration: 'none',
              transition: 'color 150ms ease-out, border-color 150ms ease-out, background 150ms ease-out',
            }}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
              <path d={s.path} />
            </svg>
          </a>
        ))}
      </div>
      {/* Hover lives in CSS because inline styles cannot express :hover. */}
      <style>{`
        .mnemo-social:hover {
          color: var(--accent-violet, #7c4dff);
          border-color: color-mix(in srgb, var(--accent-violet, #7c4dff) 40%, transparent);
          background: color-mix(in srgb, var(--accent-violet, #7c4dff) 12%, transparent);
        }
      `}</style>

      {/* Footer */}
      <div style={{ textAlign: 'center', padding: '8px 0 4px' }}>
        <p style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('about.license')}</p>
        <p style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '6px', fontStyle: 'italic' }}>
          {t('about.madeWith')}
        </p>
      </div>
    </div>
  );
}

function InfoCard({ label, value, onClick }: { label: string; value: string; onClick?: () => void }) {
  return (
    <div
      onClick={onClick}
      style={{ padding: '12px 14px', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '8px', cursor: onClick ? 'pointer' : 'default', userSelect: 'none' }}
    >
      <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginBottom: '4px' }}>{label}</div>
      <div style={{ fontSize: '13px', color: 'var(--text-secondary)', fontFamily: 'monospace' }}>{value}</div>
    </div>
  );
}
