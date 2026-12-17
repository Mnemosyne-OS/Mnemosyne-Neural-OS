// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VoiceCommandsLayer — beside each open app window, a card with the sentences
 * that app takes by voice (doc 149 §19), each starting with the name the
 * person gave their assistant (« Mnemosyne » when they gave none).
 *
 * Tony, 2026-10-13: « chaque app a sa liste de commandes, un widget qui
 * apparaît en plus de l'app avec les commandes dispo, une case ne plus
 * afficher ».
 *
 * - Of the plane: inside the world transform, so it pans and zooms with the
 *   window it sits beside; SpatialCanvas leaves it out in solo and maximized.
 * - « Ne plus afficher » is per app, kept in this window's storage (a comfort,
 *   so an unreadable store just shows the card again). ✕ hides it until the
 *   window is reopened. Settings › Voice shows them all again (voiceCommandsCards,
 *   doc 31 §14.14), and the card says so under its box.
 * - 🎭 An app that declares no sentence gets no card (see
 *   cartridgeVoiceCommands).
 * - Drawn at the windows' ceiling: a card under its own window (field
 *   2026-11-12, a widened Notes window covered it) is a card nobody reads.
 *   Its header is a handle; the offset it was dragged by stays until the
 *   window closes.
 *
 * @module components/canvas/VoiceCommandsLayer
 */
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { WIDGET_Z_CEILING } from './canvasZOrder';
import { useI18n } from '../../i18n/useI18n';
import { useAssistantName } from '../../hooks/useAssistantName';
import { withDeadline } from '../../../../shared/lib/withDeadline';
import { spokenWithName, voiceCommandsFromManifest } from '../../../../shared/plugins/cartridgeVoiceCommands';
import { noteOpenAppCommands } from '../shell/voice/orbDriveRoute';
import { voiceVocabularyOf } from '../shell/voice/transcriptFix';
import { BUILTIN_APPS, builtinAppForWidget } from '../../../../shared/plugins/builtinAppsAgentActions';
import { VOICE_COMMANDS_HIDDEN_KEY, VOICE_COMMANDS_SHOW_ALL_EVENT } from './voiceCommandsCards';
import { OrbDevNotice, OrbPressTips } from '../shell/voice/OrbCardNotes';

/**
 * One open window, in world coordinates. A cartridge window carries its
 * `pluginId`; the To-do, the Agenda and Notes are known by their window `id`
 * (builtinAppForWidget). Any other window gets no card.
 */
export interface VoiceCommandsWindow { id: string; pluginId?: string; x: number; y: number; w: number }

/** The built-ins' declarations: their sentences ride with the host, never with an install. */
const BUILTIN_MANIFESTS: Record<string, unknown> = Object.fromEntries(BUILTIN_APPS.map((b) => [b.id, b.manifest]));

/** The windows that are an app with sentences to show, each with its app id. */
export function appWindows(windows: readonly VoiceCommandsWindow[]): Array<VoiceCommandsWindow & { pluginId: string }> {
  return windows.flatMap((w) => {
    const pluginId = w.pluginId ?? builtinAppForWidget(w.id)?.id;
    return pluginId ? [{ ...w, pluginId }] : [];
  });
}

export { VOICE_COMMANDS_HIDDEN_KEY };
const MANIFEST_MS = 15_000;
const GAP = 16;
const CARD_W = 270;

function readHidden(): Set<string> {
  try {
    const raw = window.localStorage.getItem(VOICE_COMMANDS_HIDDEN_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []);
  } catch (err) {
    console.warn('[voice-commands] hidden list unreadable, every card shows:', err);
    return new Set();
  }
}

function writeHidden(ids: Set<string>): void {
  try {
    window.localStorage.setItem(VOICE_COMMANDS_HIDDEN_KEY, JSON.stringify([...ids]));
  } catch (err) {
    console.warn('[voice-commands] « ne plus afficher » not saved, the card comes back next session:', err);
  }
}

