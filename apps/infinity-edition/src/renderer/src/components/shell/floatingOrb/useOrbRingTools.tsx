// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useOrbRingTools — the icons an orb of this window puts along her ring
 * (doc 31 §14), in their order on the arc: help, customize, thinking mode,
 * open mind, detach or bring back, listen, close.
 *
 * - « ? » is offered only by a host that has a help card to show (the called
 *   orb) and only where it can show it: a control that changes nothing on
 *   screen is not offered.
 * - « Personnaliser » (the gear, doc 31 §14.14, Tony 2026-10-16: « accès rapide roue
 *   crantée pour personnaliser l'orbe ») opens the orb studio over the board.
 * - « Mode de pensée » and « Esprit ouvert » (doc 159 §15, Tony 2026-10-27:
 *   « mets les options ici comme dans le chat ») are the chat's answer modes,
 *   on every orb: the mode is the chat's own key, open mind is the orb's.
 * - « Détacher » goes to the place it remembers (orbRingTools), a long press
 *   offers both and the one picked becomes its face. It waits until main has
 *   said where the orb is (useOrbPin), and ends this orb's conversation only
 *   once the orb is really elsewhere: a refusal must not leave her nowhere.
 *   During a listen it never takes her out of Mnemosyne (out there she wears
 *   no icon to stop it): the short press goes to the screen whatever place is
 *   remembered, and « above every app » is greyed in its choices (§14.14).
 * - « Ramener » takes the place of « détacher » on an orb pinned on the
 *   screen: back onto the board (doc 31 §14.9).
 * - « Écoute » is useOrbListenTool, the one the chat's far view shows too
 *   (doc 59 §6.11): it ends this orb's conversation before it listens.
 * - « Fermer l'orbe » last, the host's own way to put her away (the cross or
 *   her right-click entry), never a second path.
 * - « Modèle » (doc 31 §14.16, Tony 2026-11-08): the app's model, switched from
 *   the ring. A press opens the list, cloud then local under their headings; a
 *   cloud model switches at once, a local one goes through the loading ritual
 *   (OrbModelLoadHost, over the board). Offered by a host whose board mounts
 *   that host (`models`).
 * - « Vision » (see the screen, a video) is not built: no icon, no slot. The
 *   arc is computed for N icons, so it takes its place when it exists.
 *
 * @module shell/floatingOrb/useOrbRingTools
 */
import { useMemo } from 'react';
import { CircleHelp, CornerDownLeft, Pin, PictureInPicture2, Settings, X } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { useOrbPin } from './useOrbPin';
import { useOrbDetachTarget, ORB_DETACH_TARGETS, ORB_STUDIO_OPEN_EVENT, type OrbDetachTarget, type OrbRingTool } from './orbRingToolsModel';
import { useOrbModelTool } from './useOrbModelTool';
import { useOrbListenTool } from './useOrbListenTool';
import { useOrbMind } from '../voice/orbMind';
import { useOrbFreeTone } from '../voice/orbTone';
import { nextThinkingMode, openMindActive } from '../voice/orbMindModel';
import { GlyphMind, GlyphMode } from '../../widgets/chat/ChatGlyphs';
import { getThinkingMode, THINKING_MODES, type ThinkingMode } from '../../widgets/chat/thinkingModes';

export interface OrbRingToolsOptions {
  /** A conversation is running in this orb. */
  live: boolean;
  /** Ends this orb's conversation. */
  onEnd: () => void;
  /** The help card, when this orb has one it can show now. */
  help?: { shown: boolean; toggle: () => void };
  /** Offer « détacher » (an orb already pinned somewhere does not). */
  detach?: boolean;
  /**
   * The inverse of « détacher », for an orb pinned on the screen (doc 31
   * §14.9): back onto the board. One place only, so no long press.
   */
  bringBack?: () => void;
  /** « Fermer l'orbe »: the host's own way to put her away. Absent: no icon. */
  onClose?: () => void;
  /** Offer the gear that opens the orb studio (a host whose board mounts OrbStudioHost). */
  customize?: boolean;
  /**
   * Offer « Écoute ». The orb out of Mnemosyne does not (doc 31 §14.14): its
   * engine lives in the main window, so a press there would start nothing.
   */
  listen?: boolean;
  /** Offer « Modèle » (a host whose board mounts OrbModelLoadHost, for the local loading ritual). */
  models?: boolean;
}

const ICON = 14;

/** The row's icons for one orb. */
export function useOrbRingTools({ live, onEnd, help, detach = true, bringBack, onClose, customize = false, listen = true, models = false }: OrbRingToolsOptions): OrbRingTool[] {
  const { t } = useI18n();
  const pin = useOrbPin();
  const { target, setTarget } = useOrbDetachTarget();
  const listenTool = useOrbListenTool({ live, onEnd });
  // [DOC-159 §15] The chat's answer modes, on every orb (Tony, 2026-10-27:
  // « mets les options ici comme dans le chat »).
  const { mode, setMode, openMind, setOpenMind } = useOrbMind();
  const [freeTone] = useOrbFreeTone();
  const modelTool = useOrbModelTool(t, models);

  return useMemo(() => {
    const tools: OrbRingTool[] = [];

    if (help) {
      tools.push({
        key: 'help',
        label: help.shown ? t('voice.help.menuHide') : t('voice.help.menuShow'),
        icon: <CircleHelp size={ICON} />,
        active: help.shown,
        onPress: help.toggle,
      });
    }

    if (customize) {
      tools.push({
        key: 'customize',
        label: t('voice.faceCustomize'),
        icon: <Settings size={ICON} />,
        onPress: () => { window.dispatchEvent(new CustomEvent(ORB_STUDIO_OPEN_EVENT)); },
      });
    }

    // [doc 31 §14.16] « Modèle »: the app's model, cloud then local (useOrbModelTool).
    if (modelTool) tools.push(modelTool);

    // « Mode de pensée »: a press goes to the next mode as the chat rail does,
    // a hold offers the three; the chosen one is the icon's face.
    tools.push({
      key: 'mode',
      label: t('voice.ringTools.mode', { mode: t(getThinkingMode(mode).labelKey) }),
      icon: <GlyphMode id={mode} size={ICON} />,
      onPress: () => setMode(nextThinkingMode(mode)),
      variants: {
        items: THINKING_MODES.map(m => ({ key: m.id, label: t(m.labelKey), icon: <GlyphMode id={m.id} size={ICON} /> })),
        chosen: mode,
        onChoose: (k: string) => setMode(k as ThinkingMode),
      },
    });

    // « Esprit ouvert »: greyed where it has no say, the label saying why —
    // the model's own tone carries its own knowledge policy, and the rigorous
    // mode ignores the switch (the chat's rule).
    const mindOff = freeTone || mode === 'rigorous';
    tools.push({
      key: 'mind',
      label: freeTone ? t('voice.ringTools.openMindFree')
        : mode === 'rigorous' ? t('voice.ringTools.openMindRigorous')
          : openMind ? t('voice.ringTools.openMindOn') : t('voice.ringTools.openMindOff'),
      icon: <GlyphMind size={ICON} />,
      active: freeTone || openMindActive(mode, openMind),
      disabled: mindOff,
      onPress: () => { if (!mindOff) setOpenMind(!openMind); },
    });

    if (detach) {
      const name = (k: OrbDetachTarget) => (k === 'desktop' ? t('voice.floatOrb.takeOut') : t('voice.floatOrb.pinScreen'));
      const icon = (k: OrbDetachTarget) => (k === 'desktop' ? <PictureInPicture2 size={ICON} /> : <Pin size={ICON} />);
      const go = (k: OrbDetachTarget) => {
        void pin.choose(k).then(ok => {
          if (ok) onEnd();
          else console.warn(`[orb] detach to ${k} not in effect, this orb stays`);
        });
      };
      const known = pin.mode !== null;
      // [DOC-31 §14.12, §14.14] Never out of Mnemosyne during a listen: out there
      // she wears no icon, and the listen's only switch would vanish with her.
      // Fixed on the screen she does wear it, so that place stays offered (Tony,
      // 2026-10-16: « laisser offert »): the press goes there whatever place is
      // remembered, and the listen goes on on the pinned orb.
      const listening = listenTool.sticky === true;
      const outBlocked = (k: OrbDetachTarget) => listening && k === 'desktop';
      const face: OrbDetachTarget = outBlocked(target) ? 'screen' : target;
      tools.push({
        key: 'detach',
        label: known ? t('voice.ringTools.detach', { action: name(face) }) : t('voice.ringTools.detachWait'),
        icon: icon(face),
        disabled: !known,
        onPress: () => go(face),
        variants: {
          items: ORB_DETACH_TARGETS.map(k => (outBlocked(k)
            ? { key: k, label: t('voice.ringTools.detachListening'), icon: icon(k), disabled: true }
            : { key: k, label: name(k), icon: icon(k) })),
          chosen: face,
          onChoose: (k: string) => {
            const next = k as OrbDetachTarget;
            if (outBlocked(next)) return;
            setTarget(next);
            go(next);
          },
        },
      });
    }

    if (bringBack) {
      tools.push({
        key: 'bringBack',
        label: t('voice.ringTools.bringBack'),
        icon: <CornerDownLeft size={ICON} />,
        onPress: bringBack,
      });
    }

    if (listen) tools.push(listenTool);

    if (onClose) {
      tools.push({
        key: 'close',
        label: t('voice.ringTools.close'),
        icon: <X size={ICON} />,
        onPress: onClose,
      });
    }

    return tools;
  }, [t, help, customize, listen, detach, pin, target, setTarget, onEnd, listenTool, bringBack, onClose, mode, setMode, openMind, setOpenMind, freeTone, modelTool]);
}
