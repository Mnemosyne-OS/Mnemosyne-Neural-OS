// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React, { useMemo, useState, useEffect, useRef } from 'react';
import { EditorProps } from './NotesAppTypes';
import { getOutgoingLinks } from './NotesAppUtils';
import NoteEditorToolbar from './NoteEditorToolbar';
import NoteEditorProperties from './NoteEditorProperties';
import NoteEditorInspector from './NoteEditorInspector';
import NoteWysiwygEditor from './NoteWysiwygEditor';
import { useI18n } from '../../../i18n/useI18n';
import { extractHighlights, findHighlightElement, stripHighlightSyntax, withoutHighlight } from './noteHighlights';
import { removeHighlight } from './highlightSelection';
import { domToMarkdown } from './NoteWysiwygParser';
import { centerInScrollParent } from '../../../lib/scrollToElement';

interface PremiumEditorProps extends EditorProps {
  path?: string;
  onDeleteNote?: () => void;
  notesDir?: string | null;
  /**
   * False when nobody scanned the tree for backlinks — a window holding one
   * note on its own has no tree to walk. See NoteLinksTab.backlinksKnown.
   */
  backlinksKnown?: boolean;
  /**
   * Pull this note out into a window of its own.
   *
   * 🚨 Handed the editor's LIVE text, not the tab's copy. The tab is up to one
   * debounce (a second) behind whatever is on screen, and the note is about to
   * be written by a different window — a handover of the stale copy loses
   * exactly the sentence that was being typed when the button was pressed.
   *
   * Absent inside the detached window itself: there is nothing to detach from.
   */
  onDetach?: (markdown: string) => void;
  /**
   * False when the window is too narrow to hold the inspector AND a writing
   * column (notesLayout).
   *
   * 🚨 It hides the panel, it does NOT change `mnemo:notes_show_inspector`.
   * Writing the preference away would make a transient width look, next
   * session, like the human having closed the inspector themselves.
   */
  inspectorAllowed?: boolean;
  /** Horizontal padding of the writing column, px per side. */
  contentPad?: number;
  /**
   * Move this note into a folder — the folder decides the vault. Handed the
   * editor's LIVE text so the save before the move writes what is on screen.
   * Absent where there is no explorer (the detached window).
   */
  onMoveToFolder?: (destFolder: string, live: string) => Promise<string | null>;
  /**
   * The title field was left: save the editor's LIVE text, then give the file
   * the title's name. Absent where there is no explorer (the detached window),
   * where leaving the title only saves.
   */
  onTitleCommit?: (title: string, live: string) => Promise<void>;
}

/**
 * Premium Obsidian-realistic markdown note editor component.
 * Features a minimalist breadcrumb header, mode toggle between reading and editing,
 * auto-saving on blur and debounce, slash commands, and inline properties editing.
 * 
 * @param props - The editor properties
 */
