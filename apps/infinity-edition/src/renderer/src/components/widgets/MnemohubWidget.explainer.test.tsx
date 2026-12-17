// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MnemohubWidget.explainer.test.tsx — the Hub's own video (how to turn a
 * GitHub project into a cartridge): a button on the Hub's first screen that
 * plays it over the whole Hub, in the person's language.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { createRef } from 'react';
import MnemohubWidget from './MnemohubWidget';
import { mockMnemo } from '../../../../test/setup';

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo;
  mockMnemo.catalog.get.mockResolvedValue({ success: true, data: { apps: [], version: '1', verified: true, source: 'network' } });
  mockMnemo.plugins.externalStatus.mockResolvedValue({ success: true, data: { count: 0, allowed: true } });
  mockMnemo.plugins.getInstalled.mockResolvedValue({ success: true, plugins: [] });
  mockMnemo.license.getStatus.mockResolvedValue({ success: true, data: { licensed: false, source: 'NONE' } });
});
afterEach(() => { cleanup(); });

describe('MnemohubWidget — the explainer video', () => {
  it('a button in the header plays the video over the Hub; ✕ closes it', async () => {
    const canvasRef = createRef<HTMLDivElement>();
    let container!: HTMLElement;
    await act(async () => {
      ({ container } = render(
        <MnemohubWidget
          id={'mnemohub' as never}
          initialX={0} initialY={0} zIndex={1}
          canvasRef={canvasRef} others={[]}
          onFocus={vi.fn()} onClose={vi.fn()} onDragEnd={vi.fn()}
          onResizeEnd={vi.fn()} onGuide={vi.fn()}
        />,
      ));
    });
    const button = container.querySelector('[data-hub-explainer]') as HTMLButtonElement;
    expect(button).not.toBeNull();
    expect(container.querySelector('iframe')).toBeNull();
    fireEvent.click(button);
    const frame = container.querySelector('iframe') as HTMLIFrameElement;
    // The test language is English.
    expect(frame.src.startsWith('https://www.youtube-nocookie.com/embed/2Rm6lkap1w8?')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Close the video' }));
    expect(container.querySelector('iframe')).toBeNull();
  });
});
