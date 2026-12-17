// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OpenSourceButton — "open this in its app", on a card a cartridge published
 * (doc 110). The press launches (or brings forward) the cartridge and tells it
 * which card it came from, so MnemoVulns opens on that project's list.
 *
 * Not on an agent's card: an agent session has no app to open, its own
 * controls are the reply box and the document.
 */
import { ExternalLink } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { launchAppById } from '../../widgets/launchApp';
import { markCardOpened } from './cockpitBridge';
import { AGENT_SOURCE_PREFIX } from './cockpitModel';

export default function OpenSourceButton({ sourceId, cardId }: { sourceId: string; cardId: string }) {
  const { t } = useI18n();
  if (sourceId.startsWith(AGENT_SOURCE_PREFIX)) return null;
  return (
    <button
      type="button"
      aria-label={t('cockpit.openSource')}
      title={t('cockpit.openSource')}
      onPointerDown={e => e.stopPropagation()}
      onClick={e => {
        e.stopPropagation();
        markCardOpened(sourceId, cardId);
        void launchAppById(sourceId).then(r => {
          if (!r.success) console.warn('[cockpit] the card\'s app did not open', sourceId, r.error);
        });
      }}
      style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        width: 20, height: 20, padding: 0, borderRadius: 5, flexShrink: 0,
        background: 'transparent', border: 'none', cursor: 'pointer',
        color: 'var(--text-muted)',
      }}
    >
      <ExternalLink size={13} strokeWidth={2} />
    </button>
  );
}