export default function NoteEditor({
  title, spine, tags, markdown, isEditing, saveStatus, tagInput,
  setTitle, setSpine, setMarkdown, setTagInput, addTag, removeTag,
  setIsEditing, onSave, onLinkClick,
  backlinks = [], semanticResonance = [], semanticMapEmpty = false,
  semanticMapLoading = false,
  isSplitActive = false, onToggleSplit, openNote,
  path, onDeleteNote, notesDir, backlinksKnown = true, onDetach,
  inspectorAllowed = true, contentPad = 40, onMoveToFolder, onTitleCommit,
}: PremiumEditorProps) {
  
  const { t } = useI18n();
  
  const [showInspector, setShowInspector] = useState<boolean>(() => {
    const stored = localStorage.getItem('mnemo:notes_show_inspector');
    return stored !== null ? stored === 'true' : true;
  });
  const [inspectorTab, setInspectorTab] = useState<'properties' | 'outline' | 'links' | 'resonance' | 'annotations'>(() => {
    const stored = localStorage.getItem('mnemo:notes_inspector_tab');
    return (stored === 'properties' || stored === 'outline' || stored === 'links'
      || stored === 'resonance' || stored === 'annotations') ? stored : 'properties';
  });
  const [showYAMLProperties, setShowYAMLProperties] = useState<boolean>(true);

  useEffect(() => {
    localStorage.setItem('mnemo:notes_show_inspector', String(showInspector));
  }, [showInspector]);

  useEffect(() => {
    localStorage.setItem('mnemo:notes_inspector_tab', inspectorTab);
  }, [inspectorTab]);
  
  /*
   * What is actually drawn: what the human asked for, AND room for it. The two
   * are separate on purpose — `showInspector` is the preference and survives a
   * narrow window; this is the presentation.
   */
  const inspectorOn = showInspector && inspectorAllowed;

  // Local markdown buffer for fast typing, debounced save
  const [localMarkdown, setLocalMarkdown] = useState(markdown);

  // No rawTextareaRef needed in WYSIWYG
  const editorContainerRef = useRef<HTMLDivElement>(null);

  // Sync buffer with external markdown changes (an external rewrite of this
  // note; switching notes remounts — the workspace keys the editor by tab).
  // Not on `title`: a title keystroke used to reset the local text to the
  // tab's copy, which during typing is up to a debounce behind.
  useEffect(() => {
    setLocalMarkdown(markdown);
  }, [markdown]);

  /**
   * The last edit must survive the tab closing.
   *
   * Typing is local for up to a second before the debounce carries it out. Close
   * the tab inside that second — the ×, "close all", switching notes — and that
   * second of writing was gone, without even a prompt: the tab is not marked
   * dirty until the debounce has run either. Whatever unmounts this editor, what
   * it holds goes to disk first.
   */
  const pendingRef = useRef<{ md: string; dirty: boolean }>({ md: markdown, dirty: false });
  useEffect(() => {
    pendingRef.current = { md: localMarkdown, dirty: localMarkdown !== markdown };
  }, [localMarkdown, markdown]);
  const onSaveRef = useRef(onSave);
  useEffect(() => { onSaveRef.current = onSave; }, [onSave]);
  useEffect(() => () => {
    const { md, dirty } = pendingRef.current;
    if (dirty) onSaveRef.current(md);
  }, []);

  /**
   * Saving, with the editor's live text as the default.
   *
   * Every panel around the editor saves by calling onSave with nothing —
   * changing a tag, a spine, the title. Bare, that save falls back to the TAB's
   * copy of the note, which during typing is up to a debounce behind: click a
   * tag one second after writing a sentence and the sentence was written over.
   * Anything saved from here defaults to what the editor holds.
   *
   * @param content - Explicit content, for a panel that just replaced the note
   */
  const saveNow = React.useCallback(
    (content?: string) => onSave(content ?? localMarkdown),
    [onSave, localMarkdown],
  );

  // Debounced auto-save for typing markdown text.
  //
  // The save is handed the text explicitly. It used to fire bare, 50ms after
  // updating the tab, and hope the save's closure had seen that update — when
  // it had not, it wrote the tab's PREVIOUS content to disk and put it back in
  // the tab, so a highlight (or a sentence) appeared and then vanished a second
  // later. Passing the content removes the race instead of timing it.
  useEffect(() => {
    if (localMarkdown === markdown) return;
    const timer = setTimeout(() => {
      setMarkdown(localMarkdown);
      onSave(localMarkdown);
    }, 1000);
    return () => clearTimeout(timer);
  }, [localMarkdown, markdown, setMarkdown, onSave]);

  // No textarea event handlers needed

  const getStats = (text: string) => {
    const clean = text.trim();
    if (!clean) return { words: 0, characters: 0, readTime: 0 };
    const words = clean.split(/\s+/).filter(Boolean).length;
    const characters = text.length;
    const readTime = Math.max(1, Math.ceil(words / 200));
    return { words, characters, readTime };
  };

  // Three full passes over the note — word count, headings, wiki links — that
  // ran on EVERY render of the editor, so on every keystroke and every hover
  // that touched a parent. They only ever depend on the text.
  const stats = useMemo(() => getStats(localMarkdown), [localMarkdown]);

  const getOutline = (md: string): Array<{ level: number; text: string }> => {
    const lines = md.split('\n');
    const headers: Array<{ level: number; text: string }> = [];
    lines.forEach(line => {
      const match = line.match(/^(#{1,6})\s+(.*)$/);
      if (match && match[1] && match[2]) {
        headers.push({
          level: match[1].length,
          // Same strip as the data-heading attributes both renderers write,
          // so a highlighted heading matches on click instead of showing a
          // raw <mark> tag as its outline label.
          text: stripHighlightSyntax(match[2]).replace(/[\[\]]/g, '').trim()
        });
      }
    });
    return headers;
  };

  const outline = useMemo(() => getOutline(localMarkdown), [localMarkdown]);

  const scrollToHeading = (headerText: string) => {
    if (!headerText) return;
    try {
      const cleanText = headerText.trim().toLowerCase();
      const container = editorContainerRef.current || document;
      const elements = container.querySelectorAll('[data-heading]');
      let foundElement: Element | null = null;
      for (let i = 0; i < elements.length; i++) {
        const attr = elements[i]?.getAttribute('data-heading');
        if (attr && attr.trim().toLowerCase() === cleanText) {
          foundElement = elements[i] || null;
          break;
        }
      }
      if (foundElement) {
        // Same rule as scrollToHighlight below: the box that scrolls, and only
        // that box. scrollIntoView would also move the canvas viewport this
        // widget floats in, which slides the whole plane out from under the pan.
        centerInScrollParent(foundElement as HTMLElement);
      }
    } catch (err) {
      console.error('[NoteEditor] Failed to scroll to heading:', err);
    }
  };

  /**
   * Scrolls to a highlighted passage and flashes it.
   *
   * Two lessons from the Pad's reveal, both learned the hard way here too:
   * scrollIntoView is not the tool (it decides for itself which of a dozen
   * nested flex panes should move, and in this layout it moved none), and a
   * view that did not travel gives the eye nothing — so the passage flashes.
   *
   * @param index - Position of the highlight in the note, in reading order
   * @param text - Its text, emphasis stripped, to check we landed on the right one
   */
  const scrollToHighlight = (index: number, text: string) => {
    try {
      const container = editorContainerRef.current ?? document;
      const target = findHighlightElement(container, index, text);
      if (!target) return;
      centerInScrollParent(target);
      // Always flash: unlike the Pad, the passage is a few words inside a page
      // of text, so even after a scroll "which one" is a real question.
      target.classList.add('note-flash');
      setTimeout(() => target.classList.remove('note-flash'), 2000);
    } catch (err) {
      console.error('[NoteEditor] Failed to scroll to highlight:', err);
    }
  };

  /**
   * Removes one highlight from the note, with its remark.
   *
   * Two routes, because the note has two states. While it is EDITED the
   * contenteditable is the truth, so the mark is unwrapped there and the
   * Markdown re-serialised from the DOM — exactly what typing does. While it is
   * READ there is no editor to mutate, so the source is cut instead.
   *
   * Going through the Markdown in both cases would not work: the editor only
   * re-reads it when the note changes, never mid-session, so the panel and the
   * page would drift apart.
   *
   * @param index - Position of the highlight in the note, in reading order
   * @param text - Its text, emphasis stripped, to check the target
   */
  const removeHighlightAt = (index: number, text: string) => {
    try {
      const editorEl = editorContainerRef.current?.querySelector('.wysiwyg-editor') as HTMLElement | null;
      if (editorEl) {
        const target = findHighlightElement(editorEl, index, text);
        if (!target || !removeHighlight(target)) return;
        // LOCAL only, like every other edit made in this editor. Writing to the
        // tab here as well left local and tab equal, which is exactly the
        // condition the autosave uses to decide there is nothing to do — the
        // highlight came off the screen and stayed in the file.
        setLocalMarkdown(domToMarkdown(editorEl));
        return;
      }
      const highlight = extractHighlights(localMarkdown)[index];
      if (!highlight) return;
      const md = withoutHighlight(localMarkdown, highlight);
      if (md === localMarkdown) return;   // stale offset: change nothing
      setLocalMarkdown(md);
    } catch (err) {
      console.error('[NoteEditor] Failed to remove the highlight:', err);
    }
  };

  // The shared wiki-link parser (NotesAppUtils), deduplicated for the panel.
  const outgoingLinks = useMemo(() => [...new Set(getOutgoingLinks(localMarkdown))], [localMarkdown]);

  return (
    <div ref={editorContainerRef} style={{ display: 'flex', flex: 1, height: '100%', overflow: 'hidden', position: 'relative' }}>
      <style>{`
        .obsidian-editor-textarea {
          flex: 1; background: transparent; border: none; outline: none; resize: none;
          font-size: 14px; line-height: 1.65; font-family: 'Consolas', 'Fira Code', 'Monaco', monospace;
          color: var(--text-primary); padding: 8px 0 120px 0; min-height: 600px;
        }
        .obsidian-reading-pane {
          flex: 1; font-size: 15px; line-height: 1.65; color: var(--text-primary);
          padding: 8px 0 120px 0; min-height: 600px; cursor: default;
        }
        .inspector-tab-active { border-bottom: 2px solid var(--synapse-pink, #ff007f) !important; color: var(--text-primary) !important; }
        .slash-menu-item.selected { background: var(--bg-surface-hover) !important; color: var(--text-primary) !important; }
        .properties-editor-grid { display: grid; grid-template-columns: 120px 1fr; align-items: center; gap: 8px; font-size: 12px; }
        .obsidian-pane-btn {
          background: transparent; border: none; color: var(--text-muted); cursor: pointer; padding: 6px;
          border-radius: 4px; display: flex; align-items: center; justify-content: center; transition: all 120ms;
        }
        .obsidian-pane-btn:hover { background: var(--bg-surface-hover); color: var(--text-primary); }
        .obsidian-pane-btn.active { color: var(--synapse-pink, #ff007f); }
      `}</style>

      {/* Slash menu handled internally by NoteWysiwygEditor */}

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <NoteEditorToolbar 
          path={path}
          saveStatus={saveStatus}
          isEditing={isEditing}
          setIsEditing={setIsEditing}
          isSplitActive={isSplitActive}
          onToggleSplit={onToggleSplit}
          showInspector={inspectorOn}
          setShowInspector={setShowInspector}
          // No button for a panel there is no room for: it would toggle a
          // preference nothing on screen reflects.
          inspectorAvailable={inspectorAllowed}
          onDeleteNote={onDeleteNote}
          onDetach={onDetach ? () => onDetach(localMarkdown) : undefined}
        />

        <div style={{ flex: 1, display: 'flex', overflow: 'hidden', position: 'relative' }}>
          <div 
            // 🪤 `minWidth: 0` — the writing column is a flex item, and its
            // automatic minimum is its content: without it the 720px-wide note
            // body refuses to shrink and pushes the inspector off the window.
            style={{ flex: 1, minWidth: 0, padding: `24px ${contentPad}px`, overflowY: 'auto', background: 'transparent', display: 'flex', flexDirection: 'column' }}
            onDoubleClick={(e) => {
              if (!isEditing && e.target === e.currentTarget) setIsEditing(true);
            }}
          >
            <div style={{ maxWidth: '720px', width: '100%', margin: '0 auto', display: 'flex', flexDirection: 'column', flex: 1 }}>
              <NoteEditorProperties 
                spine={spine}
                tags={tags}
                tagInput={tagInput}
                setSpine={setSpine}
                setTagInput={setTagInput}
                addTag={addTag}
                removeTag={removeTag}
                onSave={saveNow}
                showYAMLProperties={showYAMLProperties}
                setShowYAMLProperties={setShowYAMLProperties}
              />

              <input
                type="text"
                placeholder={t('notes.untitled')}
                value={title}
                onChange={e => setTitle(e.target.value)}
                // Never `onBlur={saveNow}`: that hands the focus EVENT to a
                // save that takes the content to write.
                onBlur={() => {
                  if (onTitleCommit) void onTitleCommit(title, localMarkdown);
                  else saveNow();
                }}
                style={{
                  background: 'transparent', border: 'none', outline: 'none', fontSize: '2.2rem', fontWeight: 700,
                  color: 'var(--text-primary)', width: '100%', letterSpacing: '-0.02em', marginBottom: '10px'
                }}
              />
              
              <hr style={{ border: 'none', borderTop: '1px solid var(--border-subtle)', marginBottom: '16px' }} />

              <NoteWysiwygEditor
                title={title}
                markdown={localMarkdown}
                // LOCAL only. This used to also call the parent's setMarkdown,
                // which rewrites the tab in the notes app's own state — so every
                // keystroke re-rendered the whole app, file tree included. The
                // parent is updated by the debounce below, which is what the
                // save has always waited for anyway.
                setMarkdown={setLocalMarkdown}
                onSave={saveNow}
                onLinkClick={onLinkClick}
              />
            </div>
          </div>

          {inspectorOn && (
            <NoteEditorInspector 
              inspectorTab={inspectorTab}
              setInspectorTab={setInspectorTab}
              spine={spine}
              setSpine={setSpine}
              tags={tags}
              tagInput={tagInput}
              setTagInput={setTagInput}
              addTag={addTag}
              removeTag={removeTag}
              stats={stats}
              outline={outline}
              backlinks={backlinks}
              backlinksKnown={backlinksKnown}
              outgoingLinks={outgoingLinks}
              semanticResonance={semanticResonance}
              semanticMapEmpty={semanticMapEmpty}
              semanticMapLoading={semanticMapLoading}
              openNote={openNote}
              onLinkClick={onLinkClick}
              scrollToHeading={scrollToHeading}
              scrollToHighlight={scrollToHighlight}
              removeHighlightAt={removeHighlightAt}
              onSave={saveNow}
              path={path}
              markdown={localMarkdown}
              // Local only, like everything else edited here: writing to the
              // tab too would leave local === tab, which is how the autosave
              // decides there is nothing to save (see the debounce above).
              setMarkdown={setLocalMarkdown}
              title={title}
              setTitle={setTitle}
              notesDir={notesDir}
              onMoveToFolder={onMoveToFolder ? (dest: string) => onMoveToFolder(dest, localMarkdown) : undefined}
              getEditorHtml={() => {
                const el = editorContainerRef.current?.querySelector('.wysiwyg-editor');
                return el ? el.innerHTML : '';
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
