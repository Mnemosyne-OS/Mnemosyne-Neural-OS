// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbLanguageNotice — the dialog the orb shows the first time it opens in a
 * language the router learned on 2026-10-16: German, Portuguese, Russian,
 * Chinese (doc 121 §10.7).
 *
 * Those four were tested on sentences written by hand, never on a person
 * talking to the orb. The dialog says so in the person's language and offers
 * the bug report, so the first mistakes reach us instead of being lived with.
 *
 * Once per language (orbLanguageNoticeModel). Closes on the cross, « got it »,
 * « report » or Escape; never on a press outside, like every dialog of the
 * shell that asks to be read.
 *
 * ⚠️ ONLY WHERE THE BUG REPORT EXISTS. The pinned orb window has no
 * BugReportProvider, and a dialog in that orb-sized window would not fit. There
 * it renders nothing and records nothing, so the next opening in the main
 * window shows it.
 *
 * ⚠️ « REPORT » CLOSES THE ORB FIRST. The bug report is drawn at z 12000 and
 * the full-screen orb at 13000: opened over the orb, the report would be
 * behind it.
 *
 * @module components/shell/voice/OrbLanguageNotice
 */
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { useBugReport } from '../../feedback/bugReportContext';
import { markNoticeSeen, noticeDue, type OrbNoticeLang } from './orbLanguageNoticeModel';

/** Above the full-screen orb (VoiceAssistant, z 13000). */
const NOTICE_Z = 13100;

interface OrbLanguageNoticeProps {
  /** The language the orb listens and answers in. */
  lang: string | undefined;
  /** Closes the orb, before the bug report opens. */
  onLeaveOrb: () => void;
}

export default function OrbLanguageNotice({ lang, onLeaveOrb }: OrbLanguageNoticeProps): React.JSX.Element | null {
  const { t } = useI18n();
  const bug = useBugReport();
  const [closed, setClosed] = useState<OrbNoticeLang | null>(null);
  // The orb re-renders on every partial transcript: the store is read once per
  // language, and a close is held by `closed`.
  const due = useMemo(() => (bug.available ? noticeDue(lang) : null), [lang, bug.available]);
  const shown = due !== null && due !== closed;

  const close = (): void => {
    if (!due) return;
    markNoticeSeen(due);
    setClosed(due);
  };

  const report = (): void => {
    if (!due) return;
    close();
    onLeaveOrb();
    bug.open({ surface: `orb-${due}`, title: t('voice.langNotice.reportTitle') });
  };

  // Escape is the dialog's while it is up. Captured on the window, so the
  // orb's own Escape (a document listener that closes the orb) never sees it.
  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      e.stopImmediatePropagation();
      close();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- close reads the current `due`, re-bound with `shown`
  }, [shown, due]);

  if (!shown) return null;

  return createPortal(
    <div
      data-testid="orb-lang-notice-backdrop"
      // A press here belongs to the dialog: the orb's overlay closes on a click,
      // and React carries portal events up to it through the component tree.
      onClick={e => e.stopPropagation()}
      onPointerDown={e => e.stopPropagation()}
      style={{
        position: 'fixed', inset: 0, zIndex: NOTICE_Z,
        background: 'var(--overlay-scrim, rgba(0,0,0,0.45))', backdropFilter: 'blur(2px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="orb-lang-notice-title"
        data-testid="orb-lang-notice"
        style={{
          width: 'min(420px, calc(100vw - 32px))', boxSizing: 'border-box',
          display: 'flex', flexDirection: 'column', gap: 12,
          padding: '18px 20px',
          background: 'var(--bg-panel)',
          border: '1px solid var(--border-subtle)',
          borderRadius: 14,
          boxShadow: 'var(--shadow-widget)',
          fontFamily: 'var(--font-family)',
          color: 'var(--text-primary)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
          <h2 id="orb-lang-notice-title" style={{ margin: 0, flex: 1, fontSize: 17, fontWeight: 600, lineHeight: 1.3 }}>
            {t('voice.langNotice.title')}
          </h2>
          <button
            type="button"
            onClick={close}
            title={t('voice.langNotice.close')}
            aria-label={t('voice.langNotice.close')}
            data-testid="orb-lang-notice-close"
            style={{
              background: 'transparent', border: 'none', padding: 4,
              color: 'var(--text-muted)', cursor: 'pointer', display: 'flex', flexShrink: 0,
            }}
          >
            <X size={18} />
          </button>
        </div>
        <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
          {t('voice.langNotice.body')}
        </p>
        <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
          {t('voice.langNotice.hint')}
        </p>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={report}
            data-testid="orb-lang-notice-report"
            style={{
              padding: '9px 14px', borderRadius: 9, cursor: 'pointer',
              background: 'transparent', border: '1px solid var(--border-subtle)',
              color: 'var(--text-secondary)', fontSize: 12.5, fontFamily: 'var(--font-family)',
            }}
          >
            {t('feedback.bug.title')}
          </button>
          <button
            type="button"
            onClick={close}
            autoFocus
            data-testid="orb-lang-notice-ok"
            // The house primary button (WhatsNewModal): accent tint + hairline.
            style={{
              padding: '9px 16px', borderRadius: 9, cursor: 'pointer',
              background: 'color-mix(in srgb, var(--accent) 18%, transparent)',
              border: '1px solid var(--accent)', color: 'var(--accent)',
              fontSize: 12, fontWeight: 700, letterSpacing: '0.08em',
              fontFamily: 'var(--font-mono)', textTransform: 'uppercase',
            }}
          >
            {t('voice.langNotice.ok')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
