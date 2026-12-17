// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useQueueDownloads — the shared download queue read the way the model steps
 * already render downloads (a DownloadState per model id): a model on the disk
 * is `ready`, one waiting its turn reads as downloading with `waitingLabel` in
 * place of a speed and an indeterminate bar, the rest as the queue says.
 *
 * @module components/onboarding/useQueueDownloads
 */
import { useMemo } from 'react';
import type { DownloadState } from '../settings/api/models.catalog';
import type { QueueRow } from './modelDownloadQueue';

export function useQueueDownloads(queue: QueueRow[], installed: readonly string[], waitingLabel: string): Record<string, DownloadState> {
  return useMemo(() => {
    const out: Record<string, DownloadState> = {};
    for (const id of installed) out[id] = { status: 'ready', progress: 100, speed: '', eta: '' };
    for (const r of queue) {
      out[r.id] = r.status === 'queued'
        ? { status: 'downloading', progress: null, speed: waitingLabel, eta: '' }
        : { status: r.status, progress: r.progress, speed: r.speed, eta: r.eta, ...(r.error ? { error: r.error } : {}) };
    }
    return out;
  }, [queue, installed, waitingLabel]);
}
