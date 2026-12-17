// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbTypedField — a sentence typed to the orb instead of said (doc 159 C).
 *
 * What it sends takes the path of a spoken sentence: the same router, the same
 * commands, the same answers and the same manual. Drawn under the called orb at
 * rest (SummonedOrb) and in her conversation (VoiceAssistant), one field for
 * both so they cannot drift apart.
 *
 * It never takes the focus on its own when it appears at rest: the person was
 * typing somewhere, and a field that swallows their keys is the same fault as
 * an orb that does (doc 156 §1.2). `autoFocus` is for the conversation a typed
 * sentence just opened, where the next sentence is likely typed too.
 */
import { useState, type FormEvent } from 'react';
import { ArrowUp } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';

export interface OrbTypedFieldProps {
  /** Receives the trimmed sentence; never an empty one. */
  onSubmit: (text: string) => void;
  /** She is thinking or speaking: the sentence waits in the field. */
  disabled?: boolean;
  autoFocus?: boolean;
}

/** The field, and its send button. */
export default function OrbTypedField({ onSubmit, disabled = false, autoFocus = false }: OrbTypedFieldProps) {
  const { t } = useI18n();
  const [text, setText] = useState('');
  const ready = !disabled && text.trim().length > 0;

  const send = (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    onSubmit(text.trim());
    setText('');
  };

  return (
    <form
      data-testid="orb-typed"
      onSubmit={send}
      // The orb's box may take no click (bare); the field does.
      // A click here is not a click on the backdrop or the orb behind it.
      onClick={e => e.stopPropagation()}
      style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%', maxWidth: 300, pointerEvents: 'auto' }}
    >
      <input
        value={text}
        onChange={e => setText(e.target.value)}
        placeholder={t('voice.typed.placeholder')}
        aria-label={t('voice.typed.placeholder')}
        autoFocus={autoFocus}
        style={{
          flex: 1, minWidth: 0, padding: '7px 12px', borderRadius: 999, fontSize: 13,
          background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
          color: 'var(--text-primary)', outline: 'none',
        }}
      />
      <button
        type="submit"
        disabled={!ready}
        aria-label={t('voice.typed.send')}
        title={t('voice.typed.send')}
        style={{
          width: 30, height: 30, flexShrink: 0, borderRadius: '50%', padding: 0,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: ready ? 'color-mix(in srgb, var(--accent, #a78bfa) 18%, transparent)' : 'var(--bg-surface)',
          border: `1px solid ${ready ? 'var(--accent, #a78bfa)' : 'var(--border-subtle)'}`,
          color: ready ? 'var(--accent, #a78bfa)' : 'var(--text-muted)',
          cursor: ready ? 'pointer' : 'default',
        }}
      >
        <ArrowUp size={14} />
      </button>
    </form>
  );
}
