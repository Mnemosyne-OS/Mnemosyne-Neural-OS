// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbPinMenu — the board orb's right-click menu: the three ways to pin her
 * (doc 156).
 *
 *  - keep THIS chat window above the other windows of the board;
 *  - fix the orb on Mnemosyne's screen;
 *  - take the orb out of Mnemosyne, above every app.
 *
 * The last two show an orb of their own and are exclusive (useOrbPin). They
 * stay disabled until main has said whether the orb is out: a menu that
 * guessed « closed » would offer to open an orb that is already open.
 *
 * [doc 31 §14.14] During a listen « take out » is greyed, as on her ring and
 * the pinned orb's menu; the screen stays offered. « Bring back » (the orb
 * already out) rests the called orb on the board, as « Ramener » does.
 *
 * [doc 31 §14.15] Under them, the model that answers (OrbModelItems): the
 * app's model, switched from the orb. Offered when the host can show the
 * local loading ritual (`onPickLocal`).
 */
import { CornerDownLeft, Layers, PictureInPicture2, Pin, Sparkles, X } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import ContextMenuShell, { menuItemStyle } from '../../ui/ContextMenuShell';
import { requestWidgetOnTop, useWidgetOnTop } from '../../canvas/widgetOnTop';
import { useOrbPin } from './useOrbPin';
import { useOrbListenActive } from './orbListenStore';
import { ORB_KEEP_EVENT } from './summonedOrbModel';
import { useOrbFreeTone } from '../voice/orbTone';
import OrbModelItems from './OrbModelItems';
import type { ModelOption } from '../../widgets/chat/chatModelOptions';

export default function OrbPinMenu({ x, y, widgetId, onClose, onPickLocal }: {
  x: number; y: number; widgetId?: string; onClose: () => void;
  /** Shows the loading ritual for a local model picked in the menu; without it the model list is not offered. */
  onPickLocal?: (option: ModelOption) => void;
}) {
  const { t } = useI18n();
  const { mode, choose } = useOrbPin();
  const onTop = useWidgetOnTop(widgetId);
  // [DOC-159 §14] The model's own tone, flipped from the orb herself (Tony, 2026-10-26).
  const [freeTone, setFreeTone] = useOrbFreeTone();
  const known = mode !== null;
  const off = { ...menuItemStyle, opacity: 0.45, cursor: 'default' };
  // [DOC-31 §14.14] Like her ring and the pinned orb's menu (Tony, 2026-10-16:
  // « faire comme l'orbe »): never out of Mnemosyne during a listen, where she
  // wears no icon to stop it. Bringing her back in, and the screen, stay offered.
  const outBlocked = useOrbListenActive() && mode !== 'desktop';
  const outLive = known && !outBlocked;
  return (
    <ContextMenuShell x={x} y={y} title={t('voice.floatOrb.menu')} onClose={onClose}>
      {widgetId && (
        <button
          role="menuitem"
          onClick={() => { requestWidgetOnTop(widgetId, !onTop); onClose(); }}
          style={menuItemStyle}
        >
          <Layers size={13} strokeWidth={1.8} />
          {onTop ? t('voice.floatOrb.windowOnTopOff') : t('voice.floatOrb.windowOnTop')}
        </button>
      )}
      <button
        role="menuitem"
        disabled={!known}
        onClick={() => { if (known) choose(mode === 'screen' ? 'none' : 'screen'); onClose(); }}
        style={known ? menuItemStyle : off}
      >
        {mode === 'screen' ? <X size={13} strokeWidth={1.8} /> : <Pin size={13} strokeWidth={1.8} />}
        {mode === 'screen' ? t('voice.floatOrb.unpinScreen') : t('voice.floatOrb.pinScreen')}
      </button>
      <button
        role="menuitem"
        disabled={!outLive}
        onClick={() => {
          if (outLive && mode === 'desktop') {
            // [DOC-31 §14.14] « Rentrer » rests her on the board, like « Ramener » (Tony, 2026-10-16).
            void choose('none').then(ok => {
              if (ok) window.dispatchEvent(new CustomEvent(ORB_KEEP_EVENT));
              else console.warn('[orb] could not bring the orb back into Mnemosyne, she stays out');
            });
          } else if (outLive) {
            void choose('desktop');
          }
          onClose();
        }}
        style={outLive ? menuItemStyle : off}
      >
        {mode === 'desktop' ? <CornerDownLeft size={13} strokeWidth={1.8} /> : <PictureInPicture2 size={13} strokeWidth={1.8} />}
        {mode === 'desktop' ? t('voice.floatOrb.return') : outBlocked ? t('voice.ringTools.detachListening') : t('voice.floatOrb.takeOut')}
      </button>
      <button
        role="menuitem"
        data-testid="orb-free-tone"
        aria-checked={freeTone}
        onClick={() => { setFreeTone(!freeTone); onClose(); }}
        style={menuItemStyle}
      >
        <Sparkles size={13} strokeWidth={1.8} />
        {freeTone ? t('voice.floatOrb.freeToneOff') : t('voice.floatOrb.freeTone')}
      </button>
      {onPickLocal && <OrbModelItems t={t} onPickLocal={onPickLocal} onClose={onClose} />}
    </ContextMenuShell>
  );
}
