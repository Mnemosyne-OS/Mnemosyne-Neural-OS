// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React, { useCallback, useState, useEffect, useRef } from 'react';
import katex from 'katex';
import { markdownToHtml, domToMarkdown, escapeHtml, sanitizeEditorHtml } from './NoteWysiwygParser';
import {
  getWysiwygSlashCommands,
  handleBlockShortcuts
} from './NoteWysiwygEditorHelpers';

/**
 * How long a burst of typing is coalesced before the note is re-serialised.
 * Short enough to be invisible, long enough that a fast typist pays for one
 * pass instead of one per character.
 */
const INPUT_COALESCE_MS = 120;

interface UseWysiwygEditorStateProps {
  markdown: string;
  setMarkdown: (md: string) => void;
  onSave: (content?: string) => void;
  onLinkClick: (name: string) => void;
  title: string;
  t: (key: string) => string;
}

export function useWysiwygEditorState({
  markdown,
  setMarkdown,
  onSave,
  onLinkClick,
  title,
  t
}: UseWysiwygEditorStateProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const [slashMenuOpen, setSlashMenuOpen] = useState(false);
  const [slashMenuPos, setSlashMenuPos] = useState({ top: 0, left: 0 });
  const [slashSelectedIndex, setSlashSelectedIndex] = useState(0);

  const commands = getWysiwygSlashCommands(t);

  /**
   * The DOM follows the Markdown whenever the two DISAGREE.
   *
   * On mount, and whenever something other than typing rewrites the text: a
   * translation that replaces the note, the annotations panel cutting a
   * highlight from the source, the same note rewritten by a detached window
   * or the chat archiver. This used to run on a title change ONLY, so all of
   * those reached the editor's copy of the text and never its screen — and the
   * next keystroke serialised the stale DOM straight back over them.
   *
   * Typing never resets: what the editor serialised is what comes back as
   * `markdown`, and the editor's OWN echo is recognised by VALUE (`syncedRef`)
   * and skipped.
   *
   * 🚨 By value, never by comparing the DOM to `markdown`: the serialisation
   * runs in a timer, React commits the render in a later task and flushes this
   * effect in a later one still. A keystroke landing between the two makes the
   * DOM newer than `markdown`, and a DOM-vs-markdown comparison read that as
   * "they disagree" and replaced the innerHTML with the OLDER text — the
   * character was lost and the caret jumped. A CJK composition in flight was
   * wiped the same way.
   *
   * While a coalesced serialisation is pending, or a composition is in
   * progress, an external rewrite is left alone: the DOM holds keystrokes that
   * nothing has read yet, and replacing it would lose them. The pending
   * serialisation then emits what the human typed — the text under the hand
   * wins over a rewrite that landed mid-keystroke.
   */
  const syncedRef = useRef<string | null>(null);
  const composingRef = useRef(false);
  const inputTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (markdown === syncedRef.current) return;   // the editor's own echo
    if (inputTimer.current !== null || composingRef.current) return;
    if (domToMarkdown(el) !== markdown) {
      el.innerHTML = sanitizeEditorHtml(markdownToHtml(markdown));
    }
    syncedRef.current = markdown;
  }, [markdown, title]);

  const handleEditorCompositionStart = useCallback(() => { composingRef.current = true; }, []);
  const handleEditorCompositionEnd = useCallback(() => { composingRef.current = false; }, []);

  // Close slash commands on an outside press.
  //
  // 🪤 pointerdown in CAPTURE, not click: the canvas pan calls preventDefault()
  // on its pointerdown, which suppresses the compatibility mouse events — click
  // included. So a press on the plane, the one place you press to dismiss this,
  // never reached the listener (doc 59 §6.8, same family as the 12 menus).
  useEffect(() => {
    const handleOutsideClick = (e: PointerEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('.slash-menu-container')) {
        setSlashMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleOutsideClick, true);
    return () => document.removeEventListener('pointerdown', handleOutsideClick, true);
  }, []);

  /**
   * Serialising the whole document is what a keystroke used to cost.
   *
   * `domToMarkdown` walks the entire note and rebuilds its Markdown; on a long
   * page that is milliseconds of work, per character, ahead of the re-render it
   * then triggers. Coalescing to one pass per burst of typing costs nothing —
   * nobody reads the Markdown between two keystrokes — and `flushWysiwygInput`
   * makes sure a save never sees a stale one.
   */
  const serializeNow = useCallback((): string | null => {
    if (!editorRef.current) return null;
    const md = domToMarkdown(editorRef.current);
    // What comes back as `markdown` after this is the editor's own echo.
    syncedRef.current = md;
    setMarkdown(md);
    return md;
  }, [setMarkdown]);

  const handleWysiwygInput = useCallback(() => {
    if (inputTimer.current) clearTimeout(inputTimer.current);
    inputTimer.current = setTimeout(() => {
      inputTimer.current = null;
      serializeNow();
    }, INPUT_COALESCE_MS);
  }, [serializeNow]);

  /**
   * Runs a pending serialisation right now — before a save, or on blur.
   *
   * @returns The Markdown it produced, so a save can write THAT rather than
   *          whatever copy the caller happens to hold
   */
  const flushWysiwygInput = useCallback((): string | null => {
    if (!inputTimer.current) return null;
    clearTimeout(inputTimer.current);
    inputTimer.current = null;
    return serializeNow();
  }, [serializeNow]);

  useEffect(() => () => {
    if (inputTimer.current) clearTimeout(inputTimer.current);
  }, []);

  const handleSlashMenuKeys = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSlashSelectedIndex(prev => (prev + 1) % commands.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSlashSelectedIndex(prev => (prev - 1 + commands.length) % commands.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const cmd = commands[slashSelectedIndex];
      if (cmd) {
        if (editorRef.current) cmd.action(editorRef.current);
        setSlashMenuOpen(false);
        handleWysiwygInput();
      }
    } else if (['Escape', ' ', 'Backspace'].includes(e.key)) {
      setSlashMenuOpen(false);
    }
  };

  const handleSpacebarShortcut = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const selection = window.getSelection();
    if (selection && selection.rangeCount > 0) {
      const range = selection.getRangeAt(0);
      const container = range.startContainer;
      if (container.nodeType === Node.TEXT_NODE) {
        const text = container.nodeValue || '';
        const offset = range.startOffset;
        const textBeforeCaret = text.substring(0, offset).trim();
        const shortcutHandled = handleBlockShortcuts(textBeforeCaret, container, selection, e);
        if (shortcutHandled) {
          handleWysiwygInput();
        }
      }
    }
  };

  const handleWysiwygKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === '/') {
      const selection = window.getSelection();
      if (selection && selection.rangeCount > 0) {
        const range = selection.getRangeAt(0);
        const rect = range.getBoundingClientRect();
        setSlashMenuPos({
          top: rect.bottom + window.scrollY,
          left: rect.left + window.scrollX
        });
        setSlashMenuOpen(true);
        setSlashSelectedIndex(0);
      }
      return;
    }

    if (slashMenuOpen) {
      handleSlashMenuKeys(e);
      return;
    }

    if (e.key === ' ') {
      handleSpacebarShortcut(e);
    }
  };

  const handleKatexEscapeAndEnter = (
    e: React.KeyboardEvent<HTMLDivElement>,
    editor: HTMLTextAreaElement | HTMLInputElement,
    isInline: boolean
  ) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      const origVal = editor.getAttribute('data-original-val');
      if (origVal !== null) {
        editor.value = origVal;
        const parent = editor.parentElement;
        if (parent) {
          parent.setAttribute('data-math', origVal);
          const rendered = parent.querySelector('.katex-rendered') as HTMLElement;
          if (rendered) {
            try {
              rendered.innerHTML = katex.renderToString(origVal, { displayMode: !isInline, throwOnError: false });
            } catch {
              rendered.innerHTML = `<span style="color: var(--accent-error, #f44336)">${isInline ? '$' : '$$'}${escapeHtml(origVal)}${isInline ? '$' : '$$'}</span>`;
            }
          }
        }
        handleWysiwygInput();
      }
      editor.blur();
    } else if (e.key === 'Enter') {
      if (isInline || e.ctrlKey || e.shiftKey) {
        e.preventDefault();
        editor.blur();
      }
    }
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.classList.contains('katex-editor')) {
      const editor = target as HTMLTextAreaElement | HTMLInputElement;
      const isInline = editor.tagName === 'INPUT';
      handleKatexEscapeAndEnter(e, editor, isInline);
      return;
    }
    
    handleWysiwygKeyDown(e);
  };

  const handleEditorInput = (e: React.FormEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.classList.contains('katex-editor')) {
      const editor = target as HTMLTextAreaElement | HTMLInputElement;
      if (editor.tagName === 'TEXTAREA') {
        editor.style.height = 'auto';
        editor.style.height = `${editor.scrollHeight}px`;
      }
      const parent = editor.parentElement;
      if (parent) {
        const val = editor.value;
        parent.setAttribute('data-math', val);
        const rendered = parent.querySelector('.katex-rendered') as HTMLElement;
        if (rendered) {
          const isInline = parent.classList.contains('obsidian-math-inline');
          try {
            rendered.innerHTML = katex.renderToString(val, { displayMode: !isInline, throwOnError: false });
          } catch {
            rendered.innerHTML = `<span style="color: var(--accent-error, #f44336)">${isInline ? '$' : '$$'}${escapeHtml(val)}${isInline ? '$' : '$$'}</span>`;
          }
        }
      }
    }
    handleWysiwygInput();
  };

  const handleEditorBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.classList.contains('katex-editor')) {
      const editor = target as HTMLTextAreaElement | HTMLInputElement;
      const parent = editor.parentElement;
      if (parent) {
        const rendered = parent.querySelector('.katex-rendered') as HTMLElement;
        if (rendered) {
          editor.style.display = 'none';
          rendered.style.display = parent.classList.contains('obsidian-math-inline') ? 'inline-block' : 'block';
        }
      }
    }
    // The save must not race the coalesced serialisation: flush first, and save
    // exactly what the flush produced.
    const flushed = flushWysiwygInput();
    onSave(flushed ?? undefined);
  };

  const handleMathBlockClick = (target: HTMLElement, e: React.MouseEvent<HTMLDivElement>) => {
    const mathBlock = target.closest('.obsidian-math');
    if (mathBlock && !target.classList.contains('katex-editor')) {
      const rendered = mathBlock.querySelector('.katex-rendered') as HTMLElement;
      const editor = mathBlock.querySelector('.katex-editor') as HTMLTextAreaElement;
      if (rendered && editor && editor.style.display === 'none') {
        rendered.style.display = 'none';
        editor.style.display = 'block';
        editor.setAttribute('data-original-val', editor.value);
        editor.style.height = 'auto';
        editor.style.height = `${editor.scrollHeight}px`;
        editor.focus();
        e.preventDefault();
        return true;
      }
    }
    return false;
  };

  const handleInlineMathClick = (target: HTMLElement, e: React.MouseEvent<HTMLDivElement>) => {
    const inlineMath = target.closest('.obsidian-math-inline');
    if (inlineMath && !target.classList.contains('katex-editor')) {
      const rendered = inlineMath.querySelector('.katex-rendered') as HTMLElement;
      const editor = inlineMath.querySelector('.katex-editor') as HTMLInputElement;
      if (rendered && editor && editor.style.display === 'none') {
        rendered.style.display = 'none';
        editor.style.display = 'inline-block';
        editor.setAttribute('data-original-val', editor.value);
        editor.focus();
        e.preventDefault();
        return true;
      }
    }
    return false;
  };

  const handleCheckboxClick = (target: HTMLElement) => {
    if (target.tagName === 'INPUT' && (target as HTMLInputElement).type === 'checkbox') {
      const checkbox = target as HTMLInputElement;
      const isChecked = checkbox.checked;
      
      const span = checkbox.nextElementSibling as HTMLElement | null;
      if (span) {
        span.style.textDecoration = isChecked ? 'line-through' : 'none';
        span.style.color = isChecked ? 'var(--text-muted)' : 'var(--text-primary)';
      }

      // Serialise NOW and save exactly that. This used to be a bare
      // `setTimeout(onSave, 100)` next to the 120 ms coalesced serialisation:
      // the save fired first, carried no content, and fell back to the tab's
      // copy — the note as it was BEFORE the click.
      const md = serializeNow();
      onSave(md ?? undefined);
      return true;
    }
    return false;
  };

  const handleWysiwygClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;

    if (handleMathBlockClick(target, e)) return;
    if (handleInlineMathClick(target, e)) return;

    if (target.classList.contains('wysiwyg-wikilink') || target.getAttribute('data-target') !== null) {
      const targetNote = target.getAttribute('data-target') || target.innerText.replace(/[\[\]]/g, '').trim();
      onLinkClick(targetNote);
      return;
    }

    if (handleCheckboxClick(target)) return;
  };

  return {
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
    flushWysiwygInput,
    commands
  };
}
