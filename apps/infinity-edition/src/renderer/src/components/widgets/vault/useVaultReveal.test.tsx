// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useVaultReveal.test.tsx — "here is the vault you just made", exercised for real.
 *
 * padReveal.dom.test.tsx pins the two hosts' WIRING to this hook (it greps their
 * source for the call sites) and the pure scroll-vs-flash decision is covered by
 * padReveal.test.ts, but the hook itself — unfolding the family, expanding the
 * ancestors, finding the tile in the DOM, and blinking or scrolling it — had no
 * test that actually ran it. This mounts the hook against a real (if tiny) tree
 * and a real (if jsdom) DOM.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup, act } from '@testing-library/react';
import { useRef } from 'react';
import { useVaultReveal, type RevealNode } from './useVaultReveal';

// jsdom has no Element.scrollTo — the "scroll" branch calls it directly.
beforeEach(() => {
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

const node = (id: string, children: RevealNode[] = []): RevealNode =>
  ({ manifest: { id, type: 'CUSTOM' }, children });

interface HarnessProps {
  nodes: RevealNode[];
  foldedGroups: Set<string>;
  expandedIds: Set<string>;
  onUnfoldGroup: (key: string) => void;
  onExpandAncestors: (ids: string[]) => void;
  /** Wraps every tile in a scrollable ancestor with fake geometry, so the hook
   * takes the "scroll" branch instead of the default jsdom "nothing scrolls". */
  scrollable?: boolean;
  triggerRef: { current: ((id: string) => void) | null };
}

function Harness({
  nodes, foldedGroups, expandedIds, onUnfoldGroup, onExpandAncestors, scrollable, triggerRef,
}: HarnessProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const { revealVault, flashId } = useVaultReveal({
    nodes, containerRef, foldedGroups, onUnfoldGroup, expandedIds, onExpandAncestors,
  });
  triggerRef.current = revealVault;

  const flat: RevealNode[] = [];
  (function walk(list: RevealNode[]) { for (const n of list) { flat.push(n); walk(n.children ?? []); } })(nodes);

  const tiles = (
    <>
      {flat.map(n => (
        <div
          key={n.manifest.id}
          data-tile={n.manifest.id}
          data-flashing={flashId === n.manifest.id ? 'true' : 'false'}
        />
      ))}
    </>
  );

  return (
    <div ref={containerRef}>
      {scrollable ? <div data-testid="scroller" style={{ overflowY: 'auto' }}>{tiles}</div> : tiles}
    </div>
  );
}

function setup(over: Partial<HarnessProps> = {}) {
  const triggerRef: HarnessProps['triggerRef'] = { current: null };
  const onUnfoldGroup = vi.fn();
  const onExpandAncestors = vi.fn();
  const utils = render(
    <Harness
      nodes={[node('dev')]}
      foldedGroups={new Set()}
      expandedIds={new Set()}
      onUnfoldGroup={onUnfoldGroup}
      onExpandAncestors={onExpandAncestors}
      triggerRef={triggerRef}
      {...over}
    />,
  );
  return { ...utils, triggerRef, onUnfoldGroup, onExpandAncestors };
}

describe('useVaultReveal — step 1: making the tile renderable', () => {
  it('unfolds the family the vault lives in', async () => {
    const { triggerRef, onUnfoldGroup } = setup({ foldedGroups: new Set(['CUSTOM']) });
    act(() => { triggerRef.current!('dev'); });
    await waitFor(() => expect(onUnfoldGroup).toHaveBeenCalledWith('CUSTOM'));
  });

  it('does not unfold a family that is already open', () => {
    // act() flushes the hook's synchronous effect before returning — nothing
    // async to wait for, so asserting right after it is the honest check
    // (a waitFor here would only be waiting on something already true).
    const { triggerRef, onUnfoldGroup } = setup({ foldedGroups: new Set() });
    act(() => { triggerRef.current!('dev'); });
    expect(onUnfoldGroup).not.toHaveBeenCalled();
  });

  it('expands only the ancestors, never the revealed vault\'s own children', () => {
    const tree = [node('parent', [node('dev')])];
    const { triggerRef, onExpandAncestors } = setup({ nodes: tree, expandedIds: new Set() });
    act(() => { triggerRef.current!('dev'); });
    expect(onExpandAncestors).toHaveBeenCalledWith(['parent']);
  });

  it('asks for nothing when every ancestor is already expanded', () => {
    const tree = [node('parent', [node('dev')])];
    const { triggerRef, onExpandAncestors } = setup({ nodes: tree, expandedIds: new Set(['parent']) });
    act(() => { triggerRef.current!('dev'); });
    expect(onExpandAncestors).not.toHaveBeenCalled();
  });

  it('does nothing for a vault not in the tree yet — a later render retries', () => {
    const { triggerRef, onUnfoldGroup, onExpandAncestors } = setup({ foldedGroups: new Set(['CUSTOM']) });
    act(() => { triggerRef.current!('not-loaded-yet'); });
    expect(onUnfoldGroup).not.toHaveBeenCalled();
    expect(onExpandAncestors).not.toHaveBeenCalled();
  });
});

describe('useVaultReveal — step 2: pointing at the tile', () => {
  it('blinks the tile when nothing above it can scroll', async () => {
    const { triggerRef } = setup({ nodes: [node('dev')], scrollable: false });
    act(() => { triggerRef.current!('dev'); });
    await waitFor(() => {
      expect(document.querySelector('[data-tile="dev"]')).toHaveAttribute('data-flashing', 'true');
    });
  });

  it('the blink is a moment: it clears itself after FLASH_MS', async () => {
    vi.useFakeTimers();
    const { triggerRef } = setup({ nodes: [node('dev')], scrollable: false });
    act(() => { triggerRef.current!('dev'); });
    // Flush the requestAnimationFrame that decides scroll-vs-flash.
    await act(async () => { await vi.advanceTimersByTimeAsync(20); });
    expect(document.querySelector('[data-tile="dev"]')).toHaveAttribute('data-flashing', 'true');
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(document.querySelector('[data-tile="dev"]')).toHaveAttribute('data-flashing', 'false');
  });

  it('scrolls the scrollable ancestor instead of flashing when one exists', async () => {
    const { triggerRef } = setup({ nodes: [node('dev')], scrollable: true });
    const scroller = screen.getByTestId('scroller');
    // jsdom never lays anything out — hand it geometry that says "there is more
    // to scroll", the same trick padReveal.test.ts documents.
    Object.defineProperty(scroller, 'scrollHeight', { value: 2000, configurable: true });
    Object.defineProperty(scroller, 'clientHeight', { value: 500, configurable: true });
    vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue(
      { top: 0, height: 500, left: 0, width: 300, right: 300, bottom: 500, x: 0, y: 0, toJSON() { return {}; } },
    );
    const tile = document.querySelector('[data-tile="dev"]') as HTMLElement;
    vi.spyOn(tile, 'getBoundingClientRect').mockReturnValue(
      { top: 1300, height: 100, left: 0, width: 300, right: 300, bottom: 1400, x: 0, y: 1300, toJSON() { return {}; } },
    );

    act(() => { triggerRef.current!('dev'); });
    await waitFor(() => expect(scroller.scrollTo).toHaveBeenCalled());
    expect(tile).toHaveAttribute('data-flashing', 'false');
  });

  it('a vault that never appears leaves nothing to clean up on unmount', () => {
    const { unmount, triggerRef } = setup({ nodes: [], scrollable: false });
    act(() => { triggerRef.current!('dev'); });
    expect(() => unmount()).not.toThrow();
  });
});
