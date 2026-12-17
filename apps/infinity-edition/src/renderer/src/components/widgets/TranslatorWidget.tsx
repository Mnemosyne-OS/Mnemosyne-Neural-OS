// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TranslatorWidget — the shell around `useTranslator`: two language pickers,
 * an engine picker, a status bar, two text panes and the translate button.
 *
 * The hook was translated long before this envelope was (sweep G9): every
 * label here goes through `t()`, and the status bar reads in BOTH themes —
 * it used to paint a fixed white on a 9 %-alpha tint (white on white in the
 * light theme) and use `--accent-danger-text` as a BACKGROUND (pink with
 * white text in the dark one). Each state now pairs its `-bg` with its
 * `-text`, and TranslatorWidget.test.tsx refuses a fixed white in this file.
 */
import { type RefObject } from 'react';
import WidgetShell from './WidgetShell';
import { OPAQUE_PANEL_BG } from './widgetShellStyles';
import type { WidgetRect } from '../../utils/snapUtils';
import type { WidgetId } from '../canvas/SpatialCanvas';
import { useI18n } from '../../i18n/useI18n';
import { LANGUAGES } from './translator/translatorTypes';
import { useTranslator } from './translator/useTranslator';
import { CreditPacksWhen } from './wallet/CreditPacks';

interface Props {
  id: WidgetId;
  initialX: number;
  initialY: number;
  zIndex: number;
  canvasRef: RefObject<HTMLDivElement | null>;
  others: WidgetRect[];
  onFocus: () => void;
  onClose: () => void;
  onDragEnd: (x: number, y: number) => void;
  onResizeEnd: (w: number, h: number) => void;
  onGuide: (gx: number | null, gy: number | null) => void;
}

