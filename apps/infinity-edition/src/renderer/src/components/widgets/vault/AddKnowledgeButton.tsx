// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AddKnowledgeButton — « Add knowledge », under the Knowledge family of the
 * vault lists (doc 135 §6.6.5). Opens MnemoHub on its Memory Packs tab.
 *
 * The family is shown even with no pack in it (Tony, 06/10): an empty shelf
 * with a way to fill it says where knowledge goes, where an absent heading
 * says nothing.
 *
 * @module widgets/vault/AddKnowledgeButton
 */
import { openHub } from '../../../lib/hubDeepLink';
import { KNOWLEDGE_TINT } from '../vaultTileUtils';

/** What main said about the knowledge folder, next to the packs (`vault:scanTree`). */
export type KnowledgeFolderState = 'unset' | 'ok' | 'unreadable' | 'missing';

export function AddKnowledgeButton({ t, empty, state }: {
  t: (key: string) => string;
  /** True when the family holds no pack yet: the one line that says so comes first. */
  empty: boolean;
  /**
   * 🎭 An unreadable or unplugged folder lists no pack, and must not then read
   * « no knowledge yet » over packs that exist. Absent = not reported, the
   * ordinary line.
   */
  state?: KnowledgeFolderState;
}) {
  const broken = state === 'unreadable' || state === 'missing';
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', paddingTop: '6px' }}>
      {broken ? (
        <span role="status" style={{ fontSize: '10px', color: 'var(--accent-warning-text)' }}>
          {t(state === 'missing' ? 'vaultWidget.knowledgeMissing' : 'vaultWidget.knowledgeUnreadable')}
        </span>
      ) : empty && (
        <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
          {t('vaultWidget.knowledgeEmpty')}
        </span>
      )}
      <button
        type="button"
        onClick={() => openHub('packs')}
        style={{
          background: 'transparent', cursor: 'pointer',
          border: `1px dashed ${KNOWLEDGE_TINT}`, borderRadius: '999px',
          padding: '3px 10px', fontSize: '10px', fontWeight: 600,
          color: 'var(--text-secondary)',
        }}
      >
        + {t('vaultWidget.addKnowledge')}
      </button>
    </div>
  );
}
