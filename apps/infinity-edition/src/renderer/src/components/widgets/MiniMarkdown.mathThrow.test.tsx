// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Rule 13 of doc 136: an exception from KaTeX that is not a parse error (a
 * RangeError on deep nesting, measured) shows the formula's source and says so.
 * Its own file: the loaded renderer is module-level.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';

vi.mock('./katexRender', () => ({ renderTex: () => { throw new RangeError('Maximum call stack size exceeded'); } }));

import MiniMarkdown from './MiniMarkdown';

describe('MiniMarkdown — KaTeX throws', () => {
  it('the formula stays as its source, the sentence around it intact, and the failure is said', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { container } = render(<MiniMarkdown text="avant $x^2$ après" />);
    await waitFor(() => expect(warn).toHaveBeenCalled());
    expect(container.textContent).toBe('avant $x^2$ après');
    expect(container.querySelector('[data-math-source]')?.textContent).toBe('$x^2$');
    warn.mockRestore();
  });
});
