// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbWelcomeCards — two cards on the orb's right, on an empty desktop (doc 31
 * §14.14). Tony, 2026-10-16, on the new-desktop / new-user screen: « deux
 * modales en plus : activation des gestes avec un lien vers les réglages,
 * contrôle par la voix et le geste ; demander l'activation du wallet, vérifier
 * si les clés API sont OK, si le modèle d'embedding est OK ».
 *
 * - « Audio » (Tony, the same evening: « on a oublié la conf audio, si aucune
 *   conf audio faut rediriger vers les settings »): whether she can hear (the
 *   very engine the listen would use, resolveEngine) and which voice she speaks
 *   with; the button opens Settings › Voice.
 * - « Gestes » (Tony: « ce que la voix ne contrôle pas, le geste le fait »):
 *   she is guided by the hand once the gestures are on; the button opens
 *   Settings › Gestures. « Audio et voix » holds what she hears and says.
 * - « Ton installation »: the wallet and its licence (the request lives in the
 *   wallet, so the button opens it), the API keys, the embedding model. Each
 *   line is read once when the cards appear, with a deadline, and each one that
 *   could not be read says so (orbWelcomeModel): never « none » for « unknown ».
 *
 * - « Ajoute ta première app », under her, in two halves: apps (the Hub) and
 *   Memory Packs (the Hub's packs tab). « première » only when the install was
 *   read and holds none.
 *
 * They follow the help card's switch (« Afficher l'aide de l'orbe »), and ✕
 * closes one until the app restarts. Placed by the caller's box and free area.
 *
 * Kept in step (Tony, 2026-10-16: « pas synchro avec l'icône geste, et pas
 * synchro si en mode dev j'active simulation sans licence, sans intelligence »):
 * the gestures line follows main's push (the quick button and Settings write
 * through the same `gesture:set`), and dev mode's « simulate an unlicensed
 * wallet » and « simulate a machine without intelligence » are applied as the
 * licence and chat surfaces apply them, re-read on every flag change.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AppWindow, BookOpen, Check, CircleHelp, Hand, TriangleAlert, UserRound, Volume2, Wallet, X } from 'lucide-react';
import { openHub } from '../../../lib/hubDeepLink';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { openSettingsAt } from '../../../lib/settingsDeepLink';
import { EMBED_CATALOG } from '../../settings/api/models.catalog';
import { useOrbHelpSwitch } from './useOrbHelpSwitch';
import { resolveEngine } from '../voice/useConversationListen';
import { readTtsEngine } from '../../widgets/chat/ttsPreferences';
import { DEV_FLAG_NO_INTELLIGENCE, DEV_FLAG_UNLICENSED, DEV_MODE_EVENT, getDevFlag, isDevMode } from '../../../lib/devMode';
import {
  centredBand, entranceStyle, firstAppPlace, installedAppCount, FIRST_APP_W, embedVerdict, gestureVerdict, hearingVerdict, keysVerdict, licenseVerdict, welcomeColumnX, WELCOME_CARD_W, WELCOME_GAP,
  type EmbedVerdict, type GestureVerdict, type HearingVerdict, type WelcomeEntranceKey, type KeysVerdict, type LicenseVerdict, type VoiceVerdict, type WelcomeBox,
} from './orbWelcomeModel';

const LOCAL_EMBED_IDS = EMBED_CATALOG.filter(m => m.local).map(m => m.id);

/** Closed with ✕: until the app restarts, like the help card's « Fermer ». */
const closed = { audio: false, voice: false, setup: false, firstApp: false };

interface Verdicts { apps: number | null; hearing: HearingVerdict; voice: VoiceVerdict; gesture: GestureVerdict; license: LicenseVerdict; keys: KeysVerdict; embed: EmbedVerdict }
const UNKNOWN: Verdicts = { apps: null, hearing: 'unknown', voice: 'system', gesture: 'unknown', license: 'unknown', keys: { kind: 'unknown' }, embed: 'unknown' };

