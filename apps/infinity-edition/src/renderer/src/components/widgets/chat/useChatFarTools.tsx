// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useChatFarTools — the icons under the chat's orb seen from afar (doc 59
 * §6.11), in their order on the arc: new conversation, scope, thinking mode,
 * listen.
 *
 * The orb's ring row (doc 31 §14) applied to the chat window: the same
 * component draws them (OrbRingTools), shown while the pointer is on the far
 * view and 1.5 s after it leaves (useHoverLinger), a held icon offering its
 * choices (useLongPress). Tony chose the four on 2026-10-16.
 *
 * - « Nouvelle conversation »: refused while an answer is being written (the
 *   conversation manager refuses it too) and while nothing the person said is
 *   in the conversation — from afar a new conversation is not seen, so an icon
 *   that changes nothing on screen says why instead of doing nothing.
 * - « Portée » and « Mode de pensée » are settings, not actions: the face is
 *   the CURRENT value, a short press moves to the next one, a held press
 *   offers them all. They write through the chat's own setters, the same ones
 *   the scope pill and the rail use: one stored fact, several editors (doc 77
 *   §8).
 * - « Personnaliser » (the gear) and « Modèle » (doc 31 §14.17, Tony 2026-11-08:
 *   every orb in every state wears the same options): the orb studio over the
 *   board, and the app's model, cloud then local (useOrbModelTool).
 * - « Écoute » is the orb's own listen icon (useOrbListenTool), sources and
 *   all: the same switch, so both rows always say the same thing about it.
 *   No conversation to end first: the row is only drawn at rest, and pressing
 *   the orb while the listen runs stops the listen (ChatFar).
 *
 * @module widgets/chat/useChatFarTools
 */
import { useMemo, type ReactNode } from 'react';
import { CircleOff, Crosshair, Globe, Microscope, Scale, Settings, Sparkles, SquarePen, Telescope } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { ORB_STUDIO_OPEN_EVENT, type OrbRingTool } from '../../shell/floatingOrb/orbRingToolsModel';
import { useOrbListenTool } from '../../shell/floatingOrb/useOrbListenTool';
import { useOrbModelTool } from '../../shell/floatingOrb/useOrbModelTool';
import { allScopeLabel, focusScopeLabel, scopeModeOf, scopeSummary, type ScopeMode } from './chatScopeSelection';
import { getThinkingMode, THINKING_MODES, type ThinkingMode } from './thinkingModes';
import { FAR_SCOPES, nextFarScope, nextThinkingMode, scopeIdsFor, type FarScope } from './chatFarToolsModel';
import type { ChatVaultEntry } from './chatTypes';

export interface ChatFarToolsOptions {
  /** Nothing the person said is in the conversation yet (isFreshConversation). */
  fresh: boolean;
  /** An answer is being written. */
  streaming: boolean;
  newConversation: () => void;
  scopeIds: string[];
  onScope: (ids: string[]) => void;
  /** For the honest name of « all » (allScopeLabel) and of a hand-picked scope. */
  vaultList: ChatVaultEntry[];
  thinkingMode: ThinkingMode;
  onThinkingMode: (mode: ThinkingMode, lambda: number) => void;
}

const ICON = 14;
/** The row is drawn at rest only: there is never a conversation of this view to end. */
const NO_CONVERSATION = () => {};

const SCOPE_ICON: Record<ScopeMode, (size: number) => ReactNode> = {
  all: size => <Globe size={size} />,
  auto: size => <Sparkles size={size} />,
  off: size => <CircleOff size={size} />,
  focus: size => <Crosshair size={size} />,
};

const MODE_ICON: Record<ThinkingMode, (size: number) => ReactNode> = {
  rigorous: size => <Microscope size={size} />,
  balanced: size => <Scale size={size} />,
  visionary: size => <Telescope size={size} />,
};

/** The row's icons for the chat seen from afar. */
export function useChatFarTools({
  fresh, streaming, newConversation, scopeIds, onScope, vaultList, thinkingMode, onThinkingMode,
}: ChatFarToolsOptions): OrbRingTool[] {
  const { t } = useI18n();
  const listenTool = useOrbListenTool({ live: false, onEnd: NO_CONVERSATION });
  const modelTool = useOrbModelTool(t, true);

  return useMemo(() => {
    const tools: OrbRingTool[] = [];

    tools.push({
      key: 'new',
      label: streaming ? t('chat.farTools.newConversationBusy')
        : fresh ? t('chat.farTools.newConversationFresh')
        : t('chat.farTools.newConversation'),
      icon: <SquarePen size={ICON} />,
      disabled: streaming || fresh,
      onPress: newConversation,
    });

    const mode = scopeModeOf(scopeIds);
    const scopeName = (m: ScopeMode): string =>
      m === 'all' ? allScopeLabel(m, vaultList, t)
        : m === 'auto' ? t('chat.scopeAuto')
        : m === 'off' ? t('chat.scopeOff')
        : focusScopeLabel(scopeSummary(scopeIds, vaultList), t);
    const setScope = (s: FarScope) => onScope(scopeIdsFor(s));
    tools.push({
      key: 'scope',
      label: t('chat.farTools.scope', { mode: scopeName(mode) }),
      icon: SCOPE_ICON[mode](ICON),
      onPress: () => setScope(nextFarScope(scopeIds)),
      variants: {
        // The variants' own words, never « Tous sauf 3 »: a choice names what it sets.
        items: FAR_SCOPES.map(s => ({
          key: s,
          label: s === 'all' ? t('chat.scopeAll') : s === 'auto' ? t('chat.scopeAuto') : t('chat.scopeOff'),
          icon: SCOPE_ICON[s](ICON),
        })),
        chosen: mode,
        onChoose: (k: string) => setScope(k as FarScope),
      },
    });

    const setMode = (m: ThinkingMode) => onThinkingMode(m, getThinkingMode(m).lambda);
    tools.push({
      key: 'thinking',
      label: t('chat.farTools.thinking', { mode: t(getThinkingMode(thinkingMode).labelKey) }),
      icon: MODE_ICON[thinkingMode](ICON),
      onPress: () => setMode(nextThinkingMode(thinkingMode)),
      variants: {
        items: THINKING_MODES.map(m => ({ key: m.id, label: t(m.labelKey), icon: MODE_ICON[m.id](ICON) })),
        chosen: thinkingMode,
        onChoose: (k: string) => setMode(k as ThinkingMode),
      },
    });

    tools.push({
      key: 'customize',
      label: t('voice.faceCustomize'),
      icon: <Settings size={ICON} />,
      onPress: () => { window.dispatchEvent(new CustomEvent(ORB_STUDIO_OPEN_EVENT)); },
    });
    if (modelTool) tools.push(modelTool);

    tools.push(listenTool);

    return tools;
  }, [t, fresh, streaming, newConversation, scopeIds, onScope, vaultList, thinkingMode, onThinkingMode, listenTool, modelTool]);
}
