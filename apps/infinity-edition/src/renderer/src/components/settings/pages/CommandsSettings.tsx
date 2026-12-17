// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CommandsSettings — Settings › Commandes.
 *
 * Field, Tony, 2026-09-18: the custom-commands section at the bottom of the
 * Voice page was « bien caché, pas visible ». Commands are not a voice
 * setting: the same phrases work typed in the chat. So they get a page of
 * their own in the nav, which also SAYS what one can already say — generated
 * from the live catalogue, never a hand-written list (a written list is stale
 * the day a widget is added, doc 113).
 *
 * 2026-10-23, the shape of the other settings pages: two tabs. Phrases (what
 * is understood, the taught phrases, what the assistant runs without asking)
 * and Routines (one card per routine).
 */
import { useState } from 'react';
import { MessageSquareText, Workflow, type LucideIcon } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { SettingsPageHeader } from '../SettingsPageHeader';
import { SettingsCard } from '../SettingsCard';
import { SettingsTabs, SettingsTabPanel } from '../SettingsTabs';
import { readSettingsTab, writeSettingsTab } from '../settingsLayout';
import { useIntentCatalogue } from '../../../hooks/useIntentCatalogue';
import { CustomCommandsSection } from './voice/CustomCommandsSection';
import { AssistantTrustSection } from './commands/AssistantTrustSection';
import RoutinesSection from './commands/RoutinesSection';

const COMMAND_TABS = ['phrases', 'routines'] as const;
type CommandTab = (typeof COMMAND_TABS)[number];
const COMMAND_TAB_KEY = 'mnemo:commands_settings_tab';
const COMMAND_TAB_ICON: Record<CommandTab, LucideIcon> = { phrases: MessageSquareText, routines: Workflow };

export default function CommandsSettings() {
  const { t, lang } = useI18n();
  const catalogue = useIntentCatalogue(lang);
  const windows = catalogue.map(e => e.label).join(', ');
  const [tab, setTab] = useState<CommandTab>(() => readSettingsTab(COMMAND_TAB_KEY, COMMAND_TABS));
  const pickTab = (next: CommandTab) => { setTab(next); writeSettingsTab(COMMAND_TAB_KEY, next); };

  const li: React.CSSProperties = { fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6 };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <SettingsPageHeader title={t('commands.title')} subtitle={t('commands.subtitle')} />

      <SettingsTabs
        tabs={COMMAND_TABS}
        active={tab}
        onPick={pickTab}
        idPrefix="commands"
        label={t('commands.tab.label')}
        tabLabel={id => t(`commands.tab.${id}`)}
        icons={COMMAND_TAB_ICON}
      />

      <SettingsTabPanel idPrefix="commands" id="phrases" active={tab === 'phrases'}>
        <SettingsCard wide title={t('commands.ref.title')}>
          <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <li style={li}>{t('commands.ref.open', { windows })}</li>
            <li style={li}>{t('commands.ref.window')}</li>
            <li style={li}>{t('commands.ref.system')}</li>
            <li style={li}>{t('commands.ref.task')}</li>
            <li style={li}>{t('commands.ref.rules')}</li>
          </ul>
          <p style={{ margin: 0, fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.5 }}>{t('commands.hint')}</p>
        </SettingsCard>

        <SettingsCard title={t('voice.custom.title')}>
          <CustomCommandsSection t={t} lang={lang} />
        </SettingsCard>

        <SettingsCard title={t('commands.assistant.title')}>
          <AssistantTrustSection t={t} />
        </SettingsCard>
      </SettingsTabPanel>

      <SettingsTabPanel idPrefix="commands" id="routines" active={tab === 'routines'}>
        <RoutinesSection t={t} lang={lang} />
      </SettingsTabPanel>
    </div>
  );
}
