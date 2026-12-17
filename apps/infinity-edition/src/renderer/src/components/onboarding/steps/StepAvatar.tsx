// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepAvatar — the onboarding's last step (doc 192 §16): the assistant gets a
 * name and a face, or keeps the brain. The name moved here from its own screen
 * (Tony, 30/10): it is given once she is set up, beside the face she will wear. The faces are on the stage around the brain
 * (OnboardingAvatar `finale`); on a window too narrow for the stage they are
 * in a grid here.
 *
 * Before a face, a word of prevention: the assistant will grow more realistic
 * with each update, and what that relationship is. The two words behind it
 * (uncanny valley, anthropomorphism) slide open on a click, and open by
 * themselves the first time a face is picked.
 *
 * @module components/onboarding/steps/StepAvatar
 */
import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { useAiFace } from '../../../theme/useAiFace';
import { useLicensed } from '../../../lib/useLicensed';
import { isAvatarStudioAfterOnboarding, setAvatarStudioAfterOnboarding } from '../../../lib/avatarStudioAfterOnboarding';
import AvatarFaceTile from '../AvatarFaceTile';
import { AVATAR_FAMILIES } from '../avatarFamilies';
import type { OnboardingProfile } from '../Onboarding';

interface Props {
  onNext: (data: Partial<OnboardingProfile>) => void;
  /** The stage beside the step shows the faces; false = they are drawn here. */
  onStage: boolean;
  /** The name given before (coming back, or an agent's plan). */
  initialName?: string;
  /** What she calls the person, given before (coming back, an agent's plan, the tour). */
  initialUserName?: string;
  /** The last step of this track: the button wakes the assistant up. False when the enterprise handover follows. */
  last?: boolean;
}

const DEFAULT_NAME = 'Mnemosyne';
const MAX_NAME = 32;

