// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useOrbListenTool — the « écoute » icon of a ring row (doc 31 §14).
 *
 * Two rows carry it: the orb's ring (useOrbRingTools) and the chat window
 * seen from afar (doc 59 §6.11). Both switch the SAME listen, so both must say
 * the same thing about it (its phases, why it stopped, that the background
 * work waits, which source it hears): one hook, never a second copy.
 *
 * - A press flips orbListenStore; the engine on the board does the rest.
 *   Turned on during a conversation, it ends the conversation first (one
 *   microphone). It stays on screen without the pointer while it runs.
 * - [§14.7] What is listened to: the source picked last is the face, a long
 *   press offers the others and « + ajouter ». Picked while the listen runs,
 *   the running note says it; picked idle, the listen starts with it.
 *
 * @module shell/floatingOrb/useOrbListenTool
 */
import { useMemo } from 'react';
import { Mic, MicOff, Plus } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import type { OrbRingTool } from './orbRingToolsModel';
import { orbListenState, requestOrbListen, setOrbListenSource, stopOrbListen, toggleOrbListen, useOrbListen } from './orbListenStore';
import { LISTEN_SOURCE_ICONS, useListenSources, type ListenSource } from './orbListenSources';
import OrbListenSourceForm from './OrbListenSourceForm';

export interface OrbListenToolOptions {
  /** A conversation is running in the host (one microphone: it ends first). */
  live: boolean;
  /** Ends the host's conversation. */
  onEnd: () => void;
}

const ICON = 14;
/** The menu key of « no source ». */
const NO_SOURCE = '__none';

/** The listen icon, as every ring row shows it. */
export function useOrbListenTool({ live, onEnd }: OrbListenToolOptions): OrbRingTool {
  const { t } = useI18n();
  const listen = useOrbListen();
  const { sources, chosen: chosenSource, choose: chooseSource, add: addSource } = useListenSources();

  return useMemo(() => {
    const on = listen.phase === 'starting' || listen.phase === 'listening';
    const failed = listen.phase === 'failed';
    const why = failed && listen.error ? t(`voice.listenNote.error.${listen.error.key}`, listen.error.params) : undefined;
    // [DOC-31 §14.6] The pause of the background work is said, never silent.
    const paused = listen.phase === 'listening' && listen.backgroundPaused ? t('voice.listenNote.paused') : undefined;
    // [DOC-31 §14.7] What is listened to: the source picked last is the face, a long press offers the others.
    const sourceIcon = (s: ListenSource | null) => {
      const Icon = s ? LISTEN_SOURCE_ICONS[s.icon] : Mic;
      return <Icon size={ICON} />;
    };
    const asNote = (s: ListenSource | null) => (s ? { name: s.name, icon: s.icon } : null);
    const sourceOf = (key: string) => (key === NO_SOURCE ? null : sources.find(s => s.id === key) ?? null);
    /**
     * Picks a source: the running listen's note says it, an idle listen starts
     * with it. [DOC-31 §14.14] Over a listen stopped in error it puts the error
     * away and starts nothing, like the short press (Tony, 2026-10-16): a retry
     * on the same gesture would hide why it stopped. The source is chosen, the
     * next press listens to it.
     */
    const pick = (key: string) => {
      const source = sourceOf(key);
      chooseSource(source ? source.id : '');
      const now = orbListenState().phase;
      if (now === 'starting' || now === 'listening') { setOrbListenSource(asNote(source)); return; }
      if (now === 'failed') { stopOrbListen('person'); return; }
      // One microphone: turning the listen on ends the host's conversation first.
      if (live) onEnd();
      requestOrbListen(asNote(source));
    };
    return {
      key: 'listen',
      label: failed ? t('voice.ringTools.listenFailed', { why: why ?? '' })
        : listen.phase === 'starting' ? t('voice.ringTools.listenStarting')
        : listen.phase === 'listening' ? t('voice.ringTools.listenStop', { count: listen.lines })
        : chosenSource ? t('voice.listenSource.listenFrom', { name: chosenSource.name })
        : t('voice.ringTools.listen'),
      icon: failed ? <MicOff size={ICON} /> : sourceIcon(chosenSource),
      active: on,
      failed,
      sticky: listen.phase !== 'off',
      note: why ?? paused,
      onPress: () => {
        // One microphone: turning the listen on ends the host's conversation first.
        if (orbListenState().phase === 'off' && live) onEnd();
        toggleOrbListen(asNote(chosenSource));
      },
      variants: {
        items: [
          { key: NO_SOURCE, label: t('voice.listenSource.none'), icon: <Mic size={ICON} /> },
          ...sources.map(s => ({ key: s.id, label: s.name, icon: sourceIcon(s) })),
        ],
        chosen: chosenSource?.id ?? NO_SOURCE,
        onChoose: pick,
        add: {
          label: t('voice.listenSource.add'),
          icon: <Plus size={ICON} />,
          render: (done) => (
            <OrbListenSourceForm
              onCancel={done}
              onSave={(name, icon) => {
                const added = addSource(name, icon);
                // null only for an empty name or an icon off the list, which the form never sends.
                if (!added) { console.warn('[orb-listen] a source was refused by the store:', name, icon); return; }
                done();
                // Added = chosen; a running listen takes it at once, an idle one waits for the press.
                chooseSource(added.id);
                if (on) setOrbListenSource(asNote(added));
              }}
            />
          ),
        },
      },
    };
  }, [t, live, onEnd, listen, sources, chosenSource, chooseSource, addSource]);
}