export default function TranslatorWidget({
  id,
  initialX,
  initialY,
  zIndex,
  canvasRef,
  others,
  onFocus,
  onClose,
  onDragEnd,
  onResizeEnd,
  onGuide,
}: Props) {
  const { t } = useI18n();
  const {
    sourceText, setSourceText,
    translatedText,
    sourceLang, setSourceLang,
    targetLang, setTargetLang,
    activeModel, installedModels,
    isTranslating, pipelineStage, isDragOver, error, success, creditRefused,
    handleModelChange, handleTranslate, handleImportFile, handleExportFile,
    handleSwapLanguages, handleDragOver, handleDragLeave, handleDrop,
    copyToClipboard, getCounts,
  } = useTranslator();

  // One tone per state, background AND text from the same family — never a
  // fixed white on a translucent tint (unreadable on the light theme), never
  // a text colour used as a background (unreadable on the dark one).
  const statusTone = error
    ? { background: 'var(--accent-danger-bg)', color: 'var(--accent-danger-text)' }
    : success
      ? { background: 'var(--accent-success-bg)', color: 'var(--accent-success-text)' }
      : { background: 'var(--accent-info-bg)', color: 'var(--accent-info-text)' };

  return (
    <WidgetShell
      id={id}
      initialX={initialX}
      initialY={initialY}
      zIndex={zIndex}
      canvasRef={canvasRef}
      others={others}
      onFocus={onFocus}
      onClose={onClose}
      onDragEnd={onDragEnd}
      onResizeEnd={onResizeEnd}
      onGuide={onGuide}
      icon="🌐"
      title={t('translatorTool.title')}
      initW={720}
      initH={540}
      minW={580}
      minH={420}
    >
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        background: 'var(--bg-void)',
        color: 'var(--text-primary)',
        fontFamily: 'var(--font-family)',
        fontSize: '13px',
      }}>
        {/* Top Control Bar */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          padding: '10px 14px',
          background: 'var(--bg-surface)',
          borderBottom: '1px solid var(--border-subtle)',
          flexWrap: 'wrap',
        }}>
          {/* Source Lang */}
          <select
            value={sourceLang}
            onChange={(e) => setSourceLang(e.target.value)}
            style={selectStyle}
          >
            <option value="auto">{t('translatorTool.autoDetect')}</option>
            {LANGUAGES.map(lang => (
              <option key={lang.code} value={lang.code}>{lang.name}</option>
            ))}
          </select>

          {/* Swap Button */}
          <button
            onClick={handleSwapLanguages}
            disabled={sourceLang === 'auto'}
            title={t('translatorTool.swapLanguages')}
            aria-label={t('translatorTool.swapLanguages')}
            style={{
              ...iconBtnStyle,
              opacity: sourceLang === 'auto' ? 0.3 : 1,
              cursor: sourceLang === 'auto' ? 'not-allowed' : 'pointer'
            }}
          >
            ⇄
          </button>

          {/* Target Lang */}
          <select
            value={targetLang}
            onChange={(e) => setTargetLang(e.target.value)}
            style={selectStyle}
          >
            {LANGUAGES.map(lang => (
              <option key={lang.code} value={lang.code}>{lang.name}</option>
            ))}
          </select>

          {/* Model Selection */}
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('translatorTool.engine')}</span>
            <select
              value={activeModel}
              onChange={(e) => handleModelChange(e.target.value)}
              style={{ ...selectStyle, maxWidth: '160px' }}
            >
              <option value="system">{t('translatorTool.systemDefault')}</option>
              <optgroup label={t('translatorTool.localModels')}>
                {installedModels.map(m => (
                  <option key={m.id} value={m.id}>{m.name || m.id}</option>
                ))}
              </optgroup>
              <optgroup label={t('translatorTool.cloudProviders')}>
                <option value="gemini-2.5-flash">Gemini 2.5 Flash</option>
                <option value="gemini-2.5-pro">Gemini 2.5 Pro</option>
                {/* Same catalogue ids as Settings — they are translated to real API
                    model names in one place (main/models/cloudModelIds). The ids this
                    list used to carry were its own invention ("llama-3.3-70b",
                    "mistral-large") and named no model any provider serves. */}
                <option value="gpt4o">GPT-4o (OpenAI)</option>
                <option value="gpt-4o-mini">GPT-4o Mini</option>
                <option value="claude">Claude Opus 5</option>
                <option value="groq">GPT-OSS 120B (Groq)</option>
                <option value="mistral">Mistral Large</option>
                <option value="grok">Grok 4.3 (xAI)</option>
                <option value="deepseek">DeepSeek V4 Flash</option>
              </optgroup>
            </select>
          </div>
        </div>

        {/* Status Messages */}
        {(error || success || pipelineStage) && (
          <div
            role="status"
            data-testid="translator-status"
            style={{
              padding: '6px 14px',
              fontSize: '11px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              ...statusTone,
              borderBottom: '1px solid var(--border-subtle)',
              fontWeight: 500,
            }}
          >
            {error && <span>⚠ {error}</span>}
            {success && <span>✓ {success}</span>}
            {!error && !success && pipelineStage && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span className="mnemo-spin" style={spinnerStyle}></span>
                <span>{pipelineStage}</span>
              </div>
            )}
          </div>
        )}

        {/* A translation refused for want of credit: the packs, right under its line. */}
        <CreditPacksWhen
          when={[error, creditRefused]}
          testId="translator-credit-packs"
          style={{ padding: '8px 14px', borderBottom: '1px solid var(--border-subtle)', background: 'var(--bg-surface)' }}
        />

        {/* Text Area Split Panels */}
        <div style={{
          display: 'flex',
          flex: 1,
          minHeight: 0,
          flexDirection: 'row',
        }}>
          {/* Source Text Box */}
          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              borderRight: '1px solid var(--border-subtle)',
              position: 'relative',
              background: isDragOver ? 'var(--bg-surface)' : 'transparent',
              transition: 'background 150ms ease',
            }}
          >
            {isDragOver && (
              <div style={dragOverlayStyle}>
                <div style={dragPromptStyle}>
                  <div style={{ fontSize: '24px' }}>📥</div>
                  <div>{t('translatorTool.dropHere')}</div>
                </div>
              </div>
            )}
            <textarea
              value={sourceText}
              onChange={(e) => setSourceText(e.target.value)}
              placeholder={t('translatorTool.sourcePlaceholder')}
              style={textareaStyle}
            />
            {/* Input Action Bar */}
            <div style={panelActionBarStyle}>
              <button onClick={handleImportFile} style={actionBtnStyle} title={t('translatorTool.importFileTitle')}>
                📁 {t('translatorTool.importFile')}
              </button>
              {sourceText && (
                <button onClick={() => setSourceText('')} style={{ ...actionBtnStyle, marginLeft: '6px' }}>
                  {t('translatorTool.clear')}
                </button>
              )}
              <span style={{ marginLeft: 'auto', fontSize: '10px', color: 'var(--text-muted)' }}>
                {getCounts(sourceText)}
              </span>
            </div>
          </div>

          {/* Translated Text Box */}
          <div style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            position: 'relative',
          }}>
            <textarea
              value={translatedText}
              readOnly
              placeholder={t('translatorTool.translatedPlaceholder')}
              style={{ ...textareaStyle, color: 'var(--text-primary)' }}
            />
            {/* Output Action Bar */}
            <div style={panelActionBarStyle}>
              {translatedText && (
                <>
                  <button onClick={() => copyToClipboard(translatedText)} style={actionBtnStyle}>
                    📋 {t('translatorTool.copy')}
                  </button>
                  <button onClick={handleExportFile} style={{ ...actionBtnStyle, marginLeft: '6px' }} title={t('translatorTool.exportFileTitle')}>
                    💾 {t('translatorTool.exportFile')}
                  </button>
                </>
              )}
              <span style={{ marginLeft: 'auto', fontSize: '10px', color: 'var(--text-muted)' }}>
                {getCounts(translatedText)}
              </span>
            </div>
          </div>
        </div>

        {/* Giant Translate Action Button */}
        <div style={{
          padding: '12px 14px',
          background: 'var(--bg-surface)',
          borderTop: '1px solid var(--border-subtle)',
          display: 'flex',
          justifyContent: 'flex-end',
        }}>
          <button
            onClick={handleTranslate}
            disabled={isTranslating || !sourceText.trim()}
            style={{
              ...translateBtnStyle,
              opacity: (isTranslating || !sourceText.trim()) ? 0.5 : 1,
              cursor: (isTranslating || !sourceText.trim()) ? 'not-allowed' : 'pointer',
            }}
          >
            {isTranslating ? t('translatorTool.stageTranslating') : t('translatorTool.translateContent')}
          </button>
        </div>
      </div>
    </WidgetShell>
  );
}

