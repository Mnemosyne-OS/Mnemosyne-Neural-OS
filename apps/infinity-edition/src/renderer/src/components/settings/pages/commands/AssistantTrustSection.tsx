// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AssistantTrustSection — Settings › Commandes › L'assistant (doc 123 §10.3).
 *
 * Says how to hand a task to the assistant (its NAME first), and lists the
 * kinds of action the person ticked « ne plus demander » for, each with
 * « Redemander ». The choice is taken back here, never only on the card.
 */
import { useEffect, useState } from 'react';
import {
  ASSISTANT_TRUST_EVENT, TRUSTABLE_KINDS, readTrustedKinds, setKindTrusted, type TrustableKind,
} from '../../../../lib/assistantDelegate';
import { useAssistantName } from '../../../../hooks/useAssistantName';

type Translate = (key: string, vars?: Record<string, string | number>) => string;

export function AssistantTrustSection({ t }: { t: Translate }) {
  const name = useAssistantName();
  const [trusted, setTrusted] = useState<Set<TrustableKind>>(() => readTrustedKinds());
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    const onChange = () => setTrusted(readTrustedKinds());
    window.addEventListener(ASSISTANT_TRUST_EVENT, onChange);
    return () => window.removeEventListener(ASSISTANT_TRUST_EVENT, onChange);
  }, []);

  const askAgain = (kind: TrustableKind) => {
    setSaveFailed(!setKindTrusted(kind, false));
    setTrusted(readTrustedKinds());
  };

  const kinds = TRUSTABLE_KINDS.filter(k => trusted.has(k));
  const text: React.CSSProperties = { fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6, margin: 0 };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <p style={text}>{t('commands.assistant.how', { name })}</p>
      {kinds.length === 0 ? (
        <p style={text}>{t('commands.assistant.none', { name })}</p>
      ) : (
        <>
          <p style={text}>{t('commands.assistant.trusted', { name })}</p>
          <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {kinds.map(k => (
              <li key={k} style={{ ...text, display: 'flex', alignItems: 'center', gap: 10 }}>
                <span>{t(`assistant.kind.${k}`)}</span>
                <button
                  type="button"
                  onClick={() => askAgain(k)}
                  style={{ fontSize: 11.5, padding: '2px 10px', borderRadius: 6, cursor: 'pointer', background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}
                >
                  {t('commands.assistant.askAgain')}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {saveFailed && <p style={{ ...text, color: 'var(--accent-warning-text)' }}>{t('assistant.saveFailed')}</p>}
    </div>
  );
}
