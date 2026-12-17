// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbHelpCard — what to say to the called orb, and what to do (doc 159 §8).
 *
 * Field 2026-10-15 (Tony): « il faudrait un widget d'aide qui explique quoi dire
 * ou faire », with « Fermer » and « Ne plus afficher ». A card and not a window:
 * nothing to place, nothing in the dock, gone with her (doc 119's lesson).
 *
 * The caller places it (orbHelpPlacement, doc 159 §12): beside her box, never
 * on the rail nor on her answer, and where the person dragged it by its header.
 * The header is the handle and nothing else: the sentences below are text to
 * select and copy (the shell's body is `user-select: none`).
 *
 * Every example is a sentence the router really answers, in the card's own
 * language: the router has command words in all seven (doc 121 §10), and
 * orbHelpCard.locales.test passes each locale's examples through it.
 * The app example names an app this machine HAS (the most launched one, else the first by name) and
 * whose sentence opens it (exampleAppName asks the router): a hand-written
 * name would send someone to say « ouvre Atlas » on an install without Atlas. Until the list is read, or when it cannot be, the card shows
 * the built-in example alone and is complete without the other.
 *
 * @module shell/floatingOrb/OrbHelpCard
 */
import { useEffect, useState, type HTMLAttributes, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { exampleAppName } from './orbHelpStore';
import { OrbDevNotice, OrbPressTips } from '../voice/OrbCardNotes';

export interface OrbHelpCardProps {
  /** She waits for a press: the card says how to start. */
  atRest: boolean;
  /** No speech engine: she is written to, never spoken to. */
  micOff: boolean;
  /** « Fermer »: gone until she leaves the screen. */
  onClose: () => void;
  /** « Ne plus afficher »: written; the orb's right click brings it back. */
  onNever: () => void;
  /** The drag handle's props, spread on the header (its buttons stay buttons). */
  headerProps?: HTMLAttributes<HTMLDivElement>;
  /** The most the card may grow; past it, it scrolls. */
  maxHeight?: number;
  /**
   * Her right-click menu offers the text field. The orb fixed on the screen
   * does not (doc 31 §14.9): its card names only what ITS menu offers.
   */
  typedOffered?: boolean;
}

/** What to say and do, with « Fermer » and « Ne plus afficher »; the caller places it. */
export default function OrbHelpCard({ atRest, micOff, onClose, onNever, headerProps, maxHeight, typedOffered = true }: OrbHelpCardProps) {
  const { t, lang } = useI18n();
  const [app, setApp] = useState<string | null>(null);
  // The card's sentence with a slot, so the router is asked exactly what the card will say.
  const openTemplate = t('voice.help.openApp', { name: '\u0000' });

  useEffect(() => {
    let alive = true;
    exampleAppName(lang, name => openTemplate.replace('\u0000', name))
      .then(name => { if (alive) setApp(name); })
      .catch(err => console.warn('[orb] help card: installed apps unreadable, the app example is left out:', err instanceof Error ? err.message : err));
    return () => { alive = false; };
  }, [lang, openTemplate]);

  const quote = (s: string) => <span style={{ color: 'var(--text-primary)' }}>{t('voice.help.quoted', { text: s })}</span>;
  const row = (label: string, body: ReactNode) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <span style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: 0.4 }}>{label}</span>
      <span style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.45 }}>{body}</span>
    </div>
  );
  const button = (label: string, onClick: () => void, testId: string) => (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      style={{
        padding: '5px 10px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
        background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
      }}
    >
      {label}
    </button>
  );

  return (
    <div
      data-testid="orb-help"
      role="dialog"
      aria-label={t('voice.help.title')}
      // A click on the card is not a click on the orb or the board behind it.
      onClick={e => e.stopPropagation()}
      style={{
        // The look of the apps' own voice cards (VoiceCommandsLayer), with the glass of the shell.
        display: 'flex', flexDirection: 'column', gap: 10, padding: '12px 14px', borderRadius: 12,
        background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
        backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)',
        boxShadow: 'var(--shadow-widget)',
        pointerEvents: 'auto',
        // The sentences are there to be copied.
        userSelect: 'text', WebkitUserSelect: 'text',
        boxSizing: 'border-box', maxHeight, overflowY: 'auto',
      }}
    >
      <div
        data-testid="orb-help-handle"
        {...headerProps}
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, userSelect: 'none', WebkitUserSelect: 'none', ...headerProps?.style }}
      >
        <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>{t('voice.help.title')}</span>
        <button
          type="button"
          data-testid="orb-help-x"
          onClick={onClose}
          aria-label={t('voice.help.close')}
          title={t('voice.help.close')}
          style={{ background: 'none', border: 'none', padding: 2, cursor: 'pointer', color: 'var(--text-muted)', display: 'flex' }}
        >
          <X size={14} />
        </button>
      </div>

      {/* [DOC-31 §14.14] Every orb card warns that the features are still being built. */}
      <OrbDevNotice t={t} />

      {atRest && (
        <span style={{ fontSize: 13, color: 'var(--text-primary)' }}>
          {micOff ? t('voice.help.startTyped') : t('voice.help.start')}
        </span>
      )}

      {row(t('voice.help.openLabel'), (
        <>{quote(t('voice.help.openNotes'))}{app && <>{' · '}{quote(t('voice.help.openApp', { name: app }))}</>}</>
      ))}
      {row(t('voice.help.windowLabel'), (
        <>{quote(t('voice.help.windowClose'))}{' · '}{quote(t('voice.help.windowFull'))}{' · '}{quote(t('voice.help.windowNormal'))}</>
      ))}
      {row(t('voice.help.askLabel'), (
        <>{quote(t('voice.help.askExample'))} {t('voice.help.askNote')}</>
      ))}
      {row(t('voice.help.endLabel'), (
        <>{quote(t('voice.help.endExample'))} {t('voice.help.endOr')}</>
      ))}

      <span style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.4 }}>{micOff || !typedOffered ? t('voice.help.rightClickNoMic') : t('voice.help.rightClick')}</span>

      <OrbPressTips t={t} />
      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('voice.help.neverWhere')}</span>

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
        {button(t('voice.help.never'), onNever, 'orb-help-never')}
        {button(t('voice.help.close'), onClose, 'orb-help-close')}
      </div>
    </div>
  );
}
