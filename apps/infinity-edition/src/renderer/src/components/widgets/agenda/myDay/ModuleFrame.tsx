// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ModuleFrame — the card every module of the My Day screen sits in (doc 282
 * §4.1, §4.3): its title, an optional count and actions, and the « ⋯ » menu
 * that moves it, widens it, marks it important, hides it or removes it.
 *
 * A module moves by its grip: dragged onto another card, it takes that card's
 * place (doc 282 §18). The menu keeps up and down, because a drag has no
 * keyboard path. The drag carries its own type, so a link or a file dragged
 * over a card is not taken for a module.
 *
 * @module widgets/agenda/myDay/ModuleFrame
 */
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Columns2, EyeOff, GripVertical, MoreHorizontal, Star, Trash2 } from 'lucide-react';
import { dragCarries } from '../../../../lib/mnemoImagesDrag';
import { useI18n } from '../../../../i18n/useI18n';
import type { MyDayModule } from '../../../../../../shared/myDay/myDayTypes';

/** The modules whose new articles the dock's badge can count (doc 282 §9); the others offer no such choice. */
export const COUNTED: readonly MyDayModule['type'][] = ['feed', 'hf', 'models', 'headlines'];

/** The drag type of a module being moved; nothing else carries it. */
export const MODULE_DRAG_MIME = 'application/x-mnemo-my-day-module';

export interface FrameActions {
  move: (dir: -1 | 1) => void;
  /** The module `fromId` was dropped on this one. */
  dropFrom: (fromId: string) => void;
  patch: (p: Partial<Pick<MyDayModule, 'width' | 'hidden' | 'important'>>) => void;
  remove: () => void;
}

export default function ModuleFrame({ module, title, count, actions, frame, children, first, last }: {
  module: MyDayModule;
  title: ReactNode;
  count?: string | null;
  actions?: ReactNode;
  /** Absent on a frozen day: nothing moves in the past. */
  frame?: FrameActions;
  first?: boolean;
  last?: boolean;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [over, setOver] = useState(false);

  const carriesModule = (e: DragEvent) => !!frame && dragCarries(e.dataTransfer, MODULE_DRAG_MIME);
  const onDragStart = (e: DragEvent) => {
    e.dataTransfer.setData(MODULE_DRAG_MIME, module.id);
    e.dataTransfer.effectAllowed = 'move';
    // The whole card follows the pointer, not the grip alone.
    if (cardRef.current && typeof e.dataTransfer.setDragImage === 'function') e.dataTransfer.setDragImage(cardRef.current, 16, 16);
    setDragging(true);
  };

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenu(false); };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [menu]);

  const item = (icon: ReactNode, label: string, run: () => void, testId: string, disabled = false) => (
    <button type="button" role="menuitem" className="my-day-menu-item" data-testid={testId} disabled={disabled}
      onClick={() => { setMenu(false); run(); }}>
      {icon}<span>{label}</span>
    </button>
  );

  return (
    <section ref={cardRef}
      className={`my-day-card${module.width === 'full' ? ' my-day-card-full' : ''}${dragging ? ' is-dragging' : ''}${over ? ' is-drop-target' : ''}`}
      data-testid={`my-day-module-${module.id}`} data-module-type={module.type}
      onDragOver={(e) => { if (!carriesModule(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (!dragging) setOver(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
      onDrop={(e) => {
        if (!carriesModule(e)) return;
        e.preventDefault();
        setOver(false);
        const fromId = e.dataTransfer.getData(MODULE_DRAG_MIME);
        if (fromId && fromId !== module.id) frame?.dropFrom(fromId);
      }}>
      <header className="my-day-card-head">
        {frame && (
          <span className="my-day-grip" draggable title={t('myDay.menu.drag')} aria-hidden="true" data-testid={`my-day-grip-${module.id}`}
            onDragStart={onDragStart} onDragEnd={() => { setDragging(false); setOver(false); }}>
            <GripVertical size={14} aria-hidden="true" />
          </span>
        )}
        <h2 className="my-day-source">{title}</h2>
        {count && <span className="my-day-count">{count}</span>}
        <span className="my-day-head-actions">
          {actions}
          {frame && (
            <span className="my-day-menu-wrap" ref={menuRef}>
              <button type="button" className="my-day-icon-btn" aria-haspopup="menu" aria-expanded={menu}
                aria-label={t('myDay.menu.open')} title={t('myDay.menu.open')} data-testid={`my-day-menu-${module.id}`}
                onClick={() => setMenu((v) => !v)}>
                <MoreHorizontal size={16} aria-hidden="true" />
              </button>
              {menu && (
                <div role="menu" className="my-day-menu">
                  {item(<ArrowUp size={14} aria-hidden="true" />, t('myDay.menu.up'), () => frame.move(-1), `my-day-up-${module.id}`, first)}
                  {item(<ArrowDown size={14} aria-hidden="true" />, t('myDay.menu.down'), () => frame.move(1), `my-day-down-${module.id}`, last)}
                  {item(<Columns2 size={14} aria-hidden="true" />, module.width === 'full' ? t('myDay.menu.narrow') : t('myDay.menu.wide'),
                    () => frame.patch({ width: module.width === 'full' ? 'one' : 'full' }), `my-day-width-${module.id}`)}
                  {COUNTED.includes(module.type) && item(<Star size={14} aria-hidden="true" />, module.important ? t('myDay.menu.unimportant') : t('myDay.menu.important'),
                    () => frame.patch({ important: !module.important }), `my-day-important-${module.id}`)}
                  {item(<EyeOff size={14} aria-hidden="true" />, t('myDay.menu.hide'), () => frame.patch({ hidden: true }), `my-day-hide-${module.id}`)}
                  {item(<Trash2 size={14} aria-hidden="true" />, t('myDay.menu.remove'), frame.remove, `my-day-remove-${module.id}`)}
                </div>
              )}
            </span>
          )}
        </span>
      </header>
      {children}
    </section>
  );
}
