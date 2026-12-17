// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CustomSelect — the app's dropdown, replacing the native `<select>`.
 *
 * A native `<select>` popup is drawn by the OS, not by us: on Windows it lands
 * as a white system list in the middle of a dark panel and no CSS can reach it.
 * This one renders the list itself, through a portal so `overflow:hidden`
 * parents can't clip it, and keeps the keyboard contract (arrows, Home/End,
 * Enter, Escape, type-ahead-free but focus-tracked).
 *
 * Styling follows doc 59 §3.4: `--bg-panel` (OPAQUE — a `--bg-surface` wash
 * lets the page bleed through, the ChatScopePill bug), hairline border,
 * radius 10, selected row = accent wash + accent text + dot.
 * Every colour is a variable so the light theme follows for free.
 */
import { useState, useRef, useEffect, useCallback } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { createPortal } from 'react-dom';
import { useDismissOnOutside } from '../../hooks/useDismissOnOutside';

export interface SelectOption {
  value: string;
  label: string;
  icon?: string;
  description?: string;
  disabled?: boolean;
}

interface CustomSelectProps {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  width?: string | number;
}

interface DropdownPos { top: number; left: number; width: number; openUp: boolean; maxH: number; }

export default function CustomSelect({
  value, options, onChange, placeholder = '—', disabled = false, width = '100%',
}: CustomSelectProps) {
  const [open, setOpen]         = useState(false);
  const [pos, setPos]           = useState<DropdownPos | null>(null);
  const [focused, setFocused]   = useState(-1);

  const triggerRef  = useRef<HTMLButtonElement>(null);
  const dropRef     = useRef<HTMLDivElement>(null);
  const itemRefs    = useRef<(HTMLButtonElement | null)[]>([]);

  const selected    = options.find(o => o.value === value);
  const activeIndex = options.findIndex(o => o.value === value);

  // ── Position ────────────────────────────────────────────────────────────────
  const calcPos = useCallback(() => {
    if (!triggerRef.current) return;
    const r          = triggerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - r.bottom - 8;
    const spaceAbove = r.top - 8;
    const itemH      = options.length * 52;
    const maxH       = Math.min(itemH, 240);
    const openUp     = spaceBelow < maxH && spaceAbove > spaceBelow;
    setPos({
      top:   openUp ? r.top - Math.min(maxH, spaceAbove) - 2 : r.bottom + 2,
      left:  r.left,
      width: r.width,
      openUp,
      maxH:  openUp ? Math.min(maxH, spaceAbove) : Math.min(maxH, spaceBelow),
    });
  }, [options.length]);

  // ── Open / close ────────────────────────────────────────────────────────────
  const openDropdown = () => {
    if (disabled) return;
    calcPos();
    setOpen(true);
    setFocused(activeIndex >= 0 ? activeIndex : 0);
  };

  const closeDropdown = () => { setOpen(false); setFocused(-1); };

  const toggleDropdown = () => open ? closeDropdown() : openDropdown();

  // ── Outside press — BOTH the trigger and the dropdown panel count as inside.
  // The hook owns the event: pointerdown in capture, never mousedown, which the
  // canvas plane does not emit at all. It still fires before click, which is
  // what this dropdown needed from mousedown in the first place.
  useDismissOnOutside(open, closeDropdown, [triggerRef, dropRef]);

  // A dropdown positioned against its trigger has nothing to hold on to once
  // the page moves under it.
  //
  // 🪤 The list scrolling ITSELF is not the page moving (field 2026-09-02,
  // "je peux pas déplier les voix"): the capture listener also receives the
  // listbox's own `scroll`, and opening scrolls the selected row into view —
  // so any selection past the first ~4 rows closed the menu in the frame it
  // opened. A long voice list with a deep selection could never be changed.
  useEffect(() => {
    if (!open) return;
    const onScroll = (e: Event) => {
      const target = e.target as Node | null;
      if (target && dropRef.current?.contains(target)) return;
      closeDropdown();
    };
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', closeDropdown);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', closeDropdown);
    };
  }, [open]);

  // ── Auto-scroll focused item into view ──────────────────────────────────────
  useEffect(() => {
    if (focused >= 0 && itemRefs.current[focused]) {
      itemRefs.current[focused]?.scrollIntoView({ block: 'nearest' });
    }
  }, [focused]);

  // ── Keyboard navigation ──────────────────────────────────────────────────────
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    const enabledIndices = options.map((o, i) => (!o.disabled ? i : -1)).filter(i => i >= 0);

    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        openDropdown();
      }
      return;
    }

    switch (e.key) {
      case 'ArrowDown': {
        e.preventDefault();
        const next = enabledIndices.find(i => i > focused) ?? enabledIndices[0] ?? 0;
        setFocused(next);
        break;
      }
      case 'ArrowUp': {
        e.preventDefault();
        const prev = [...enabledIndices].reverse().find(i => i < focused) ?? enabledIndices[enabledIndices.length - 1] ?? 0;
        setFocused(prev);
        break;
      }
      case 'Home': {
        e.preventDefault();
        setFocused(enabledIndices[0] ?? 0);
        break;
      }
      case 'End': {
        e.preventDefault();
        setFocused(enabledIndices[enabledIndices.length - 1] ?? 0);
        break;
      }
      case 'Enter':
      case ' ': {
        e.preventDefault();
        if (focused >= 0 && !options[focused]?.disabled) {
          onChange(options[focused]?.value ?? '');
          closeDropdown();
        }
        break;
      }
      case 'Escape':
      case 'Tab': {
        closeDropdown();
        triggerRef.current?.focus();
        break;
      }
    }
  };

  // ── Select an item ───────────────────────────────────────────────────────────
  const selectItem = (opt: SelectOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    closeDropdown();
    triggerRef.current?.focus();
  };

  // ── Render ───────────────────────────────────────────────────────────────────
  return (
    <div style={{ position: 'relative', width }} onKeyDown={handleKeyDown}>

      {/* Trigger button */}
      <button
        ref={triggerRef}
        onClick={toggleDropdown}
        aria-haspopup="listbox"
        aria-expanded={open}
        style={{
          width: '100%', padding: '9px 12px',
          display: 'flex', alignItems: 'center', gap: '8px',
          background: open ? 'var(--bg-surface-hover)' : 'var(--bg-surface)',
          border: `1px solid ${open ? 'var(--border-active)' : 'var(--border-subtle)'}`,
          borderRadius: '8px',
          color: selected ? 'var(--text-primary)' : 'var(--text-muted)',
          cursor: disabled ? 'not-allowed' : 'pointer',
          fontSize: '13px', textAlign: 'left',
          transition: 'border-color 150ms ease-out, background 150ms ease-out',
          opacity: disabled ? 0.5 : 1,
          outline: 'none',
        }}
      >
        {selected?.icon && <span style={{ fontSize: '15px', flexShrink: 0 }}>{selected.icon}</span>}
        <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {selected?.label ?? placeholder}
        </span>
        <svg
          width="12" height="12" viewBox="0 0 12 12" fill="none"
          style={{ flexShrink: 0, transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 200ms ease-out', opacity: 0.5 }}
        >
          <path d="M2 4L6 8L10 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {/* Dropdown — rendered in portal to escape overflow:hidden parents */}
      {open && pos && createPortal(
        <AnimatePresence>
          <motion.div
            ref={dropRef}
            key="dropdown"
            role="listbox"
            initial={{ opacity: 0, y: pos.openUp ? 4 : -4, scaleY: 0.95 }}
            animate={{ opacity: 1, y: 0, scaleY: 1 }}
            exit={{ opacity: 0, y: pos.openUp ? 4 : -4, scaleY: 0.95 }}
            transition={{ duration: 0.13, ease: 'easeOut' }}
            style={{
              position: 'fixed',
              top: pos.top,
              left: pos.left,
              width: pos.width,
              zIndex: 999999,
              // OPAQUE panel — doc 59 §1.5. A --bg-surface wash bleeds the page through.
              background: 'var(--bg-panel)',
              backdropFilter: 'blur(14px)',
              border: '1px solid var(--border-subtle)',
              borderRadius: '10px',
              padding: '4px',
              overflowY: 'auto',
              overflowX: 'hidden',
              boxShadow: '0 12px 32px rgba(0,0,0,0.45)',
              transformOrigin: pos.openUp ? 'bottom' : 'top',
              maxHeight: `${pos.maxH}px`,
            }}
          >
            {options.map((opt, i) => {
              const isSelected = opt.value === value;
              const isFocused  = i === focused;
              return (
                <button
                  key={opt.value}
                  ref={el => { itemRefs.current[i] = el; }}
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => !opt.disabled && setFocused(i)}
                  onMouseDown={e => {
                    // Prevent the trigger's outside-click handler from firing before click
                    e.preventDefault();
                  }}
                  onClick={() => selectItem(opt)}
                  style={{
                    width: '100%', padding: '8px 10px', borderRadius: '6px',
                    display: 'flex', alignItems: 'center', gap: '8px',
                    // Selected = accent wash + ring (§1.2); focus/hover = plain wash.
                    background: isSelected
                      ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 14%, transparent)'
                      : isFocused ? 'var(--bg-surface)' : 'transparent',
                    boxShadow: isSelected
                      ? 'inset 0 0 0 1px color-mix(in srgb, var(--accent-violet, #7c4dff) 30%, transparent)'
                      : 'none',
                    border: 'none',
                    color: opt.disabled
                      ? 'var(--text-muted)'
                      : isSelected
                        ? 'var(--accent-violet, #7c4dff)'
                        : 'var(--text-secondary)',
                    cursor: opt.disabled ? 'not-allowed' : 'pointer',
                    fontSize: '11.5px', textAlign: 'left',
                    opacity: opt.disabled ? 0.4 : 1,
                    transition: 'background 80ms ease-out',
                    outline: 'none',
                  }}
                >
                  {opt.icon && <span style={{ fontSize: '15px', flexShrink: 0 }}>{opt.icon}</span>}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{opt.label}</div>
                    {opt.description && (
                      <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '1px' }}>{opt.description}</div>
                    )}
                  </div>
                  {isSelected && (
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" style={{ flexShrink: 0, opacity: 0.6 }}>
                      <path d="M2 6L5 9L10 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </button>
              );
            })}
          </motion.div>
        </AnimatePresence>,
        document.body
      )}
    </div>
  );
}
