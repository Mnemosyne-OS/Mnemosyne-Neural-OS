// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WakeHost — the wake word's listener for the whole app, exactly once (doc 165).
 *
 * Mounted only in the PRIMARY window (App.tsx gates it, like GestureEngineHost):
 * a microphone opened once per window would be a light left on by a display
 * nobody is looking at (doc 165 §6, « une seule veille par app »).
 *
 * Owns nothing visual. It feeds {@link WakeListener} the facts — the switch
 * pushed by main, the lock, the microphones open in this window, the orb in a
 * conversation — and hands a confirmed sentence to the orb.
 *
 * 🪤 One listener PER MOUNT, built inside the effect. A disposed listener is
 * final, and StrictMode mounts, unmounts and mounts again: a listener kept in
 * a `useState` was disposed by the first cleanup and never listened again in
 * dev (review, 2026-10-22).
 *
 * @module components/shell/wake/WakeHost
 */
import { useEffect, useRef } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { useAssistantName } from '../../../hooks/useAssistantName';
import { WakeListener } from '../../../lib/wake/wakeListener';
import { WAKE_MIC } from '../../../lib/wake/wakeModel';
import { handOffWake } from '../../../lib/wake/wakeHandoff';
import { setWakeListenerState, WAKE_REFRESH_EVENT } from '../../../lib/wake/wakeStateStore';
import { startGuardCapture } from '../../../lib/guard/guardCapture';
import { openMics, subscribeMics, MICS_CUT_EVENT, withChosenMic } from '../../widgets/chat/micDevice';
import { pcmBuffer } from '../../widgets/chat/audioDecode';
import { readSttModel } from '../../widgets/chat/sttModels';
import { resolveEngine } from '../voice/useConversationListen';
import { matchWakeName } from '../../../lib/wake/wakeNameMatch';
import { effectiveSpelling } from '../../../../../shared/wake/wakeSettingsModel';
import { isOrbAudioActive } from '../../../lib/orbAudioState';
import { ORB_SUMMON_EVENT, type OrbSummonDetail } from '../../../lib/keybindings';
import { withIpcTimeout } from '../../../lib/ipcTimeout';

/**
 * The wake word's microphone: echo cancellation ON (the app's own voice must
 * not reach the engine), noise suppression and gain as the orb has them.
 */
const WAKE_AUDIO: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };

/** The orb has no event for « in a conversation »: asked once a second, cheap. */
const TICK_MS = 1000;

/**
 * Main bounds a start at 60 s (the engine's boot) plus 15 s (its configure):
 * the renderer's ceiling sits above both, never under them.
 */
const START_MS = 90_000;

/** Mounts the one wake listener of the app and feeds it. Renders nothing. */
export default function WakeHost() {
  const { lang } = useI18n();
  const assistantName = useAssistantName();
  const langRef = useRef(lang);
  langRef.current = lang;
  const nameRef = useRef(assistantName);
  nameRef.current = assistantName;
  const listenerRef = useRef<WakeListener | null>(null);

  // A new name is a new grammar.
  const lastName = useRef(assistantName);
  useEffect(() => {
    if (lastName.current === assistantName) return;
    lastName.current = assistantName;
    listenerRef.current?.restart();
  }, [assistantName]);

  useEffect(() => {
    let alive = true;
    const spokenAs = { value: '' };
    const listener = new WakeListener({
      api: {
        ...window.mnemo.wake,
        start: () => withIpcTimeout(window.mnemo.wake.start(), 'wake.start', START_MS),
      },
      // Read at each opening: a mic picked in Settings applies at the next one.
      openCapture: (h) => startGuardCapture(h, { label: WAKE_MIC, audio: withChosenMic(WAKE_AUDIO) }),
      openMics: () => openMics().map(m => m.label),
      orbBusy: isOrbAudioActive,
      resolveStt: () => withIpcTimeout(resolveEngine(), 'wake.sttEngine'),
      transcribe: async (pcm) => {
        // 🚨 transcribeLocal only: the listener refused to start on a cloud engine,
        // and confirm() asked again just before this call (doc 165 rule 2).
        const r = await window.mnemo.stt.transcribeLocal(pcmBuffer(pcm), langRef.current, readSttModel());
        if (!r.success) throw new Error(r.error ?? 'TRANSCRIBE_FAILED');
        return r.text ?? '';
      },
      opening: (text) => {
        const name = nameRef.current;
        const hit = matchWakeName(text, name, effectiveSpelling(name, spokenAs.value));
        // The orb receives the name written right: « Némozine, ouvre l'agenda » becomes
        // « Mnemosyne, ouvre l'agenda », and the router reads it as it reads a tap.
        return hit ? { rest: hit.rest, sentence: hit.rest ? `${name}, ${hit.rest}` : '' } : null;
      },
      handOff: (sentence) => {
        handOffWake(sentence);
        // The rail button's effect, as an OPEN (SpatialCanvas answers it).
        const detail: OrbSummonDetail = { pluginId: 'wake-word' };
        window.dispatchEvent(new CustomEvent(ORB_SUMMON_EVENT, { detail }));
        if (detail.outcome !== 'summoned') console.warn('[wake] no board answered the summon — the orb did not open');
      },
      spokenAs: () => spokenAs.value,
      onState: setWakeListenerState,
    });
    listenerRef.current = listener;

    const read = () => {
      withIpcTimeout(window.mnemo.wake.get(), 'wake.get')
        .then((r) => {
          if (!alive) return;
          if (!r.success || !r.data) { console.warn('[wake] status unreadable — the listener stays off:', r.error); return; }
          spokenAs.value = r.data.settings.spokenAs;
          listener.update({ enabled: r.data.settings.enabled, installed: r.data.installed, locked: r.data.locked, held: r.data.held != null, stt: undefined });
        })
        .catch((err: unknown) => console.warn('[wake] status unreadable — the listener stays off:', err instanceof Error ? err.message : err));
    };
    read();
    const offSettings = window.mnemo.wake.onSettingsChanged((s) => {
      const respelled = s.spokenAs !== spokenAs.value;
      spokenAs.value = s.spokenAs;
      listener.update({ enabled: s.enabled });
      if (respelled && s.enabled) listener.restart();
    });
    const offSystem = window.mnemo.wake.onSystem((s) => listener.update({ locked: s.locked, held: s.held != null }));
    const offEvent = window.mnemo.wake.onEvent((ev) => listener.onEngine(ev));
    const offMics = subscribeMics(() => listener.tick());
    const onCut = () => listener.onMicsCut();
    const onRefresh = () => read();
    window.addEventListener(MICS_CUT_EVENT, onCut);
    window.addEventListener(WAKE_REFRESH_EVENT, onRefresh);
    const tick = setInterval(() => listener.tick(), TICK_MS);
    return () => {
      alive = false;
      offSettings(); offSystem(); offEvent(); offMics();
      window.removeEventListener(MICS_CUT_EVENT, onCut);
      window.removeEventListener(WAKE_REFRESH_EVENT, onRefresh);
      clearInterval(tick);
      listener.dispose();
      if (listenerRef.current === listener) listenerRef.current = null;
      setWakeListenerState(null);
      void window.mnemo.wake.stop().catch((err: unknown) => console.warn('[wake] stop on unmount failed:', err));
    };
  }, []);

  return null;
}
