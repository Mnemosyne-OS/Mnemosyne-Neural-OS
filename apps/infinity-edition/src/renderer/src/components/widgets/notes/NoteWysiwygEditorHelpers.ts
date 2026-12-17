// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React from 'react';

export interface WysiwygCommand {
  name: string;
  action: (editor: HTMLDivElement) => void;
}

/**
 * Inserts HTML at the current text caret position.
 */
export function insertHtmlAtCaret(html: string) {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return;
  const range = selection.getRangeAt(0);
  range.deleteContents();

  const temp = document.createElement('div');
  temp.innerHTML = html;

  const frag = document.createDocumentFragment();
  let node = temp.firstChild;
  let lastNode: Node | null = null;
  while (node) {
    lastNode = node;
    frag.appendChild(node.cloneNode(true));
    node = node.nextSibling;
  }

  range.insertNode(frag);

  if (lastNode) {
    const newRange = document.createRange();
    newRange.setStartAfter(lastNode);
    newRange.collapse(true);
    selection.removeAllRanges();
    selection.addRange(newRange);
  }
}

/**
 * Converts the current block element into a different block tag.
 */
export function convertCurrentBlock(
  container: Node,
  selection: Selection,
  newTag: string,
  prefixLen: number,
  isList = false
) {
  let blockEl = container.parentElement;
  while (
    blockEl &&
    blockEl.getAttribute('contenteditable') !== 'true' &&
    !['DIV', 'P', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6'].includes(blockEl.tagName)
  ) {
    blockEl = blockEl.parentElement;
  }

  if (!blockEl || blockEl.getAttribute('contenteditable') === 'true') return;

  const originalText = container.nodeValue || '';
  container.nodeValue = originalText.substring(prefixLen);

  const targetEl = document.createElement(newTag);
  if (isList) {
    const li = document.createElement('li');
    li.innerHTML = blockEl.innerHTML;
    targetEl.appendChild(li);
    if (newTag === 'ul') {
      targetEl.setAttribute('style', 'padding-left: 20px; list-style-type: disc;');
    } else {
      targetEl.setAttribute('style', 'padding-left: 20px;');
    }
  } else {
    targetEl.innerHTML = blockEl.innerHTML;
  }

  blockEl.replaceWith(targetEl);

  const newRange = document.createRange();
  newRange.selectNodeContents(isList ? (targetEl.firstChild ?? targetEl) : targetEl);
  newRange.collapse(true);
  selection.removeAllRanges();
  selection.addRange(newRange);
}

/**
 * Handles converting standard text block shortcuts like '# ', '- ', etc.
 */
export function handleBlockShortcuts(
  textBeforeCaret: string,
  container: Node,
  selection: Selection,
  e: React.KeyboardEvent
): boolean {
  if (textBeforeCaret === '#') {
    convertCurrentBlock(container, selection, 'h1', 1);
    e.preventDefault();
    return true;
  }
  if (textBeforeCaret === '##') {
    convertCurrentBlock(container, selection, 'h2', 2);
    e.preventDefault();
    return true;
  }
  if (textBeforeCaret === '###') {
    convertCurrentBlock(container, selection, 'h3', 3);
    e.preventDefault();
    return true;
  }
  if (textBeforeCaret === '-') {
    convertCurrentBlock(container, selection, 'ul', 1, true);
    e.preventDefault();
    return true;
  }
  if (textBeforeCaret === '1.') {
    convertCurrentBlock(container, selection, 'ol', 2, true);
    e.preventDefault();
    return true;
  }
  return false;
}

/**
 * Generates localization-aware slash commands for the WYSIWYG editor.
 */
export function getWysiwygSlashCommands(t: (key: string) => string): WysiwygCommand[] {
  return [
    {
      name: t('notes.commandHeading1'),
      action: () => insertHtmlAtCaret(`<h1>${t('notes.placeholderHeading1')}</h1>`)
    },
    {
      name: t('notes.commandHeading2'),
      action: () => insertHtmlAtCaret(`<h2>${t('notes.placeholderHeading2')}</h2>`)
    },
    {
      name: t('notes.commandHeading3'),
      action: () => insertHtmlAtCaret(`<h3>${t('notes.placeholderHeading3')}</h3>`)
    },
    {
      name: t('notes.commandBulletList'),
      action: () => insertHtmlAtCaret(`<ul style="padding-left: 20px; list-style-type: disc;"><li>${t('notes.placeholderBulletList')}</li></ul>`)
    },
    {
      name: t('notes.commandNumberedList'),
      action: () => insertHtmlAtCaret(`<ol style="padding-left: 20px;"><li>${t('notes.placeholderNumberedList')}</li></ol>`)
    },
    {
      name: t('notes.commandTodoChecklist'),
      action: () => insertHtmlAtCaret(
        '<ul class="wysiwyg-checklist" style="list-style: none; padding-left: 12px;">' +
        '<li style="display: flex; align-items: center; gap: 8px; margin: 4px 0;">' +
        '<input type="checkbox" style="cursor: pointer; width: 14px; height: 14px; accent-color: var(--accent-info-text, #007a8c);"/>' +
        `<span>${t('notes.placeholderTodoChecklist')}</span></li></ul>`
      )
    },
    {
      name: t('notes.commandCodeBlock'),
      action: () => insertHtmlAtCaret(
        '<pre style="background: rgba(0,0,0,0.18); padding: 10px; border-radius: 6px; font-family: monospace; overflow-x: auto; border: 1px solid var(--border-subtle);">' +
        `<code>${t('notes.placeholderCodeBlock')}</code></pre>`
      )
    },
    {
      name: t('notes.commandWikiLink'),
      action: () => insertHtmlAtCaret(`<span class="wysiwyg-wikilink" data-target="${t('notes.placeholderWikiLink')}" style="color: var(--accent-info-text, #007a8c); cursor: pointer; text-decoration: underline; font-weight: 500;">[[${t('notes.placeholderWikiLink')}]]</span>`)
    },
    {
      name: t('notes.commandHorizontalRule'),
      action: () => insertHtmlAtCaret('<hr />')
    }
  ];
}
