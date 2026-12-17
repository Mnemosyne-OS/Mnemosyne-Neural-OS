// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NotificationSettings — the one page that says which alert channels are on.
 *
 * They were scattered or missing. The agent-arrival chime had a toggle only on
 * the card that made it, so it was unreachable until one appeared; the
 * reminder's desktop toast and taskbar flash had no switch at all and fired for
 * everyone, always. Nothing anywhere listed the channels, so "why did nothing
 * warn me" and "why did that blink" had no page to go to.
 *
 * 🚨 THREE SWITCHES, NOT FOUR, AND THE PAGE SAYS WHY. Doc 96 settles it: the
 * reminder's channels are UNEQUAL. The alert drawn on the canvas may not fail
 * and may not be switched off; the chime, the desktop toast and the taskbar
 * flash may each be missing, and none of them may ever be the only one. A
 * switch for the visual would let someone build a reminder that cannot remind.
 *
 * 🎭 THE DESKTOP PERMISSION IS REPORTED, NOT GUESSED. `denied` means the OS
 * refuses and our own switch cannot help; `default` means nobody has been asked
 * yet; `unsupported` means there is no API to ask. Collapsing the last two into
 * "off" would tell someone their notifications are broken when nothing is.
 *
 * ⚠️ Every switch here is per MACHINE (localStorage). The "what's new" switch
 * is gone (2026-10-23): the notes come back at every update, for everyone.
 *
 * @module settings/pages/NotificationSettings
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, BellOff, Bot, Monitor, AlarmClock, Play } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { SettingsPageHeader } from '../SettingsPageHeader';
import { settingsCardGrid } from '../settingsLayout';
import { panelCard, panelBtn } from '../panelStyles';
import {
  useNotificationPrefs, writeNotificationPref, readOsNotificationState,
  type NotificationPrefs, type OsNotificationState,
} from '../../../lib/notificationPrefs';
import { RING_IDS, type RingId } from '../../widgets/todo/todoShared';
import { playArrival } from '../../widgets/todo/todoChime';
import { holdWindowAttention } from '../../../lib/windowAttention';
import DailyAssistantSettings from './DailyAssistantSettings';
import TodoAssistSettings from './TodoAssistSettings';
import MascotRightsSettings from './MascotRightsSettings';
import { ChosenMark } from './appearance/ChosenMark';
import { CHOSEN_BORDER, CHOSEN_FILL } from './appearance/chosenStyle';

/** How long a taskbar-flash test lasts before it is cleared. */
const FLASH_TEST_MS = 4_000;
/** This page's name on the shared flash — released on unmount, and only it. */
const FLASH_HOLDER = 'notifications-test';

/** One labelled switch. Kept local: nothing else on this page needs it. */
function SwitchRow({
  label, hint, checked, onChange, disabled,
}: {
  label: string; hint: string; checked: boolean;
  onChange: (v: boolean) => void; disabled?: boolean;
}): JSX.Element {
  return (
    <label style={{
      display: 'flex', alignItems: 'flex-start', gap: 10, cursor: disabled ? 'default' : 'pointer',
      opacity: disabled ? 0.55 : 1, padding: '7px 0',
    }}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled === true}
        onChange={(e) => onChange(e.target.checked)}
        style={{ marginTop: 2, flexShrink: 0, accentColor: 'var(--accent, #a78bfa)' }}
      />
      <span style={{ minWidth: 0 }}>
        <span style={{ display: 'block', fontSize: 12.5, color: 'var(--text-primary)' }}>{label}</span>
        <span style={{ display: 'block', fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.5, marginTop: 2 }}>{hint}</span>
      </span>
    </label>
  );
}

/**
 * A "try it" button and the one line that says what actually happened.
 *
 * 🚨 THE LINE IS THE POINT. A test button that only fires the channel proves
 * nothing when the channel is the thing that is broken: pressing it and hearing
 * silence is exactly the state the person came here to diagnose, and an
 * unlabelled button leaves them unable to tell "no sound came out" from
 * "nothing happened at all".
 */
