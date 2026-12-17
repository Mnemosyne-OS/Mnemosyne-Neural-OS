// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import React from 'react';
import { decodeAttribute, stripHighlightSyntax } from './noteHighlights';

interface RendererProps {
  markdown: string;
  onCheckboxToggle: (index: number, lineText: string, isChecked: boolean) => void;
  onLinkClick: (name: string) => void;
}

/**
 * Renders inline styling (bold, italic, code, WikiLinks, underline) inside note lines.
 * Ensures strict function length compliance (< 80 lines).
 */
export function renderInlineWithAssociation(text: string, onLinkClick: (name: string) => void): (string | JSX.Element)[] {
  const parts: (string | JSX.Element)[] = [];
  // Highlights come in two spellings, and the read view must show both — a note
  // whose colours only exist while you are editing it is not annotated, it is
  // decorated. Groups 13-16: the coloured form; 17-18: the plain `==…==`.
  const re = /(\*\*(.+?)\*\*)|(\*(.+?)\*)|(`([^`]+)`)|(\[\[([^\]]+)\]\])|(<u>(.+?)<\/u>)|(~~(.+?)~~)|(<mark class="hl-(\w+)"(?: data-remark="([^"]*)")?>(.*?)<\/mark>)|(==([^=]+)==)/g;
  let last = 0;
  let key = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(text)) !== null) {
    if (match.index > last) parts.push(text.slice(last, match.index));

    if (match[1]) {
      parts.push(<strong key={key++} style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{match[2]}</strong>);
    } else if (match[3]) {
      parts.push(<em key={key++} style={{ fontStyle: 'italic' }}>{match[4]}</em>);
    } else if (match[5]) {
      parts.push(
        <code key={key++} style={{
          background: 'var(--bg-surface-hover)',
          padding: '1px 5px', borderRadius: '4px',
          fontSize: '0.9em', fontFamily: 'monospace',
          border: '1px solid var(--border-subtle)'
        }}>{match[6]}</code>
      );
    } else if (match[7]) {
      const linkName = match[8] || '';
      parts.push(
        <span 
          key={key++} 
          onClick={(e) => {
            e.stopPropagation();
            onLinkClick(linkName);
          }}
          style={{
            color: 'var(--accent-info-text, #007a8c)',
            cursor: 'pointer',
            textDecoration: 'underline',
            fontWeight: 500,
            padding: '0 2px'
          }}
        >
          {linkName}
        </span>
      );
    } else if (match[9]) {
      parts.push(<span key={key++} style={{ textDecoration: 'underline' }}>{match[10]}</span>);
    } else if (match[11]) {
      parts.push(<span key={key++} style={{ textDecoration: 'line-through', color: 'var(--text-muted)' }}>{match[12]}</span>);
    } else if (match[13]) {
      const remark = match[15] ? decodeAttribute(match[15]) : undefined;
      parts.push(
        <mark
          key={key++}
          className={`hl-${match[14]}`}
          // The remark is readable here without an editor: hovering says what
          // the highlight was FOR, which is the whole point of writing it.
          {...(remark ? { 'data-remark': remark, title: remark } : {})}
        >{match[16]}</mark>,
      );
    } else if (match[17]) {
      parts.push(<mark key={key++} className="hl-yellow">{match[18]}</mark>);
    }
    last = match.index + match[0].length;
  }

  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

/**
 * Parses and appends a code block to the render blocks.
 */
function parseCodeBlock(lines: string[], startIndex: number, blocks: JSX.Element[]): number {
  const codeLines: string[] = [];
  let i = startIndex + 1;
  while (i < lines.length && !(lines[i] ?? '').trimStart().startsWith('```')) {
    codeLines.push(lines[i] ?? '');
    i++;
  }
  blocks.push(
    <pre key={blocks.length} style={{
      background: 'rgba(0,0,0,0.18)',
      padding: '10px 14px', borderRadius: '8px',
      fontSize: '0.85em', fontFamily: 'monospace',
      overflowX: 'auto', margin: '8px 0',
      border: '1px solid var(--border-subtle)',
      whiteSpace: 'pre-wrap', wordBreak: 'break-word',
      color: 'var(--text-primary)'
    }}>
      {codeLines.join('\n')}
    </pre>
  );
  return i + 1;
}

/**
 * Parses and appends a bulleted list to the render blocks.
 */
function parseUnorderedList(
  lines: string[],
  startIndex: number,
  blocks: JSX.Element[],
  onLinkClick: (name: string) => void
): number {
  let i = startIndex;
  const items: string[] = [];
  while (i < lines.length && (lines[i] ?? '').match(/^[-•*]\s+/)) {
    items.push((lines[i] ?? '').replace(/^[-•*]\s+/, ''));
    i++;
  }
  blocks.push(
    <ul key={blocks.length} style={{
      margin: '6px 0', paddingLeft: '20px',
      listStyleType: 'disc',
    }}>
      {items.map((item, j) => (
        <li key={j} style={{ margin: '4px 0', lineHeight: 1.6 }}>
          {renderInlineWithAssociation(item, onLinkClick)}
        </li>
      ))}
    </ul>
  );
  return i;
}

/**
 * Parses and appends an ordered list to the render blocks.
 */
function parseOrderedList(
  lines: string[],
  startIndex: number,
  blocks: JSX.Element[],
  onLinkClick: (name: string) => void
): number {
  let i = startIndex;
  const items: string[] = [];
  while (i < lines.length && /^\d+\.\s+/.test(lines[i] ?? '')) {
    items.push((lines[i] ?? '').replace(/^\d+\.\s+/, ''));
    i++;
  }
  blocks.push(
    <ol key={blocks.length} style={{ margin: '6px 0', paddingLeft: '20px' }}>
      {items.map((item, j) => (
        <li key={j} style={{ margin: '4px 0', lineHeight: 1.6 }}>
          {renderInlineWithAssociation(item, onLinkClick)}
        </li>
      ))}
    </ol>
  );
  return i;
}

