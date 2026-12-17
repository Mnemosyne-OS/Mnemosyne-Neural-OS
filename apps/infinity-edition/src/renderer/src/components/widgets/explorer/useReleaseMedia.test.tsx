// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useReleaseMedia — the player on screen keeps its file, the one that left lets go.
 */
import { StrictMode, useRef } from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useReleaseMedia } from './useReleaseMedia';

function Player({ src }: { src: string }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useReleaseMedia(ref, src);
  return <video key={src} ref={ref} src={src} data-testid="v" />;
}

describe('useReleaseMedia', () => {
  it('keeps the src of a player StrictMode mounts twice', () => {
    const { getByTestId } = render(<StrictMode><Player src="mnemo-media://f/a?k=1" /></StrictMode>);
    expect(getByTestId('v').getAttribute('src')).toBe('mnemo-media://f/a?k=1');
  });

  it('keeps the src of the new player when the film changes', () => {
    const { getByTestId, rerender } = render(<Player src="mnemo-media://f/a?k=1" />);
    rerender(<Player src="mnemo-media://f/b?k=1" />);
    expect(getByTestId('v').getAttribute('src')).toBe('mnemo-media://f/b?k=1');
  });

  it('empties a player that left the screen', () => {
    const { getByTestId, unmount } = render(<Player src="mnemo-media://f/a?k=1" />);
    const el = getByTestId('v');
    unmount();
    expect(el.hasAttribute('src')).toBe(false);
  });

  it('empties the old player when the film changes', () => {
    const { getByTestId, rerender } = render(<Player src="mnemo-media://f/a?k=1" />);
    const old = getByTestId('v');
    rerender(<Player src="mnemo-media://f/b?k=1" />);
    expect(old.hasAttribute('src')).toBe(false);
  });
});
