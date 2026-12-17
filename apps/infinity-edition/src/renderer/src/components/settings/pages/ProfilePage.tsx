// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ProfilePage — Settings › Profile: the person's name, the assistant's name
 * (profile `ai.name`, read by the chat prompt and by the voice trigger,
 * useAssistantName), the avatar worn on the board and the way into the Avatar
 * Studio (AvatarCard, doc 181) and the usage profile picked at onboarding
 * (read-only), and « tu / vous » for the languages that have it (the
 * register overlays of useI18n, read by `t()` and by the orb's and the chat's
 * prompts).
 *
 * 2026-10-22, the shape of Settings › Voice and Images: one card per block, a
 * title of one or two words, one line under a field. The texts address
 * nobody (no tu, no vous). No tabs: two fields and a summary do not need them.
 *
 * The two fields keep a Save button: an auto-save on a text field would write
 * the profile on every key press. Enter in a field saves too, and leaving the
 * page with a typed name asks first (useSettingsLeaveGuard, 2026-11-14,
 * profile-unsaved-lost).
 *
 * @module settings/ProfilePage
 */
import { useState, useEffect, useCallback, useId, useRef } from 'react';
import { useI18n, BASE_REGISTER, currentRegister, setRegister as applyRegister, type Register } from '../../../i18n/useI18n';
import { SettingsPageHeader } from '../SettingsPageHeader';
import { SettingsLoader } from '../SettingsLoader';
import { useSettingsLeaveGuard } from '../settingsLeaveGuard';
import { forgetAssistantName } from '../../../hooks/useAssistantName';
import { SettingsCard } from '../SettingsCard';
import { settingsCardGrid } from '../settingsLayout';
import { AvatarCard } from './AvatarCard';
import { ChosenMark } from './appearance/ChosenMark';
import { CHOSEN_BORDER, CHOSEN_FILL } from './appearance/chosenStyle';
import { requestOnboardingTour } from '../../../lib/onboardingTour';
import { isPrimaryShellWindow } from '../../../lib/shellWindow';

interface ProfileData {
  userName?: string;
  ai?: { name?: string };
  /** Settings › Profile's « tu / vous », absent when never chosen. */
  address?: Register;
  identity?: string[];
  createdAt?: string;
}

/**
 * « Tu » or « vous », saved on the click: a choice has no half-typed state.
 * `shown` is the base tone while nothing was chosen; the click is guarded on
 * `chosen`, so the button shown checked still applies its overlay (Russian
 * mixes both tones until one is chosen).
 */
function AddressChoice({ shown, chosen, onChange }: {
  shown: Register; chosen: Register | null; onChange: (value: Register) => void;
}) {
  const { t } = useI18n();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 500 }}>{t('profile.address.label')}</span>
      <div role="radiogroup" aria-label={t('profile.address.label')} data-testid="profile-address" style={{ display: 'flex', gap: 6 }}>
        {(['informal', 'formal'] as const).map(r => {
          const on = shown === r;
          return (
            <button
              key={r} role="radio" aria-checked={on}
              onClick={() => { if (chosen !== r) onChange(r); }}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 6,
                fontSize: 12, padding: '5px 12px', borderRadius: 8, cursor: chosen === r ? 'default' : 'pointer',
                // 2026-11-14 (chosen-state-invisible): the success green said
                // « done » where it meant « chosen »; the choice wears the app
                // accent and a ✓, as every chosen item of Settings.
                border: `1px solid ${on ? CHOSEN_BORDER : 'var(--border-subtle)'}`,
                background: on ? CHOSEN_FILL : 'transparent',
                color: on ? 'var(--text-primary)' : 'var(--text-muted)',
                fontWeight: on ? 600 : 400, transition: 'all 150ms ease-out',
              }}
            >
              {on && <ChosenMark inline />}
              {t(`profile.address.${r}`)}
            </button>
          );
        })}
      </div>
      <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.4 }}>{t('profile.address.hint')}</div>
    </div>
  );
}

