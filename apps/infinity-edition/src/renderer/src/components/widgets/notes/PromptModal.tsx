// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React, { useState } from 'react';
import { PromptState, PromptField } from './NotesAppTypes';
import { useI18n } from '../../../i18n/useI18n';

interface PromptModalProps {
  modalPrompt: PromptState;
}

const modalBtnCancelStyle: React.CSSProperties = {
  background: 'transparent',
  border: '1px solid var(--border-subtle, rgba(255,255,255,0.1))',
  borderRadius: '6px',
  color: 'var(--text-secondary)',
  fontSize: '13px',
  padding: '6px 12px',
  cursor: 'pointer',
  transition: 'all 120ms'
};

const modalBtnConfirmStyle: React.CSSProperties = {
  background: 'rgba(0, 122, 140, 0.1)',
  border: '1px solid var(--accent-info-text, #007a8c)',
  borderRadius: '6px',
  color: 'var(--accent-info-text, #007a8c)',
  fontSize: '13px',
  padding: '6px 12px',
  cursor: 'pointer',
  fontWeight: 500,
  transition: 'all 120ms'
};

const modalBtnConfirmRedStyle: React.CSSProperties = {
  background: 'rgba(244, 67, 54, 0.1)',
  border: '1px solid var(--accent-error, #f44336)',
  borderRadius: '6px',
  color: 'var(--accent-error, #f44336)',
  fontSize: '13px',
  padding: '6px 12px',
  cursor: 'pointer',
  fontWeight: 500,
  transition: 'all 120ms'
};

/**
 * PromptModal component to handle modal prompt UI.
 * Supporting database/disk deletion choices, item names, and dynamic red warning theme.
 */
export default function PromptModal({ modalPrompt }: PromptModalProps) {
  const { t } = useI18n();

  const [deleteFromDisk, setDeleteFromDisk] = useState(() => {
    return localStorage.getItem('mnemo:notes_delete_from_disk_checked') === 'true';
  });

  const handleCheckboxChange = (checked: boolean) => {
    setDeleteFromDisk(checked);
    localStorage.setItem('mnemo:notes_delete_from_disk_checked', String(checked));
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const values: Record<string, string> & { deleteFromDisk?: boolean } = {};
    modalPrompt.fields.forEach((f: PromptField) => {
      values[f.key] = (formData.get(f.key) as string) || '';
    });
    if (modalPrompt.isDeleteConfirmation) {
      values.deleteFromDisk = deleteFromDisk;
    }
    modalPrompt.resolve(values);
  };

  const isWarningActive = modalPrompt.isDeleteConfirmation && deleteFromDisk;

  return (
    <div style={{
      position: 'fixed',
      top: 0, left: 0, right: 0, bottom: 0,
      background: 'rgba(0, 0, 0, 0.4)',
      backdropFilter: 'blur(8px)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 99999,
    }}>
      <div style={{
        background: 'var(--bg-menu, #1e1e24)',
        border: isWarningActive
          ? '1px solid var(--accent-error, #f44336)'
          : '1px solid var(--border-subtle, rgba(255,255,255,0.08))',
        borderRadius: '12px',
        padding: '24px',
        width: '320px',
        boxShadow: isWarningActive
          ? '0 12px 40px rgba(244, 67, 54, 0.25)'
          : '0 12px 40px rgba(0,0,0,0.5)',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        transition: 'all 180ms ease'
      }}>
        <h3 style={{
          margin: 0,
          fontSize: '16px',
          fontWeight: 600,
          color: isWarningActive ? 'var(--accent-error, #f44336)' : 'var(--text-primary)'
        }}>
          {modalPrompt.title}
        </h3>

        {modalPrompt.description && (
          <div style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: '1.5' }}>
            {modalPrompt.description}
          </div>
        )}

        {modalPrompt.isDeleteConfirmation && modalPrompt.itemName && (
          <div style={{
            fontSize: '12px',
            color: 'var(--text-muted)',
            background: 'var(--bg-void, rgba(0,0,0,0.15))',
            padding: '6px 10px',
            borderRadius: '4px',
            borderLeft: isWarningActive
              ? '3px solid var(--accent-error, #f44336)'
              : '3px solid var(--accent-info-text, #007a8c)',
            transition: 'border-color 180ms ease'
          }}>
            {t('notes.deleteItemLabel').replace('{name}', modalPrompt.itemName)}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {modalPrompt.fields.map((f: PromptField, index: number) => (
            <div key={f.key} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                {f.label}
              </label>
              <input
                name={f.key}
                type={f.type}
                defaultValue={f.defaultValue}
                autoFocus={index === 0}
                style={{
                  background: 'var(--bg-void, rgba(0,0,0,0.2))',
                  border: '1px solid var(--border-subtle, rgba(255,255,255,0.1))',
                  borderRadius: '6px',
                  color: 'var(--text-primary)',
                  fontSize: '13px',
                  padding: '8px 12px',
                  outline: 'none',
                  fontFamily: 'inherit',
                  width: '100%',
                  boxSizing: 'border-box'
                }}
              />
            </div>
          ))}

          {modalPrompt.isDeleteConfirmation && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
              <input
                type="checkbox"
                id="delete-from-disk-checkbox"
                checked={deleteFromDisk}
                onChange={e => handleCheckboxChange(e.target.checked)}
                style={{ cursor: 'pointer', width: '15px', height: '15px', accentColor: 'var(--accent-error, #f44336)' }}
              />
              <label
                htmlFor="delete-from-disk-checkbox"
                style={{
                  fontSize: '12px',
                  color: isWarningActive ? 'var(--accent-error-text, #f88379)' : 'var(--text-secondary)',
                  cursor: 'pointer',
                  userSelect: 'none',
                  fontWeight: isWarningActive ? 500 : 'normal'
                }}
              >
                {t('notes.deleteFromDiskCheckbox')}
              </label>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '8px' }}>
            <button
              type="button"
              onClick={modalPrompt.reject}
              style={modalBtnCancelStyle}
            >
              {t('notes.cancel')}
            </button>
            <button
              type="submit"
              style={isWarningActive ? modalBtnConfirmRedStyle : modalBtnConfirmStyle}
            >
              {t('notes.confirm')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
