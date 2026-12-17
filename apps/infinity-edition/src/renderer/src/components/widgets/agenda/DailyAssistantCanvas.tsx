// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DailyAssistantCanvas — the canvas-lifetime half of the assistant's day
 * (doc 154): the morning briefing's trigger and the orb's voice it speaks
 * with (lot 3), and « do not disturb » during an appointment with its
 * indicator (lot 4), and the evening journal's trigger (lot 6).
 *
 * Its own chunk, loaded by AgendaCanvasBridge right after the canvas mounts:
 * the trigger, its model and the voice pipeline stay out of the boot graph
 * (`bootImportsDrift`), and the briefing still comes from the canvas, never
 * from a widget.
 *
 * The voice is `useTextToSpeech`, the one the orb speaks with (Réglages ›
 * Voix): no second engine. A request is « spoken » only once the pipeline says
 * it started playing that key (`activeKey`); a request that never starts is
 * « silent », said on the card, never claimed as read.
 */
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { useTextToSpeech } from '../chat/useTextToSpeech';
import { useMorningBriefing, type BriefingVoice, type VoiceOutcome } from './useMorningBriefing';
import { useQuietMode } from './useQuietMode';
import { useEveningJournal } from './useEveningJournal';
import QuietIndicator from './QuietIndicator';
import { isQuietNow } from '../../../lib/notificationPrefs';

/** How long a request may take to start before it is called silent (a cloud voice downloads first). */
const VOICE_START_MS = 45_000;

interface Pending {
  key: string;
  resolve: (o: VoiceOutcome) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Mounts the briefing's trigger with the orb's voice.
 *
 * @param enabled False on a secondary window: one window gives the briefing.
 */
export default function DailyAssistantCanvas({ enabled }: { enabled: boolean }) {
  const { t, lang } = useI18n();
  const tts = useTextToSpeech();
  const ttsRef = useRef(tts);
  ttsRef.current = tts;
  const pending = useRef<Pending | null>(null);

  // The voice started playing the key we asked for: the request was heard.
  useEffect(() => {
    const p = pending.current;
    if (p && tts.activeKey === p.key) {
      clearTimeout(p.timer);
      pending.current = null;
      p.resolve('spoken');
    }
  }, [tts.activeKey]);

  // A request still waiting when the canvas goes is settled, its timer cleared.
  useEffect(() => () => {
    const p = pending.current;
    if (p) { clearTimeout(p.timer); pending.current = null; p.resolve('silent'); }
  }, []);

  const speak = useCallback((key: string, text: string): Promise<VoiceOutcome> => {
    if (!ttsRef.current.available) return Promise.resolve('unavailable');
    const before = pending.current;
    if (before) { clearTimeout(before.timer); pending.current = null; before.resolve('silent'); }
    return new Promise<VoiceOutcome>((resolve) => {
      const timer = setTimeout(() => {
        if (pending.current?.key === key) pending.current = null;
        console.warn('[BRIEFING] the voice did not start within', VOICE_START_MS, 'ms');
        resolve('silent');
      }, VOICE_START_MS);
      pending.current = { key, resolve, timer };
      try {
        // No `gov.protectedVaults` here, on purpose: the briefing reads NO vault
        // (agenda, To-do, cockpit cards), so no protected vault grounds it and
        // there is nothing for the seam to keep off a cloud voice. The text does
        // carry appointments and names: with ElevenLabs chosen in Settings ›
        // Voice it goes there, which is the person's choice of voice.
        ttsRef.current.speak(key, text, lang);
      } catch (err) {
        clearTimeout(timer);
        pending.current = null;
        console.warn('[BRIEFING] the voice refused the text:', err instanceof Error ? err.message : err);
        resolve('silent');
      }
    });
  }, [lang]);

  const voice = useMemo<BriefingVoice>(() => ({
    available: () => ttsRef.current.available,
    speak,
  }), [speak]);

  // Lot 4: an appointment under way silences the app; the briefing waits for its end.
  const quiet = useQuietMode({ enabled });
  useMorningBriefing({ enabled, t, lang, voice, quiet: isQuietNow });
  // Lot 6: the evening journal, a proposal on the board at the chosen hour.
  useEveningJournal({ enabled, t, lang });
  return quiet ? <QuietIndicator quiet={quiet} /> : null;
}
