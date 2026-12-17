// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useOrbModelTool — the « Modèle » icon of every orb's ring (doc 31 §14.16,
 * §14.17): the app's model, cloud then local under their headings. One
 * builder for the called orb, the orb fixed on the screen, the orb out of
 * Mnemosyne and the chat's orb seen from afar, so the four cannot drift.
 *
 * A short press opens the list (`pressOpens`). A cloud model switches at once;
 * a local one sends ORB_MODEL_LOAD_EVENT, which OrbModelLoadHost (over the
 * board) answers with the loading ritual. Out of Mnemosyne that event crosses
 * the orb relay to the main window (doc 156).
 *
 * @module shell/floatingOrb/useOrbModelTool
 */
import { useEffect, useMemo, useState } from 'react';
import { Cloud, Cpu, HardDrive } from 'lucide-react';
import { activeModelName, MODEL_SWITCH_FAILED_EVENT, modelOptionTitle, pickModel, type ModelSwitchFailure } from '../../widgets/chat/chatModelOptions';
import { useOrbModelChoices } from './useOrbModelChoices';
import { ORB_MODEL_LOAD_EVENT, type OrbRingTool } from './orbRingToolsModel';

const ICON = 14;
/** How long a failed switch stays said under the row. */
const FAILED_MS = 8_000;

/**
 * The « Modèle » tool, or null when the host does not offer it.
 *
 * @param t - The translator
 * @param enabled - The host offers it (its board, or the main window through the relay, draws the loading ritual)
 */
export function useOrbModelTool(t: (key: string, vars?: Record<string, string | number>) => string, enabled: boolean): OrbRingTool | null {
  const choices = useOrbModelChoices(t, enabled);
  /** A cloud switch that did not happen: said under the row a few seconds, never swallowed. */
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let timer: number | undefined;
    const onFailed = (e: Event) => {
      setFailed((e as CustomEvent<ModelSwitchFailure>).detail?.error ?? 'UNKNOWN');
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setFailed(null), FAILED_MS);
    };
    window.addEventListener(MODEL_SWITCH_FAILED_EVENT, onFailed);
    return () => { window.removeEventListener(MODEL_SWITCH_FAILED_EVENT, onFailed); window.clearTimeout(timer); };
  }, [enabled]);
  return useMemo(() => {
    if (!enabled) return null;
    const ready = choices && !choices.error ? choices : null;
    const active = ready?.options.find(o => o.id === ready.activeId);
    const ordered = ready ? [...ready.options.filter(o => o.group === 'cloud'), ...ready.options.filter(o => o.group === 'local')] : [];
    const items = ordered.map(o => ({
      key: o.id,
      label: o.label,
      icon: o.group === 'cloud' ? <Cloud size={ICON} /> : <HardDrive size={ICON} />,
      group: o.group === 'cloud' ? t('chat.modelPillCloud') : t('chat.modelPillLocal'),
      title: modelOptionTitle(o),
    }));
    // No row is the active model (a Mnemosyne config whose credits did not answer):
    // the config still names the model that answers, « no row » is not « none ».
    const activeName = active?.label ?? (ready ? activeModelName(ready.cfg) : null);
    return {
      key: 'model',
      label: choices === null ? t('voice.floatOrb.modelLoading')
        : choices.error ? t('voice.floatOrb.modelError')
          : items.length === 0 ? t('voice.floatOrb.modelNone')
            : activeName ? t('voice.ringTools.model', { model: activeName }) : t('voice.ringTools.modelPick'),
      icon: <Cpu size={ICON} />,
      disabled: items.length === 0,
      ...(failed ? { failed: true, note: t('voice.ringTools.modelFailed', { error: failed }) } : {}),
      pressOpens: true,
      // The press opens the list (pressOpens): there is no default model to run.
      onPress: () => {},
      variants: {
        items,
        chosen: ready?.activeId ?? '',
        onChoose: (id: string) => {
          const option = ordered.find(o => o.id === id);
          if (!option) return;
          pickModel(option, ready?.activeId ?? null, o => {
            window.dispatchEvent(new CustomEvent(ORB_MODEL_LOAD_EVENT, { detail: o }));
          });
        },
      },
    };
  }, [t, enabled, choices, failed]);
}
