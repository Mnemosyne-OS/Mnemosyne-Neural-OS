// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SecurityAdvisoryCard — the one thing a cartridge is allowed to say outside
 * MnemoHub.
 *
 * The store does not nag: an ordinary new version waits behind the `↑` pill
 * until someone opens the Hub, because being told to update things you never
 * use is a worse product than being told nothing. The price of that is exact —
 * **a security fix reaches nobody who does not open the Hub** — and this card
 * is the single, narrow exception that pays it.
 *
 * ⚠️ IT INSTALLS NOTHING. Its button opens the Hub, where the human's own
 * gesture starts the update. Nothing about an advisory changes who decides.
 *
 * ⚖️ TWO WAYS OUT, and they mean different things, because one control that
 * silently means "forever" is how a security notice gets closed by accident and
 * never seen again:
 *   - `×` hides it until the next launch. Nothing is written.
 *   - "don't tell me again" writes the dismissal, and that advisory is over.
 * A newer advisory (a higher `criticalSince`) is a different key and speaks
 * again — a dismissal answers one question, not the subject.
 *
 * This is deliberately not the FeedbackNudge doctrine ("a nudge with a schedule
 * is a nag", so it retires on close). A nudge asks for a favour; this reports a
 * measured fact about software already on the machine, so coming back once per
 * launch until it is answered is the honest cadence — and the answer is one
 * click away.
 *
 * 🎭 Silence is never reassurance. When main could not reach a signed catalog
 * it answers `verified: false`, and this renders nothing — the same as having
 * nothing to say. No surface anywhere turns that into "you are up to date".
 *
 * 🔧 The dev preview (`DEV_FLAG_HUB_ADVISORY`, Settings → Developer) puts one
 * or two FABRICATED advisories on screen — no catalog has ever carried a
 * `criticalSince`, so without it this surface is unreachable on every machine
 * there is. It never replaces what main reported, its cartridge names are
 * invented rather than real ones, and dismissing one writes NOTHING: a preview
 * must not be able to silence a real advisory for a real app id.
 *
 * @module components/shell/SecurityAdvisoryCard
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { isPrimaryShellWindow } from '../../lib/shellWindow';
import { openHub } from '../../lib/hubDeepLink';
import { useDevMode, useDevValue, DEV_FLAG_HUB_ADVISORY } from '../../lib/devMode';

/** An advisory on screen — `preview` ones are fabricated and write nothing. */
type Shown = HubSecurityAdvisory & { preview?: boolean };

/**
 * The fabricated advisories behind the dev selector.
 *
 * 🚨 The cartridge names are INVENTED. Naming a real one would put "this app
 * has a security problem" on screen about software that does not, in a window
 * anybody can screenshot. The keys are prefixed so they can never collide with
 * a real advisory's key, in this component's state or on the way to main.
 *
 * NOT exported: a module that exports a component AND a value is the pair React
 * Fast Refresh refuses, and every save above it would reload the whole shell.
 * It is exercised through the component, which is the only caller anyway.
 */
function previewAdvisories(choice: string, name: string): Shown[] {
  const make = (n: number, installed: string, latest: string): Shown => ({
    appId: `preview-${n}`, appName: `${name} ${n}`,
    installedVersion: installed, latestVersion: latest, criticalSince: latest,
    key: `preview:${n}`, preview: true,
  });
  if (choice === '1') return [make(1, '1.0.0', '2.0.0')];
  if (choice === '2') return [make(1, '1.0.0', '2.0.0'), make(2, '0.4.1', '0.5.0')];
  return [];
}

/**
 * How long after mount before main is asked.
 *
 * The ask costs a catalog fetch, and boot is the one moment this app has spent
 * a whole campaign defending (doc 37). Nothing here is urgent to the second: a
 * fix that has been out for days can wait four more.
 */
const ASK_DELAY_MS = 4_000;

export default function SecurityAdvisoryCard(): React.JSX.Element | null {
  const { t } = useI18n();
  const devMode = useDevMode();
  const devChoice = useDevValue(DEV_FLAG_HUB_ADVISORY);
  const [advisories, setAdvisories] = useState<HubSecurityAdvisory[]>([]);
  /** Keys hidden by the `×` — this window, this session, nothing written. */
  const [hidden, setHidden] = useState<string[]>([]);

  useEffect(() => {
    // Secondary display windows and cartridge windows evaluate this module too.
    // Without this gate a machine with two shell windows asks twice and draws
    // the same advisory twice.
    if (!isPrimaryShellWindow()) return;
    let alive = true;
    const timer = setTimeout(() => {
      // A renderer console reaches no file (doc 31): main already logs one line
      // per ask, so a failure here is the only part it cannot see.
      const fail = (why: unknown): void => {
        const text = `[hub-security] status failed: ${why instanceof Error ? why.message : String(why)}`;
        console.warn(text);
        try { window.mnemo.logs?.error?.(text); } catch (err) { console.warn('[hub-security] journal unreachable:', err); }
      };
      let call: Promise<HubSecurityResult<HubSecurityStatus>>;
      try {
        call = window.mnemo.hubSecurity.status();
      } catch (err) {
        fail(err); // a preload without the bridge throws synchronously
        return;
      }
      call
        .then(res => {
          if (!alive) return;
          if (res.success) setAdvisories(res.data.advisories);
          else fail(res.error);
        })
        .catch(fail);
    }, ASK_DELAY_MS);
    return () => { alive = false; clearTimeout(timer); };
  }, []);

  const previewName = t('hub.security.devFakeApp');
  const previewed = useMemo(
    () => (devMode ? previewAdvisories(devChoice, previewName) : []),
    [devMode, devChoice, previewName],
  );

  const dismiss = useCallback((item: Shown) => {
    setAdvisories(prev => prev.filter(a => a.key !== item.key));
    // A previewed advisory never reaches main: its key is fabricated, and
    // recording it would silence nothing while writing a line that outlives
    // the preview. Hiding it for this session is the whole behaviour.
    if (item.preview) {
      setHidden(prev => [...prev, item.key]);
      return;
    }
    // Optimistic on purpose: a write that fails must not leave a card the human
    // already answered, and main's own log carries the failure. The worst case
    // is the advisory coming back at the next launch, which is the safe side.
    window.mnemo.hubSecurity.dismiss(item.key)
      .then(res => { if (!res.success) console.warn('[hub-security] dismiss failed:', res.error); })
      .catch(err => console.warn('[hub-security] dismiss failed:', err));
  }, []);

  // Previewed advisories are ADDED to what main reported, never substituted for
  // it: a dev toggle must not hide a real warning (the trap the beta quest paid
  // for — a preview that overrides what the machine actually said).
  const visible: Shown[] = [...advisories, ...previewed].filter(a => !hidden.includes(a.key));
  if (visible.length === 0) return null;

  return (
    <>
      {visible.map(a => (
        <div key={a.key} data-testid="security-advisory" data-advisory-key={a.key} style={{
          // Placement belongs to ShellCardStack; this card only knows its own
          // shape. `pointerEvents` opts back in over the stack's `none`.
          pointerEvents: 'auto',
          width: 340, maxWidth: '86vw',
          background: 'var(--bg-menu)', border: '1px solid var(--accent-danger-border, rgba(248,113,113,0.38))',
          borderRadius: 12, padding: '13px 14px',
          boxShadow: '0 10px 32px rgba(0,0,0,0.45)',
          display: 'flex', flexDirection: 'column', gap: 8,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldAlert size={15} style={{ color: 'var(--accent-warning-text, #f8b4b4)', flexShrink: 0 }} aria-hidden />
            <span style={{ flex: 1, fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
              {t('hub.security.title')}
            </span>
            <button
              onClick={() => setHidden(prev => [...prev, a.key])}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 14, padding: 2 }}
              data-testid="security-advisory-hide"
              aria-label={t('hub.security.hide')}
              title={t('hub.security.hide')}
            >×</button>
          </div>

          <div data-testid="security-advisory-body" style={{ fontSize: 11.5, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
            {t('hub.security.body', { app: a.appName, latest: a.latestVersion, installed: a.installedVersion })}
          </div>

          {/* Said out loud, because it is the whole difference between this and
              an app that updates things behind your back. */}
          <div style={{ fontSize: 10.5, lineHeight: 1.45, color: 'var(--text-muted)' }}>
            {t('hub.security.nothingAuto')}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              onClick={() => openHub()}
              data-testid="security-advisory-open"
              style={{
                padding: '6px 11px', borderRadius: 8, cursor: 'pointer',
                border: '1px solid var(--border-subtle)', background: 'var(--accent-violet, #7c4dff)',
                color: '#fff', fontSize: 11, fontFamily: 'var(--font-family)', fontWeight: 500,
              }}
            >
              {t('hub.security.open')}
            </button>
            <button
              onClick={() => dismiss(a)}
              data-testid="security-advisory-never"
              style={{
                padding: '6px 4px', background: 'none', border: 'none', cursor: 'pointer',
                color: 'var(--text-muted)', fontSize: 10.5, fontFamily: 'var(--font-family)',
              }}
            >
              {t('hub.security.never')}
            </button>
          </div>
        </div>
      ))}
    </>
  );
}
