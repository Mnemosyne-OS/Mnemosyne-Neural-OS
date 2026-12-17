// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SkillBuilder — editor for one declarative skill (title, description, inputs, steps).
 *
 * Presentational + controlled: the parent (SkillsWidget) owns the draft and
 * persists it. Each textual field supports `{{inputs.x}}` / `{{steps.0.content}}`
 * templating, resolved by the main-process engine at run time.
 */
import { useI18n } from '../../i18n/useI18n';
import type { DeclarativeSkill, SkillStep, SkillInput } from './skillTypes';

type StepType = SkillStep['type'];

interface VaultOpt { id: string; name: string }

interface SkillBuilderProps {
  draft: DeclarativeSkill;
  vaults: VaultOpt[];
  onChange: (next: DeclarativeSkill) => void;
  onSave: () => void;
  onCancel: () => void;
}

const STEP_TYPES: StepType[] = ['fetch_url', 'synthesize', 'write_note'];

const field: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', background: 'var(--bg-void, rgba(0,0,0,0.2))',
  border: '1px solid var(--border-subtle)', borderRadius: 6, color: 'var(--text-primary)',
  fontSize: 12, padding: '6px 8px', outline: 'none', fontFamily: 'inherit',
};
const lbl: React.CSSProperties = {
  fontSize: 10, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em',
};
const card: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: 6, padding: 8, borderRadius: 8,
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
};
const ghostBtn: React.CSSProperties = {
  background: 'transparent', border: '1px solid var(--border-subtle)', borderRadius: 6,
  color: 'var(--text-secondary)', fontSize: 11, padding: '4px 8px', cursor: 'pointer',
};

export default function SkillBuilder({ draft, vaults, onChange, onSave, onCancel }: SkillBuilderProps) {
  const { t } = useI18n();

  const setField = <K extends keyof DeclarativeSkill>(k: K, v: DeclarativeSkill[K]) => onChange({ ...draft, [k]: v });

  const setStep = (i: number, patch: Partial<SkillStep>) =>
    setField('steps', draft.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const addStep = () => setField('steps', [...draft.steps, { type: 'synthesize', prompt: '' }]);
  const removeStep = (i: number) => setField('steps', draft.steps.filter((_, j) => j !== i));

  const setInput = (i: number, patch: Partial<SkillInput>) =>
    setField('inputs', draft.inputs.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const addInput = () => setField('inputs', [...draft.inputs, { key: '', label: '', type: 'string' }]);
  const removeInput = (i: number) => setField('inputs', draft.inputs.filter((_, j) => j !== i));

  const stepLabel = (type: StepType) =>
    type === 'fetch_url' ? t('skills.stepFetch') : type === 'synthesize' ? t('skills.stepSynthesize') : t('skills.stepWriteNote');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div>
        <div style={lbl}>{t('skills.fieldTitle')}</div>
        <input style={field} value={draft.title} onChange={e => setField('title', e.target.value)} />
      </div>
      <div>
        <div style={lbl}>{t('skills.fieldDescription')}</div>
        <input style={field} value={draft.description} onChange={e => setField('description', e.target.value)} />
      </div>

      {/* Inputs */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={lbl}>{t('skills.inputs')}</span>
        <button style={ghostBtn} onClick={addInput}>+ {t('skills.addInput')}</button>
      </div>
      {draft.inputs.map((inp, i) => (
        <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <input style={{ ...field, flex: 1 }} placeholder={t('skills.placeholderKey')} value={inp.key} onChange={e => setInput(i, { key: e.target.value.replace(/[^\w]/g, '') })} />
          <input style={{ ...field, flex: 2 }} placeholder={t('skills.fieldLabel')} value={inp.label} onChange={e => setInput(i, { label: e.target.value })} />
          <button style={ghostBtn} onClick={() => removeInput(i)}>✕</button>
        </div>
      ))}

      {/* Steps */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={lbl}>{t('skills.steps')}</span>
        <button style={ghostBtn} onClick={addStep}>+ {t('skills.addStep')}</button>
      </div>
      <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{t('skills.templateHint')}</div>

      {draft.steps.map((step, i) => (
        <div key={i} style={card}>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)' }}>{i + 1}</span>
            <select style={{ ...field, flex: 1 }} value={step.type} onChange={e => setStep(i, { type: e.target.value as StepType })}>
              {STEP_TYPES.map(tp => <option key={tp} value={tp}>{stepLabel(tp)}</option>)}
            </select>
            <input style={{ ...field, flex: 1 }} placeholder={t('skills.fieldAs')} value={step.as ?? ''} onChange={e => setStep(i, { as: e.target.value.replace(/[^\w]/g, '') })} />
            <button style={ghostBtn} onClick={() => removeStep(i)}>✕</button>
          </div>

          {step.type === 'fetch_url' && (
            <input style={field} placeholder={t('skills.placeholderUrl')} value={step.url ?? ''} onChange={e => setStep(i, { url: e.target.value })} />
          )}

          {step.type === 'synthesize' && (
            <textarea style={{ ...field, minHeight: 60, resize: 'vertical' }} placeholder={t('skills.fieldPrompt')} value={step.prompt ?? ''} onChange={e => setStep(i, { prompt: e.target.value })} />
          )}

          {step.type === 'write_note' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <select style={field} value={step.vaultId ?? ''} onChange={e => setStep(i, { vaultId: e.target.value })}>
                <option value="">{t('skills.fieldVault')}…</option>
                {vaults.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
              <div style={{ display: 'flex', gap: 6 }}>
                <input style={{ ...field, flex: 1 }} placeholder={t('skills.fieldSubdir')} value={step.subdir ?? ''} onChange={e => setStep(i, { subdir: e.target.value })} />
                <input style={{ ...field, flex: 1 }} placeholder={t('skills.fieldFilename')} value={step.filename ?? ''} onChange={e => setStep(i, { filename: e.target.value })} />
              </div>
              <textarea style={{ ...field, minHeight: 50, resize: 'vertical' }} placeholder={t('skills.placeholderContent')} value={step.content ?? ''} onChange={e => setStep(i, { content: e.target.value })} />
            </div>
          )}
        </div>
      ))}

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
        <button style={ghostBtn} onClick={onCancel}>{t('skills.cancel')}</button>
        <button
          style={{ ...ghostBtn, background: 'color-mix(in srgb, var(--accent-violet, #7c4dff) 15%, transparent)', borderColor: 'var(--accent)', color: 'var(--text-primary)' }}
          onClick={onSave}
          disabled={!draft.title.trim() || draft.steps.length === 0}
        >{t('skills.save')}</button>
      </div>
    </div>
  );
}
