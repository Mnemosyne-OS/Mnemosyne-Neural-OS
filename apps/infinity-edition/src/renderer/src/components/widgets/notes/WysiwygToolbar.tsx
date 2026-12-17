// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React, { useState } from 'react';
import katex from 'katex';
import { 
  Bold, Italic, Underline, Strikethrough, 
  List, ListOrdered, CheckSquare, 
  Table, Link, Code, Undo, Redo,
  Highlighter, Quote, Sigma
} from 'lucide-react';
import { insertHtmlAtCaret } from './NoteWysiwygEditorHelpers';
import { escapeHtml } from './NoteWysiwygParser';
import HighlightPalette from './HighlightPalette';
import { applyHighlight, clearHighlight, ensureHighlight, selectContentsOf } from './highlightSelection';
import type { HighlightColor } from './noteHighlights';

interface WysiwygToolbarProps {
  editorRef: React.RefObject<HTMLDivElement>;
  onSave: () => void;
  handleWysiwygInput: () => void;
  /** Opens the remark editor on a highlight (the editor owns that popover). */
  onEditRemark: (mark: HTMLElement) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

export default function WysiwygToolbar({
  editorRef,
  handleWysiwygInput,
  onEditRemark,
  t
}: WysiwygToolbarProps) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const applyCommand = (e: React.MouseEvent, command: string, value: string = '') => {
    e.preventDefault();
    document.execCommand(command, false, value);
    handleWysiwygInput();
    editorRef.current?.focus();
  };

  const insert = (e: React.MouseEvent, html: string) => {
    e.preventDefault();
    insertHtmlAtCaret(html);
    handleWysiwygInput();
    editorRef.current?.focus();
  };

  const pickHighlight = (color: HighlightColor) => {
    const mark = applyHighlight(color);
    setPaletteOpen(false);
    editorRef.current?.focus();
    if (!mark) return;
    handleWysiwygInput();
    // Same as the selection bubble: the passage stays selected, so the next
    // gesture still has something to act on.
    selectContentsOf(mark);
  };

  const removeHighlight = () => {
    if (clearHighlight()) handleWysiwygInput();
    setPaletteOpen(false);
    editorRef.current?.focus();
  };

  /**
   * A remark needs something to be about: highlight the selection first, in the
   * default colour ONLY if it is not highlighted yet, then hand the mark to the
   * editor's remark popover.
   */
  const addRemark = () => {
    // Never repaints an existing highlight — see ensureHighlight.
    const mark = ensureHighlight('yellow');
    setPaletteOpen(false);
    if (!mark) return;
    handleWysiwygInput();
    onEditRemark(mark);
  };

  const insertCallout = (e: React.MouseEvent) => {
    const cleanTitle = t('notes.placeholderCalloutTitle').replace('💡 ', '');
    const calloutHtml = `
      <blockquote class="obsidian-callout" data-callout-type="NOTE" data-callout-title="${cleanTitle}" style="border-left: 4px solid var(--accent-info, #007a8c); background: rgba(0, 122, 140, 0.05); padding: 12px 16px; margin: 16px 0; border-radius: 4px;">
        <strong style="color: var(--accent-info, #007a8c); display: block; margin-bottom: 4px;">${t('notes.placeholderCalloutTitle')}</strong>
        <div>${t('notes.placeholderCalloutContent')}</div>
      </blockquote>
    `;
    insert(e, calloutHtml);
  };

  const insertMath = (e: React.MouseEvent) => {
    e.preventDefault();
    const initialMath = "E = mc^2";
    let renderedHtml = '';
    try {
      renderedHtml = katex.renderToString(initialMath, { displayMode: true, throwOnError: false });
    } catch {
      renderedHtml = `<span style="color: var(--accent-error, #f44336)">$$ ${initialMath} $$</span>`;
    }
    const mathHtml = `<div class="obsidian-math" data-math="${escapeHtml(initialMath)}" contenteditable="false">` +
      `<div class="katex-rendered">${renderedHtml}</div>` +
      `<textarea class="katex-editor" style="display: none;">${escapeHtml(initialMath)}</textarea>` +
      `</div>`;
    insert(e, mathHtml);
  };

  const tableHtml = `<table style="border-collapse: collapse; width: 100%; margin: 16px 0; border: 1px solid var(--border-subtle); min-width: 300px;"><thead style="background: rgba(255,255,255,0.04);"><tr style="border-bottom: 2px solid var(--border-subtle);"><th style="border: 1px solid var(--border-subtle); padding: 10px; font-weight: 600; text-align: left;">${t('notes.placeholderTableHeader1')}</th><th style="border: 1px solid var(--border-subtle); padding: 10px; font-weight: 600; text-align: left;">${t('notes.placeholderTableHeader2')}</th></tr></thead><tbody><tr style="border-bottom: 1px solid var(--border-subtle);"><td style="border: 1px solid var(--border-subtle); padding: 10px;">${t('notes.placeholderTableCell1')}</td><td style="border: 1px solid var(--border-subtle); padding: 10px;">${t('notes.placeholderTableCell2')}</td></tr><tr style="border-bottom: 1px solid var(--border-subtle);"><td style="border: 1px solid var(--border-subtle); padding: 10px;">${t('notes.placeholderTableCell3')}</td><td style="border: 1px solid var(--border-subtle); padding: 10px;">${t('notes.placeholderTableCell4')}</td></tr></tbody></table>`;
  const checklistHtml = `<ul class="wysiwyg-checklist" style="list-style: none; padding-left: 12px;"><li style="display: flex; align-items: center; gap: 8px; margin: 4px 0;"><input type="checkbox" style="cursor: pointer; width: 14px; height: 14px; accent-color: var(--accent-info-text, #007a8c);"/><span>${t('notes.placeholderTodoChecklist')}</span></li></ul>`;
  const linkHtml = `<span class="wysiwyg-wikilink" data-target="${t('notes.placeholderWikiLink')}" style="color: var(--accent-info-text, #007a8c); cursor: pointer; text-decoration: underline; font-weight: 500;">[[${t('notes.placeholderWikiLink')}]]</span>`;