/** A labelled text field with one line under it. Module level, so a re-render
 *  of the page never remounts the input and steals its focus. */
function NameField({ label, hint, value, placeholder, maxLength, onChange, onEnter }: {
  label: string; hint: string; value: string; placeholder: string; maxLength: number;
  onChange: (value: string) => void;
  /** Enter in the field (outside an IME composition, where Enter picks a word). */
  onEnter: () => void;
}) {
  const id = useId();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <label htmlFor={id} style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 500 }}>{label}</label>
      <input
        id={id}
        type="text"
        value={value}
        onChange={e => onChange(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) onEnter(); }}
        placeholder={placeholder}
        maxLength={maxLength}
        style={{
          width: '100%', padding: '9px 12px', boxSizing: 'border-box',
          background: 'var(--bg-void, rgba(0,0,0,0.18))', border: '1px solid var(--border-subtle)',
          borderRadius: 8, fontSize: 13.5, color: 'var(--text-primary)',
          outline: 'none', transition: 'border-color 200ms',
        }}
        onFocus={e => (e.currentTarget.style.borderColor = 'var(--border-focus, rgba(255,255,255,0.2))')}
        onBlur={e => (e.currentTarget.style.borderColor = 'var(--border-subtle)')}
      />
      <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.4 }}>{hint}</div>
    </div>
  );
}

