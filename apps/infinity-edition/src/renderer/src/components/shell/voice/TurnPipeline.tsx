// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TurnPipeline — what the orb is actually waiting for, listed beside it.
 *
 * The orb had one word for every kind of wait ("thinking"), so a two-minute
 * model load, a federated query over 26 vaults and a model that had already
 * started answering were the same picture — and indistinguishable from a hang.
 *
 * Docked to a side rather than under the orb: the centre column already carries
 * the transcript and the reply, and this must not push them around as steps
 * arrive. `pointerEvents: none` throughout — the whole overlay is a click
 * target for talk/close, and a status readout must never eat one.
 */
import { useEffect, useRef, useState } from 'react';
import { applyStage, closeTurn, pendingStep, stageKey, type StageTick, type TurnStep } from './turnStages';

/** Live elapsed for the pending step — a number that keeps moving is the proof it is not frozen. */
function useTick(active: boolean): number {
  const [, force] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => force(n => n + 1), 500);
    return () => window.clearInterval(id);   // rule 13: nothing keeps ticking after unmount
  }, [active]);
  return Date.now();
}

interface TurnPipelineProps {
  /** True while a turn is in flight; the falling edge closes the list. */
  active: boolean;
  side?: 'left' | 'right';
  t: (key: string) => string;
}

export function TurnPipeline({ active, side = 'left', t }: TurnPipelineProps) {
  const [steps, setSteps] = useState<TurnStep[]>([]);
  const activeRef = useRef(active);

  // Subscribe once; the rail is sender-scoped so these are this window's stages.
  useEffect(() => {
    const off = window.mnemo?.model?.onStage?.((tick: StageTick) => {
      setSteps(prev => applyStage(activeRef.current ? prev : [], tick, Date.now()));
      activeRef.current = true;
    });
    return () => { off?.(); };   // rule 10: every listener is removed
  }, []);

  // A turn that ends closes its last step — 'inferring' has no successor to do it.
  useEffect(() => {
    activeRef.current = active;
    if (!active) setSteps(prev => (prev.length ? closeTurn(prev) : prev));
  }, [active]);

  const now = useTick(!!pendingStep(steps));
  if (steps.length === 0) return null;

  return (
    <div
      aria-live="polite"
      style={{
        position: 'absolute', top: '50%', transform: 'translateY(-50%)',
        [side]: 24, maxWidth: 240, pointerEvents: 'none',
        display: 'flex', flexDirection: 'column', gap: 6,
        fontSize: 11, lineHeight: 1.35, color: 'var(--text-muted)',
      }}
    >
      {steps.map((s) => {
        const key = stageKey(s.stage);
        // 🪤 An unknown stage id shows its raw id rather than disappearing: main
        // and this build ship separately, and a silently dropped step would make
        // the readout lie about how far the turn got.
        const label = key ? (t(key) || s.stage) : s.stage;
        const elapsed = s.done ? undefined : Math.max(0, Math.round((now - s.startedAt) / 1000));
        return (
          <div key={s.stage} style={{ display: 'flex', alignItems: 'baseline', gap: 6, opacity: s.done ? 0.45 : 1 }}>
            <span style={{ color: s.done ? 'var(--text-muted)' : 'var(--accent)' }}>{s.done ? '·' : '›'}</span>
            <span style={{ color: s.done ? 'var(--text-muted)' : 'var(--text-secondary)' }}>{label}</span>
            {s.detail && <span style={{ opacity: 0.75 }}>{s.detail}</span>}
            {/* Only past ~1 s: a counter that flashes "0 s" on every fast step is noise. */}
            {elapsed !== undefined && elapsed >= 1 && <span style={{ opacity: 0.75 }}>{elapsed}s</span>}
          </div>
        );
      })}
    </div>
  );
}
