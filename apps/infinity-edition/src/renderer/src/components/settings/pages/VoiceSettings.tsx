// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VoiceSettings — Settings → Voice, in three tabs (2026-10-22, Tony: « c'est
 * le bazar, trop de bruit »):
 *   ✦ Écoute  — the microphone, the transcription engine, the wake word, and
 *               what corrects the words heard (LexiconSection part="hear")
 *   ✦ Lecture — the read-aloud engine with its volume, and the pronunciation
 *               table (LexiconSection part="speak")
 *   ✦ Orbe    — how the orb looks, how a conversation behaves, its help cards
 *   ✦ Ma voix — the enrolled voice the recorder and the orb recognise: the
 *               samples, the calibration, the optional code (2026-10-23, it
 *               lived inside the recorder and under Lecture with the local
 *               engine only; the recorder now links here)
 *
 * 🚨 The first three panels are ALWAYS mounted and only hidden. The sections
 * keep state that must outlive a tab switch: a multi-gigabyte engine download
 * and its progress (SttSection, LocalTtsSection), the mic of a voice-clone
 * recording, the probes TtsOutputSection keeps mounted on purpose. A tab that
 * unmounted them would drop the progress of a 5 GB install mid-way.
 * Ma voix asks main for its status and the recordings when it mounts, so it
 * mounts at the first visit of its tab and stays (doc 169).
 *
 * Settings house style (panelCard, violet accent), not the cartridges' glass:
 * see SettingsCard. Model management lives here, not in the chat, so the
 * composer stays light.
 */
import { Suspense, useEffect, useState } from 'react';
import { Loader2, Mic, Sparkles, UserCheck, Volume2 } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { peekSettingsDeepLink, consumeSettingsDeepLink, OPEN_SETTINGS_EVENT } from '../../../lib/settingsDeepLink';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import { SettingsPageHeader } from '../SettingsPageHeader';
import { BetaBadge } from '../BetaBadge';
import { TTS_VOLUME_KEY, readTtsVolume } from '../../widgets/chat/useTextToSpeech';
import { MicTester } from './MicTester';
import { VOICE_TABS, readVoiceTab, writeVoiceTab, type VoiceTab } from './voice/voiceSharedValues';
import { SettingsCard } from '../SettingsCard';
import { SettingsTabs, SettingsTabPanel } from '../SettingsTabs';
import { SttSection } from './voice/SttSection';
import { TtsOutputSection } from './voice/TtsOutputSection';
import { VoiceAssistantSection } from './voice/VoiceAssistantSection';
import { WakeWordSection } from './voice/WakeWordSection';
import { OrbFaceSection } from './voice/OrbFaceSection';
import { VoiceCardsReset } from './voice/VoiceCardsReset';
import { OrbHelpToggle } from './voice/OrbHelpToggle';
import { LexiconSection } from './voice/LexiconSection';
import { GuideLearnedSection } from './voice/GuideLearnedSection';
import { OrbReadingSection } from './voice/OrbReadingSection';
import { OrbConsentSection } from './voice/OrbConsentSection';
import { OrbCrosscheckSection } from './voice/OrbCrosscheckSection';

const VoiceprintPanel = lazyWithRetry(() => import('../../widgets/recorder/VoiceprintPanel'), { name: 'VoiceprintPanel' });

const TAB_ICON: Record<VoiceTab, typeof Mic> = { listen: Mic, speak: Volume2, orb: Sparkles, voiceprint: UserCheck };

