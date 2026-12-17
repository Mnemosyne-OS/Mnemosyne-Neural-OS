// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatCreditDoors — the three ways on, under a turn the credit gate refused.
 *
 * Field 2026-12-10 (2.4.5, Spanish): a wallet with no credit grant asked
 * « ¿Qué tengo hoy? » and got a sentence. The sentence was right, and a dead
 * end: buying, a key of one's own and a local model were each a few screens
 * away, and nothing said which local model this machine could hold. Shown for
 * `no_account` and for a spent balance (CLOUD_CREDITS_EXHAUSTED), never for a
 * provider's own quota, whose budget refills.
 *
 *  1. Buy credits: the card packs on sale, right here (wallet/CreditPacks).
 *  2. Own API key: Settings › Intelligence › Keys, the first-run card's door.
 *  3. Local model: the model THIS machine can hold (localModelAdvice), read
 *     from the free memory and the card the local engine found. The door
 *     opens Settings › Intelligence › Model with that row selected and its
 *     Download button under it: a model is downloaded in Settings, never here.
 *
 * Probes are read when the doors show, not taken from the first-run gate,
 * which stops reading once an install has worked once.
 *
 * @module chat/ChatCreditDoors
 */
import { useEffect, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { openSettingsAt } from '../../../lib/settingsDeepLink';
import { LLM_LOCAL_OPTIONS } from '../../settings/api/models.catalog';
import { useLocalServerRuns } from '../../settings/api/useLocalServerRuns';
import { GateDoor } from './GateDoor';
import { CreditPacks } from '../wallet/CreditPacks';
import { adviseLocalChatModel, readGpu, type GpuReading, type LocalAdvice } from './localModelAdvice';

type Machine =
  | { state: 'loading' }
  | { state: 'read'; freeRamGb: number | null; gpu: GpuReading | null };

/** One GB figure, coarse on purpose, as the first-run card writes it. */
function gb(v: number): string { return `${v.toFixed(1)} GB`; }

/** Free memory and the engine's card. A probe that fails reads as null, never as a number. */
async function readMachine(): Promise<{ freeRamGb: number | null; gpu: GpuReading | null }> {
  const model = window.mnemo?.model;
  const [ram, gpu] = await Promise.all([
    model?.getSystemRam
      ? withIpcTimeout(model.getSystemRam(), 'model:getSystemRam').catch((err: unknown) => {
          console.warn('[ChatCreditDoors] free memory unread, no model named:', err);
          return null;
        })
      : Promise.resolve(null),
    model?.getGpu
      ? withIpcTimeout(model.getGpu(), 'model:getGpu').catch((err: unknown) => {
          console.warn('[ChatCreditDoors] graphics card unread, the processor is assumed:', err);
          return null;
        })
      : Promise.resolve(null),
  ]);
  const free = (ram as { freeGb?: unknown } | null)?.freeGb;
  return {
    freeRamGb: typeof free === 'number' && Number.isFinite(free) && free > 0 ? free : null,
    gpu: readGpu(gpu),
  };
}

/** What the local door may say, given what was actually measured. */
function localHint(t: ReturnType<typeof useI18n>['t'], advice: LocalAdvice | null): string {
  if (advice === null) return t('chat.gate.doorLocalHint');
  if (advice.model === null) return t('chat.gate.doorLocalTight').replace('{ram}', gb(advice.ramGb));
  const model = advice.model.label;
  const ram = gb(advice.ramGb);
  switch (advice.basis) {
    case 'cuda': return t('chat.creditDoors.localCard', { model, ram, vram: gb(advice.vramGb ?? 0) });
    case 'gpu': return t('chat.creditDoors.localGpu', { model, ram });
    case 'cpu': return t('chat.creditDoors.localCpu', { model, ram });
    // The card could not be read: nothing is said about it.
    default: return t('chat.gate.doorLocalFits').replace('{model}', model).replace('{ram}', ram);
  }
}


export function ChatCreditDoors(): JSX.Element {
  const { t } = useI18n();
  const serverRuns = useLocalServerRuns();
  const [machine, setMachine] = useState<Machine>({ state: 'loading' });

  useEffect(() => {
    let alive = true;
    readMachine()
      .then(m => { if (alive) setMachine({ state: 'read', ...m }); })
      .catch((err: unknown) => {
        console.error('[ChatCreditDoors] machine reading failed:', err);
        if (alive) setMachine({ state: 'read', freeRamGb: null, gpu: null });
      });
    return () => { alive = false; };
  }, []);

  const advice = machine.state === 'read'
    ? adviseLocalChatModel(LLM_LOCAL_OPTIONS, machine.freeRamGb, machine.gpu, serverRuns)
    : null;
  const recommended = advice?.model ?? null;

  return (
    <div
      data-testid="chat-credit-doors"
      style={{
        display: 'flex', flexDirection: 'column', gap: 6,
        marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--border-subtle)',
      }}
    >
      <CreditPacks />
      <GateDoor
        label={t('chat.gate.doorKeys')}
        hint={t('chat.gate.doorKeysHint')}
        onClick={() => openSettingsAt({ page: 'api', tab: 'keys' })}
      />
      <GateDoor
        label={t('chat.gate.doorLocal')}
        hint={localHint(t, advice)}
        onClick={() => openSettingsAt(recommended
          ? { page: 'api', tab: 'model', localModel: recommended.id }
          : { page: 'api', tab: 'model' })}
      />
    </div>
  );
}
