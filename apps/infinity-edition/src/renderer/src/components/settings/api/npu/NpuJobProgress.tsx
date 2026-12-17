// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NpuJobProgress — the follow-up of a running NPU job (doc 294 §6), drawn the
 * way every other model download is: the shared bar, then what arrived out of
 * the total on the left, speed and time left on the right.
 *
 * Main sends `received`/`total` for the download; the speed is measured here,
 * from the first sample this card saw, so a card opened mid-download measures
 * from its own opening. Nothing measured shows a dash, never a zero.
 *
 * @module settings/api/npu/NpuJobProgress
 */
import { useRef } from 'react';
import { DownloadBar } from '../EmbedModelList';
import { formatBytes, formatDuration } from '../../../shell/updateDownloadFormat';

interface Sample { job: NpuJob; at: number; received: number }

/** Bytes per second since the first sample of this job, or null until two samples exist. */
function useSpeed(p: NpuProgressEvent): number | null {
  const first = useRef<Sample | null>(null);
  const received = p.received;
  if (typeof received !== 'number') return null;
  if (!first.current || first.current.job !== p.job || received < first.current.received) {
    first.current = { job: p.job, at: Date.now(), received };
    return null;
  }
  const s = (Date.now() - first.current.at) / 1000;
  return s > 0.5 && received > first.current.received ? (received - first.current.received) / s : null;
}

function speedLabel(bps: number | null): string {
  return bps === null ? '—' : `${(bps / 1e6).toFixed(1)} MB/s`;
}

export default function NpuJobProgress({ progress }: { progress: NpuProgressEvent }) {
  const speed = useSpeed(progress);
  const { received, total } = progress;
  const sized = typeof received === 'number' && typeof total === 'number' && total > 0;
  const pct = sized ? (received / total) * 100 : progress.pct;
  const eta = sized && speed ? (total - received) / speed : null;
  return (
    <div data-testid="npu-job-progress" style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: -2 }}>
      <DownloadBar progress={pct} height={2} />
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
        <span>{sized ? `${formatBytes(received)} / ${formatBytes(total)} · ${pct.toFixed(1)} %` : `${Math.round(pct)} %`}</span>
        {sized && <span>{speedLabel(speed)} · {formatDuration(eta)}</span>}
      </div>
    </div>
  );
}