export default function VoiceSettings() {
  const { t, lang } = useI18n();
  const [tab, setTab] = useState<VoiceTab>(readVoiceTab);
  /** Ma voix reads main when it mounts: mounted once its tab is visited, then kept. */
  const [voiceprintVisited, setVoiceprintVisited] = useState(() => tab === 'voiceprint');
  useEffect(() => { if (tab === 'voiceprint') setVoiceprintVisited(true); }, [tab]);

  // Deep link to a tab (the recorder's « Ma voix » button). Served at mount and
  // again when the link fires while the page is open, the GestureSettings
  // pattern. `setTab`, not `pickTab`: a link never overwrites the tab the
  // person last picked.
  useEffect(() => {
    const serve = () => {
      const link = peekSettingsDeepLink();
      if (link?.page !== 'voice' || !link.tab) return;
      consumeSettingsDeepLink();
      if ((VOICE_TABS as readonly string[]).includes(link.tab)) setTab(link.tab as VoiceTab);
      else console.warn('[VoiceSettings] deep link to an unknown tab, ignored:', link.tab);
    };
    serve();
    window.addEventListener(OPEN_SETTINGS_EVENT, serve);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, serve);
  }, []);
  // Read-aloud volume is owned here so a voice test (in TtsOutputSection) plays
  // at the same live value the slider shows.
  const [ttsVolume, setTtsVolume] = useState<number>(() => Math.round(readTtsVolume() * 100));

  const changeTtsVolume = (pct: number) => {
    setTtsVolume(pct);
    try { localStorage.setItem(TTS_VOLUME_KEY, String(pct / 100)); }
    catch (err) { console.warn('[voice settings] could not save the read-aloud volume:', err); }
  };

  const pickTab = (next: VoiceTab) => { setTab(next); writeVoiceTab(next); };

  /** One tab's panel: mounted always, shown only when its tab is picked. */
  const panel = (id: VoiceTab, cards: React.ReactNode) => (
    <SettingsTabPanel idPrefix="voice" id={id} active={tab === id}>{cards}</SettingsTabPanel>
  );

  const volume = (
    <label title={t('voice.ttsHint')} style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
      <Volume2 size={14} aria-hidden style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
      <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>{t('voice.ttsSection')}</span>
      <input
        type="range" min={0} max={100} step={5} value={ttsVolume}
        onChange={e => changeTtsVolume(Number(e.target.value))}
        style={{ width: 120, accentColor: 'var(--accent-violet, #7c4dff)', cursor: 'pointer' }}
      />
      <span style={{ fontSize: 12, color: 'var(--text-muted)', fontFamily: 'monospace', width: 36, textAlign: 'right' }}>{ttsVolume}%</span>
    </label>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <SettingsPageHeader title={t('voice.title')} subtitle={t('voice.subtitle')} />

      <SettingsTabs
        tabs={VOICE_TABS}
        active={tab}
        onPick={pickTab}
        idPrefix="voice"
        label={t('voice.tab.label')}
        tabLabel={id => t(`voice.tab.${id}`)}
        icons={TAB_ICON}
      />

      {panel('listen', <>
        <SettingsCard title={t('voice.card.mic')}><MicTester t={t} /></SettingsCard>
        <SettingsCard title={t('voice.card.transcription')}><SttSection t={t} /></SettingsCard>
        {/* [DOC-165] The wake word: the assistant's name opens the orb. */}
        <SettingsCard title={t('voice.wake.section')} aside={<BetaBadge />}><WakeWordSection t={t} /></SettingsCard>
        <SettingsCard title={t('voice.card.hearing')}><LexiconSection t={t} part="hear" /></SettingsCard>
      </>)}

      {panel('speak', <>
        <SettingsCard wide title={t('voice.card.voice')} aside={volume}>
          <TtsOutputSection t={t} lang={lang} volume={ttsVolume / 100} />
        </SettingsCard>
        <SettingsCard title={t('voice.card.pronunciation')}><LexiconSection t={t} part="speak" /></SettingsCard>
      </>)}

      {panel('orb', <>
        {/* [DOC-31 §14.14] Her look first (Tony, 2026-10-16: « la personnalisation en haut »). */}
        <SettingsCard title={t('voice.card.look')}><OrbFaceSection t={t} /></SettingsCard>
        <SettingsCard title={t('voice.card.conversation')}><VoiceAssistantSection t={t} /></SettingsCard>
        {/* [doc 207 §11.6] The decision model that rereads what nobody acted on: a download, so it lives here. */}
        <SettingsCard title={t('orbCrosscheck.title')} aside={<BetaBadge />}><OrbCrosscheckSection t={t} /></SettingsCard>
        {/* [DOC-184] The text accepted before the first conversation, and when. */}
        <SettingsCard title={t('voice.consent.settingsTitle')}><OrbConsentSection t={t} lang={lang} /></SettingsCard>
        {/* [DOC-182 §11.8] The manual only when asked, and the vaults she searches. */}
        <SettingsCard title={t('orbReading.title')}><OrbReadingSection t={t} /></SettingsCard>
        {/* [DOC-183 §5] What her guided paths learned from the person's answers, each line forgotten with one click. */}
        <SettingsCard title={t('guide.learned.title')}><GuideLearnedSection t={t} lang={lang} /></SettingsCard>
        {/* [DOC-31 §14.14] The orb's help card, and the « À dire » cards hidden with « Ne plus afficher », come back from here. */}
        <SettingsCard title={t('voice.card.help')}>
          <OrbHelpToggle t={t} />
          <VoiceCardsReset t={t} />
        </SettingsCard>
      </>)}

      {panel('voiceprint', voiceprintVisited && (
        <SettingsCard wide title={t('voiceprint.title')}>
          {/* A chunk that fails to load takes this card only, never the page. */}
          <ErrorBoundary fallbackLabel="VoiceprintPanel" surface="settings:VoiceprintPanel">
            <Suspense fallback={<Loader2 size={12} className="mnemo-spin" />}>
              <VoiceprintPanel />
            </Suspense>
          </ErrorBoundary>
        </SettingsCard>
      ))}
    </div>
  );
}
