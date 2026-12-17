// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VoiceCardsReset — brings back the « À dire » cards hidden with « Ne plus
 * afficher » (doc 31 §14.14). Tony, 2026-10-16: « je sais pas comment la faire
 * réapparaître »: the box hid a card for good and nothing showed it again.
 *
 * Says how many are hidden; the button is offered only when there is one to
 * bring back, and it says « none » rather than a button that would change
 * nothing on screen.
 */
import { useState } from 'react';
import { hiddenVoiceCommandCount, showAllVoiceCommandCards } from '../../../canvas/voiceCommandsCards';

export function VoiceCardsReset({ t }: { t: (key: string, params?: Record<string, string | number>) => string }) {
  const [count, setCount] = useState(hiddenVoiceCommandCount);

  return (
    <div>
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '10px 14px',
        borderRadius: 10, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
      }}>
        <span data-testid="voice-cards-count" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
          {count > 0 ? t('voice.cardsHidden', { count }) : t('voice.cardsNone')}
        </span>
        {count > 0 && (
          <button
            onClick={() => { if (showAllVoiceCommandCards()) setCount(0); }}
            style={{
              padding: '6px 12px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
              background: 'var(--accent-soft)', border: '1px solid var(--accent)', color: 'var(--text-primary)',
            }}
          >
            {t('voice.cardsShowAll')}
          </button>
        )}
      </div>
    </div>
  );
}
