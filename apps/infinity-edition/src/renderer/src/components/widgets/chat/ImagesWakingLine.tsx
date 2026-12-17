// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ImagesWakingLine.tsx — under an answer whose image search did not run
 * because the image memory was still loading: a spinning line while it loads,
 * then the thumbnails the search finds, in place (field 2026-12-11).
 *
 * The found images live in this component only, never in the saved
 * conversation: unmounting (another conversation, a closed chat) cancels the
 * wait, and a reopened conversation shows the answer as it was saved.
 */
import { useEffect, useState } from 'react';
import { Images, Loader2 } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { TheiaImagesPanel } from '../TheiaImagesPanel';
import { liveWakeFillDeps, waitThenSearch, type ImagesWaking, type WakeFillDeps, type WakeFillOutcome } from './imagesWakeFill';
import type { Message } from './chatTypes';

const lineStyle = {
  display: 'flex', alignItems: 'center', gap: 6,
  marginTop: 6, fontSize: 11, lineHeight: 1.4,
  color: 'var(--text-muted)',
} as const;

/** Under an answer: shown only when its image search did not run, once the
 *  answer is whole, and never over thumbnails it already has. */
export function ImagesWakingLine({ msg, deps }: { msg: Message; deps?: WakeFillDeps }) {
  const waking = msg.imagesWaking;
  if (!waking || msg.imageResults?.length || msg.streaming || msg.isGeneratingAlt) return null;
  return <WaitingLine waking={waking} deps={deps ?? liveWakeFillDeps} />;
}

function WaitingLine({ waking, deps }: { waking: ImagesWaking; deps: WakeFillDeps }) {
  const { t } = useI18n();
  const [outcome, setOutcome] = useState<WakeFillOutcome | null>(null);

  useEffect(() => {
    let cancelled = false;
    setOutcome(null);
    waitThenSearch(waking, deps, () => cancelled)
      .then(o => { if (!cancelled) setOutcome(o); })
      .catch(err => {
        console.warn('[CHAT] missed image search stopped:', err);
        if (!cancelled) setOutcome({ state: 'gave-up' });
      });
    return () => { cancelled = true; };
  }, [waking, deps]);

  if (outcome?.state === 'found') {
    return <TheiaImagesPanel images={outcome.results} allPaths={outcome.allPaths} />;
  }
  if (outcome?.state === 'none') {
    return (
      <div data-testid="chat-images-waking" style={lineStyle}>
        <Images size={11} />
        <span>{t('chat.imagesWaking.none')}</span>
      </div>
    );
  }
  if (outcome?.state === 'gave-up') {
    return (
      <div data-testid="chat-images-waking" style={lineStyle}>
        <Images size={11} />
        <span>{t('chat.imagesWaking.gaveUp')}</span>
      </div>
    );
  }
  return (
    <div data-testid="chat-images-waking" style={lineStyle}>
      <Loader2 size={11} className="mnemo-spin" />
      <span>{t(`chat.imagesWaking.${waking.reason}`)}</span>
    </div>
  );
}
