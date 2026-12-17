// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NoteKanbanView — the spine board of the whole notes corpus.
 *
 * A card's column is its EFFECTIVE spine: the human's frontmatter choice when
 * there is one, else the engine's classification (read live from the vector
 * topology), badged "auto". Dragging a card pins the choice; dragging it to
 * the Auto column removes the line and hands the note back to the engine.
 * Columns are the union of the picker's types and every spine present — a
 * note can never be invisible because its spine has no column.
 */
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { RefreshCw, Layers } from 'lucide-react';
import { KanbanProps, SPINE_TYPES } from './NotesAppTypes';
import { getSpineColor, parseFrontmatter } from './NotesAppUtils';
import { useI18n } from '../../../i18n/useI18n';
import {
  AUTO_COLUMN, buildColumns, effectiveColumn, engineSpineByPath, filterCards,
  isAutoClassified, kanbanSummary, type KanbanCardMeta,
} from './notesKanban';
import { normalizeNotePath } from './notesResonance';

/** Parallel file reads, politely chunked — 237 sequential IPC reads dragged. */
const READ_BATCH = 24;

export default function NoteKanbanView({
  files, openNote, selectedPath, readNoteContent, saveNoteSpine, semanticTopology,
}: KanbanProps) {
  const { t } = useI18n();
  const [cards, setCards] = useState<Omit<KanbanCardMeta, 'engineSpine'>[]>([]);
  const [loading, setLoading] = useState(false);
  const [dragOverColumn, setDragOverColumn] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  // Top scroll proxy: a wide board buries its horizontal scrollbar at the
  // bottom of the tallest column — this mirrors it at the top of the board.
  const boardRef = useRef<HTMLDivElement | null>(null);
  const topScrollRef = useRef<HTMLDivElement | null>(null);
  const [boardScrollWidth, setBoardScrollWidth] = useState(0);
  const [boardClientWidth, setBoardClientWidth] = useState(0);

  /**
   * Which load is the latest. The board reloads whenever the listing changes
   * (the deep crawl adds folders several times at boot) and after every card
   * move; two loads in flight read the same notes in a different order, and
   * the OLDER one landing last put the board back as it was before the move,
   * and stopped the spinner while the newer one was still reading.
   */
  const loadGenRef = useRef(0);
  useEffect(() => () => { loadGenRef.current += 1; }, []);

  const loadKanbanCards = useCallback(async function loadKanbanCardsImpl() {
    const gen = ++loadGenRef.current;
    setLoading(true);
    const notes = files.filter(f => !f.isDirectory && f.name.endsWith('.md'));
    const parsedCards: Omit<KanbanCardMeta, 'engineSpine'>[] = [];

    for (let i = 0; i < notes.length; i += READ_BATCH) {
      const batch = notes.slice(i, i + READ_BATCH);
      // Superseded, or the board is gone: the rest of the reads are the
      // newer load's job.
      if (gen !== loadGenRef.current) return;
      const settled = await Promise.all(batch.map(async file => {
        try {
          const content = await readNoteContent(file.path);
          const parsed = parseFrontmatter(content);
          return {
            path: file.path,
            name: parsed.title || file.name.replace('.md', ''),
            chosenSpine: parsed.spine,
            tags: parsed.tags,
            summary: kanbanSummary(parsed.markdown),
            rawContent: content,
          };
        } catch (err) {
          console.error('Failed to read content for Kanban card:', file.path, err);
          return null;
        }
      }));
      for (const card of settled) if (card) parsedCards.push(card);
    }

    if (gen !== loadGenRef.current) return;
    setCards(parsedCards);
    setLoading(false);
  }, [files, readNoteContent]);

  useEffect(() => {
    loadKanbanCards();
  }, [loadKanbanCards]);

  // The engine's view arrives with the topology (and regroups the board live
  // when it streams in after boot).
  const engineMap = useMemo(
    () => engineSpineByPath((semanticTopology?.nodes ?? []) as Array<{ filePath?: string; spineType?: string }>),
    [semanticTopology],
  );

  const board = useMemo<KanbanCardMeta[]>(
    () => cards.map(c => ({ ...c, engineSpine: engineMap.get(normalizeNotePath(c.path)) ?? '' })),
    [cards, engineMap],
  );

  const visible = useMemo(() => filterCards(board, query), [board, query]);
  const columns = useMemo(() => buildColumns(visible), [visible]);
  const autoCount = useMemo(() => board.filter(isAutoClassified).length, [board]);

  // Re-measure whenever the columns change (filter, topology stream-in) or
  // the container itself resizes — the proxy only shows when there is overflow.
  const measureBoard = useCallback(() => {
    const el = boardRef.current;
    if (!el) return;
    setBoardScrollWidth(el.scrollWidth);
    setBoardClientWidth(el.clientWidth);
  }, []);

  useEffect(function watchBoardSize() {
    measureBoard();
    const el = boardRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measureBoard);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measureBoard, columns]);

  // Keep a freshly mounted proxy aligned with a board that is already scrolled.
  useEffect(function alignTopScroll() {
    if (topScrollRef.current && boardRef.current) {
      topScrollRef.current.scrollLeft = boardRef.current.scrollLeft;
    }
  }, [boardScrollWidth, boardClientWidth]);

  // Bidirectional sync terminates on its own: assigning an unchanged
  // scrollLeft fires no scroll event, so the echo stops after one hop.
  const handleBoardScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (topScrollRef.current) topScrollRef.current.scrollLeft = e.currentTarget.scrollLeft;
  };
  const handleTopScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (boardRef.current) boardRef.current.scrollLeft = e.currentTarget.scrollLeft;
  };

  const moveCardSpine = async (card: KanbanCardMeta, targetSpine: string) => {
    await saveNoteSpine(card.path, targetSpine, card.rawContent);
    loadKanbanCards();
  };

  const handleDragStart = (e: React.DragEvent, card: KanbanCardMeta) => {
    e.dataTransfer.setData('text/plain', card.path);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOverColumn = (e: React.DragEvent, column: string) => {
    e.preventDefault();
    setDragOverColumn(column);
  };

  const handleDragLeaveColumn = () => {
    setDragOverColumn(null);
  };

  const handleDropColumn = async (e: React.DragEvent, column: string) => {
    e.preventDefault();
    setDragOverColumn(null);
    try {
      const path = e.dataTransfer.getData('text/plain');
      if (!path) return;
      const card = board.find(c => c.path === path);
      if (!card) return;
      // Dropping on Auto UN-chooses: the spine line leaves the frontmatter and
      // the engine classifies the note by its content again.
      const targetSpine = column === AUTO_COLUMN ? '' : column;
      if (effectiveColumn(card) !== column || (column === AUTO_COLUMN && card.chosenSpine)) {
        await moveCardSpine(card, targetSpine);
      }
    } catch (err) {
      console.error('Failed to drop Kanban card:', err);
    }
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', background: 'var(--bg-void)', overflow: 'hidden' }}>

      <style>{`
        .kanban-board-scroll {
          display: flex;
          flex-direction: row;
          flex: 1;
          overflow-x: auto;
          overflow-y: hidden;
          padding: 16px;
          gap: 16px;
          align-items: flex-start;
        }
        .kanban-board-scroll::-webkit-scrollbar,
        .kanban-top-scroll::-webkit-scrollbar {
          height: 12px;
        }
        .kanban-board-scroll::-webkit-scrollbar-track,
        .kanban-top-scroll::-webkit-scrollbar-track {
          background: var(--bg-panel);
          border-radius: 6px;
        }
        .kanban-board-scroll::-webkit-scrollbar-thumb,
        .kanban-top-scroll::-webkit-scrollbar-thumb {
          background: var(--scrollbar-hover);
          border-radius: 6px;
          border: 2px solid var(--bg-panel);
        }
        .kanban-board-scroll::-webkit-scrollbar-thumb:hover,
        .kanban-top-scroll::-webkit-scrollbar-thumb:hover {
          background: var(--text-muted);
        }
        .kanban-top-scroll {
          overflow-x: auto;
          overflow-y: hidden;
          flex-shrink: 0;
        }
        .kanban-column-cards::-webkit-scrollbar {
          width: 6px;
        }
        .kanban-column-cards::-webkit-scrollbar-thumb {
          background: var(--scrollbar-thumb);
          border-radius: 3px;
        }
        .kanban-column-cards::-webkit-scrollbar-thumb:hover {
          background: var(--scrollbar-hover);
        }
        .kanban-card {
          background: rgba(255, 255, 255, 0.02);
          border: 1px solid var(--border-subtle);
          border-radius: 6px;
          padding: 10px;
          cursor: grab;
          display: flex;
          flex-direction: column;
          gap: 6px;
          transition: all 120ms ease;
        }
        .kanban-card:hover {
          background: rgba(255, 255, 255, 0.04);
          border-color: rgba(255, 255, 255, 0.16);
          transform: translateY(-1px);
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
        }
        .kanban-card:active {
          cursor: grabbing;
        }
        .kanban-card.selected {
          border-color: var(--synapse-pink, #ff007f);
          box-shadow: 0 0 8px rgba(255, 0, 127, 0.15);
        }
      `}</style>

      {/* Kanban view status bar */}
      <div style={{
        padding: '8px 18px',
        fontSize: '11px',
        color: 'var(--text-muted)',
        borderBottom: '1px solid var(--border-subtle)',
        background: 'var(--bg-panel)',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: '12px',
        flexShrink: 0
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
          <Layers size={12} />
          <span>{t('notes.kanbanTitle')}</span>
        </div>
        <input
          type="text"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder={t('notes.kanbanFilterPlaceholder')}
          style={{
            flex: 1,
            maxWidth: '260px',
            background: 'var(--bg-void)',
            border: '1px solid var(--border-subtle)',
            borderRadius: '4px',
            color: 'var(--text-primary)',
            fontSize: '11px',
            padding: '3px 8px',
            outline: 'none'
          }}
        />
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
          <span>{t('notes.notesCount').replace('{count}', board.length.toString())}</span>
          {autoCount > 0 && (
            <span style={{ fontStyle: 'italic' }}>· {autoCount} {t('notes.kanbanAutoBadge')}</span>
          )}
          <button
            onClick={loadKanbanCards}
            title={t('notes.reloadBoard')}
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--text-muted)',
              display: 'flex',
              alignItems: 'center',
              padding: '2px',
              borderRadius: '4px'
            }}
            onMouseEnter={e => e.currentTarget.style.color = 'var(--text-primary)'}
            onMouseLeave={e => e.currentTarget.style.color = 'var(--text-muted)'}
          >
            <RefreshCw size={12} className={loading ? 'spin-animation' : ''} />
          </button>
        </div>
      </div>

      {/* Top scroll proxy — the same horizontal scroll, reachable without
          descending past the tallest column. Only shown when the board
          actually overflows. */}
      {boardScrollWidth > boardClientWidth + 1 && (
        <div ref={topScrollRef} className="kanban-top-scroll" onScroll={handleTopScroll}>
          <div style={{ width: boardScrollWidth, height: '1px' }} />
        </div>
      )}

      {/* Horizontal columns container — only columns holding cards render */}
      <div className="kanban-board-scroll" ref={boardRef} onScroll={handleBoardScroll}>
        {columns.length === 0 && (
          <div style={{
            flex: 1, alignSelf: 'stretch', display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: '12px', color: 'var(--text-muted)', fontStyle: 'italic'
          }}>
            {t('notes.noNotes')}
          </div>
        )}
        {columns.map(column => {
          const isAutoCol = column === AUTO_COLUMN;
          const colCards = visible.filter(c => effectiveColumn(c) === column);
          const spineColor = isAutoCol ? 'var(--text-muted)' : getSpineColor(column);
          const isOver = dragOverColumn === column;

          return (
            <div
              key={column}
              onDragOver={(e) => handleDragOverColumn(e, column)}
              onDragLeave={handleDragLeaveColumn}
              onDrop={(e) => handleDropColumn(e, column)}
              title={isAutoCol ? t('notes.kanbanAutoHint') : undefined}
              style={{
                width: '260px',
                minWidth: '260px',
                background: 'var(--bg-panel)',
                border: `1px ${isAutoCol ? 'dashed' : 'solid'} ${isOver ? 'var(--synapse-pink, #ff007f)' : 'var(--border-subtle)'}`,
                borderRadius: '8px',
                display: 'flex',
                flexDirection: 'column',
                maxHeight: '100%',
                boxShadow: isOver ? '0 0 10px rgba(255, 0, 127, 0.1)' : 'none',
                transition: 'all 120ms ease'
              }}
            >
              {/* Spine Column Header */}
              <div style={{
                padding: '10px 12px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderBottom: '1px solid var(--border-subtle)',
                background: 'rgba(255, 255, 255, 0.01)',
                borderTopLeftRadius: '8px',
                borderTopRightRadius: '8px',
                position: 'relative'
              }}>
                <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: '2px', background: spineColor }} />
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '2px' }}>
                  <span style={{
                    fontSize: '11px',
                    fontWeight: 'bold',
                    fontFamily: 'monospace',
                    color: 'var(--text-primary)',
                    fontStyle: isAutoCol ? 'italic' : 'normal'
                  }}>
                    {isAutoCol ? t('notes.spineAuto') : column}
                  </span>
                </div>
                <span style={{
                  fontSize: '10px',
                  background: 'var(--bg-void)',
                  padding: '2px 6px',
                  borderRadius: '10px',
                  color: 'var(--text-muted)',
                  fontWeight: 600
                }}>
                  {colCards.length}
                </span>
              </div>

              {/* Column Cards list */}
              <div
                className="kanban-column-cards custom-scroll"
                style={{
                  flex: 1,
                  overflowY: 'auto',
                  padding: '10px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px'
                }}
              >
                {colCards.map(card => {
                    const isSelected = card.path === selectedPath;
                    const auto = isAutoClassified(card);
                    return (
                      <div
                        key={card.path}
                        draggable
                        onDragStart={(e) => handleDragStart(e, card)}
                        onClick={() => openNote(card.path)}
                        className={`kanban-card ${isSelected ? 'selected' : ''}`}
                      >
                        <span style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          fontSize: '12px',
                          fontWeight: 600,
                          color: 'var(--text-primary)',
                          overflow: 'hidden'
                        }}>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {card.name}
                          </span>
                          {auto && (
                            <span style={{
                              flexShrink: 0,
                              fontSize: '9px',
                              fontWeight: 400,
                              fontStyle: 'italic',
                              color: 'var(--text-muted)',
                              border: '1px dashed var(--border-subtle)',
                              borderRadius: '3px',
                              padding: '0 4px'
                            }}>
                              {t('notes.kanbanAutoBadge')}
                            </span>
                          )}
                        </span>

                        {card.summary && (
                          <span style={{
                            fontSize: '11px',
                            color: 'var(--text-muted)',
                            lineHeight: 1.4,
                            display: '-webkit-box',
                            WebkitLineClamp: 3,
                            WebkitBoxOrient: 'vertical',
                            overflow: 'hidden',
                            wordBreak: 'break-word',
                            minHeight: '2.8em'
                          }}>
                            {card.summary}
                          </span>
                        )}

                        {/* Tag pills */}
                        {card.tags.length > 0 && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '2px' }}>
                            {card.tags.map(tag => (
                              <span
                                key={tag}
                                style={{
                                  fontSize: '9px',
                                  color: 'var(--text-secondary)',
                                  background: 'var(--bg-surface-hover)',
                                  padding: '1px 5px',
                                  borderRadius: '3px'
                                }}
                              >
                                #{tag}
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Quick Spine Move Dropdown — the value is the CHOICE,
                            not the column: an auto-classified card shows Auto. */}
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'flex-end',
                            borderTop: '1px solid rgba(255,255,255,0.03)',
                            paddingTop: '6px',
                            marginTop: '2px'
                          }}
                          onClick={e => e.stopPropagation()}
                        >
                          <select
                            value={card.chosenSpine}
                            onChange={e => moveCardSpine(card, e.target.value)}
                            style={{
                              fontSize: '9px',
                              background: 'var(--bg-void, rgba(0,0,0,0.2))',
                              border: '1px solid var(--border-subtle, rgba(255,255,255,0.1))',
                              borderRadius: '3px',
                              color: 'var(--text-muted)',
                              cursor: 'pointer',
                              outline: 'none',
                              padding: '1px 4px'
                            }}
                          >
                            <option value="">{t('notes.spineAuto')}</option>
                            {SPINE_TYPES.map(s => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                            {card.chosenSpine && !SPINE_TYPES.includes(card.chosenSpine) && (
                              <option value={card.chosenSpine}>{card.chosenSpine}</option>
                            )}
                          </select>
                        </div>
                      </div>
                    );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
