// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GuardMessagesCard — what Sentinel says and shows to whoever is in the room
 * (doc 152 §5.3). A preset (serious, firm, fun) written in the app's language,
 * or the person's own words; each with a « Test » that plays the sentence with
 * the voice of Settings › Voice or opens the real alert window.
 *
 * Text fields keep a local draft and save on blur or Enter: one write per
 * change, never one per keystroke.
 *
 * @module settings/pages/guard/GuardMessagesCard
 */
import { useEffect, useState } from 'react';
import { useI18n } from '../../../../i18n/useI18n';
import { HairlineToggle } from '../../../ui/HairlineToggle';
import { panelBtn, panelCard, panelField } from '../../panelStyles';
import { useTextToSpeech } from '../../../widgets/chat/useTextToSpeech';
import { alertWords, announceSentence, type GuardAlertWords } from '../../../../lib/guard/guardMessages';
import GuardAlertModal from '../../../canvas/guard/GuardAlertModal';
import {
  ALERT_TEXT_MAX, ALERT_TITLE_MAX, ANNOUNCE_MAX, GUARD_MESSAGE_PRESETS,
} from '../../../../../../shared/guard/guardModel';

type Preset = GuardSettings['announcePreset'];

const row: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, fontSize: 12, color: 'var(--text-secondary)', minWidth: 0 };
const chip = (on: boolean): React.CSSProperties => ({
  ...panelBtn,
  padding: '3px 10px',
  color: on ? 'var(--text-primary)' : 'var(--text-muted)',
  borderColor: on ? 'var(--accent)' : 'var(--border-subtle)',
});

function PresetChips({ value, onPick }: { value: Preset; onPick: (p: Preset) => void }) {
  const { t } = useI18n();
  return (
    <span style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
      {GUARD_MESSAGE_PRESETS.map(p => (
        <button key={p} type="button" style={chip(value === p)} aria-pressed={value === p} onClick={() => onPick(p)}>
          {t(`guard.msg.preset.${p}`)}
        </button>
      ))}
    </span>
  );
}

/** A text field that saves on blur or Enter, never on each keystroke. */
function DraftField({ value, max, label, multiline, onCommit }: {
  value: string;
  max: number;
  label: string;
  multiline?: boolean;
  onCommit: (v: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = (): void => {
    if (draft !== value) onCommit(draft.slice(0, max));
  };
  const style: React.CSSProperties = { ...panelField, width: '100%', boxSizing: 'border-box' };
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-secondary)' }}>
      <span>{label}</span>
      {multiline ? (
        <textarea rows={2} maxLength={max} value={draft} style={{ ...style, resize: 'vertical' }}
          onChange={e => setDraft(e.target.value)} onBlur={commit} />
      ) : (
        <input type="text" maxLength={max} value={draft} style={style}
          onChange={e => setDraft(e.target.value)} onBlur={commit}
          onKeyDown={e => { if (e.key === 'Enter') commit(); }} />
      )}
    </label>
  );
}

export default function GuardMessagesCard({ settings, onSave }: {
  settings: GuardSettings;
  onSave: (next: GuardSettings) => void;
}) {
  const { t, lang } = useI18n();
  const tts = useTextToSpeech();
  const [preview, setPreview] = useState<GuardAlertWords | null>(null);
  const s = settings;

  return (
    <div style={{ ...panelCard, display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="guard-messages">
      <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0 }}>{t('guard.set.messagesNote')}</p>

      {/* The spoken sentence */}
      <div style={row}>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span>{t('guard.set.announce')}</span>
          <span style={{ color: 'var(--text-muted)' }}>{t('guard.set.announceHint')}</span>
        </span>
        <HairlineToggle on={s.announce} onToggle={() => onSave({ ...s, announce: !s.announce })} />
      </div>
      {s.announce && (
        <>
          <PresetChips value={s.announcePreset} onPick={p => onSave({ ...s, announcePreset: p })} />
          {s.announcePreset === 'custom' && (
            <DraftField value={s.announceText} max={ANNOUNCE_MAX} label={t('guard.set.announceText')}
              onCommit={v => onSave({ ...s, announceText: v })} />
          )}
          <div style={{ ...row, justifyContent: 'flex-start' }}>
            <span style={{ color: 'var(--text-primary)', fontStyle: 'italic' }}>{announceSentence(s, t)}</span>
            <button type="button" style={panelBtn} data-testid="guard-test-voice"
              onClick={() => tts.speak('guard-test', announceSentence(s, t), lang)}>
              {t('guard.set.test')}
            </button>
          </div>
        </>
      )}

      {/* The alert window */}
      <div style={{ ...row, borderTop: '1px solid var(--border-subtle)', paddingTop: 12 }}>
        <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span>{t('guard.set.alertModal')}</span>
          <span style={{ color: 'var(--text-muted)' }}>{t('guard.set.alertModalHint')}</span>
        </span>
        <HairlineToggle on={s.alertModal} onToggle={() => onSave({ ...s, alertModal: !s.alertModal })} />
      </div>
      {s.alertModal && (
        <>
          <PresetChips value={s.alertPreset} onPick={p => onSave({ ...s, alertPreset: p })} />
          {s.alertPreset === 'custom' && (
            <>
              <DraftField value={s.alertTitle} max={ALERT_TITLE_MAX} label={t('guard.set.alertTitle')}
                onCommit={v => onSave({ ...s, alertTitle: v })} />
              <DraftField value={s.alertText} max={ALERT_TEXT_MAX} label={t('guard.set.alertText')} multiline
                onCommit={v => onSave({ ...s, alertText: v })} />
            </>
          )}
          <div style={{ ...row, justifyContent: 'flex-start' }}>
            <button type="button" style={panelBtn} data-testid="guard-test-alert"
              onClick={() => setPreview(alertWords(s, t))}>
              {t('guard.set.test')}
            </button>
          </div>
        </>
      )}

      {preview && <GuardAlertModal title={preview.title} text={preview.text} onClose={() => setPreview(null)} />}
    </div>
  );
}