// ── Inline Styles ─────────────────────────────────────────────────────────────
// Every colour is a theme token (CONVENTIONS rule 12): the translucent white
// overlays this file used to hardcode vanished on the light theme.

const selectStyle: React.CSSProperties = {
  background: 'var(--bg-surface)',
  border: '1px solid var(--border-subtle)',
  borderRadius: '6px',
  color: 'var(--text-primary)',
  padding: '4px 8px',
  fontSize: '12px',
  fontFamily: 'var(--font-family)',
  outline: 'none',
  cursor: 'pointer',
};

const iconBtnStyle: React.CSSProperties = {
  background: 'var(--bg-surface)',
  border: '1px solid var(--border-subtle)',
  borderRadius: '6px',
  color: 'var(--text-primary)',
  width: '28px',
  height: '28px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontSize: '14px',
  cursor: 'pointer',
  outline: 'none',
};

const textareaStyle: React.CSSProperties = {
  flex: 1,
  background: 'transparent',
  border: 'none',
  resize: 'none',
  padding: '14px',
  color: 'var(--text-primary)',
  fontFamily: 'var(--font-family)',
  fontSize: '13px',
  lineHeight: '1.6',
  outline: 'none',
  overflowY: 'auto',
};

const panelActionBarStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  padding: '6px 12px',
  background: 'var(--bg-surface)',
  borderTop: '1px solid var(--border-subtle)',
};

const actionBtnStyle: React.CSSProperties = {
  background: 'var(--bg-surface-hover)',
  border: '1px solid var(--border-subtle)',
  borderRadius: '4px',
  color: 'var(--text-secondary)',
  padding: '3px 8px',
  fontSize: '11px',
  cursor: 'pointer',
  transition: 'all 120ms ease',
};

const translateBtnStyle: React.CSSProperties = {
  background: 'var(--active-bg)',
  border: '1px solid var(--active-border)',
  borderRadius: '8px',
  color: 'var(--text-primary)',
  padding: '8px 24px',
  fontSize: '13px',
  fontWeight: 500,
  boxShadow: '0 2px 8px rgba(0, 0, 0, 0.2)',
  transition: 'all 150ms ease',
};

const dragOverlayStyle: React.CSSProperties = {
  position: 'absolute',
  inset: 0,
  background: OPAQUE_PANEL_BG,
  backdropFilter: 'blur(4px)',
  zIndex: 100,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  pointerEvents: 'none',
};

const dragPromptStyle: React.CSSProperties = {
  border: '2px dashed var(--border-active)',
  borderRadius: '12px',
  padding: '30px',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: '12px',
  color: 'var(--text-primary)',
  fontWeight: 500,
  fontSize: '14px',
};

// The ring inherits the status bar's text colour (`currentColor`), so it is
// visible in both themes; the animation is the app-wide `.mnemo-spin` class —
// this file used to inject its own `@keyframes spin` into <head> at import.
const spinnerStyle: React.CSSProperties = {
  width: '12px',
  height: '12px',
  border: '2px solid var(--border-subtle)',
  borderTop: '2px solid currentColor',
  borderRadius: '50%',
  display: 'inline-block',
};
