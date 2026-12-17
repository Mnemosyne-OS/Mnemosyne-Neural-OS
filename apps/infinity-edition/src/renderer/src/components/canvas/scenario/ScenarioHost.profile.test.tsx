// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The chip's audience read through the real door (window.mnemo.profile.get),
 * which the other host tests bypass by passing `identities`. Adopted from the
 * verification pass (doc 125).
 */
import { describe, it, expect, vi, type Mock } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import ScenarioHost from './ScenarioHost';

const profileGet = () => window.mnemo.profile.get as unknown as Mock;

describe('ScenarioHost reads the profile itself', () => {
  it('a student profile gets the chip through profile.get', async () => {
    profileGet().mockResolvedValueOnce({ identity: ['student'] });
    render(<ScenarioHost deskIsEmpty blocked={false} />);
    await waitFor(() => expect(screen.getByTestId('scenario-launchers')).toBeTruthy());
  });

  it('a profile with no student identity: no chip', async () => {
    profileGet().mockResolvedValueOnce({ identity: ['researcher', 'developer', 'creative', 'personal'] });
    render(<ScenarioHost deskIsEmpty blocked={false} />);
    await waitFor(() => expect(profileGet()).toHaveBeenCalled());
    await new Promise(r => setTimeout(r, 20));
    expect(screen.queryByTestId('scenario-launchers')).toBeNull();
  });

  it('a profile.get that rejects offers no chip and says so', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    profileGet().mockRejectedValueOnce(new Error('boom'));
    render(<ScenarioHost deskIsEmpty blocked={false} />);
    await waitFor(() => expect(err).toHaveBeenCalled());
    expect(screen.queryByTestId('scenario-launchers')).toBeNull();
  });
});
