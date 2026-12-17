// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useEffect, useMemo, useState } from 'react';
import DevLogsFar, { type FarOffender } from './DevLogsFar';
import FarMap from './logTower/FarMap';
import LogTower from './logTower/LogTower';
import SourceIcon from './logTower/SourceIcon';
import { NEW_SESSION, type TowerSession } from './logTower/towerTypes';
import { useCartridgeFaces } from './logTower/useCartridgeFaces';
import { useLogTower } from './logTower/useLogTower';
import { useFarView } from '../../../hooks/useFarView';
import { useI18n } from '../../../i18n/useI18n';
import { useIconPack } from '../../../theme/iconPacks';
import { sourceFromId } from '../../../lib/logTower/logSource';
import { faceName, faceOf } from '../../../lib/logTower/sourceFace';
import { problemsText, rankSources } from '../../../lib/logTower/towerState';
import { useCopyFeedback } from './logTower/useCopyFeedback';
import type { WidgetActivity } from '../../../lib/widgetActivity';

/**
 * How fresh an error has to be for the WINDOW FRAME to call it a problem.
 *
 * The view holds a whole session, so counting any error in it would leave the
 * frame red for an hour after one transient failure — and a light that never
 * goes out is a light nobody reads. The count in the distant view keeps the
 * full history; the ring only claims "right now".
 */
const RECENT_ERROR_MS = 120_000;

/** How many apps the distant view names: past three, it is a list again. */
const FAR_OFFENDERS = 3;

/**
 * Dev Log viewer — the journal main writes (RAG, inference, embedding,
 * docwatch, errors, and what the renderer forwards), read by WHO wrote it.
 * Read-only. Seeds from the ring buffer, then follows the live stream.
 *
 * This file owns the feed and the two distances; the screen itself is
 * `logTower/LogTower` up close and `DevLogsFar` from across the board.
 */
export interface DevLogsContentProps {
  /** Reports "something is failing right now" up to the shell's frame ring. */
  onActivity?: (activity: WidgetActivity) => void;
  /**
   * Whether the window around this panel is showing its DISTANCE layout.
   *
   * Handed down by the widget that owns the window, because the decision needs
   * the window's id — it asks not only how far the board is, but whether this
   * is the window being looked at. Absent when the panel is rendered outside
   * the canvas (the Dev Console), where the zoom alone is all there is to ask.
   */
  far?: boolean;
}

export default function DevLogsContent({ onActivity, far: farFromWindow }: DevLogsContentProps = {}) {
  const { t } = useI18n();
  const { pack } = useIconPack();
  const cartridges = useCartridgeFaces();
  // The stream keeps flowing while the distant view is up: the listener lives
  // in this hook, not in either layout, so nothing is missed from far away.
  const { tower, loaded, loadError, clear } = useLogTower(cartridges.ctx, cartridges.settled);
  // What was chosen and typed up close, kept while the distant view is up:
  // the tower is unmounted then, and the filter someone typed went with it.
  const [session, setSession] = useState<TowerSession>(NEW_SESSION);
  // The distant view's two copies. Held here, not in that view: its buttons
  // come and go with their counts, and the mark must outlive neither.
  const { copied, copy } = useCopyFeedback();

  const zoomOnlyFar = useFarView();
  const distant = farFromWindow ?? zoomOnlyFar;

  // The frame speaks only for the last two minutes — see RECENT_ERROR_MS.
  //
  // ⚠️ And it has to be TOLD when those two minutes end. `tower.lastError`
  // keeps one reference until the next error, so nothing runs this effect
  // again on its own: without the timer a single error left the frame red
  // until the view was cleared — the light that never goes out, exactly what
  // the constant above is there to prevent.
  useEffect(() => {
    const left = tower.lastError === null ? 0 : tower.lastError.ts + RECENT_ERROR_MS - Date.now();
    if (left <= 0) {
      onActivity?.('idle');
      return;
    }
    onActivity?.('error');
    const id = setTimeout(() => onActivity?.('idle'), left);
    return () => clearTimeout(id);
  }, [tower.lastError, onActivity]);

  /**
   * Who the errors belong to, for the distant view: the apps with the most of
   * them, each under its own icon. Counted over the WHOLE view, like the two
   * totals beside it — a filter is what someone typed to look at one thing.
   */
  const offenders = useMemo<FarOffender[]>(() => {
    if (!distant) return [];
    return rankSources(tower, Date.now())
      .filter(s => s.errors > 0 || s.warnings > 0)
      .slice(0, FAR_OFFENDERS)
      .map(s => {
        const face = faceOf(sourceFromId(s.source.id), cartridges.faces);
        return {
          id: s.source.id,
          name: faceName(face, t),
          icon: (size: number) => <SourceIcon face={face} pack={pack} size={size} />,
          count: s.errors > 0 ? s.errors : s.warnings,
          level: s.errors > 0 ? 'error' as const : 'warn' as const,
        };
      });
  }, [distant, tower, cartridges.faces, pack, t]);

  if (distant) {
    return (
      <DevLogsFar
        // null until the journal has answered: 0 would claim a measured calm.
        errors={loaded ? tower.errors : null}
        warnings={loaded ? tower.warnings : null}
        lastError={loaded ? tower.lastError : null}
        lastWarning={loaded ? tower.lastWarning : null}
        lastLine={loaded ? tower.lastLine : null}
        offenders={offenders}
        loadError={loadError}
        map={<FarMap tower={tower} cartridges={cartridges.faces} />}
        onReset={clear}
        onCopy={level => copy(level, problemsText(tower, level))}
        copied={copied === 'error' || copied === 'warn' ? copied : null}
        t={t}
      />
    );
  }

  return (
    <LogTower
      tower={tower}
      loaded={loaded}
      loadError={loadError}
      onClear={clear}
      cartridges={cartridges.faces}
      session={session}
      onSession={setSession}
    />
  );
}
