// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GmailGuide — the six steps to connect a Gmail account, one line each, in
 * Settings › Mail when the Gmail preset is chosen (doc 154 §8.1).
 *
 * A number turns green only on a signal the page really has (see
 * `gmailGuideDone`). The two Google pages open through the app's external
 * door (`openExternal`, urlGuard in main), and a refusal is said.
 *
 * @module settings/pages/GmailGuide
 */
import { useEffect, useRef, useState } from 'react';
import { Check, ExternalLink } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';

const SECURITY_URL = 'https://myaccount.google.com/security';
const APP_PASSWORDS_URL = 'https://myaccount.google.com/apppasswords';
const LINKS: Readonly<Record<number, string>> = { 1: SECURITY_URL, 2: APP_PASSWORDS_URL };

interface Props {
  /** Done flags for steps 1 to 6, from `gmailGuideDone`. */
  done: readonly boolean[];
}

const STEP_NUMBERS = [1, 2, 3, 4, 5, 6] as const;

/** The guide. */
export default function GmailGuide({ done }: Props): JSX.Element {
  const { t } = useI18n();
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const [linkFailed, setLinkFailed] = useState(false);

  const open = async (url: string) => {
    setLinkFailed(false);
    try {
      const res = await window.mnemo.openExternal(url);
      // An old preload answers `undefined`: an unknown, never a failure.
      if (alive.current && res && res.success === false) setLinkFailed(true);
    } catch (err) {
      console.warn('[GmailGuide] opening a Google page failed:', err instanceof Error ? err.message : err);
      if (alive.current) setLinkFailed(true);
    }
  };

  return (
    <ol data-testid="mail-gmail-guide" aria-label={t('mail.guide.label')} style={{ listStyle: 'none', margin: '4px 0 8px', padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
      {STEP_NUMBERS.map((n) => {
        const isDone = done[n - 1] === true;
        const url = LINKS[n];
        const title = t(`mail.guide.step${n}`);
        return (
          <li key={n} data-testid={`mail-gmail-step-${n}`} data-done={isDone ? 'true' : 'false'} style={{ display: 'flex', alignItems: 'baseline', gap: 8, fontSize: 12, lineHeight: 1.5 }}>
            <span
              aria-hidden
              style={{
                flex: '0 0 auto', width: 18, height: 18, borderRadius: 999, fontSize: 10.5, fontWeight: 600,
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center', alignSelf: 'center',
                border: `1px solid ${isDone ? 'var(--accent-green)' : 'color-mix(in srgb, var(--text-primary) 18%, transparent)'}`,
                background: isDone ? 'color-mix(in srgb, var(--accent-green) 18%, transparent)' : 'color-mix(in srgb, var(--text-primary) 6%, transparent)',
                color: isDone ? 'var(--accent-green)' : 'var(--text-muted)',
              }}
            >
              {isDone ? <Check size={11} /> : n}
            </span>
            {url ? (
              <button
                type="button"
                data-testid={`mail-gmail-link-${n}`}
                onClick={() => void open(url)}
                style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--text-primary)', fontSize: 12, textDecoration: 'underline', display: 'inline-flex', alignItems: 'center', gap: 3 }}
              >
                {title} <ExternalLink size={11} />
              </button>
            ) : (
              <span style={{ color: 'var(--text-primary)' }}>{title}</span>
            )}
            <span style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>{t(`mail.guide.step${n}Note`)}</span>
          </li>
        );
      })}
      {linkFailed && <li role="alert" data-testid="mail-gmail-link-failed" style={{ fontSize: 11.5, color: 'var(--accent-danger)' }}>{t('mail.guide.linkFailed')}</li>}
    </ol>
  );
}
