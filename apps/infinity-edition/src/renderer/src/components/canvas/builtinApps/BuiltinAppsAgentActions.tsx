// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useEffect, useRef } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import {
  AGENDA_CARTRIDGE_ID, AGENDA_MANIFEST, IDE_TIMELINE_CARTRIDGE_ID, IDE_TIMELINE_MANIFEST, NOTES_CARTRIDGE_ID, NOTES_MANIFEST, TODO_CARTRIDGE_ID, TODO_MANIFEST,
} from '../../../../../shared/plugins/builtinAppsAgentActions';
import { registerAgentClient } from '../../widgets/cartridgeAgentClients';
import { isPrimaryShellWindow } from '../../../lib/shellWindow';
import { fail, TODO_HANDLERS, type BuiltinCtx, type BuiltinHandler } from './todoAgentHandlers';
import { AGENDA_HANDLERS } from './agendaAgentHandlers';
import { NOTES_HANDLERS } from './notesAgentHandlers';
import { IDE_TIMELINE_HANDLERS } from './ideTimelineAgentHandlers';

const SERVED: Array<{ id: string; actions: readonly { id: string }[]; handlers: Record<string, BuiltinHandler> }> = [
  { id: TODO_CARTRIDGE_ID, actions: TODO_MANIFEST.agentActions, handlers: TODO_HANDLERS },
  { id: AGENDA_CARTRIDGE_ID, actions: AGENDA_MANIFEST.agentActions, handlers: AGENDA_HANDLERS },
  { id: NOTES_CARTRIDGE_ID, actions: NOTES_MANIFEST.agentActions, handlers: NOTES_HANDLERS },
  { id: IDE_TIMELINE_CARTRIDGE_ID, actions: IDE_TIMELINE_MANIFEST.agentActions, handlers: IDE_TIMELINE_HANDLERS },
];

/**
 * Serves the To-do, the Agenda and Notes on the agent door (doc 149 §19) from
 * the primary window, for the life of the canvas: their stores are module
 * state, so a task or an appointment lands with the window closed. A child of
 * SpatialCanvas (lazy, so its handlers stay out of the boot graph) — the
 * canvas gains no hook. Renders nothing.
 */
export default function BuiltinAppsAgentActions() {
  const { t, lang } = useI18n();
  const ctx = useRef<BuiltinCtx>({ t, lang, now: () => new Date() });
  ctx.current = { t, lang, now: () => new Date() };
  useEffect(() => {
    if (!isPrimaryShellWindow()) return;
    // A main process older than this renderer has no door: nothing to serve.
    if (!window.mnemo.cartridgeAgent) return;
    const offs = SERVED.map(({ id, actions, handlers }) => registerAgentClient({
      cartridgeId: id,
      actions: new Set(actions.map((a) => a.id).filter((a) => a in handlers)),
      call: async (action, args) => {
        const handler = handlers[action];
        if (!handler) return fail(`NO_ACTION: ${id} has no action "${action}"`);
        return handler(args, ctx.current);
      },
    }));
    return () => { for (const off of offs) off(); };
  }, []);
  return null;
}
