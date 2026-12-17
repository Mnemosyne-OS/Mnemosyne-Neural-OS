// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, expect, it, vi } from 'vitest';
import { cartridgeActions } from './pluginCartridgeActions';
import { CREDIT_PURCHASE_EVENT, takeCreditPurchaseIntent } from '../../lib/creditPurchaseIntent';
import type { ActionContext } from './pluginBridgeTypes';

const run = (fromFocusedFrame: boolean) =>
  cartridgeActions['credits.offer']!.handler({ pluginId: 'vitrine-studio', payload: {}, fromFocusedFrame } as unknown as ActionContext);

describe('credits.offer (a cartridge\'s « Buy credits » button under a credit refusal)', () => {
  it('opens the wallet on its « Add credit » sheet from a click in the frame', () => {
    const wallet = vi.fn();
    const sheet = vi.fn();
    window.addEventListener('mnemo:open-wallet', wallet);
    window.addEventListener(CREDIT_PURCHASE_EVENT, sheet);
    expect(run(true)).toEqual({ opened: true });
    expect(wallet).toHaveBeenCalledTimes(1);
    expect(sheet).toHaveBeenCalledTimes(1);
    expect(takeCreditPurchaseIntent(), 'the sheet opens even if the wallet mounts later').toBe(true);
    window.removeEventListener('mnemo:open-wallet', wallet);
    window.removeEventListener(CREDIT_PURCHASE_EVENT, sheet);
  });

  it('🚨 refuses without a click: a cartridge cannot pop the wallet by itself', () => {
    const wallet = vi.fn();
    window.addEventListener('mnemo:open-wallet', wallet);
    expect(() => run(false)).toThrow('NOT_FROM_A_GESTURE');
    expect(wallet).not.toHaveBeenCalled();
    expect(takeCreditPurchaseIntent()).toBe(false);
    window.removeEventListener('mnemo:open-wallet', wallet);
  });
});