/** Reads one channel; a refusal or a timeout is an unknown, logged, never thrown. */
async function read<T>(p: () => Promise<T>, label: string): Promise<T | null> {
  try { return await withIpcTimeout(p(), label); } catch (err) {
    console.warn(`[orb] welcome card: ${label} unreadable, shown as unknown:`, err instanceof Error ? err.message : err);
    return null;
  }
}

export default function OrbWelcomeCards({ box, free, z }: { box: WelcomeBox; free: WelcomeBox; z: number }) {
  const { t } = useI18n();
  const help = useOrbHelpSwitch();
  const [verdicts, setVerdicts] = useState<Verdicts | null>(null);
  const [shut, setShut] = useState(() => ({ ...closed }));
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    const m = window.mnemo;
    // The channels' raw answers, kept so a push or a dev flag re-derives without a new read.
    let raw: unknown[] | null = null;
    let gestureNow: unknown = null;
    const derive = () => {
      if (!raw || !aliveRef.current) return;
      const [gesture, wallet, license, keys, config, installed, hearing, plugins] = raw;
      const dev = isDevMode();
      const lic = licenseVerdict(wallet, license);
      setVerdicts({
        apps: installedAppCount(plugins),
        hearing: hearingVerdict(hearing),
        voice: readTtsEngine(),
        gesture: gestureVerdict(gestureNow ?? gesture),
        // Same overrides as the hub's licence and the chat's readiness: display only.
        license: dev && getDevFlag(DEV_FLAG_UNLICENSED) && lic !== 'no-wallet' ? 'unlicensed' : lic,
        keys: dev && getDevFlag(DEV_FLAG_NO_INTELLIGENCE) ? { kind: 'none' } : keysVerdict(keys),
        embed: embedVerdict(config, installed, LOCAL_EMBED_IDS),
      });
    };
    void Promise.all([
      read(() => m.gesture.get(), 'gesture.get'),
      read(() => m.wallet.get(), 'wallet.get'),
      read(() => m.license.getStatus(), 'license.getStatus'),
      read(() => m.model.getCloudKeyStatus(), 'model.getCloudKeyStatus'),
      read(() => m.model.getConfig(), 'model.getConfig'),
      read(() => m.model.getInstalled(), 'model.getInstalled'),
      // Wrapped: a channel that does not answer (null) is not « no engine » ({ engine: null }).
      read(async () => ({ engine: await resolveEngine() }), 'orb.speechEngine'),
      read(() => m.plugins.getInstalled(), 'plugins.getInstalled'),
    ]).then(answers => { raw = answers; derive(); });
    // The quick button and Settings write `gesture:set`; main pushes the state in force to every window.
    const offGesture = m.gesture.onSettingsChanged(next => { gestureNow = { success: true, data: next }; derive(); });
    window.addEventListener(DEV_MODE_EVENT, derive);
    window.addEventListener('storage', derive);
    return () => {
      aliveRef.current = false;
      offGesture();
      window.removeEventListener(DEV_MODE_EVENT, derive);
      window.removeEventListener('storage', derive);
    };
  }, []);

  if (!help.shown || (shut.audio && shut.voice && shut.setup && shut.firstApp)) return null;
  const v = verdicts ?? UNKNOWN;
  const loading = verdicts === null;
  // Level with her middle, by the layout (centredBand): nothing to measure.
  const x = welcomeColumnX(box, free);
  const band = centredBand(box, free);
  const below = firstAppPlace(box, free);
  const close = (k: 'audio' | 'voice' | 'setup' | 'firstApp') => { closed[k] = true; setShut(s => ({ ...s, [k]: true })); };

  return (
    <>
    {!shut.firstApp && below.height > 0 && (
      // Under her, centred on her, over her light (z + 1); the band takes no click, the card does.
      <div style={{ position: 'fixed', left: below.left, top: below.top, height: below.height, width: FIRST_APP_W, zIndex: z + 1, display: 'flex', flexDirection: 'column', justifyContent: 'safe center', pointerEvents: 'none' }}>
        <Card title={v.apps === 0 ? t('voice.welcome.firstAppTitle') : t('voice.welcome.addAppTitle')} onClose={() => close('firstApp')} closeLabel={t('voice.help.close')} testId="orb-welcome-first-app" enter="firstApp">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1px 1fr', gap: 12 }}>
            <Half icon={<AppWindow size={16} />} title={t('voice.welcome.appsTitle')} body={t('voice.welcome.appsBody')} action={{ label: t('voice.welcome.appsOpen'), run: () => openHub() }} />
            <span aria-hidden style={{ background: 'var(--border-subtle)' }} />
            <Half icon={<BookOpen size={16} />} title={t('voice.welcome.packsTitle')} body={t('voice.welcome.packsBody')} action={{ label: t('voice.welcome.packsOpen'), run: () => openHub('packs') }} />
          </div>
        </Card>
      </div>
    )}
    {/* The band takes no click: only the cards do (they set pointer-events back). */}
    <div data-testid="orb-welcome" style={{ position: 'fixed', left: x, top: band.top, height: band.height, width: WELCOME_CARD_W, zIndex: z, display: 'flex', flexDirection: 'column', justifyContent: 'safe center', gap: WELCOME_GAP / 2, pointerEvents: 'none' }}>
      {!shut.audio && (
        <Card title={t('voice.welcome.audioTitle')} onClose={() => close('audio')} closeLabel={t('voice.help.close')} testId="orb-welcome-audio" enter="audio">
          <Line
            tone={v.hearing === 'ready' ? 'ok' : v.hearing === 'none' ? 'todo' : 'unknown'}
            text={loading ? t('voice.welcome.checking') : t(`voice.welcome.hearing_${v.hearing}`)}
            action={v.hearing === 'ready' ? undefined : { label: t('voice.welcome.audioOpen'), run: () => openSettingsAt({ page: 'voice' }) }}
          />
          <Line
            icon={<Volume2 size={14} />}
            text={t(`voice.welcome.voice_${v.voice}`)}
            action={{ label: t('voice.welcome.voiceChoose'), run: () => openSettingsAt({ page: 'voice' }) }}
          />
          {/* Her face and her voice are one avatar (doc 181): the studio is where both are made. */}
          <Line
            icon={<UserRound size={14} />}
            text={t('voice.welcome.avatarBody')}
            action={{ label: t('voice.welcome.avatarOpen'), run: () => window.dispatchEvent(new CustomEvent('mnemo:open-avatar-studio')) }}
          />
        </Card>
      )}
      {!shut.voice && (
        <Card title={t('voice.welcome.voiceTitle')} onClose={() => close('voice')} closeLabel={t('voice.help.close')} testId="orb-welcome-voice" enter="voice">
          <Line icon={<Hand size={14} />} text={t('voice.welcome.voiceBody')} />
          <Line
            icon={<Hand size={14} />}
            tone={v.gesture === 'on' ? 'ok' : v.gesture === 'off' ? 'todo' : 'unknown'}
            text={loading ? t('voice.welcome.checking') : t(`voice.welcome.gestures_${v.gesture}`)}
            action={{ label: v.gesture === 'on' ? t('voice.welcome.gesturesSettings') : t('voice.welcome.gesturesOpen'), run: () => openSettingsAt({ page: 'gestures', tab: 'camera' }) }}
          />
        </Card>
      )}
      {!shut.setup && (
        <Card title={t('voice.welcome.setupTitle')} onClose={() => close('setup')} closeLabel={t('voice.help.close')} testId="orb-welcome-setup" enter="setup">
          <Line
            icon={<Wallet size={14} />}
            tone={v.license === 'licensed' ? 'ok' : v.license === 'unknown' ? 'unknown' : 'todo'}
            text={loading ? t('voice.welcome.checking') : t(`voice.welcome.license_${v.license.replace('-', '_')}`)}
            action={v.license === 'licensed' ? undefined : {
              label: v.license === 'no-wallet' ? t('voice.welcome.walletOpen') : t('voice.welcome.licenseAsk'),
              run: () => window.dispatchEvent(new CustomEvent('mnemo:open-wallet')),
            }}
          />
          <Line
            tone={v.keys.kind === 'ok' ? 'ok' : v.keys.kind === 'locked' ? 'todo' : v.keys.kind === 'unknown' ? 'unknown' : 'info'}
            text={loading ? t('voice.welcome.checking') : v.keys.kind === 'ok' ? t('voice.welcome.keys_ok', { count: v.keys.count }) : t(`voice.welcome.keys_${v.keys.kind}`)}
            action={{ label: t('voice.welcome.keysOpen'), run: () => openSettingsAt({ page: 'api', tab: 'keys' }) }}
          />
          <Line
            tone={v.embed === 'ok' ? 'ok' : v.embed === 'missing' ? 'todo' : 'unknown'}
            text={loading ? t('voice.welcome.checking') : t(`voice.welcome.embed_${v.embed}`)}
            action={v.embed === 'ok' ? undefined : { label: t('voice.welcome.embedOpen'), run: () => openSettingsAt({ page: 'api', tab: 'memory' }) }}
          />
        </Card>
      )}
    </div>
    </>
  );
}