function TestButton({
  label, onRun, disabled,
}: { label: string; onRun: () => Promise<string> | string; disabled?: boolean }): JSX.Element {
  const [said, setSaid] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Rule 10: the timeout dies with the page, or it sets state on a gone tree.
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const run = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    setSaid(null);
    try {
      setSaid(await onRun());
    } catch (err) {
      console.warn('[NotificationSettings] test failed:', err);
      setSaid(String(err instanceof Error ? err.message : err));
    }
    timer.current = setTimeout(() => setSaid(null), 6_000);
  }, [onRun]);

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
      <button
        type="button"
        onClick={() => { void run(); }}
        disabled={disabled === true}
        style={{ ...panelBtn, display: 'inline-flex', alignItems: 'center', gap: 5, opacity: disabled ? 0.5 : 1 }}
      >
        <Play size={11} /> {label}
      </button>
      {said && <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{said}</span>}
    </div>
  );
}

function SectionTitle({ icon, children }: { icon: JSX.Element; children: string }): JSX.Element {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
      <span style={{ display: 'flex', color: 'var(--text-secondary)' }}>{icon}</span>
      <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>{children}</span>
    </div>
  );
}

/** The colour a permission verdict deserves — an unknown is never a red. */
const OS_STATE_TINT: Record<OsNotificationState, string> = {
  granted:     'var(--accent-success, #34d399)',
  denied:      'var(--accent-danger, #ff5555)',
  default:     'var(--text-muted)',
  unsupported: 'var(--text-muted)',
};

