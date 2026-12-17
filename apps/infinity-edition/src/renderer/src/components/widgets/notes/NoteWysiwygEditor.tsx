// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React, { useCallback, useState } from 'react';
import 'katex/dist/katex.min.css';
import { useI18n } from '../../../i18n/useI18n';
import SlashMenu from './SlashMenu';
import WysiwygToolbar from './WysiwygToolbar';
import { useWysiwygEditorState } from './useWysiwygEditorState';
import RemarkPopover from './RemarkPopover';
import HighlightPalette from './HighlightPalette';
import { useSelectionHighlight } from './useSelectionHighlight';
import {
  applyHighlight, clearHighlight, ensureHighlight, removeHighlight, selectContentsOf,
} from './highlightSelection';
import { HIGHLIGHT_COLORS, highlightClass, type HighlightColor } from './noteHighlights';

interface NoteWysiwygEditorProps {
  markdown: string;
  setMarkdown: (md: string) => void;
  /** Saves the note; the editor passes the text it just serialised. */
  onSave: (content?: string) => void;
  onLinkClick: (name: string) => void;
  title: string;
  /**
   * Set when the editor lives inside another surface (the Agenda's note
   * pane): no 600 px floor and no 120 px tail, so an empty note does not
   * scroll inside a pane already sized for it. The Notes app leaves it off.
   */
  embedded?: boolean;
}

const EDITOR_STYLES = `
  .toolbar-btn {
    background: transparent; border: none; color: var(--text-muted); cursor: pointer; padding: 6px;
    border-radius: 4px; display: flex; align-items: center; justify-content: center; transition: all 120ms;
    width: 26px; height: 26px; outline: none;
  }
  .toolbar-btn:hover { background: rgba(255, 255, 255, 0.08); color: var(--text-primary); }
  .toolbar-btn:active { background: rgba(255, 255, 255, 0.15); }

  /* LaTeX Block and Inline Math Premium Styling */
  .obsidian-math {
    text-align: center;
    margin: 16px 0;
    background: rgba(255, 255, 255, 0.015);
    padding: 14px;
    border-radius: 6px;
    position: relative;
    cursor: pointer;
    border: 1px solid rgba(255, 255, 255, 0.04);
    transition: all 180ms ease;
  }
  .obsidian-math:hover {
    background: rgba(255, 255, 255, 0.035);
    border-color: rgba(255, 255, 255, 0.12);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
  }
  .obsidian-math-inline {
    display: inline-block;
    cursor: pointer;
    background: rgba(255, 255, 255, 0.02);
    padding: 1px 5px;
    margin: 0 2px;
    border-radius: 4px;
    vertical-align: middle;
    border: 1px solid rgba(255, 255, 255, 0.03);
    transition: all 150ms ease;
  }
  .obsidian-math-inline:hover {
    background: rgba(255, 255, 255, 0.05);
    border-color: rgba(255, 255, 255, 0.15);
  }
  .katex-editor {
    width: 100%;
    background: rgba(0, 0, 0, 0.25) !important;
    color: var(--text-primary) !important;
    border: 1px solid var(--border-subtle) !important;
    border-radius: 4px;
    padding: 8px;
    font-family: 'Fira Code', 'Consolas', monospace;
    font-size: 13px;
    resize: vertical;
    outline: none;
    margin-top: 8px;
    transition: border-color 150ms;
  }
  .katex-editor:focus {
    border-color: var(--accent-info, #007a8c) !important;
    box-shadow: 0 0 0 1px var(--accent-info, #007a8c);
  }
  input.katex-editor {
    width: auto;
    display: inline-block;
    padding: 2px 6px;
    margin: 0 2px;
    vertical-align: middle;
    font-size: 12px;
  }
`;

