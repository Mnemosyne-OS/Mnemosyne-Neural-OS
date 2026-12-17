// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DreamLedgerRow.test.tsx — the two-step revoke, and whether a fast double-click
 * can turn it into a one-step destruction.
 *
 * Revoking is deliberately gated behind an explanation strip (see the file's own
 * TSDoc): step 1 opens it, step 2 confirms. This file pins that a single click
 * on the ask-button can never itself call onReview, that the confirm strip only
 * exists after that first click, and — the part worth distrusting — that firing
 * the confirm button twice in the same tick (a double-click, or a stuck key)
 * cannot submit the revoke twice. `DreamWidget` (the real caller, out of this
 * zone) wires busy/confirmingRevoke exactly as the harness below does, so this
 * exercises the real contract rather than a simplified stand-in.
 */
import { useCallback, useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import DreamLedgerRow, { type DreamLedgerItem } from './DreamLedgerRow';

const t = (k: string) => k;

const ITEM: DreamLedgerItem = {
  id: 7, spine: 'FITNESS_TRAINING', status: 'sealed', route: 'local', gate: 'pass', sourceCount: 3,
};

/**
 * Mirrors DreamWidget's own review/confirmRevokeId wiring (read from the file,
 * this zone may not edit it): busyId set synchronously before the await,
 * confirmRevokeId cleared in the same breath, IPC call resolved by the test.
 */
function Harness({ onReviewCall, resolveDelayed }: { onReviewCall: ReturnType<typeof vi.fn>; resolveDelayed?: boolean }) {
  const [busyId, setBusyId] = useState<number | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<number | null>(null);

  const review = useCallback(async (id: number, action: 'approve' | 'revoke' | 'reset') => {
    onReviewCall(id, action);
    setBusyId(id);
    setConfirmRevokeId(null);
    if (resolveDelayed) {
      await new Promise(r => setTimeout(r, 0));
    }
    setBusyId(null);
  }, [onReviewCall, resolveDelayed]);

  return (
    <DreamLedgerRow
      c={ITEM}
      isOpen={false}
      detail={undefined}
      busy={busyId === ITEM.id}
      confirmingRevoke={confirmRevokeId === ITEM.id}
      onToggleDetail={() => {}}
      onAskRevoke={(id) => setConfirmRevokeId(confirmRevokeId === id ? null : id)}
      onCancelRevoke={() => setConfirmRevokeId(null)}
      onReview={(id, action) => void review(id, action)}
      t={t}
    />
  );
}

describe('DreamLedgerRow — revoke requires two clicks', () => {
  it('a single click on Revoke never calls onReview', () => {
    const onReviewCall = vi.fn();
    render(<Harness onReviewCall={onReviewCall} />);
    fireEvent.click(screen.getByText('dreamlab.revoke'));
    expect(onReviewCall).not.toHaveBeenCalled();
    // The explanation strip is now up, with its own confirm control.
    expect(screen.getByText('dreamlab.revoke_explain')).toBeInTheDocument();
    expect(screen.getByText('dreamlab.revoke_confirm')).toBeInTheDocument();
  });

  it('confirming actually calls onReview with the revoke action', () => {
    const onReviewCall = vi.fn();
    render(<Harness onReviewCall={onReviewCall} />);
    fireEvent.click(screen.getByText('dreamlab.revoke'));
    fireEvent.click(screen.getByText('dreamlab.revoke_confirm'));
    expect(onReviewCall).toHaveBeenCalledTimes(1);
    expect(onReviewCall).toHaveBeenCalledWith(ITEM.id, 'revoke');
  });

  it('double-clicking the ask button just toggles the strip open and closed, never confirms', () => {
    const onReviewCall = vi.fn();
    render(<Harness onReviewCall={onReviewCall} />);
    fireEvent.click(screen.getByText('dreamlab.revoke')); // opens the strip
    fireEvent.click(screen.getByText('dreamlab.revoke')); // closes it again
    expect(onReviewCall).not.toHaveBeenCalled();
    expect(screen.queryByText('dreamlab.revoke_explain')).not.toBeInTheDocument();
  });

  it('cancel dismisses the strip without ever calling onReview', () => {
    const onReviewCall = vi.fn();
    render(<Harness onReviewCall={onReviewCall} />);
    fireEvent.click(screen.getByText('dreamlab.revoke'));
    fireEvent.click(screen.getByText('dreamlab.cancel'));
    expect(onReviewCall).not.toHaveBeenCalled();
    expect(screen.queryByText('dreamlab.revoke_explain')).not.toBeInTheDocument();
  });

  it('a fast double-click on the confirm button cannot fire the revoke twice (resolved same tick)', () => {
    const onReviewCall = vi.fn();
    render(<Harness onReviewCall={onReviewCall} />);
    fireEvent.click(screen.getByText('dreamlab.revoke'));
    const confirmBtn = screen.getByText('dreamlab.revoke_confirm');
    // Two clicks fired back-to-back, synchronously, with no await between —
    // the closest a test can get to a mouse double-click racing React's render.
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);
    expect(onReviewCall).toHaveBeenCalledTimes(1);
  });

  it('a fast double-click cannot fire the revoke twice even when the IPC call is slow', async () => {
    const onReviewCall = vi.fn();
    render(<Harness onReviewCall={onReviewCall} resolveDelayed />);
    fireEvent.click(screen.getByText('dreamlab.revoke'));
    const confirmBtn = screen.getByText('dreamlab.revoke_confirm');
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);
    expect(onReviewCall).toHaveBeenCalledTimes(1);
    // Let the pending review() resolve so no act() warning leaks into other tests.
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
  });

  it('shows only the approve/revoke buttons for a draft, and reset for a revoked ledger', () => {
    const onReviewCall = vi.fn();
    const { rerender } = render(
      <DreamLedgerRow
        c={{ ...ITEM, status: 'draft' }}
        isOpen={false} detail={undefined} busy={false} confirmingRevoke={false}
        onToggleDetail={() => {}} onAskRevoke={() => {}} onCancelRevoke={() => {}}
        onReview={(id, action) => onReviewCall(id, action)} t={t}
      />,
    );
    expect(screen.getByText('dreamlab.approve')).toBeInTheDocument();
    expect(screen.getByText('dreamlab.revoke')).toBeInTheDocument();
    expect(screen.queryByText('dreamlab.reset')).not.toBeInTheDocument();

    rerender(
      <DreamLedgerRow
        c={{ ...ITEM, status: 'revoked' }}
        isOpen={false} detail={undefined} busy={false} confirmingRevoke={false}
        onToggleDetail={() => {}} onAskRevoke={() => {}} onCancelRevoke={() => {}}
        onReview={(id, action) => onReviewCall(id, action)} t={t}
      />,
    );
    expect(screen.getByText('dreamlab.reset')).toBeInTheDocument();
    expect(screen.queryByText('dreamlab.approve')).not.toBeInTheDocument();
    expect(screen.queryByText('dreamlab.revoke')).not.toBeInTheDocument();
  });

  it('while busy, the primary action row is replaced by a busy indicator', () => {
    const onReviewCall = vi.fn();
    render(
      <DreamLedgerRow
        c={ITEM} isOpen={false} detail={undefined} busy confirmingRevoke={false}
        onToggleDetail={() => {}} onAskRevoke={() => {}} onCancelRevoke={() => {}}
        onReview={(id, action) => onReviewCall(id, action)} t={t}
      />,
    );
    expect(screen.queryByText('dreamlab.revoke')).not.toBeInTheDocument();
  });

  it('clicking the row toggles the detail open state via onToggleDetail', () => {
    const onToggleDetail = vi.fn();
    render(
      <DreamLedgerRow
        c={ITEM} isOpen={false} detail={undefined} busy={false} confirmingRevoke={false}
        onToggleDetail={onToggleDetail} onAskRevoke={() => {}} onCancelRevoke={() => {}}
        onReview={() => {}} t={t}
      />,
    );
    fireEvent.click(screen.getByTitle('dreamlab.detail_open_hint'));
    expect(onToggleDetail).toHaveBeenCalledWith(ITEM.id);
  });

  it('renders the loaded detail: sources, model, and ledger text', () => {
    render(
      <DreamLedgerRow
        c={ITEM} isOpen detail={{
          sources: [{ vault: 'NOTES', count: 4 }],
          model: 'llama3-8b', updatedAt: null, gate: 'pass', ledger: 'Consolidated notes about training cadence.',
        }}
        busy={false} confirmingRevoke={false}
        onToggleDetail={() => {}} onAskRevoke={() => {}} onCancelRevoke={() => {}}
        onReview={() => {}} t={t}
      />,
    );
    expect(screen.getByText('NOTES · 4')).toBeInTheDocument();
    expect(screen.getByText('llama3-8b')).toBeInTheDocument();
    expect(screen.getByText('Consolidated notes about training cadence.')).toBeInTheDocument();
  });

  it('shows the loading and error states for the detail panel', () => {
    const { rerender } = render(
      <DreamLedgerRow
        c={ITEM} isOpen detail="loading" busy={false} confirmingRevoke={false}
        onToggleDetail={() => {}} onAskRevoke={() => {}} onCancelRevoke={() => {}}
        onReview={() => {}} t={t}
      />,
    );
    expect(screen.getByText('dreamlab.loading')).toBeInTheDocument();

    rerender(
      <DreamLedgerRow
        c={ITEM} isOpen detail="error" busy={false} confirmingRevoke={false}
        onToggleDetail={() => {}} onAskRevoke={() => {}} onCancelRevoke={() => {}}
        onReview={() => {}} t={t}
      />,
    );
    expect(screen.getByText('dreamlab.detail_error')).toBeInTheDocument();
  });
});
