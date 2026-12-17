// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SplatObjectChips — « 🧊 Open Bottines salon in Objets 3D » under an answer
 * that recalled a 3D object put in a vault (doc 163 §10).
 *
 * Decided from the sources and images SHOWN, never the prose (the Clio chips'
 * rule, doc 137). A press opens Objets 3D through the cockpit's "opened by"
 * path with the intent `open:<id>`: the app reads it at start, or hears it
 * when it is already open. A launch that fails is SAID.
 */
import { useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { launchAppById } from '../launchApp';
import { markCardOpened } from '../../canvas/cockpit/cockpitBridge';
import { OBJETS_3D_ID, nameFromId, splatObjectsOf } from '../../../lib/splatMemory';
import { withDeadlineCode } from '../../../lib/ipcTimeout';

/** Rule 9: a launcher that never answers ends in a sentence, not in a press with no effect. */
const LAUNCH_DEADLINE_MS = 15_000;

export default function SplatObjectChips({ sources, images }: {
  sources: ReadonlyArray<{ text?: string; filePath?: string | null }> | null | undefined;
  images?: ReadonlyArray<{ filePath?: string | null; fileName?: string }> | null;
}) {
  const { t } = useI18n();
  const [failed, setFailed] = useState<string | null>(null);
  const objects = splatObjectsOf(sources, images ?? []);
  if (!objects.length) return null;
  const open = (intent: string) => {
    setFailed(null);
    markCardOpened(OBJETS_3D_ID, intent);
    void withDeadlineCode(launchAppById(OBJETS_3D_ID), 'LAUNCH_TIMEOUT', LAUNCH_DEADLINE_MS).then(
      (r) => { if (!r.success) setFailed(r.error === 'NOT_INSTALLED' ? t('chat.splatMissing') : t('chat.splatFailed', { why: r.detail ?? r.error ?? '' })); },
      (e: unknown) => setFailed(t('chat.splatFailed', { why: e instanceof Error ? e.message : String(e) })),
    );
  };
  return (
    <div data-testid="splat-objects" style={{ marginTop: 6, display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
      {objects.map((o) => (
        <button key={o.id} type="button" onClick={() => open(o.intent)} title={t('chat.splatHint')}
          style={{
            fontSize: 11, padding: '3px 9px', borderRadius: 999, cursor: 'pointer',
            border: '1px solid var(--border-subtle)', background: 'transparent', color: 'var(--text-secondary)',
          }}>
          🧊 {t('chat.splatOpen', { name: nameFromId(o.id) })}
        </button>
      ))}
      {failed && <span role="alert" style={{ fontSize: 10.5, color: 'var(--status-error, var(--text-muted))' }}>{failed}</span>}
    </div>
  );
}
