// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoAddForm — the composer at the bottom of the todo widget: one line for the
 * task, a chevron that reveals the optional description and colour dot, and the
 * submit button that stays inert until there is text to submit.
 *
 * Lifted out of TodoWidget unchanged. The draft lives in the parent (it is
 * cleared when the task is created and read by the submit handler), so this
 * component is presentation plus the toggle for its own detail panel.
 */
import { Plus, ChevronDown } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { TASK_COLORS } from './todoShared';

export interface TodoAddFormProps {
  onSubmit: (e: React.FormEvent) => void;
  newTaskText: string;
  setNewTaskText: (v: string) => void;
  newTaskDescription: string;
  setNewTaskDescription: (v: string) => void;
  selectedColor: string;
  setSelectedColor: (v: string) => void;
  showDetailsForm: boolean;
  setShowDetailsForm: (v: boolean) => void;
  /** Localised name of the active tab, injected into the placeholder. */
  activeTabLabel: string;
  /**
   * There is nowhere to write yet (no workspace, or the file failed to load).
   *
   * The composer is disabled rather than hidden: a form that vanishes reads as
   * a broken widget, where a greyed one that still shows the placeholder reads
   * as "not yet" — and the message saying WHY is right above it.
   */
  disabled?: boolean;
}

export default function TodoAddForm({
  onSubmit, newTaskText, setNewTaskText, newTaskDescription, setNewTaskDescription,
  selectedColor, setSelectedColor, showDetailsForm, setShowDetailsForm, activeTabLabel,
  disabled = false,
}: TodoAddFormProps) {
  const { t } = useI18n();
  return (

      <form 
        onSubmit={onSubmit}
        style={{
          padding: '12px',
          borderTop: '1px solid var(--border-subtle)',
          background: 'var(--bg-input)',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px'
        }}
      >
        <div style={{ display: 'flex', gap: '8px' }}>
          <input
            type="text"
            value={newTaskText}
            disabled={disabled}
            onChange={e => setNewTaskText(e.target.value)}
            placeholder={t('todo.addPlaceholder').replace('{tab}', activeTabLabel)}
            style={{
              flex: 1,
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-subtle)',
              borderRadius: '6px',
              padding: '6px 10px',
              fontSize: '11px',
              color: 'var(--text-primary)',
              outline: 'none',
              transition: 'border-color 0.15s ease'
            }}
            onFocus={e => { e.currentTarget.style.borderColor = 'var(--accent)'; }}
            onBlur={e => { e.currentTarget.style.borderColor = 'var(--border-subtle)'; }}
          />
          
          <button
            type="button"
            onClick={() => setShowDetailsForm(!showDetailsForm)}
            title={t('todo.toggleDetails')}
            style={{
              background: showDetailsForm ? 'var(--active-bg)' : 'transparent',
              border: '1px solid var(--border-subtle)',
              color: showDetailsForm ? 'var(--text-primary)' : 'var(--text-muted)',
              borderRadius: '6px',
              width: '28px',
              height: '28px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              transition: 'all 0.15s ease'
            }}
          >
            <ChevronDown size={14} style={{ transform: showDetailsForm ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s ease' }} />
          </button>

          <button
            type="submit"
            disabled={disabled || !newTaskText.trim()}
            style={{
              background: newTaskText.trim() ? 'color-mix(in srgb, var(--accent) 15%, transparent)' : 'transparent',
              border: `1px solid ${newTaskText.trim() ? 'var(--accent)' : 'var(--active-bg)'}`,
              color: newTaskText.trim() ? 'var(--accent)' : 'var(--text-muted)',
              borderRadius: '6px',
              width: '28px',
              height: '28px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: newTaskText.trim() ? 'pointer' : 'default',
              transition: 'all 0.15s ease'
            }}
          >
            <Plus size={14} />
          </button>
        </div>

        {showDetailsForm && (
          <div 
            className="fade-in"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              padding: '8px',
              background: 'var(--hint-bg)',
              border: '1px solid var(--hint-border)',
              borderRadius: '6px'
            }}
          >
            {/* Description Input */}
            <input
              type="text"
              value={newTaskDescription}
              onChange={e => setNewTaskDescription(e.target.value)}
              placeholder={t('todo.descPlaceholder')}
              style={{
                background: 'var(--bg-input)',
                border: '1px solid var(--border-subtle)',
                borderRadius: '4px',
                padding: '5px 8px',
                fontSize: '10px',
                color: 'var(--text-primary)',
                outline: 'none'
              }}
            />

            {/* Color Selector */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px'
            }}>
              <span style={{ fontSize: '9px', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>{t('todo.colorLabel').toUpperCase()}</span>
              <div style={{ display: 'flex', gap: '6px' }}>
                {TASK_COLORS.map(c => {
                  const isSelected = selectedColor === c.value;
                  return (
                    <button
                      key={c.name}
                      type="button"
                      onClick={() => setSelectedColor(c.value)}
                      title={t(`todo.board.color.${c.name.toLowerCase()}`)}
                      aria-label={t(`todo.board.color.${c.name.toLowerCase()}`)}
                      style={{
                        width: '14px',
                        height: '14px',
                        borderRadius: '50%',
                        background: c.value || 'transparent',
                        border: isSelected 
                          ? '2px solid var(--text-primary)' 
                          : c.value 
                            ? '1px solid var(--border-active)' 
                            : '1px dashed var(--text-muted)',
                        cursor: 'pointer',
                        boxSizing: 'border-box',
                        padding: 0,
                        transform: isSelected ? 'scale(1.15)' : 'none',
                        transition: 'all 0.15s ease'
                      }}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </form>
  );
}