/** One half of the « first app » card: what it is, and the way to it. */
function Half({ icon, title, body, action }: { icon: ReactNode; title: string; body: string; action: { label: string; run: () => void } }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{icon}{title}</span>
      <span style={{ fontSize: 12, lineHeight: 1.45, color: 'var(--text-secondary)', flex: 1 }}>{body}</span>
      <button type="button" onClick={action.run} style={{
        alignSelf: 'flex-start', padding: '5px 10px', borderRadius: 7, fontSize: 12, cursor: 'pointer',
        background: 'var(--accent-soft)', border: '1px solid var(--accent)', color: 'var(--text-primary)',
      }}>
        {action.label}
      </button>
    </div>
  );
}

function Card({ title, onClose, closeLabel, testId, enter, children }: { title: string; onClose: () => void; closeLabel: string; testId: string; enter: WelcomeEntranceKey; children: ReactNode }) {
  return (
    <div
      data-testid={testId}
      // [DOC-31 §14.14] Lands in its turn, from its side (globals.css .orb-welcome-in).
      className="orb-welcome-in"
      role="dialog"
      aria-label={title}
      onClick={e => e.stopPropagation()}
      style={{
        display: 'flex', flexDirection: 'column', gap: 10, padding: '12px 14px', borderRadius: 12,
        background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
        backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)', boxShadow: 'var(--shadow-widget)',
        pointerEvents: 'auto',
        ...entranceStyle(enter),
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>{title}</span>
        <button type="button" onClick={onClose} aria-label={closeLabel} title={closeLabel}
          style={{ background: 'none', border: 'none', padding: 2, cursor: 'pointer', color: 'var(--text-muted)', display: 'flex' }}>
          <X size={14} />
        </button>
      </div>
      {children}
    </div>
  );
}

type Tone = 'ok' | 'todo' | 'info' | 'unknown';
const TONE_ICON: Record<Tone, ReactNode> = {
  ok: <Check size={14} style={{ color: 'var(--accent-success-text)' }} />,
  todo: <TriangleAlert size={14} style={{ color: 'var(--accent-warning-text)' }} />,
  info: <CircleHelp size={14} style={{ color: 'var(--text-muted)' }} />,
  unknown: <CircleHelp size={14} style={{ color: 'var(--text-muted)' }} />,
};

function Line({ icon, tone, text, action }: { icon?: ReactNode; tone?: Tone; text: string; action?: { label: string; run: () => void } }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
      <span style={{ flexShrink: 0, marginTop: 2, display: 'flex', color: 'var(--text-muted)' }}>{tone ? TONE_ICON[tone] : icon}</span>
      <span style={{ flex: 1, fontSize: 12.5, lineHeight: 1.45, color: 'var(--text-secondary)' }}>{text}</span>
      {action && (
        <button type="button" onClick={action.run} style={{
          flexShrink: 0, padding: '4px 9px', borderRadius: 7, fontSize: 11.5, cursor: 'pointer',
          background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
        }}>
          {action.label}
        </button>
      )}
    </div>
  );
}