  return (
    // role="toolbar": what it is, and how the Glass theme finds it (it sticks
    // over the scrolling note and needs its own blur, globals.css).
    <div role="toolbar" style={{
      display: 'flex', alignItems: 'center', gap: '4px', padding: '6px 12px',
      background: 'var(--bg-panel, #1c1c22)', border: '1px solid var(--border-subtle)',
      borderRadius: '8px', marginBottom: '12px', flexWrap: 'wrap', backdropFilter: 'blur(8px)',
      boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
      position: 'sticky', top: '-24px', zIndex: 100
    }}>
      <button onMouseDown={(e) => applyCommand(e, 'undo')} className="toolbar-btn" title={t('notes.tooltipUndo')}><Undo size={14} /></button>
      <button onMouseDown={(e) => applyCommand(e, 'redo')} className="toolbar-btn" title={t('notes.tooltipRedo')}><Redo size={14} /></button>
      <span style={{ width: '1px', height: '18px', background: 'var(--border-subtle)', margin: '0 6px' }} />
      <button onMouseDown={(e) => applyCommand(e, 'bold')} className="toolbar-btn" title={t('notes.tooltipBold')}><Bold size={14} /></button>
      <button onMouseDown={(e) => applyCommand(e, 'italic')} className="toolbar-btn" title={t('notes.tooltipItalic')}><Italic size={14} /></button>
      <button onMouseDown={(e) => applyCommand(e, 'underline')} className="toolbar-btn" title={t('notes.tooltipUnderline')}><Underline size={14} /></button>
      <button onMouseDown={(e) => applyCommand(e, 'strikeThrough')} className="toolbar-btn" title={t('notes.tooltipStrikethrough')}><Strikethrough size={14} /></button>
      <button onMouseDown={(e) => applyCommand(e, 'formatBlock', '<code>')} className="toolbar-btn" title={t('notes.tooltipCodeInline')}><Code size={14} /></button>
      <span style={{ position: 'relative', display: 'inline-flex' }}>
        <button
          onMouseDown={e => { e.preventDefault(); setPaletteOpen(o => !o); }}
          className={`toolbar-btn${paletteOpen ? ' active' : ''}`}
          title={t('notes.tooltipHighlight')}
          data-toolbar-action="highlight"
        >
          <Highlighter size={14} />
        </button>
        {paletteOpen && (
          <HighlightPalette onPick={pickHighlight} onClear={removeHighlight} onRemark={addRemark} t={t} />
        )}
      </span>
      <span style={{ width: '1px', height: '18px', background: 'var(--border-subtle)', margin: '0 6px' }} />
      <button onMouseDown={(e) => applyCommand(e, 'formatBlock', '<h1>')} className="toolbar-btn" title={t('notes.tooltipHeading1')} style={{ fontSize: '11px', fontWeight: 'bold' }}>H1</button>
      <button onMouseDown={(e) => applyCommand(e, 'formatBlock', '<h2>')} className="toolbar-btn" title={t('notes.tooltipHeading2')} style={{ fontSize: '11px', fontWeight: 'bold' }}>H2</button>
      <button onMouseDown={(e) => applyCommand(e, 'formatBlock', '<h3>')} className="toolbar-btn" title={t('notes.tooltipHeading3')} style={{ fontSize: '11px', fontWeight: 'bold' }}>H3</button>
      <span style={{ width: '1px', height: '18px', background: 'var(--border-subtle)', margin: '0 6px' }} />
      <button onMouseDown={(e) => applyCommand(e, 'insertUnorderedList')} className="toolbar-btn" title={t('notes.tooltipBulletList')}><List size={14} /></button>
      <button onMouseDown={(e) => applyCommand(e, 'insertOrderedList')} className="toolbar-btn" title={t('notes.tooltipNumberedList')}><ListOrdered size={14} /></button>
      <button onMouseDown={(e) => insert(e, checklistHtml)} className="toolbar-btn" title={t('notes.tooltipChecklist')}><CheckSquare size={14} /></button>
      <span style={{ width: '1px', height: '18px', background: 'var(--border-subtle)', margin: '0 6px' }} />
      <button onMouseDown={(e) => insert(e, tableHtml)} className="toolbar-btn" title={t('notes.tooltipTable')}><Table size={14} /></button>
      <button onMouseDown={(e) => insert(e, linkHtml)} className="toolbar-btn" title={t('notes.tooltipWikiLink')}><Link size={14} /></button>
      <button onMouseDown={insertCallout} className="toolbar-btn" title={t('notes.tooltipCallout')}><Quote size={14} /></button>
      <button onMouseDown={insertMath} className="toolbar-btn" title={t('notes.tooltipMath')}><Sigma size={14} /></button>
    </div>
  );
}
