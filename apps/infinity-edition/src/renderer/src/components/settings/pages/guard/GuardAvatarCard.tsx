// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GuardAvatarCard — the avatar that watches, and how it reacts (doc 152
 * §21.2 to §21.4): which avatar, the Sentinel screen, the effect, the move, the
 * siren, and « Test the reaction », which shows the screen in this window for
 * a few seconds with nothing armed, recorded or sent.
 *
 * @module settings/pages/guard/GuardAvatarCard
 */
import { useI18n } from '../../../../i18n/useI18n';
import { HairlineToggle } from '../../../ui/HairlineToggle';
import { panelBtn, panelCard } from '../../panelStyles';
import { avatarDisplayName, useAvatarBook } from '../../../../theme/useAvatars';
import { useAssistantName } from '../../../../hooks/useAssistantName';
import { FaceThumbById } from '../../../widgets/avatarStudio/FaceThumb';
import { publishGuardSettings } from '../../../../lib/guard/guardState';
import { startPreview } from '../../../../lib/guard/guardReaction';
import { GUARD_EFFECTS, GUARD_EXPRESSIONS } from '../../../../../../shared/guard/guardModel';

const row: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, fontSize: 12, color: 'var(--text-secondary)', minWidth: 0 };
const chip = (on: boolean): React.CSSProperties => ({
  ...panelBtn,
  padding: '3px 10px',
  color: on ? 'var(--text-primary)' : 'var(--text-muted)',
  borderColor: on ? 'var(--accent)' : 'var(--border-subtle)',
});

function Label({ title, hint }: { title: string; hint?: string }) {
  return (
    <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <span>{title}</span>
      {hint && <span style={{ color: 'var(--text-muted)' }}>{hint}</span>}
    </span>
  );
}

/** Settings › Sentinel › Avatar: the watching avatar, the screens, the reaction, the test. */
export default function GuardAvatarCard({ settings, onSave, armed }: {
  settings: GuardSettings;
  onSave: (next: GuardSettings) => void;
  /** While armed the test is off: a window showing a real screen never plays a test. */
  armed: boolean;
}) {
  const { t } = useI18n();
  const [book] = useAvatarBook();
  const principal = useAssistantName();
  const s = settings;

  const test = () => {
    // The screen reads the settings this window published.
    publishGuardSettings(s);
    startPreview();
  };

  return (
    <div style={{ ...panelCard, display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="guard-avatar-card">
      <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0 }}>{t('guard.face.cardHint')}</p>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12, color: 'var(--text-secondary)' }}>
        <span>{t('guard.face.avatar')}</span>
        <div role="radiogroup" aria-label={t('guard.face.avatar')} style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }} data-testid="guard-avatar-pick">
          <button type="button" role="radio" aria-checked={s.avatarId === null} style={{ ...chip(s.avatarId === null), padding: '6px 10px' }}
            onClick={() => onSave({ ...s, avatarId: null })}>
            {t('guard.face.avatarDesktop')}
          </button>
          {book.avatars.map(a => {
            const on = s.avatarId === a.id;
            return (
              <button key={a.id} type="button" role="radio" aria-checked={on}
                style={{ ...chip(on), display: 'flex', alignItems: 'center', gap: 8, padding: '4px 10px 4px 4px' }}
                onClick={() => onSave({ ...s, avatarId: a.id })}>
                <FaceThumbById face={a.face.face} photoColors={a.face.colors === 'photo'} w={26} h={36} />
                {avatarDisplayName(a, book, principal) || t('guard.face.unnamed')}
              </button>
            );
          })}
        </div>
      </div>

      <div style={row}>
        <Label title={t('guard.face.screen')} hint={t('guard.face.screenHint')} />
        <HairlineToggle on={s.screen} onToggle={() => onSave({ ...s, screen: !s.screen })} />
      </div>

      <div style={row}>
        <Label title={t('guard.screens.allScreens')} hint={t('guard.screens.allScreensHint')} />
        <HairlineToggle on={s.allScreens} onToggle={() => onSave({ ...s, allScreens: !s.allScreens })} />
      </div>

      <div style={row}>
        <Label title={t('guard.face.effect')} />
        <span style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {GUARD_EFFECTS.map(e => (
            <button key={e} type="button" style={chip(s.effect === e)} aria-pressed={s.effect === e}
              onClick={() => onSave({ ...s, effect: e })}>
              {t(`guard.face.effectOpt.${e}`)}
            </button>
          ))}
        </span>
      </div>

      <div style={row}>
        <Label title={t('guard.face.expression')} />
        <span style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {GUARD_EXPRESSIONS.map(e => (
            <button key={e} type="button" style={chip(s.expression === e)} aria-pressed={s.expression === e}
              onClick={() => onSave({ ...s, expression: e })}>
              {t(`guard.face.expressionOpt.${e}`)}
            </button>
          ))}
        </span>
      </div>

      <div style={row}>
        <Label title={t('guard.face.siren')} hint={t('guard.face.sirenHint')} />
        <HairlineToggle on={s.siren} onToggle={() => onSave({ ...s, siren: !s.siren })} />
      </div>

      <div style={{ ...row, justifyContent: 'flex-start', borderTop: '1px solid var(--border-subtle)', paddingTop: 12 }}>
        <button type="button" style={panelBtn} disabled={armed} data-testid="guard-test-reaction" onClick={test}>
          {t('guard.face.test')}
        </button>
        <span style={{ color: 'var(--text-muted)', flex: '1 1 220px' }}>{t('guard.face.testHint')}</span>
      </div>
    </div>
  );
}
