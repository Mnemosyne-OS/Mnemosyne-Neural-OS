// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbConsentModal — the text the person accepts before the first conversation
 * with the orb (doc 184).
 *
 * Three modes, one text:
 *  - `ask`: before the orb listens (VoiceAssistant) or at the end of the voice
 *    step of the onboarding. « I accept » stays disabled until the box is
 *    ticked; the acceptance is recorded with its moment (orbConsentModel).
 *    « Later », the cross and Escape close without accepting.
 *  - `read`: from Settings › Voice › Orb, the same text with the date of the
 *    acceptance, or the line that says it was not accepted yet.
 *  - `preview`: from Settings › Developer, the `ask` dialog as a person sees
 *    it. « I accept » only closes it: no store, no journal, no log line.
 *
 * The focus stays in the dialog (Tab and Shift+Tab cycle its controls), Escape
 * is the dialog's while it is up: captured on the window, so the orb's own
 * Escape (a document listener that closes the orb) never sees it. Never closed
 * by a press outside, like every dialog of the shell that asks to be read.
 *
 * Drawn above the full-screen orb (z 13000). Fits the pinned orb's live window
 * (440 px wide).
 *
 * @module components/shell/voice/OrbConsentModal
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, X } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { useAssistantName } from '../../../hooks/useAssistantName';
import { BetaBadge } from '../../settings/BetaBadge';
import { formatConsentDate, recordOrbConsent, type OrbConsent } from './orbConsentModel';
import { withIpcTimeout } from '../../../lib/ipcTimeout';

/** Above the full-screen orb (VoiceAssistant, z 13000), level with the language notice. */
const CONSENT_Z = 13100;

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

type OrbConsentModalProps = (
  | { mode: 'ask'; onAccepted: (c: OrbConsent) => void; onDismiss: () => void }
  | { mode: 'read'; consent: OrbConsent | null; onDismiss: () => void }
  | { mode: 'preview'; onDismiss: () => void }
) & {
  /**
   * The assistant's name, when the host knows it before the profile does: the
   * onboarding names her two steps earlier and saves the profile only at the
   * end. Without it the profile's name is read (useAssistantName).
   */
  name?: string;
};

