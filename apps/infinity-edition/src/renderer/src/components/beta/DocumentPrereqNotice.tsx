// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DocumentPrereqNotice — the missing pieces named next to the step they block.
 *
 * Hung under "add documents" in the quest HUD, the way the BYOK box is hung under
 * "choose your intelligence": the answer belongs beside the question. Renders
 * nothing when every prerequisite is met — and, just as deliberately, nothing
 * when a signal could not be read (see documentPrereqs).
 *
 * @module components/beta/DocumentPrereqNotice
 */
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/useI18n';
import { openSettingsAt } from '../../lib/settingsDeepLink';
import { EMBED_CATALOG } from '../settings/api/models.catalog';
import { interpretPrereqs, type DocumentPrereq } from './documentPrereqs';

const LOCAL_EMBED_IDS = EMBED_CATALOG.filter(m => m.local).map(m => m.id);

/** Prerequisites move only when the human installs something — a slow poll is plenty. */
const REFRESH_MS = 60_000;

export function DocumentPrereqNotice() {
  const { t } = useI18n();
  const [prereqs, setPrereqs] = useState<DocumentPrereq[]>([]);
  const aliveRef = useRef(true);
  // 🪤 Raised in the body, not only lowered in the cleanup: written the short
  // way this is a ONE-WAY switch, and any re-run of the effect (a hot reload,
  // a future StrictMode) leaves it false forever, after which every async
  // result is dropped in silence. Cost a night in the image studio, 2026-08-27.
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  useEffect(() => {
    const gather = async () => {
      const [cfg, installed, ocr] = await Promise.all([
        window.mnemo.model.getConfig().catch(() => null),
        // null, not [] — "could not read" must never be rendered as "nothing there".
        window.mnemo.model.getInstalled().catch(() => null),
        window.mnemo.ocr.engines().catch(() => null),
      ]);
      if (!aliveRef.current) return;

      const mode = (cfg as { embeddingMode?: string } | null)?.embeddingMode ?? null;
      const installedIds = Array.isArray(installed)
        ? installed.map(m => (m as { id?: string })?.id).filter((x): x is string => !!x)
        : null;
      const pending = ocr && ocr.success && typeof ocr.data?.pendingPdfs === 'number'
        ? ocr.data.pendingPdfs
        : null;

      setPrereqs(interpretPrereqs({
        embeddingMode: mode,
        installedIds,
        localEmbedIds: LOCAL_EMBED_IDS,
        pendingOcrPdfs: pending,
      }));
    };

    gather().catch(err => console.error('[DocumentPrereqNotice] gather failed:', err));
    const interval = setInterval(() => {
      gather().catch(err => console.error('[DocumentPrereqNotice] gather failed:', err));
    }, REFRESH_MS);
    return () => clearInterval(interval);
  }, []);

  if (prereqs.length === 0) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', padding: '2px 6px 4px 24px' }}>
      {prereqs.map(p => {
        const isEmbedder = p.kind === 'embedder-missing';
        return (
          <button
            key={p.kind}
            onClick={() => openSettingsAt(isEmbedder ? { page: 'api', tab: 'memory' } : { page: 'ocr' })}
            title={t('betaQuest.openHint')}
            style={{
              display: 'flex', alignItems: 'center', gap: '6px', width: '100%',
              padding: '4px 6px', borderRadius: '6px', boxSizing: 'border-box',
              background: 'transparent', textAlign: 'left', cursor: 'pointer',
              border: '1px solid var(--accent-warning-border)',
            }}
            onMouseEnter={e => { e.currentTarget.style.background = 'var(--accent-warning-bg)'; }}
            onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}
          >
            <span style={{
              flex: 1, minWidth: 0, fontSize: '8.5px', lineHeight: 1.35,
              color: 'var(--accent-warning-text, #f59e0b)',
            }}>
              {isEmbedder
                ? t('betaQuest.prereq.embedder')
                : t('betaQuest.prereq.ocr').replace('{count}', String(p.count))}
            </span>
            <span style={{ fontSize: '10px', flexShrink: 0, color: 'var(--accent-warning-text, #f59e0b)' }}>→</span>
          </button>
        );
      })}
    </div>
  );
}