export default function ProfilePage() {
  const { t, lang, register, setRegister } = useI18n();
  const [profile, setProfile] = useState<ProfileData | null>(null);
  /** Three states, not two (rule 11). The fields used to render EMPTY while the
   *  profile was still in flight, so the page invited a rename of a name it had
   *  not read yet — and Save would then write that blank over it. */
  const [loadState, setLoadState] = useState<'loading' | 'error' | 'ready'>('loading');
  const [userName, setUserName] = useState('');
  const [aiName, setAiName] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  /** The "Saved" flash's timer, so it dies with the page (rule 10). */
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (savedTimer.current) clearTimeout(savedTimer.current); }, []);
  /**
   * The two names as typed, written by the change handlers at once. A save
   * compares them, at its answer, with the names it sent (second pass,
   * 2026-11-14, profile-unsaved-lost).
   */
  const typed = useRef({ userName: '', aiName: '' });

  // Load profile on mount
  useEffect(() => {
    let alive = true;
    window.mnemo.profile.get()
      .then((p: unknown) => {
        if (!alive) return;
        const data = p as ProfileData | null;
        setProfile(data);
        typed.current = { userName: data?.userName ?? '', aiName: data?.ai?.name ?? 'Mnemosyne' };
        setUserName(typed.current.userName);
        setAiName(typed.current.aiName);
        // The profile is the durable copy: a window whose localStorage lost the
        // choice (cleared site data) takes it back from there.
        if (data?.address && data.address !== currentRegister()) applyRegister(data.address);
        setLoadState('ready');
      })
      .catch((err: unknown) => {
        if (!alive) return;
        console.error('[ProfilePage] profile.get failed:', err);
        setLoadState('error');
      });
    return () => { alive = false; };
  }, []);

  const handleUserNameChange = useCallback((value: string) => {
    typed.current.userName = value;
    setUserName(value);
    setDirty(true);
    setSaved(false);
    setSaveError(null);
  }, []);

  const handleAiNameChange = useCallback((value: string) => {
    typed.current.aiName = value;
    setAiName(value);
    setDirty(true);
    setSaved(false);
    setSaveError(null);
  }, []);

  /**
   * Save the two names. `true` = the names on screen are written (the leave
   * guard then lets the person go); `false` = refused, or the fields changed
   * while the write was on its way.
   */
  const save = useCallback(async (): Promise<boolean> => {
    const sent = { userName, aiName };
    setSaving(true);
    setSaveError(null);
    try {
      // `profile:save` answers `true`, and REJECTS when it could not write.
      // The catch is what turns that into a sentence: without it the rejection
      // escaped the component, the button quietly went back to "Save", and the
      // only trace of a profile that was never written was in the console.
      await window.mnemo.profile.save({
        userName: sent.userName.trim() || undefined,
        ai: { name: sent.aiName.trim() || 'Mnemosyne' },
      });
      // The orb and the chat read the name once per window: the next one opened reads this one.
      forgetAssistantName();
      // Second pass, 2026-11-14 (profile-unsaved-lost): the answer cleared
      // « unsaved » whatever the fields held by then, so a letter typed while
      // the write was on its way was declared saved, and the leave guard let
      // the person go without it. Only the names that went are saved: newer
      // ones keep the page unsaved, and its Save button on.
      if (typed.current.userName !== sent.userName || typed.current.aiName !== sent.aiName) return false;
      setSaved(true);
      setDirty(false);
      // Reset saved indicator after 2s
      if (savedTimer.current) clearTimeout(savedTimer.current);
      savedTimer.current = setTimeout(() => setSaved(false), 2000);
      return true;
    } catch (err) {
      console.error('[ProfilePage] profile.save failed:', err);
      setSaveError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setSaving(false);
    }
  }, [userName, aiName]);

  // 2026-11-14 (profile-unsaved-lost): a name typed here and a click in the
  // rail left without a word, and the name was never written. The page now
  // declares its unsaved names, and the Settings container asks « save? »
  // before leaving. Called before the loading returns: hooks keep their order.
  useSettingsLeaveGuard(dirty, save);
  /** Enter in a field saves, as the button would; nothing while a save runs. */
  const saveOnEnter = useCallback(() => { if (dirty && !saving) void save(); }, [dirty, saving, save]);

  const [addressError, setAddressError] = useState<string | null>(null);
  const chooseAddress = useCallback(async (next: Register) => {
    const before = register;
    setRegister(next);
    setAddressError(null);
    try {
      await window.mnemo.profile.save({ address: next });
      setProfile(p => ({ ...(p ?? {}), address: next }));
    } catch (err) {
      // Not written: the screen goes back to what the profile holds.
      console.error('[ProfilePage] profile.save (address) failed:', err);
      setRegister(before);
      setAddressError(err instanceof Error ? err.message : String(err));
    }
  }, [register, setRegister]);
  const baseRegister = BASE_REGISTER[lang];

  if (loadState === 'loading') return <SettingsLoader label={t('common.loading')} />;
  if (loadState === 'error') {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '32px 0', fontSize: '13px', color: 'var(--text-muted)' }}>
        <span>{t('common.loadFailed')}</span>
      </div>
    );
  }

  const identityRoles = profile?.identity ?? [];
  const createdAt = profile?.createdAt
    ? new Date(profile.createdAt).toLocaleDateString(lang, { year: 'numeric', month: 'long', day: 'numeric' })
    : null;
  // The roles are stored as the onboarding's ids (`developer`, `student`…):
  // shown by their label. `t` answers a missing key with the key path itself,
  // never an empty string, so an id with no label falls back on the id.
  const roleLabel = (key: string) => {
    const path = `onboarding.identity.options.${key}.label`;
    const label = t(path as Parameters<typeof t>[0]);
    return label && label !== path ? label : key;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <SettingsPageHeader title={t('profile.title')} subtitle={t('profile.subtitle')} />

      <div style={settingsCardGrid}>
        <SettingsCard title={t('profile.card.names')}>
          <NameField
            label={t('profile.userName')}
            hint={t('profile.userNameHint')}
            value={userName}
            placeholder={t('profile.userNamePlaceholder')}
            maxLength={40}
            onChange={handleUserNameChange}
            onEnter={saveOnEnter}
          />
          <NameField
            label={t('profile.aiName')}
            hint={t('profile.aiNameHint')}
            value={aiName}
            placeholder="Mnemosyne"
            maxLength={30}
            onChange={handleAiNameChange}
            onEnter={saveOnEnter}
          />

          <button
            onClick={() => { void save(); }}
            disabled={!dirty || saving}
            style={{
              padding: '8px 18px', borderRadius: 8, fontSize: 12.5, fontWeight: 500, alignSelf: 'flex-start',
              background: dirty ? 'var(--accent-violet, #7c4dff)' : 'var(--bg-void, rgba(0,0,0,0.25))',
              color: dirty ? 'var(--text-on-accent, #fff)' : 'var(--text-muted)',
              border: dirty ? '1px solid transparent' : '1px solid var(--border-subtle)',
              cursor: dirty ? 'pointer' : 'default',
              transition: 'background 200ms ease-out',
            }}
          >
            {saving ? '…' : saved ? t('profile.saved') : t('profile.save')}
          </button>

          {baseRegister && (
            <AddressChoice shown={register ?? baseRegister} chosen={register} onChange={r => { void chooseAddress(r); }} />
          )}
          {addressError && (
            <div role="alert" style={{ fontSize: 11.5, lineHeight: 1.5, color: 'var(--accent-danger-text, #ff5555)' }}>
              ⚠ {t('common.saveFailed')} {addressError}
            </div>
          )}

          {saveError && (
            <div
              data-testid="profile-save-error"
              role="alert"
              style={{ fontSize: 11.5, lineHeight: 1.5, color: 'var(--accent-danger-text, #ff5555)' }}
            >
              ⚠ {t('common.saveFailed')} {saveError}
            </div>
          )}
        </SettingsCard>

        {/* The assistant's avatar, next to its name; it is made in the Avatar Studio (doc 181). */}
        <AvatarCard />

        {/* Walk the onboarding again on this install, settings kept (lib/onboardingTour). */}
        <SettingsCard title={t('onboardingTour.title')}>
          <div style={{ fontSize: 12, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
            {t('onboardingTour.reassure')}
          </div>
          {/* Only the main window listens for the tour (App); a press from a second screen's
              window would do nothing, so that window says where the button works instead. */}
          {isPrimaryShellWindow() ? (
            <button
              type="button"
              data-testid="profile-onboarding-tour"
              onClick={requestOnboardingTour}
              style={{
                alignSelf: 'flex-start', padding: '7px 14px', borderRadius: 8, cursor: 'pointer', fontSize: 12,
                background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
              }}
            >
              {t('onboardingTour.button')}
            </button>
          ) : (
            <div data-testid="profile-onboarding-tour-main-only" style={{ fontSize: 12, lineHeight: 1.5, color: 'var(--text-muted)' }}>
              {t('onboardingTour.mainScreenOnly')}
            </div>
          )}
        </SettingsCard>

        {(identityRoles.length > 0 || createdAt) && (
          <SettingsCard title={t('profile.card.usage')}>
            {identityRoles.length > 0 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {identityRoles.map((role, i) => (
                  <span key={role} style={{
                    padding: '4px 10px', borderRadius: 14, fontSize: 12, color: 'var(--text-secondary)',
                    background: 'var(--bg-void, rgba(0,0,0,0.18))', border: '1px solid var(--border-subtle)',
                  }}>
                    {/* --text-muted, not an opacity on top of it: stacking the two
                        on real text is what the contrast sweep took out everywhere
                        else (doc 59). */}
                    <span style={{ color: 'var(--text-muted)', fontSize: 10, marginRight: 4 }}>{i + 1}.</span>
                    {roleLabel(role)}
                  </span>
                ))}
              </div>
            )}
            {createdAt && (
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {t('profile.createdAt').replace('{date}', createdAt)}
              </div>
            )}
          </SettingsCard>
        )}
      </div>
    </div>
  );
}