/** The orb's consent text, to accept (`ask`) or to read again with its date (`read`). */
export default function OrbConsentModal(props: OrbConsentModalProps): React.JSX.Element {
  const { t, lang } = useI18n();
  const profileName = useAssistantName();
  // The text recorded in the journal is the one shown: it must carry the name the person gave.
  const name = props.name?.trim() || profileName;
  const [ticked, setTicked] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const dismissRef = useRef(props.onDismiss);
  dismissRef.current = props.onDismiss;

  // Escape closes without accepting; Tab cycles inside the dialog.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        dismissRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const nodes = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (!first || !last) return;
      const active = document.activeElement as HTMLElement | null;
      const inside = !!active && !!dialogRef.current?.contains(active);
      if (e.shiftKey && (active === first || !inside)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (active === last || !inside)) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  // The box to tick takes the focus when the dialog asks; the first control when it is read.
  useEffect(() => {
    const box = dialogRef.current?.querySelector<HTMLElement>('[data-testid="orb-consent-check"]');
    (box ?? dialogRef.current?.querySelector<HTMLElement>(FOCUSABLE))?.focus();
  }, []);

  const accept = (): void => {
    if (!ticked) return;
    // A preview records nothing: it only closes.
    if (props.mode === 'preview') { props.onDismiss(); return; }
    if (props.mode !== 'ask') return;
    const { consent, saved } = recordOrbConsent(lang ?? 'en');
    window.mnemo?.logs?.note?.(`[orb-consent] accepted v${consent.version} at ${consent.acceptedAt} (${consent.lang})${saved ? '' : ', NOT saved: asked again at the next launch'}`);
    // [DOC-184 §8] The dated proof that survives a cleanup: main's journal, with
    // the text exactly as it was read. Never awaited: a refused write must not
    // hold the orb, the acceptance stands for the session either way.
    const text = [t('voice.consent.title', { name }), t('voice.consent.inDevelopment'), t('voice.consent.body', { name }), `[x] ${t('voice.consent.check')}`].join('\n\n');
    const journal = window.mnemo?.consent?.record;
    if (journal) {
      withIpcTimeout(journal({ kind: 'orb', version: consent.version, acceptedAt: consent.acceptedAt, lang: consent.lang, text }), 'consent:record')
        .then(r => { if (!r?.success) window.mnemo?.logs?.note?.(`[orb-consent] the journal refused the acceptance: ${r?.error ?? 'no reason'}`); })
        .catch((err: unknown) => {
          console.warn('[orb-consent] the journal did not answer, the acceptance holds in this window only:', err);
          window.mnemo?.logs?.note?.(`[orb-consent] the journal did not answer: ${err instanceof Error ? err.message : String(err)}`);
        });
    }
    props.onAccepted(consent);
  };

  const glassButton: React.CSSProperties = {
    padding: '9px 16px', borderRadius: 10, cursor: 'pointer',
    background: 'color-mix(in srgb, var(--text-primary) 7%, transparent)',
    border: '1px solid color-mix(in srgb, var(--text-primary) 16%, transparent)',
    boxShadow: 'inset 0 1px 0 color-mix(in srgb, var(--text-primary) 18%, transparent)',
    backdropFilter: 'blur(16px) saturate(170%)',
    color: 'var(--text-secondary)', fontSize: 13, fontFamily: 'var(--font-family)',
  };

  return createPortal(
    <div
      data-testid="orb-consent-backdrop"
      // A press here belongs to the dialog: the orb's overlay closes on a click,
      // and React carries portal events up to it through the component tree.
      onClick={e => e.stopPropagation()}
      onPointerDown={e => e.stopPropagation()}
      style={{
        position: 'fixed', inset: 0, zIndex: CONSENT_Z,
        background: 'var(--overlay-scrim, rgba(0,0,0,0.45))', backdropFilter: 'blur(3px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="orb-consent-title"
        aria-describedby="orb-consent-body"
        data-testid="orb-consent"
        style={{
          width: 'min(460px, calc(100vw - 32px))', maxHeight: 'calc(100vh - 32px)', overflowY: 'auto',
          boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 14,
          padding: '20px 22px',
          background: 'color-mix(in srgb, var(--bg-panel) 82%, transparent)',
          backdropFilter: 'blur(22px) saturate(170%)',
          border: '1px solid color-mix(in srgb, var(--text-primary) 14%, transparent)',
          boxShadow: 'inset 0 1px 0 color-mix(in srgb, var(--text-primary) 16%, transparent), var(--shadow-widget)',
          borderRadius: 16,
          fontFamily: 'var(--font-family)', color: 'var(--text-primary)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
          <h2 id="orb-consent-title" style={{ margin: 0, flex: 1, fontSize: 17, fontWeight: 600, lineHeight: 1.3 }}>
            {t('voice.consent.title', { name })}
          </h2>
          <button
            type="button"
            onClick={props.onDismiss}
            title={t('voice.consent.close')}
            aria-label={t('voice.consent.close')}
            data-testid="orb-consent-close"
            style={{ background: 'transparent', border: 'none', padding: 4, color: 'var(--text-muted)', cursor: 'pointer', display: 'flex', flexShrink: 0 }}
          >
            <X size={18} />
          </button>
        </div>

        {/* The voice mode is unfinished: said before the text, with the app's one beta pill. */}
        <div
          role="note"
          data-testid="orb-consent-dev"
          style={{
            display: 'flex', alignItems: 'center', gap: 8,
            padding: '7px 10px', borderRadius: 10, fontSize: 12.5, lineHeight: 1.4,
            color: 'var(--text-secondary)',
            background: 'color-mix(in srgb, var(--accent-violet, #7c4dff) 8%, transparent)',
            border: '1px solid color-mix(in srgb, var(--accent-violet, #7c4dff) 28%, transparent)',
          }}
        >
          <BetaBadge />
          {t('voice.consent.inDevelopment')}
        </div>

        <p id="orb-consent-body" style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: 'var(--text-secondary)' }}>
          {t('voice.consent.body', { name })}
        </p>

        {props.mode !== 'read' ? (
          <>
            <label
              data-testid="orb-consent-check-row"
              style={{
                display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer',
                padding: '10px 12px', borderRadius: 10, fontSize: 13.5, lineHeight: 1.4,
                background: ticked ? 'var(--accent-success-bg)' : 'color-mix(in srgb, var(--text-primary) 5%, transparent)',
                border: `1px solid ${ticked ? 'var(--accent-success-border)' : 'color-mix(in srgb, var(--text-primary) 14%, transparent)'}`,
                color: ticked ? 'var(--accent-success-text)' : 'var(--text-primary)',
                transition: 'background 150ms, border-color 150ms',
              }}
            >
              <input
                type="checkbox"
                checked={ticked}
                onChange={e => setTicked(e.target.checked)}
                data-testid="orb-consent-check"
                style={{ width: 16, height: 16, accentColor: 'var(--success)', cursor: 'pointer', flexShrink: 0 }}
              />
              {t('voice.consent.check')}
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
              <button type="button" onClick={props.onDismiss} data-testid="orb-consent-later" style={glassButton}>
                {t('voice.consent.later')}
              </button>
              <button
                type="button"
                onClick={accept}
                disabled={!ticked}
                data-testid="orb-consent-accept"
                style={{
                  ...glassButton,
                  display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600,
                  cursor: ticked ? 'pointer' : 'not-allowed', opacity: ticked ? 1 : 0.5,
                  background: 'color-mix(in srgb, var(--success) 24%, transparent)',
                  border: '1px solid color-mix(in srgb, var(--success) 60%, transparent)',
                  color: 'var(--accent-success-text)',
                }}
              >
                <Check size={14} />
                {t('voice.consent.accept')}
              </button>
            </div>
          </>
        ) : (
          <>
            <p data-testid="orb-consent-date" style={{ margin: 0, fontSize: 13, color: props.consent ? 'var(--accent-success-text)' : 'var(--text-muted)' }}>
              {props.consent
                ? t('voice.consent.acceptedOn', { date: formatConsentDate(props.consent.acceptedAt, lang ?? 'en') })
                : t('voice.consent.notYet')}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" onClick={props.onDismiss} data-testid="orb-consent-done" style={glassButton}>
                {t('voice.consent.close')}
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
