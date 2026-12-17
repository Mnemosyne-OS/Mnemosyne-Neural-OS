// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FloatingOrbApp — the whole page of the orb taken out of Mnemosyne (doc 156).
 *
 * main.tsx renders this instead of App when the window was opened with
 * `?orb=float`: no title bar, no board, no singletons, just her (PinnedOrbView).
 *
 *  - The ring and the live strip move its own window with the pointer
 *    (orbWindowDrag): a native drag region never took in this transparent window.
 *  - A conversation grows the window around the orb (main keeps the orb's
 *    centre still) and shrinks it back after; what it asks of the board travels
 *    through orbRelay.
 *  - Her ring row (doc 31 §14.14, Tony 2026-10-16: « y a pas les icônes sur
 *    l'orbe externe ») offers « Rentrer dans Mnemosyne » and « Fermer l'orbe »;
 *    no « Écoute » (its engine lives in the main window) and no help card.
 *    Since doc 31 §14.17 it also wears the gear and « Modèle » of the orbs in
 *    Mnemosyne: what they open shows over the board, through the relay.
 *  - The right click offers the way home, the way to Mnemosyne, and « orb
 *    only » (orbBareStore, the default): no word, and a window the size of
 *    her light whose transparent margin lets the clicks through
 *    (orbPassThrough), unless the conversation needs its words back.
 *
 * The page paints the shell's background on html, body and #root
 * (globals.css); a transparent window shows nothing through an opaque page, so
 * this page clears them while it is mounted.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, AppWindow, Eye, EyeOff, Sparkles } from 'lucide-react';
import { useOrbFreeTone } from '../voice/orbTone';
import { useI18n } from '../../../i18n/useI18n';
import { withDeadlineCode } from '../../../lib/ipcTimeout';
import { startOrbRelay } from './orbRelay';
import { PinnedOrbView, type OrbHandle, type PinnedOrbMenuItem } from './PinnedOrbView';
import { startOrbWindowDrag } from './orbWindowDrag';
import { useOrbBare } from './orbBareStore';
import { startOrbPassThrough } from './orbPassThrough';
import { ORB_KEEP_EVENT } from './summonedOrbModel';
import { useOrbRingTools } from './useOrbRingTools';
import type { OrbShape } from '../../../../../shared/windows/floatingOrbModel';

/** Logs a refused or failed orb call; the orb keeps working either way. */
function report(what: string, p: Promise<{ success: boolean; error?: string }>): void {
  withDeadlineCode(p, 'ORB_TIMEOUT')
    .then(r => { if (!r.success) console.warn(`[orb] ${what} refused:`, r.error); })
    .catch((err: unknown) => console.warn(`[orb] ${what} failed:`, err instanceof Error ? err.message : err));
}

export default function FloatingOrbApp() {
  const { t } = useI18n();
  const [live, setLive] = useState(false);
  const { bare, setBare } = useOrbBare();
  /** A bare conversation brought its words back (a card waits on a click, an error). */
  const [needsWords, setNeedsWords] = useState(false);

  // A transparent window needs a transparent page.
  useEffect(() => {
    const els = [document.documentElement, document.body, document.getElementById('root')]
      .filter((el): el is HTMLElement => el !== null);
    const before = els.map(el => el.style.background);
    for (const el of els) el.style.background = 'transparent';
    return () => { els.forEach((el, i) => { el.style.background = before[i] ?? ''; }); };
  }, []);

  // What the conversation asks of the board goes to the main window.
  useEffect(() => startOrbRelay(), []);

  // The window follows what it holds: a conversation with its words (live), the
  // orb and her whole light without a word (bare, talking or not), or the orb and
  // her ring (rest). Bare is bigger, so its light is never cut square, and lets
  // the clicks on its transparent margin through (orbPassThrough).
  const shape: OrbShape = live && (!bare || needsWords) ? 'live' : bare ? 'bare' : 'rest';
  useEffect(() => { report('resize', window.mnemo.orbFloat.expand(shape)); }, [shape]);
  useEffect(() => (shape === 'bare' ? startOrbPassThrough() : undefined), [shape]);

  // The pointer moves the window; a drag still running when the page goes ends there (its place is saved).
  const endDragRef = useRef<(() => void) | null>(null);
  useEffect(() => () => { endDragRef.current?.(); }, []);
  const handle = useMemo<OrbHandle>(() => ({
    onPointerDown: e => {
      endDragRef.current?.();
      endDragRef.current = startOrbWindowDrag(e, step => report('move', window.mnemo.orbFloat.drag(step)));
    },
  }), []);

  const start = useCallback(() => setLive(true), []);
  const end = useCallback(() => setLive(false), []);
  /** Back in Mnemosyne, resting on the board: sent through the relay BEFORE main closes this window. */
  const goHome = useCallback(() => {
    window.dispatchEvent(new CustomEvent(ORB_KEEP_EVENT));
    report('return', window.mnemo.orbFloat.set(false));
  }, []);
  const closeOrb = useCallback(() => report('close', window.mnemo.orbFloat.set(false)), []);
  // [doc 31 §14.17] The same ring as the orbs in Mnemosyne: the gear and « Modèle »
  // open over the board, their events crossing the relay (ORB_RELAY_RAISES brings
  // Mnemosyne to the front). No « Écoute » (its engine lives in the main window).
  const ringTools = useOrbRingTools({ live, onEnd: end, detach: false, listen: false, bringBack: goHome, onClose: closeOrb, customize: true, models: true });
  // [DOC-159 §14] The model's own tone: the same stored switch as the board orb's menu.
  const [freeTone, setFreeTone] = useOrbFreeTone();

  const menu = useMemo<PinnedOrbMenuItem[]>(() => [
    {
      key: 'return',
      label: t('voice.floatOrb.return'),
      icon: <CornerDownLeft size={13} />,
      // [DOC-31 §14.14] Back in Mnemosyne she rests on the board, like the pinned orb's « Ramener ».
      onSelect: goHome,
    },
    { key: 'open', label: t('voice.floatOrb.openMain'), icon: <AppWindow size={13} />, onSelect: () => report('open Mnemosyne', window.mnemo.orbFloat.focusMain()) },
    { key: 'bare', label: bare ? t('voice.floatOrb.showWords') : t('voice.floatOrb.bare'), icon: bare ? <Eye size={13} /> : <EyeOff size={13} />, onSelect: () => setBare(!bare) },
    { key: 'tone', label: freeTone ? t('voice.floatOrb.freeToneOff') : t('voice.floatOrb.freeTone'), icon: <Sparkles size={13} />, onSelect: () => setFreeTone(!freeTone) },
  ], [t, bare, setBare, goHome, freeTone, setFreeTone]);

  return (
    <div style={{ position: 'fixed', inset: 0 }}>
      <PinnedOrbView
        live={live} onStart={start} onEnd={end} sessionId="floating-orb" ring={handle} strip={handle} menu={menu}
        bare={bare} needsWords={needsWords} onNeedsWords={setNeedsWords} ringTools={ringTools}
      />
    </div>
  );
}
