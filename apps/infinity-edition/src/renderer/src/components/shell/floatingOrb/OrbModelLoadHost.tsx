// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbModelLoadHost — the loading ritual of a local model, drawn over the board.
 *
 * Two callers:
 *  - the orb's ring (doc 31 §14.16): it cannot draw the dialog (its choices
 *    close as soon as one is picked), so it sends ORB_MODEL_LOAD_EVENT with the
 *    option, and the chat pill's own `LocalLoadModal` saves the model and
 *    announces `mnemo:modelChanged` itself;
 *  - a cartridge, through `model.loadRitual` (doc 214 D4, lib/modelLoadRitual):
 *    the same dialog with `persist={false}` (the chat keeps its model), and the
 *    outcome handed back to the caller when the person is done.
 *
 * Mounted once, lazily, by SpatialCanvas.
 *
 * @module shell/floatingOrb/OrbModelLoadHost
 */
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { LocalLoadModal } from '../../widgets/chat/ChatModelPill';
import type { ModelOption } from '../../widgets/chat/chatModelOptions';
import { ORB_MODEL_LOAD_EVENT } from './orbRingToolsModel';
import { MODEL_LOAD_RITUAL_EVENT, type LoadRitualDetail, type LoadRitualResult } from '../../../lib/modelLoadRitual';

interface Target {
  option: ModelOption;
  /** Present for a cartridge's request: persist=false and an answer owed. */
  settle?: (r: LoadRitualResult) => void;
}

/** Shows the loading ritual asked by the ring or a cartridge, then nothing. */
export default function OrbModelLoadHost() {
  const { t } = useI18n();
  const [target, setTarget] = useState<Target | null>(null);
  const targetRef = useRef<Target | null>(null);
  const lastRef = useRef<{ loaded: boolean; error: string | null } | null>(null);

  const open = (next: Target | null) => {
    targetRef.current = next;
    lastRef.current = null;
    setTarget(next);
  };

  useEffect(() => {
    const onLoad = (e: Event) => {
      const option = (e as CustomEvent<ModelOption>).detail;
      if (option && typeof option.id === 'string' && option.group === 'local') {
        // The person chose another load on the ring: a cartridge waiting on the
        // dialog being replaced hears that it was not loaded.
        targetRef.current?.settle?.({ loaded: false, cancelled: true, error: null });
        open({ option });
      } else {
        console.warn('[orb] a model load was asked without a local model, ignored');
      }
    };
    const onRitual = (e: Event) => {
      const detail = (e as CustomEvent<LoadRitualDetail>).detail;
      if (!detail || typeof detail.settle !== 'function') return;
      detail.heard = true;
      if (!detail.option || detail.option.group !== 'local') {
        detail.settle({ loaded: false, cancelled: false, error: 'NOT_A_LOCAL_MODEL' });
        return;
      }
      // One dialog at a time: never queue a second behind one not yet answered.
      if (targetRef.current) {
        detail.settle({ loaded: false, cancelled: false, error: 'RITUAL_BUSY' });
        return;
      }
      open({ option: detail.option, settle: detail.settle });
    };
    window.addEventListener(ORB_MODEL_LOAD_EVENT, onLoad);
    window.addEventListener(MODEL_LOAD_RITUAL_EVENT, onRitual);
    return () => {
      window.removeEventListener(ORB_MODEL_LOAD_EVENT, onLoad);
      window.removeEventListener(MODEL_LOAD_RITUAL_EVENT, onRitual);
      // A caller still waiting must not wait forever on a host that is gone.
      targetRef.current?.settle?.({ loaded: false, cancelled: true, error: null });
      targetRef.current = null;
    };
  }, []);

  if (!target) return null;
  const forCaller = !!target.settle;
  return (
    <LocalLoadModal
      key={`${target.option.id}:${forCaller ? 'caller' : 'ring'}`}
      option={target.option}
      t={t}
      persist={!forCaller}
      onSettled={(r) => { lastRef.current = r; }}
      onDone={() => {
        target.settle?.({ loaded: true, cancelled: false, error: null });
        open(null);
      }}
      onClose={() => {
        const last = lastRef.current;
        target.settle?.(last?.loaded
          ? { loaded: true, cancelled: false, error: null }
          : { loaded: false, cancelled: !last?.error, error: last?.error ?? null });
        open(null);
      }}
    />
  );
}
