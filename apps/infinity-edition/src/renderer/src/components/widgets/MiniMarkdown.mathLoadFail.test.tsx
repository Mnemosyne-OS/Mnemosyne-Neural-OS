// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Rules 10 and 11 of doc 136 when the KaTeX chunk fails to load. Its own file:
 * the loader state is module-level.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';

const attempts = vi.hoisted(() => ({ n: 0 }));
vi.mock('./katexRender', () => { attempts.n += 1; throw new Error('chunk load failed (simulated)'); });

import MiniMarkdown from './MiniMarkdown';

describe('MiniMarkdown — KaTeX cannot be loaded', () => {
  it('the formula stays as the model wrote it, the failure is said, and the next formula asks again', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { container } = render(<MiniMarkdown text="aire $\pi r^2$ ici" />);
    await waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    expect(container.textContent).toBe('aire $\\pi r^2$ ici');
    expect(container.querySelector('[data-math-source]')?.textContent).toBe('$\\pi r^2$');
    expect(container.querySelector('[data-math]')).toBeNull();
    // A failed load is not kept as the answer: a second formula triggers a second attempt.
    render(<MiniMarkdown text="et $x$" />);
    await waitFor(() => expect(warn).toHaveBeenCalledTimes(2));
    expect(attempts.n).toBe(2);
    warn.mockRestore();
  });
});
