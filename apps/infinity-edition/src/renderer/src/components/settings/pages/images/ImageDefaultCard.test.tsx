// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ImageDefaultCard — Settings › Images › Generation, with no way to draw ready.
 *
 * images-generation-key-pointer (2026-11-14): the card used the chat's
 * sentence, « add a key in Settings › Images », shown ON Settings › Images,
 * which holds no key field. The keys are in Intelligence › Keys.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ImageDefaultCard from './ImageDefaultCard';
import { consumeSettingsDeepLink } from '../../../../lib/settingsDeepLink';

const imageRoutes = vi.mocked(window.mnemo.theia.imageRoutes);

beforeEach(() => {
  consumeSettingsDeepLink();
  imageRoutes.mockResolvedValue({ success: true, data: { routes: [] } } as never);
});

describe('ImageDefaultCard with no way to draw', () => {
  it('opens Intelligence › Keys instead of naming the page it is on', async () => {
    const user = userEvent.setup();
    render(<ImageDefaultCard />);

    const addKey = await screen.findByTestId('image-default-add-key');
    expect(screen.getByTestId('image-default-no-door').textContent).not.toMatch(/Settings › Images/);

    await user.click(addKey);
    expect(consumeSettingsDeepLink()).toEqual({ page: 'api', tab: 'keys' });
  });

  it('names the card below that draws on this machine, by its title', async () => {
    render(<ImageDefaultCard />);
    expect((await screen.findByTestId('image-default-no-door')).textContent).toContain('« Generate on this machine »');
  });

  // Review 2026-11-14: the card read the doors once. A model installed in the
  // card below, the one it points at, left it saying nothing can draw.
  it('reads the doors again when the page says the local models changed', async () => {
    imageRoutes.mockClear();
    const { rerender } = render(<ImageDefaultCard reloadKey={0} />);
    await screen.findByTestId('image-default-no-door');
    expect(imageRoutes).toHaveBeenCalledTimes(1);

    imageRoutes.mockResolvedValue({
      success: true,
      data: { routes: [{ route: 'local', available: true, models: [{ id: 'sdxl-turbo', label: 'SDXL Turbo', method: 'predict', route: 'local', supportsMask: false }] }] },
    } as never);
    rerender(<ImageDefaultCard reloadKey={1} />);

    await waitFor(() => expect(screen.queryByTestId('image-default-no-door')).toBeNull());
    expect(imageRoutes).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('radiogroup')).toBeTruthy();
  });
});