export default function StepAvatar({ onNext, onStage, initialName, initialUserName, last = true }: Props) {
  const { t } = useI18n();
  const [face, setFace] = useAiFace();
  const licensed = useLicensed();
  const [createAsked, setCreateAsked] = useState(isAvatarStudioAfterOnboarding);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(initialName && initialName !== DEFAULT_NAME ? initialName : '');
  const shownName = name.trim() || DEFAULT_NAME;
  const [userName, setUserName] = useState(initialUserName ?? '');
  // The last step's onNext resolves to the async finalize: one click, one finalize.
  const [finishing, setFinishing] = useState(false);

  const firstFace = useRef(face.face);
  useEffect(() => {
    if (face.face !== 'none' && face.face !== firstFace.current) setOpen(true);
  }, [face.face]);

  const pick = (id: string) => setFace({ face: (face.face === id ? 'none' : id) as typeof face.face });
  const finish = () => {
    if (finishing) return;
    setFinishing(true);
    onNext({ aiName: shownName, userName: userName.trim() || undefined });
  };

  const p = { margin: 0, fontSize: 12.5, lineHeight: 1.6, color: 'var(--text-secondary)' } as const;
  const defTitle = { margin: '0 0 4px', fontSize: 12.5, fontWeight: 650, color: 'var(--text-primary)' } as const;

  return (
    <div data-testid="onboarding-step-avatar" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.18em', textTransform: 'uppercase', color: 'var(--accent)' }}>
          {t('onboarding.finale.eyebrow')}
        </div>
        <h2 style={{ margin: '6px 0 0', fontSize: 22, fontWeight: 650, color: 'var(--text-primary)' }}>{t('onboarding.finale.title')}</h2>
        <p style={{ ...p, marginTop: 8 }}>{onStage ? t('onboarding.finale.intro') : t('onboarding.finale.introGrid')}</p>
      </div>

      {/* Her name, first: the face is chosen for someone who has one. */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <label htmlFor="onboarding-ai-name" style={{ fontSize: 13, fontWeight: 650, color: 'var(--text-primary)' }}>{t('aiName.title')}</label>
        <input
          id="onboarding-ai-name"
          data-testid="onboarding-ai-name"
          value={name}
          maxLength={MAX_NAME}
          placeholder={DEFAULT_NAME}
          onChange={e => setName(e.target.value)}
          style={{ padding: '9px 12px', borderRadius: 8, fontSize: 14, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)', outline: 'none' }}
        />
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('aiName.default_hint').replace('{name}', DEFAULT_NAME)}</span>
        <span style={{ fontSize: 12, fontStyle: 'italic', color: 'var(--text-secondary)' }}>« {t('aiName.preview_greeting').replace('{name}', shownName)} »</span>
      </div>

      {/* And what she calls the person: the chat and voice prompts read `userName`. */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <label htmlFor="onboarding-user-name" style={{ fontSize: 13, fontWeight: 650, color: 'var(--text-primary)' }}>{t('aiName.userNameTitle').replace('{name}', shownName)}</label>
        <input
          id="onboarding-user-name"
          data-testid="onboarding-user-name"
          value={userName}
          maxLength={MAX_NAME}
          placeholder={t('profile.userNamePlaceholder')}
          onChange={e => setUserName(e.target.value)}
          style={{ padding: '9px 12px', borderRadius: 8, fontSize: 14, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)', outline: 'none' }}
        />
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('aiName.userNameHint')}</span>
      </div>

      {!onStage && (
        <div role="radiogroup" aria-label={t('onboarding.finale.ringLabel')} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {AVATAR_FAMILIES.map(fam => (
            <div key={fam.id}>
              <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.16em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 6 }}>
                {t(`onboarding.finale.family.${fam.id}` as Parameters<typeof t>[0])}
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {fam.faces.map(id => (
                  <AvatarFaceTile key={id} id={id} label={t(`profile.face.${id}` as Parameters<typeof t>[0])} on={face.face === id} photo={face.colors === 'photo'} onPick={pick} w={38} h={54} />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <button
        type="button"
        aria-pressed={face.face === 'none'}
        onClick={() => setFace({ face: 'none' })}
        style={{
          alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 8, padding: '7px 14px', borderRadius: 999, cursor: 'pointer',
          fontSize: 12, fontWeight: 600, color: 'var(--text-primary)',
          background: face.face === 'none' ? 'var(--accent-soft)' : 'var(--bg-surface)',
          border: `1px solid ${face.face === 'none' ? 'var(--accent)' : 'var(--border-subtle)'}`,
        }}
      >
        <span aria-hidden style={{ color: 'var(--accent)' }}>◈</span>{t('onboarding.finale.keepBrain')}
      </button>

      {/* The prevention, always in view; the two words behind it slide open. */}
      <div data-testid="onboarding-avatar-notice" style={{ padding: '14px 16px', borderRadius: 12, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>{t('onboarding.finale.noticeTitle')}</div>
        <p style={p}>{t('onboarding.finale.notice')}</p>
        <p style={p}>{t('onboarding.finale.relation')}</p>
        <p style={{ ...p, color: 'var(--text-muted)', fontSize: 12 }}>{t('onboarding.finale.relationHelp')}</p>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(o => !o)}
          style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 6, padding: 0, background: 'none', border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 600, color: 'var(--accent)' }}
        >
          {t('onboarding.finale.whatToggle')}
          <ChevronDown size={14} aria-hidden style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 300ms ease' }} />
        </button>
        <div style={{ display: 'grid', gridTemplateRows: open ? '1fr' : '0fr', transition: 'grid-template-rows 400ms cubic-bezier(0.16, 1, 0.3, 1)' }}>
          <div style={{ overflow: 'hidden' }} aria-hidden={!open}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 4 }}>
              <div>
                <p style={defTitle}>{t('onboarding.finale.uncannyTitle')}</p>
                <p style={p}>{t('onboarding.finale.uncanny')}</p>
              </div>
              <div>
                <p style={defTitle}>{t('onboarding.finale.anthroTitle')}</p>
                <p style={p}>{t('onboarding.finale.anthro')}</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* A face of one's own takes a license (doc 180 §12) and the Avatar Studio,
          a board window: asked here, opened when the board exists. */}
      <button
        type="button"
        data-testid="onboarding-avatar-create"
        aria-pressed={createAsked}
        onClick={() => { const next = !createAsked; setAvatarStudioAfterOnboarding(next); setCreateAsked(next); }}
        style={{
          display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2, textAlign: 'left',
          padding: '10px 14px', borderRadius: 10, cursor: 'pointer',
          background: createAsked ? 'var(--accent-soft)' : 'var(--bg-surface)',
          border: `1px solid ${createAsked ? 'var(--accent)' : 'var(--border-subtle)'}`,
          color: 'var(--text-primary)',
        }}
      >
        <span style={{ fontSize: 12.5, fontWeight: 600 }}>{licensed === false ? '🔒 ' : ''}{t('onboarding.avatar.createOwn')}</span>
        <span style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.4 }}>
          {createAsked ? t('onboarding.avatar.createOwnAsked') : t('onboarding.avatar.createOwnSub')}
        </span>
      </button>

      <button
        type="button"
        data-testid="onboarding-avatar-finish"
        onClick={finish}
        disabled={finishing}
        style={{
          alignSelf: 'flex-start', padding: '10px 20px', borderRadius: 8, cursor: finishing ? 'wait' : 'pointer',
          fontSize: 13, fontWeight: 600, background: 'var(--accent)', border: 'none', color: 'var(--bg-void)',
        }}
      >
        {last ? t('onboarding.finale.awaken', { name: shownName }) : t('onboarding.continue')}
      </button>
    </div>
  );
}
