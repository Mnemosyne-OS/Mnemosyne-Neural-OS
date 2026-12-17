// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WorkProgressBar — the one place that decides bar vs sweep.
 *
 * 🚨 `null` is not 0. A job with no census draws an indeterminate sweep; a bar
 * parked at 0% is a very convincing way to display a number nobody measured
 * (doc 91 §7). Three surfaces draw this now — the per-job row, the mini card,
 * the header dock — and the rule has to be the same in all three or one of them
 * becomes the one that lies.
 */

export default function WorkProgressBar(
  { percent, muted, width, height = 3 }:
  { percent: number | null; muted?: boolean; width?: number; height?: number },
): React.JSX.Element {
  return (
    <div style={{
      height, width: width ?? undefined, flex: width ? '0 0 auto' : 1,
      borderRadius: 2, background: 'var(--bg-void, rgba(0,0,0,0.28))', overflow: 'hidden',
    }}>
      <div
        data-testid={percent === null ? 'sweep' : 'bar'}
        className={percent === null ? 'mnemo-indeterminate' : undefined}
        style={{
          height: '100%', borderRadius: 2,
          width: percent === null ? '35%' : `${percent}%`,
          background: muted ? 'var(--text-muted)' : 'var(--accent-violet, #7c4dff)',
          transition: percent === null ? undefined : 'width 0.4s ease',
        }}
      />
    </div>
  );
}
