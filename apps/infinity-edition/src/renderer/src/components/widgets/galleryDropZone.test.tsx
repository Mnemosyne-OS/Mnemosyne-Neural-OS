// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * galleryDropZone.test.tsx — which drops a zone claims, and which it lets pass.
 *
 * 🚨 THE NARROWING IS LOAD-BEARING, and it had no test. The helper's own comment
 * says a files-only zone must never intercept the gallery's in-app drags —
 * which travel as `text/plain` — and a mutation check that widened EVERY zone to
 * accept URLs killed nothing at all. That is the regression this file exists for:
 * with it, the image gallery would start swallowing a selection dragged towards
 * the chat, and the chat would silently never receive it.
 *
 * The zone that DOES want URLs is the link chips' icon field (doc 119 §11): an
 * image dragged out of a web page usually carries nothing else. It opts in by
 * passing `onDrop`, and that opt-in is per zone, never a global loosening.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { useState } from 'react';
import { useGalleryDropZone, type GalleryDropZoneOptions } from './galleryDropZone';

afterEach(cleanup);

/**
 * The zone element is held in STATE, not a `useRef` — the helper's own contract:
 * a ref never re-renders, so its effect would not learn the element arrived.
 */
function Harness({ probe, ...opts }: GalleryDropZoneOptions & { probe?: (over: boolean) => void }) {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const over = useGalleryDropZone(node, opts);
  probe?.(over);
  return <div ref={setNode} data-testid="zone" />;
}

function fire(el: Element, type: string, types: string[], data: Record<string, string> = {}, files: File[] = []) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', {
    value: { types, files, getData: (t: string) => data[t] ?? '' },
    configurable: true,
  });
  act(() => { el.dispatchEvent(event); });
  return event;
}

const png = () => new File(['x'], 'a.png', { type: 'image/png' });

describe('a files-only zone', () => {
  it('takes an OS file drop', () => {
    const onFiles = vi.fn();
    const { getByTestId } = render(<Harness enabled onFiles={onFiles} />);
    fire(getByTestId('zone'), 'drop', ['Files'], {}, [png()]);
    expect(onFiles).toHaveBeenCalledTimes(1);
    expect(onFiles.mock.calls[0]?.[0]).toHaveLength(1);
  });

  it('🚨 LETS PASS a drag that carries no file — the gallery\u2019s own drags', () => {
    // MNEMO_IMAGES_MIME and the viewer's plain-text path both look like this.
    // Claiming them here is how a selection dragged towards the chat vanishes.
    const onFiles = vi.fn();
    const { getByTestId } = render(<Harness enabled onFiles={onFiles} />);
    const event = fire(getByTestId('zone'), 'drop', ['text/plain'], { 'text/plain': 'C:/pics/a.png' });
    expect(onFiles).not.toHaveBeenCalled();
    // Not claimed: the event is left for whatever is listening above.
    expect(event.defaultPrevented).toBe(false);
  });

  it('lets a uri-list pass too', () => {
    const onFiles = vi.fn();
    const { getByTestId } = render(<Harness enabled onFiles={onFiles} />);
    fire(getByTestId('zone'), 'drop', ['text/uri-list'], { 'text/uri-list': 'https://a.example/x.png' });
    expect(onFiles).not.toHaveBeenCalled();
  });
});

describe('a zone that opted into any image source', () => {
  it('🚨 takes a URL-only drag', () => {
    const onDrop = vi.fn();
    const { getByTestId } = render(<Harness enabled onDrop={onDrop} />);
    const event = fire(getByTestId('zone'), 'drop', ['text/uri-list'], { 'text/uri-list': 'https://a.example/x.png' });
    expect(onDrop).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('takes a file drop too, through the same callback', () => {
    const onDrop = vi.fn();
    const onFiles = vi.fn();
    const { getByTestId } = render(<Harness enabled onDrop={onDrop} onFiles={onFiles} />);
    fire(getByTestId('zone'), 'drop', ['Files'], {}, [png()]);
    expect(onDrop).toHaveBeenCalledTimes(1);
    // 🚨 One shape per zone: onDrop wins, and onFiles is not ALSO called —
    // two handlers on one gesture would write the icon twice.
    expect(onFiles).not.toHaveBeenCalled();
  });

  it('still ignores a drag with neither files nor text', () => {
    const onDrop = vi.fn();
    const { getByTestId } = render(<Harness enabled onDrop={onDrop} />);
    fire(getByTestId('zone'), 'drop', ['application/x-mnemo-images'], {});
    expect(onDrop).not.toHaveBeenCalled();
  });
});

describe('the enabled gate and the hover state', () => {
  it('a disabled zone claims nothing', () => {
    const onDrop = vi.fn();
    const { getByTestId } = render(<Harness enabled={false} onDrop={onDrop} />);
    const event = fire(getByTestId('zone'), 'drop', ['Files'], {}, [png()]);
    expect(onDrop).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('lights up on a payload it wants, and not on one it does not', () => {
    const seen: boolean[] = [];
    const { getByTestId } = render(<Harness enabled onFiles={vi.fn()} probe={v => seen.push(v)} />);
    fire(getByTestId('zone'), 'dragenter', ['text/plain'], { 'text/plain': 'x' });
    expect(seen.at(-1)).toBe(false);
    fire(getByTestId('zone'), 'dragenter', ['Files'], {}, [png()]);
    expect(seen.at(-1)).toBe(true);
    fire(getByTestId('zone'), 'drop', ['Files'], {}, [png()]);
    expect(seen.at(-1)).toBe(false);
  });

  it('removes its listeners on unmount (rule 10)', () => {
    const onFiles = vi.fn();
    const { getByTestId, unmount } = render(<Harness enabled onFiles={onFiles} />);
    const el = getByTestId('zone');
    unmount();
    fire(el, 'drop', ['Files'], {}, [png()]);
    expect(onFiles).not.toHaveBeenCalled();
  });
});
