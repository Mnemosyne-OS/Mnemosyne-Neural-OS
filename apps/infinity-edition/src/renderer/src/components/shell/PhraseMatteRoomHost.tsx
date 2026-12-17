// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PhraseMatteRoomHost — the « free the graphics card? » dialog (doc 189 §3).
 *
 * Main asks it when a cut-out by object name cannot load because something
 * else holds the card (a local chat model, Theia, the voice speaking). It
 * lists what holds the card and lets the person choose: free it and cut by
 * name, or cut with BiRefNet. Mounted once in the shell, so it shows whatever
 * page is open. Escape, the ✕ and « Cut without freeing » all answer 'skip':
 * nothing is unloaded without a click on « Free and cut ».
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Cpu, X } from 'lucide-react';
import { useI18n, currentLang } from '../../i18n/useI18n';
import { planBackdrop, planPanel, glassBtn, glassPrimary, planIconBtn } from '../ui/planDialogStyles';
import { formatBytes } from './updateDownloadFormat';

/** A card's memory as its box says it: MiB over 1024. */
const fmtCardGb = (mb: number) => (mb / 1024).toLocaleString(currentLang(), { maximumFractionDigits: 1 });

export default function PhraseMatteRoomHost() {
  const { t } = useI18n();
  const [q, setQ] = useState<PhraseMatteRoomQuestion | null>(null);

  useEffect(() => window.mnemo.phraseMatte.onAskRoom((next) => setQ(next)), []);

  const answer = (choice: 'free' | 'skip') => {
    if (!q) return;
    window.mnemo.phraseMatte.answerRoom({ requestId: q.requestId, ok: true, choice });
    setQ(null);
  };

  useEffect(() => {
    if (!q) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') answer('skip'); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!q) return null;
  return createPortal(
    <div style={planBackdrop} data-testid="phrase-matte-room">
      <div role="dialog" aria-modal="true" aria-label={t('theia.phraseMatte.room.title')} style={{ ...planPanel, padding: 18, gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <strong style={{ fontSize: 14 }}>{t('theia.phraseMatte.room.title')}</strong>
          <button style={planIconBtn} aria-label={t('theia.phraseMatte.room.skip')} onClick={() => answer('skip')}><X size={14} /></button>
        </div>
        <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)' }}>
          {t('theia.phraseMatte.room.need', { need: fmtCardGb(q.needMb), free: q.freeMb === null ? '?' : fmtCardGb(Math.max(0, q.freeMb)) })}
        </p>
        <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 6 }}>
          {q.holders.map((h) => (
            <li key={h.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
              <Cpu size={13} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
              <span>{t(`devDiagnostics.runtime.kind.${h.kind}` as Parameters<typeof t>[0])}</span>
              {h.detail && <span style={{ color: 'var(--text-muted)' }}>· {h.detail}</span>}
              {h.approxBytes !== null && <span style={{ color: 'var(--text-muted)' }}>· {formatBytes(h.approxBytes)}</span>}
            </li>
          ))}
        </ul>
        <p style={{ margin: 0, fontSize: 11, color: 'var(--text-muted)' }}>{t('theia.phraseMatte.room.comeBack')}</p>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <button style={glassBtn} onClick={() => answer('skip')} data-testid="phrase-matte-room-skip">{t('theia.phraseMatte.room.skip')}</button>
          <button style={glassPrimary} onClick={() => answer('free')} data-testid="phrase-matte-room-free">{t('theia.phraseMatte.room.free')}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