/**
 * Parses and appends a blockquote section to the render blocks.
 */
function parseBlockquote(
  lines: string[],
  startIndex: number,
  blocks: JSX.Element[],
  onLinkClick: (name: string) => void
): number {
  let i = startIndex;
  const items: string[] = [];
  while (i < lines.length && (lines[i] ?? '').startsWith('> ')) {
    items.push((lines[i] ?? '').slice(2));
    i++;
  }
  blocks.push(
    <blockquote key={blocks.length} style={{
      borderLeft: '3px solid var(--accent-info-text, #007a8c)',
      margin: '8px 0', paddingLeft: '12px',
      color: 'var(--text-secondary)',
      fontStyle: 'italic',
    }}>
      {items.map((item, j) => (
        <div key={j} style={{ margin: '2px 0', lineHeight: 1.6 }}>
          {renderInlineWithAssociation(item, onLinkClick)}
        </div>
      ))}
    </blockquote>
  );
  return i;
}

/**
 * Rich markdown paragraph and header renderer component.
 * Ensures every helper is under 80 lines.
 */
export function RichMarkdownRenderer({ text, onLinkClick }: { text: string; onLinkClick: (name: string) => void }) {
  if (!text) return null;
  const lines = text.split('\n');
  const blocks: JSX.Element[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';

    if (line.trimStart().startsWith('```')) {
      i = parseCodeBlock(lines, i, blocks);
      continue;
    }

    if (/^---+$/.test(line.trim())) {
      blocks.push(<hr key={blocks.length} style={{ border: 'none', borderTop: '1px solid var(--border-subtle)', margin: '12px 0' }} />);
      i++;
      continue;
    }

    const hMatch = line.match(/^(#{1,3})\s+(.+)/);
    if (hMatch) {
      const level = (hMatch[1] ?? '#').length;
      const sizes = ['1.45em', '1.25em', '1.1em'];
      const margins = ['16px 0 8px', '12px 0 6px', '8px 0 4px'];
      const headingText = hMatch[2] ?? '';
      // Same strip as the WYSIWYG parser's data-heading, so the outline's
      // scroll-to-heading matches in both views.
      const cleanHeading = stripHighlightSyntax(headingText).replace(/[\[\]]/g, '').trim();
      blocks.push(
        <div key={blocks.length} data-heading={cleanHeading} style={{
          fontWeight: 700, fontSize: sizes[level - 1],
          color: 'var(--text-primary)', margin: margins[level - 1],
          letterSpacing: '-0.015em',
        }}>
          {renderInlineWithAssociation(headingText, onLinkClick)}
        </div>
      );
      i++;
      continue;
    }

    if (line.match(/^[-•*]\s+/)) {
      i = parseUnorderedList(lines, i, blocks, onLinkClick);
      continue;
    }

    if (/^\d+\.\s+/.test(line)) {
      i = parseOrderedList(lines, i, blocks, onLinkClick);
      continue;
    }

    if (line.startsWith('> ')) {
      i = parseBlockquote(lines, i, blocks, onLinkClick);
      continue;
    }

    if (line.trim() === '') {
      blocks.push(<div key={blocks.length} style={{ height: '8px' }} />);
      i++;
      continue;
    }

    blocks.push(
      <div key={blocks.length} style={{ margin: '4px 0', lineHeight: 1.6 }}>
        {renderInlineWithAssociation(line, onLinkClick)}
      </div>
    );
    i++;
  }

  return <div>{blocks}</div>;
}

/**
 * High-level component managing Markdown checkboxes and paragraphs.
 */
export function ChecklistOrMarkdown({ markdown, onCheckboxToggle, onLinkClick }: RendererProps) {
  const lines = markdown.split('\n');
  let checklistIndex = 0;
  const blocks: JSX.Element[] = [];

  let currentPara: string[] = [];
  const flushPara = () => {
    if (currentPara.length > 0) {
      const text = currentPara.join('\n');
      blocks.push(<RichMarkdownRenderer key={`para-${blocks.length}`} text={text} onLinkClick={onLinkClick} />);
      currentPara = [];
    }
  };

  lines.forEach((line, idx) => {
    const checkMatch = line.match(/^(\s*)[-•*]\s+\[([ xX])\]\s+(.+)$/);
    if (checkMatch) {
      flushPara();
      const indent = checkMatch[1] || '';
      const isChecked = checkMatch[2] ? checkMatch[2].toLowerCase() === 'x' : false;
      const content = checkMatch[3] || '';
      const currentIdx = checklistIndex++;

      blocks.push(
        <div key={`check-${idx}`} style={{ 
          display: 'flex', alignItems: 'center', gap: '8px', 
          paddingLeft: `${indent.length * 8 + 4}px`, margin: '5px 0',
          lineHeight: 1.6
        }}>
          <input 
            type="checkbox" 
            checked={isChecked}
            onChange={() => onCheckboxToggle(currentIdx, line, isChecked)}
            style={{ width: '15px', height: '15px', cursor: 'pointer', accentColor: 'var(--accent-info-text, #007a8c)' }}
          />
          <span style={{ 
            textDecoration: isChecked ? 'line-through' : 'none', 
            color: isChecked ? 'var(--text-muted)' : 'var(--text-primary)',
            fontSize: '13px'
          }}>
            {renderInlineWithAssociation(content, onLinkClick)}
          </span>
        </div>
      );
    } else {
      currentPara.push(line);
    }
  });
  flushPara();

  return <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>{blocks}</div>;
}