export default function NotificationSettings(): JSX.Element {
  const { t } = useI18n();
  const prefs: NotificationPrefs = useNotificationPrefs();

  // Read on mount, and re-read after the one gesture on this page that can
  // change it: "try it" asks for the permission when nobody has yet, and the
  // desktop's answer to that must not be reported as the old one.
  const [osState, setOsState] = useState<OsNotificationState>(() => readOsNotificationState());

  /**
   * Raises a REAL desktop toast, and says which of the four things happened.
   *
   * 🚨 On `default` this is also the moment the permission gets asked for —
   * which is the honest place for it: the human pressed a button labelled "try
   * it", so a system prompt is an answer to their own gesture, not an ambush.
   */
  const testToast = useCallback(async (): Promise<string> => {
    if (typeof Notification === 'undefined') return t('settings.notifications.testToastUnsupported');
    let permission = Notification.permission;
    if (permission === 'default') {
      try { permission = await Notification.requestPermission(); } catch { /* treated below */ }
      // The prompt may have changed the desktop's answer; the line below the
      // switches must say what it is NOW, not what it was when the page opened.
      setOsState(readOsNotificationState());
    }
    if (permission !== 'granted') return t('settings.notifications.testToastDenied');
    try {
      new Notification(t('settings.notifications.testToastTitle'), {
        body: t('settings.notifications.testToastBody'), silent: true,
      });
      return t('settings.notifications.testToastShown');
    } catch (err) {
      console.warn('[NotificationSettings] test toast failed:', err);
      return t('settings.notifications.testToastDenied');
    }
  }, [t]);

  // The flash has to be cleared by whoever lit it — a test that leaves the
  // taskbar blinking has no ring to answer and no way to stop.
  //
  // 🚨 Through the house door, never the raw switch. `window.attention` is ONE
  // flag on the window and the alarm engines hold it under their own names
  // (lib/windowAttention): calling `attention(false)` from here cleared the
  // flash of a reminder still ringing, and the engine, believing it applied,
  // never asserted it again. This page holds and releases ITS name only.
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (flashTimer.current) clearTimeout(flashTimer.current);
    holdWindowAttention(FLASH_HOLDER, false);
  }, []);

  const testFlash = useCallback((): string => {
    holdWindowAttention(FLASH_HOLDER, true);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => {
      holdWindowAttention(FLASH_HOLDER, false);
    }, FLASH_TEST_MS);
    // ⚠️ It says the request was SENT, not that anything blinked: a focused
    // window shows nothing, and only the person looking at their taskbar knows.
    return t('settings.notifications.testFlashSent');
  }, [t]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <SettingsPageHeader
        icon={<Bell size={18} />}
        title={t('settings.notifications.title')}
        subtitle={t('settings.notifications.subtitle')}
      />

      {/* 2026-10-23, the shape of the other settings pages: the cards side by
          side when they fit. */}
      <div style={settingsCardGrid}>
      {/* ── Agents ─────────────────────────────────────────────────────────── */}
      <div style={panelCard}>
        <SectionTitle icon={<Bot size={14} />}>{t('settings.notifications.agentsTitle')}</SectionTitle>
        <SwitchRow
          label={t('settings.notifications.agentSound')}
          hint={t('settings.notifications.agentSoundHint')}
          checked={prefs.agentArrivalSound}
          onChange={(v) => writeNotificationPref('agentArrivalSound', v)}
        />

        {/* The five figures the reminders already use. Picking one plays it:
            a sound chosen from a list of names, unheard, is chosen blind. */}
        <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', margin: '10px 0 0' }}>
          {t('settings.notifications.soundLabel')}
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '6px 0 0' }}>
          {RING_IDS.map((id: RingId) => {
            const on = prefs.agentArrivalRing === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => { writeNotificationPref('agentArrivalRing', id); playArrival(id, { gesture: true }); }}
                aria-pressed={on}
                style={{
                  ...panelBtn,
                  display: 'inline-flex', alignItems: 'center', gap: 6,
                  // 2026-11-14 (chosen-state-invisible): a hover grey for the
                  // chosen sound; it wears the accent and a ✓, as every chosen
                  // item of Settings. It stays a button: a click on the chosen
                  // sound plays it again.
                  borderColor: on ? CHOSEN_BORDER : 'var(--border-subtle)',
                  color: on ? 'var(--text-primary)' : 'var(--text-secondary)',
                  background: on ? CHOSEN_FILL : 'var(--bg-surface)',
                }}
              >
                {on && <ChosenMark inline />}
                {t(`todo.ringName.${id}`)}
              </button>
            );
          })}
        </div>
        {/* ⚠️ Picking still previews when the channel is off, and the line says
            why: silencing a channel is not the same as refusing to demonstrate
            the sound the person is choosing. */}
        <TestButton
          label={t('settings.notifications.testSound')}
          onRun={() => (playArrival(prefs.agentArrivalRing, { gesture: true })
            ? t(prefs.agentArrivalSound ? 'settings.notifications.testSoundOk' : 'settings.notifications.testSoundMuted')
            : t('settings.notifications.testSoundNoAudio'))}
        />

        <p style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.5, margin: '10px 0 0' }}>
          {t('settings.notifications.agentCardNote')}
        </p>
      </div>

      {/* ── Reminders ──────────────────────────────────────────────────────── */}
      <div style={panelCard}>
        <SectionTitle icon={<AlarmClock size={14} />}>{t('settings.notifications.alarmsTitle')}</SectionTitle>
        <SwitchRow
          label={t('settings.notifications.alarmToast')}
          hint={t('settings.notifications.alarmToastHint')}
          checked={prefs.alarmOsToast}
          // Not disabled on a refusal: the human's choice is theirs to keep even
          // when the OS is currently refusing to act on it. The line below says
          // what the desktop answered.
          onChange={(v) => writeNotificationPref('alarmOsToast', v)}
        />
        <TestButton label={t('settings.notifications.testToast')} onRun={testToast} />

        <div style={{ marginTop: 10 }}>
          <SwitchRow
            label={t('settings.notifications.alarmFlash')}
            hint={t('settings.notifications.alarmFlashHint')}
            checked={prefs.alarmTaskbarFlash}
            onChange={(v) => writeNotificationPref('alarmTaskbarFlash', v)}
          />
          <TestButton label={t('settings.notifications.testFlash')} onRun={testFlash} />
        </div>
        <p style={{
          fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.5,
          margin: '8px 0 0', paddingTop: 8, borderTop: '1px solid var(--border-subtle)',
        }}>
          {t('settings.notifications.alarmVisualNote')}
        </p>
      </div>

      {/* ── The morning briefing (doc 154 lot 3) ───────────────────────────── */}
      <DailyAssistantSettings />

      {/* ── Mascots on the board and their right to speak (doc 265) ─────────── */}
      <MascotRightsSettings />

      {/* ── The to-do assistance rules (doc 221) ──────────────────────────── */}
      <TodoAssistSettings />

      {/* ── The desktop ─────────────────────────────────────────────────────── */}
      <div style={panelCard}>
        <SectionTitle icon={<Monitor size={14} />}>{t('settings.notifications.systemTitle')}</SectionTitle>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, padding: '4px 0 10px' }}>
          {osState === 'granted'
            ? <Bell size={13} style={{ color: OS_STATE_TINT[osState], flexShrink: 0 }} />
            : <BellOff size={13} style={{ color: OS_STATE_TINT[osState], flexShrink: 0 }} />}
          <span style={{ color: 'var(--text-secondary)' }}>{t('settings.notifications.osPermission')}</span>
          <strong style={{ color: OS_STATE_TINT[osState], fontWeight: 600 }}>
            {t(`settings.notifications.os.${osState}`)}
          </strong>
        </div>
      </div>
      </div>
    </div>
  );
}
