// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DevBoard — a small kanban for a creator's own cartridges.
 *
 * Cards are free-text notes, optionally tagged with one of the LINKED dev
 * cartridges, moved between four columns with ◀ ▶ (no drag-and-drop on
 * purpose: less code, keyboard-friendly). Local tooling → persisted in
 * localStorage through devBoardStore, never sent anywhere.
 *
 * @module widgets/mnemohub/DevBoard
 */
import { useEffect, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { BOARD_COLUMNS as COLUMNS, boardAppTag, updateBoardCards, useBoardState, type BoardCard } from './devBoardStore';

export function DevBoard() {
  const { t } = useI18n();
  // One store for the kanban and the Dev tab rows that count its open tasks.
  const { cards } = useBoardState();
  const [draft, setDraft] = useState('');
  const [draftApp, setDraftApp] = useState('');
  const [linkedApps, setLinkedApps] = useState<string[]>([]);

  // Linked cartridges feed the optional app tag of new cards.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await window.mnemo.plugins.getLinkedDev();
        if (alive && res.success && res.data) {
          setLinkedApps(res.data.filter(e => e.valid).map(boardAppTag));
        }
      } catch (err) {
        console.error('[DevBoard] could not load linked apps for tags:', err);
      }
    })();
    return () => { alive = false; };
  }, []);

  const mutate = (next: BoardCard[]) => updateBoardCards(next);

  const addCard = () => {
    const text = draft.trim();
    if (!text) return;
    mutate([...cards, { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, text, app: draftApp || undefined, col: 'backlog' }]);
    setDraft('');
  };

  const move = (id: string, dir: -1 | 1) => {
    mutate(cards.map(c => {
      if (c.id !== id) return c;
      const idx = COLUMNS.findIndex(col => col.id === c.col);
      const next = COLUMNS[Math.min(COLUMNS.length - 1, Math.max(0, idx + dir))];
      return { ...c, col: next ? next.id : c.col };
    }));
  };

  const remove = (id: string) => mutate(cards.filter(c => c.id !== id));

  const arrowStyle = (enabled: boolean) => ({
    background: 'transparent', border: 'none', cursor: enabled ? 'pointer' : 'default',
    color: enabled ? 'var(--text-secondary)' : 'var(--border-subtle)', fontSize: '0.72rem',
    padding: '2px 4px', outline: 'none',
  });

  return (
    <div style={{ marginTop: '24px' }}>
      <div style={{ fontSize: '0.86rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '4px' }}>
        🗂️ {t('hub.devapps.boardTitle')}
      </div>
      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginBottom: '12px' }}>
        {t('hub.devapps.boardHint')}
      </div>

      {/* Add a note/card */}
      <div style={{ display: 'flex', gap: '8px', marginBottom: '14px', flexWrap: 'wrap' }}>
        <input
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') addCard(); }}
          placeholder={t('hub.devapps.addPlaceholder')}
          style={{
            flex: 1, minWidth: '220px', background: 'var(--bg-input)', border: '1px solid var(--border-subtle)',
            borderRadius: '999px', padding: '8px 14px', fontSize: '0.78rem', color: 'var(--text-primary)',
            fontFamily: 'inherit', outline: 'none',
          }}
        />
        <select
          value={draftApp}
          onChange={e => setDraftApp(e.target.value)}
          style={{
            background: 'var(--bg-input)', border: '1px solid var(--border-subtle)', borderRadius: '999px',
            padding: '8px 12px', fontSize: '0.76rem', color: 'var(--text-secondary)', fontFamily: 'inherit', outline: 'none',
          }}
        >
          <option value="">{t('hub.devapps.appNone')}</option>
          {linkedApps.map(a => <option key={a} value={a}>{a}</option>)}
        </select>
        <button
          onClick={addCard}
          className="hub-action-btn"
          style={{
            background: 'var(--active-bg)', border: '1px solid var(--active-border)', color: 'var(--text-primary)',
            borderRadius: '999px', padding: '8px 16px', fontSize: '0.78rem', fontWeight: 500, cursor: 'pointer', outline: 'none',
          }}
        >
          + {t('hub.devapps.add')}
        </button>
      </div>

      {/* Columns */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '10px' }}>
        {COLUMNS.map((col, colIdx) => {
          const colCards = cards.filter(c => c.col === col.id);
          return (
            <div key={col.id} style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '12px', padding: '10px', minHeight: '120px' }}>
              <div style={{ fontSize: '0.74rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span>{col.icon}</span> {t(`hub.devapps.col.${col.id}`)}
                <span style={{ marginLeft: 'auto', fontWeight: 400, color: 'var(--text-muted)', fontSize: '0.68rem' }}>{colCards.length}</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {colCards.length === 0 && (
                  <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', padding: '4px 2px' }}>—</div>
                )}
                {colCards.map(c => (
                  <div key={c.id} style={{ background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', borderRadius: '8px', padding: '8px 10px' }}>
                    {c.app && (
                      <span style={{ display: 'inline-block', fontSize: '0.62rem', color: 'var(--hub-accent)', background: 'color-mix(in srgb, var(--hub-accent) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--hub-accent) 25%, transparent)', borderRadius: '999px', padding: '1px 8px', marginBottom: '5px' }}>
                        {c.app}
                      </span>
                    )}
                    <div style={{ fontSize: '0.74rem', lineHeight: 1.45, color: 'var(--text-primary)', wordBreak: 'break-word' }}>{c.text}</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '2px', marginTop: '6px' }}>
                      <button onClick={() => move(c.id, -1)} disabled={colIdx === 0} style={arrowStyle(colIdx > 0)} aria-label={t('hub.devapps.moveLeft')}>◀</button>
                      <button onClick={() => move(c.id, 1)} disabled={colIdx === COLUMNS.length - 1} style={arrowStyle(colIdx < COLUMNS.length - 1)} aria-label={t('hub.devapps.moveRight')}>▶</button>
                      <button onClick={() => remove(c.id)} style={{ ...arrowStyle(true), marginLeft: 'auto' }} aria-label={t('hub.devapps.remove')}>✕</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