export default function NoteWysiwygEditor({
  markdown,
  setMarkdown,
  onSave,
  onLinkClick,
  title,
  embedded = false,
}: NoteWysiwygEditorProps) {
  const { t } = useI18n();
  const {
    editorRef,
    slashMenuOpen,
    setSlashMenuOpen,
    slashMenuPos,
    slashSelectedIndex,
    handleEditorInput,
    handleEditorKeyDown,
    handleWysiwygClick,
    handleEditorBlur,
    handleEditorCompositionStart,
    handleEditorCompositionEnd,
    handleWysiwygInput,
    commands
  } = useWysiwygEditorState({
    markdown,
    setMarkdown,
    onSave,
    onLinkClick,
    title,
    t
  });

  // ── Remarks on highlights ───────────────────────────────────────────────────
  // The popover lives here rather than in the toolbar: it is opened from two
  // places (the toolbar's remark action, and a click on any highlight) and both
  // must land on the same one.
  const [remarkTarget, setRemarkTarget] = useState<
    { mark: HTMLElement; left: number; top: number; bottom: number } | null
  >(null);

  const openRemark = useCallback((mark: HTMLElement) => {
    const box = mark.getBoundingClientRect();
    // The whole box, not just its bottom: the panel decides which side of the
    // highlight it opens on, and needs both edges to do that.
    setRemarkTarget({ mark, left: box.left, top: box.top, bottom: box.bottom });
  }, []);

  const saveRemark = useCallback((remark: string) => {
    const target = remarkTarget;
    if (!target) return;
    // An empty remark REMOVES the attribute rather than storing "" — an empty
    // string would still render the dot and promise a note that is not there.
    if (remark) target.mark.setAttribute('data-remark', remark);
    else target.mark.removeAttribute('data-remark');
    setRemarkTarget(null);
    handleWysiwygInput();
    editorRef.current?.focus();
  }, [remarkTarget, handleWysiwygInput, editorRef]);

  // ── The colours, where the words are ────────────────────────────────────────
  const { anchor: selectionAnchor, dismiss: dismissBubble } = useSelectionHighlight(editorRef);

  const paintSelection = useCallback((color: HighlightColor) => {
    const mark = applyHighlight(color);
    if (!mark) { dismissBubble(); return; }
    handleWysiwygInput();
    // Keep the passage selected: the bubble stays on it, so a colour can be
    // changed or a remark added without hunting for the mark again.
    editorRef.current?.focus();
    selectContentsOf(mark);
  }, [handleWysiwygInput, dismissBubble, editorRef]);

  const eraseSelection = useCallback(() => {
    if (clearHighlight()) handleWysiwygInput();
    dismissBubble();
    editorRef.current?.focus();
  }, [handleWysiwygInput, dismissBubble, editorRef]);

  const remarkSelection = useCallback(() => {
    // Keeps the colour it already has — asking for a remark is not asking for
    // yellow, and repainting it meant choosing the colour twice.
    const mark = ensureHighlight('yellow');
    dismissBubble();
    if (!mark) return;
    handleWysiwygInput();
    openRemark(mark);
  }, [handleWysiwygInput, dismissBubble, openRemark]);

  /** Recolours the highlight the panel is open on, without touching its text. */
  const recolorTarget = useCallback((color: HighlightColor) => {
    const mark = remarkTarget?.mark;
    if (!mark) return;
    for (const c of HIGHLIGHT_COLORS) mark.classList.remove(highlightClass(c));
    mark.classList.add(highlightClass(color));
    handleWysiwygInput();
  }, [remarkTarget, handleWysiwygInput]);

  /** Takes the highlight off and closes the panel — there is nothing left to edit. */
  const removeTarget = useCallback(() => {
    const mark = remarkTarget?.mark;
    setRemarkTarget(null);
    if (!mark || !removeHighlight(mark)) return;
    handleWysiwygInput();
    editorRef.current?.focus();
  }, [remarkTarget, handleWysiwygInput, editorRef]);

  const handleClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const mark = (e.target as HTMLElement).closest?.('mark');
    if (mark instanceof HTMLElement) {
      openRemark(mark);
      return;
    }
    handleWysiwygClick(e);
  }, [openRemark, handleWysiwygClick]);

  return (
    <div style={{ display: 'flex', flex: 1, flexDirection: 'column', position: 'relative' }}>
      <style>{EDITOR_STYLES}</style>

      <WysiwygToolbar 
        editorRef={editorRef} 
        onSave={onSave} 
        handleWysiwygInput={handleWysiwygInput}
        onEditRemark={openRemark}
        t={t}
      />

      {/* Selection bubble — the palette, at the words. */}
      {selectionAnchor && !remarkTarget && (
        <HighlightPalette
          onPick={paintSelection}
          onClear={eraseSelection}
          onRemark={remarkSelection}
          placement={{
            position: 'fixed',
            left: selectionAnchor.left,
            top: selectionAnchor.top,
          }}
          t={t}
        />
      )}

      {remarkTarget && (
        <RemarkPopover
          mark={remarkTarget.mark}
          anchor={{ left: remarkTarget.left, top: remarkTarget.top, bottom: remarkTarget.bottom }}
          onSave={saveRemark}
          onRecolor={recolorTarget}
          onRemoveHighlight={removeTarget}
          onClose={() => setRemarkTarget(null)}
          t={t}
        />
      )}

      <SlashMenu
        open={slashMenuOpen}
        position={slashMenuPos}
        selectedIndex={slashSelectedIndex}
        commands={commands}
        t={t}
        onSelect={(cmd) => {
          if (editorRef.current) cmd.action(editorRef.current);
          setSlashMenuOpen(false);
          handleWysiwygInput();
        }}
      />

      <div
        ref={editorRef}
        contentEditable={true}
        onInput={handleEditorInput}
        onKeyDown={handleEditorKeyDown}
        onClick={handleClick}
        onBlur={handleEditorBlur}
        onCompositionStart={handleEditorCompositionStart}
        onCompositionEnd={handleEditorCompositionEnd}
        className="wysiwyg-editor"
        style={{
          fontSize: '15px',
          lineHeight: '1.65',
          color: 'var(--text-primary)',
          padding: embedded ? '12px 0' : '12px 0 120px 0',
          background: 'transparent',
          border: 'none',
          outline: 'none',
          minHeight: embedded ? 0 : '600px',
          flex: 1,
          cursor: 'text'
        }}
      />
    </div>
  );
}
