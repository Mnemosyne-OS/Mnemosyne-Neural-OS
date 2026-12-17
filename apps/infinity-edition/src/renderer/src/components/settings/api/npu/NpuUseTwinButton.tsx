// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NpuUseTwinButton — on the Intel NPU card, when the active local model has no
 * NPU version: one button that makes LFM3 1.7B the local model (doc 294 §6).
 *
 * The GGUF is downloaded first when it is not on disk (`model:download`
 * answers once the file is whole), then the house loading ritual
 * (`LocalLoadModal`: RAM check, load, saved as the active model, announced)
 * does the switch. Nothing here saves the config by itself.
 *
 * @module settings/api/npu/NpuUseTwinButton
 */
import { useState } from 'react';
import { ArrowRightLeft, Loader2 } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import { withIpcTimeout } from '../../../../lib/ipcTimeout';
import { LocalLoadModal } from '../../../widgets/chat/ChatModelPill';
import type { ModelOption } from '../../../widgets/chat/chatModelOptions';
import { NPU_TWIN_ENTRY_ID } from './npuSteps';

const TWIN_OPTION: ModelOption = { id: NPU_TWIN_ENTRY_ID, label: 'LFM3 1.7B', group: 'local' };
/** A 1.1 GB GGUF over a slow line: the download gets its own deadline, not the 15 s one. */
const DOWNLOAD_TIMEOUT_MS = 60 * 60 * 1000;

type Phase = 'idle' | 'download' | 'load';

const buttonStyle = {
  display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8, flexShrink: 0, fontSize: 11.5,
  background: 'var(--bg-void, rgba(0,0,0,0.25))', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
} as const;

/** Downloads the GGUF when it is missing; throws what the download said. */
async function ensureTwinOnDisk(): Promise<void> {
  const ready = await withIpcTimeout(window.mnemo.model.isReady(NPU_TWIN_ENTRY_ID), 'model:isReady');
  if (ready) return;
  const res = await withIpcTimeout(window.mnemo.model.download(NPU_TWIN_ENTRY_ID), 'model:download', DOWNLOAD_TIMEOUT_MS);
  if (!res?.success) throw new Error(res.error ?? 'download refused');
}

export default function NpuUseTwinButton({ onChanged }: { onChanged: () => void }) {
  const { t } = useI18n();
  const [phase, setPhase] = useState<Phase>('idle');
  const [err, setErr] = useState<string | null>(null);

  const use = async () => {
    setErr(null);
    setPhase('download');
    try {
      await ensureTwinOnDisk();
      setPhase('load');
    } catch (e) {
      console.error('[NPU-SETTINGS] LFM3 download failed:', e);
      setErr(e instanceof Error ? e.message : String(e));
      setPhase('idle');
    }
  };

  const close = () => {
    setPhase('idle');
    onChanged();
  };

  return (
    <>
      <button onClick={() => void use()} disabled={phase !== 'idle'} style={{ ...buttonStyle, marginTop: 6, cursor: phase === 'idle' ? 'pointer' : 'default' }}>
        {phase === 'download' ? <Loader2 size={13} className="mnemo-spin" /> : <ArrowRightLeft size={13} />}
        {phase === 'download' ? t('video.npu.useTwinDownloading') : t('video.npu.useTwin')}
      </button>
      {err && <div role="alert" style={{ fontSize: 11.5, color: 'var(--accent-danger-text)', marginTop: 4 }}>⚠ {t('video.npu.failed')} {err}</div>}
      {phase === 'load' && <LocalLoadModal option={TWIN_OPTION} t={t} onDone={close} onClose={close} />}
    </>
  );
}