export default function VoiceCommandsLayer({ windows: all }: { windows: VoiceCommandsWindow[] }) {
  const windows = appWindows(all);
  const { t, lang } = useI18n();
  const name = useAssistantName();
  const [manifests, setManifests] = useState<Record<string, unknown> | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(readHidden);
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  // How far each card was dragged from its place beside the window, in world units.
  const [offsets, setOffsets] = useState<Record<string, { dx: number; dy: number }>>({});
  const drag = useRef<{ id: string; x0: number; y0: number; dx0: number; dy0: number; scale: number } | null>(null);

  const onHandleDown = (id: string) => (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    const card = e.currentTarget.parentElement;
    // The card sits in the zoomed plane: a screen pixel is 1/scale of a world unit.
    const scale = card && card.offsetWidth ? card.getBoundingClientRect().width / card.offsetWidth : 1;
    const o = offsets[id] ?? { dx: 0, dy: 0 };
    drag.current = { id, x0: e.clientX, y0: e.clientY, dx0: o.dx, dy0: o.dy, scale: scale || 1 };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  };
  const onHandleMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = d.dx0 + (e.clientX - d.x0) / d.scale;
    const dy = d.dy0 + (e.clientY - d.y0) / d.scale;
    setOffsets((prev) => ({ ...prev, [d.id]: { dx, dy } }));
  };
  const onHandleUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    drag.current = null;
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  // The manifests once per layer: dev cartridges are read fresh by main, so a reopened layer sees an edited list.
  useEffect(() => {
    let alive = true;
    withDeadline('plugins.getInstalled', MANIFEST_MS, window.mnemo.plugins.getInstalled())
      .then((res) => {
        if (!alive) return;
        if (!res?.success || !res.plugins) { console.warn('[voice-commands] installed apps unreadable:', res?.error); setManifests({ ...BUILTIN_MANIFESTS }); return; }
        setManifests({ ...Object.fromEntries(res.plugins.map((p) => [p.id, p.manifest])), ...BUILTIN_MANIFESTS });
      })
      .catch((err: unknown) => {
        console.warn('[voice-commands] installed apps unreadable:', err);
        if (alive) setManifests({ ...BUILTIN_MANIFESTS });
      });
    // Settings › Voice emptied the hidden list: the hidden cards come back now.
    const onShowAll = () => setHidden(readHidden());
    window.addEventListener(VOICE_COMMANDS_SHOW_ALL_EVENT, onShowAll);
    return () => { alive = false; window.removeEventListener(VOICE_COMMANDS_SHOW_ALL_EVENT, onShowAll); };
  }, []);

  // A window closed then reopened shows its card again after ✕.
  const openIds = windows.map((w) => w.pluginId).join('|');
  useEffect(() => {
    setClosed((prev) => {
      const open = new Set(openIds.split('|'));
      const next = new Set([...prev].filter((id) => open.has(id)));
      return next.size === prev.size ? prev : next;
    });
    // A reopened window gets its card back beside it.
    setOffsets((prev) => {
      const open = new Set(openIds.split('|'));
      const kept = Object.entries(prev).filter(([id]) => open.has(id));
      return kept.length === Object.keys(prev).length ? prev : Object.fromEntries(kept);
    });
  }, [openIds]);

  // The journal line (field 2026-10-13: « elle apparaît pas »): which apps were seen, which declare sentences, which are hidden.
  const report = !manifests ? 'reading manifests' : `${lang} ` + windows.map((w) => {
    const n = voiceCommandsFromManifest(manifests[w.pluginId], lang).length;
    return `${w.pluginId}:${n}${hidden.has(w.pluginId) ? ' hidden' : ''}${closed.has(w.pluginId) ? ' closed' : ''}`;
  }).join(', ');
  useEffect(() => {
    window.mnemo.logs?.note?.(`[voice-commands] ${report}`);
    // The orb reads the open apps' sentences to route the ones that start with no gesture verb (hidden cards included),
    // and their own words to clean what a sentence sent to them says (doc 158 §23.5).
    if (manifests) noteOpenAppCommands([...new Set(windows.map((w) => w.pluginId))].map((appId) => {
      const words = voiceVocabularyOf(manifests[appId], lang);
      return { appId, sentences: voiceCommandsFromManifest(manifests[appId], lang), vocabulary: words.words, vocabularyLang: words.lang };
    }));
  }, [report]); // eslint-disable-line react-hooks/exhaustive-deps -- report changes with the windows, the manifests and the language

  if (!manifests) return null;
  const seen = new Set<string>();
  const cards = windows.filter((w) => {
    if (seen.has(w.pluginId)) return false; // one card per app, beside its first window
    seen.add(w.pluginId);
    return !hidden.has(w.pluginId) && !closed.has(w.pluginId);
  });

  return (
    <>
      {cards.map((w) => {
        const lines = voiceCommandsFromManifest(manifests[w.pluginId], lang);
        if (!lines.length) return null;
        const o = offsets[w.pluginId] ?? { dx: 0, dy: 0 };
        return (
          <div
            key={w.pluginId}
            data-voice-commands={w.pluginId}
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              position: 'absolute', left: w.x + w.w + GAP + o.dx, top: w.y + o.dy, width: CARD_W,
              zIndex: WIDGET_Z_CEILING,
              pointerEvents: 'auto', padding: '12px 14px', borderRadius: 12,
              background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
              boxShadow: 'var(--shadow-widget)', color: 'var(--text-primary)', fontSize: 13,
            }}
          >
            <div
              data-voice-commands-handle=""
              onPointerDown={onHandleDown(w.pluginId)}
              onPointerMove={onHandleMove}
              onPointerUp={onHandleUp}
              onPointerCancel={onHandleUp}
              style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, cursor: 'grab', userSelect: 'none', touchAction: 'none' }}
            >
              <span aria-hidden>🎙️</span>
              <strong style={{ flex: 1, fontSize: 13 }}>{t('voiceAgent.commands.title')}</strong>
              <button
                type="button"
                aria-label={t('voiceAgent.commands.close')}
                title={t('voiceAgent.commands.close')}
                onClick={() => setClosed((prev) => new Set(prev).add(w.pluginId))}
                style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 14, padding: 2 }}
              >✕</button>
            </div>
            <div style={{ marginBottom: 8 }}><OrbDevNotice t={t} /></div>
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6 }}>
              {lines.map((s) => (
                <li key={s} style={{ color: 'var(--text-secondary)', lineHeight: 1.35 }}>« {spokenWithName(name, s)} »</li>
              ))}
            </ul>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 10, color: 'var(--text-muted)', fontSize: 12, cursor: 'pointer' }}>
              <input
                type="checkbox"
                onChange={(e) => {
                  if (!e.target.checked) return;
                  const next = new Set(hidden).add(w.pluginId);
                  writeHidden(next);
                  setHidden(next);
                }}
              />
              {t('voiceAgent.commands.hide')}
            </label>
            <p style={{ margin: '4px 0 0 22px', fontSize: 11, color: 'var(--text-muted)' }}>
              {t('voice.cardsWhere', { settings: t('settings.title'), voice: t('voice.title') })}
            </p>
            <div style={{ marginTop: 10 }}><OrbPressTips t={t} /></div>
          </div>
        );
      })}
    </>
  );
}
