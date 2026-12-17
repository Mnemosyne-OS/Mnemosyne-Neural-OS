// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { VerificationPanel } from './VerificationPanel';
import { runAnswerVerification, placeVerification, VERIFY_RENDERER_TIMEOUT_MS } from './useInferenceRunner';
import type { MessageVerification } from './chatTypes';
import type { CheckedClaim, VerificationResult } from '../../../../../shared/types/retrieval/answerVerifier';

const claim = (verdict: CheckedClaim['verdict'], text: string, start: number, extra: Partial<CheckedClaim> = {}): CheckedClaim =>
  ({ claim: text, start, end: start + text.length, verdict, sourceId: null, quote: null, missing: null, ...extra });

function done(claims: CheckedClaim[]): MessageVerification {
  const n = (v: string) => claims.filter((c) => c.verdict === v).length;
  const counts = { supported: n('supported'), partial: n('partial'), unsupported: n('unsupported'), total: claims.filter((c) => c.verdict !== 'not-a-claim').length };
  const result: VerificationResult = { status: 'verified', claims, dropped: [], counts, nothingSupported: counts.total > 0 && counts.supported + counts.partial === 0 };
  return { status: 'done', result, ms: 900 };
}

afterEach(() => { vi.useRealTimers(); });

describe('VerificationPanel', () => {
  it('lists the flagged claims — ⚠️ as visibly as ❌ — and keeps the proofs behind a disclosure', () => {
    render(<VerificationPanel verification={done([
      claim('supported', 'Grandma is from Sweden.', 0, { sourceId: 'S2', quote: 'grandma is from Sweden' }),
      claim('partial', 'She ran in May 2023.', 30, { missing: 'the year' }),
      claim('unsupported', 'She won a medal.', 60, { downgraded: 'quote-not-in-source' }),
    ])} />);
    expect(screen.getByText('She ran in May 2023.')).toBeTruthy();
    expect(screen.getByText('She won a medal.')).toBeTruthy();
    // The supported claim is behind the disclosure until asked for.
    expect(screen.queryByText('Grandma is from Sweden.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /verifyShowProofs|proof|preuve/i }));
    expect(screen.getByText('Grandma is from Sweden.')).toBeTruthy();
  });

  it('draws an overruled proof as unproven (⚠), not absent (✕)', () => {
    const { container } = render(<VerificationPanel verification={done([
      claim('supported', 'It uses extractVisualSubject().', 0, { sourceId: 'S1', quote: 'x y z' }),
      claim('unsupported', 'It uses a thing.', 40, { downgraded: 'quote-not-in-source' }),
      claim('unsupported', 'It won a medal.', 60),
    ])} />);
    const marks = [...container.querySelectorAll('li > span[aria-hidden="true"]')].map((s) => s.textContent);
    expect(marks).toEqual(['⚠', '✕']);
  });

  it('says a stale pending is interrupted, and that a failure is not a verdict', () => {
    const { container, rerender } = render(<VerificationPanel verification={{ status: 'pending', startedAt: 0 }} />);
    expect(container.textContent).toMatch(/interrupt/i);
    rerender(<VerificationPanel verification={{ status: 'failed', code: 'VERIFY_TIMEOUT' }} />);
    // A sentence, never the raw code (verifier pass, 2026-09-27).
    expect(container.textContent).not.toContain('VERIFY_TIMEOUT');
    expect(container.textContent).toMatch(/too long|trop de temps/i);
    rerender(<VerificationPanel verification={{ status: 'failed', code: 'SOMETHING_NEW' }} />);
    expect(container.textContent, 'an unknown code is shown, never hidden').toContain('SOMETHING_NEW');
  });

  it('says how many answer sentences could not be checked (M47)', () => {
    const v = done([claim('supported', 'Grandma is from Sweden.', 0)]);
    if (v.status !== 'done' || v.result.status !== 'verified') throw new Error('shape');
    v.result.dropped = [{ claim: 'x', reason: 'not-in-answer' }, { claim: 'y', reason: 'copied-from-source' }];
    const { container } = render(<VerificationPanel verification={v} />);
    expect(container.textContent).toMatch(/\+ 1 /);
  });
});

describe('VerificationPanel — export with the proofs (lot 5)', () => {
  const v = (): MessageVerification => ({
    ...(done([claim('supported', 'Theia sees.', 0, { sourceId: 'S1', quote: 'Theia is the vision engine' })]) as Extract<MessageVerification, { status: 'done' }>),
    sourceLabels: { S1: 'Agent Memory · 2026-08-27 · 5w ago' },
  });
  const dialog = () => window.mnemo.dialog as unknown as { showSaveDialog: ReturnType<typeof vi.fn>; writeFile: ReturnType<typeof vi.fn> };

  it('shows the source by its name, never by its id', () => {
    render(<VerificationPanel verification={v()} answer="Theia sees." question="Theia?" />);
    fireEvent.click(screen.getByRole('button', { name: /verifyShowProofs|proof|preuve/i }));
    expect(screen.getByText(/Agent Memory · 2026-08-27/)).toBeTruthy();
  });

  it('writes the proof where the person chose and says where', async () => {
    dialog().showSaveDialog.mockResolvedValueOnce('C:/tmp/proof.md');
    dialog().writeFile.mockResolvedValueOnce({ success: true });
    const { container } = render(<VerificationPanel verification={v()} answer="Theia sees." question="Theia?" />);
    await act(async () => { fireEvent.click(screen.getByText(/verifyExport|Export|Exporter/)); });
    const [path, md] = dialog().writeFile.mock.calls.at(-1)!;
    expect(path).toBe('C:/tmp/proof.md');
    expect(md).toContain('Theia?');
    expect(md).toContain('Agent Memory · 2026-08-27 · 5w ago');
    expect(container.textContent).toContain('C:/tmp/proof.md');
  });

  it('writes nothing and says nothing when the save dialog is cancelled', async () => {
    dialog().showSaveDialog.mockResolvedValueOnce(null);
    dialog().writeFile.mockClear();
    render(<VerificationPanel verification={v()} answer="a" question="q" />);
    await act(async () => { fireEvent.click(screen.getByText(/verifyExport|Export|Exporter/)); });
    expect(dialog().writeFile).not.toHaveBeenCalled();
  });

  it('says a failed write, with its reason', async () => {
    dialog().showSaveDialog.mockResolvedValueOnce('C:/tmp/p.md');
    dialog().writeFile.mockResolvedValueOnce({ success: false, error: 'Access denied' });
    const { container } = render(<VerificationPanel verification={v()} answer="a" question="q" />);
    await act(async () => { fireEvent.click(screen.getByText(/verifyExport|Export|Exporter/)); });
    expect(container.textContent).toContain('Access denied');
  });

  it('leaves no write deadline running when the write throws', async () => {
    vi.useFakeTimers();
    try {
      dialog().showSaveDialog.mockResolvedValueOnce('C:/tmp/p.md');
      dialog().writeFile.mockRejectedValueOnce(new Error('bridge gone'));
      const { container } = render(<VerificationPanel verification={v()} answer="a" question="q" />);
      const before = vi.getTimerCount();
      await act(async () => { fireEvent.click(screen.getByText(/verifyExport|Export|Exporter/)); });
      expect(container.textContent).toContain('bridge gone');
      expect(vi.getTimerCount()).toBe(before);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('placeVerification — the verdict lands on the answer that was checked', () => {
  const msg = (content: string, verification?: MessageVerification) => ({ role: 'mnemosyne' as const, content, verification });

  it('writes the outcome where its own pending mark stands', () => {
    const out = placeVerification([msg('q'), msg('Answer A', { status: 'pending', startedAt: 5 })], 1, { status: 'failed', code: 'X' }, 5);
    expect(out[1]!.verification).toEqual({ status: 'failed', code: 'X' });
  });

  it('writes NOTHING on another conversation that took the same index meanwhile', () => {
    const other = [msg('q'), msg('Answer B, never checked.')];
    const out = placeVerification(other, 1, { status: 'failed', code: 'X' }, 5);
    expect(out[1]!.verification).toBeUndefined();
  });

  it('writes nothing over a NEWER check of the same message', () => {
    const out = placeVerification([msg('q'), msg('A', { status: 'pending', startedAt: 9 })], 1, { status: 'failed', code: 'X' }, 5);
    expect(out[1]!.verification).toEqual({ status: 'pending', startedAt: 9 });
  });
});

describe('the panel clock (doc 129, M65)', () => {
  it('ticks while the check runs, and stops once a verdict is there', () => {
    vi.useFakeTimers();
    try {
      const { rerender } = render(<VerificationPanel verification={{ status: 'pending', startedAt: Date.now() }} />);
      expect(vi.getTimerCount()).toBe(1);
      rerender(<VerificationPanel verification={{ status: 'failed', code: 'VERIFY_TIMEOUT' }} />);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a failure says what main saw (verification pass 05/10)', () => {
  it('keeps the detail main sends and shows it next to the reason', async () => {
    const updates: MessageVerification[] = [];
    (window.mnemo.model.verifyAnswer as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ success: false, error: 'VERIFY_FAILED', detail: 'ROUTE_REFUSED: protected vault to cloud' });
    await runAnswerVerification('tok', 'x y z', (v) => updates.push(v!));
    expect(updates[1]).toEqual({ status: 'failed', code: 'VERIFY_FAILED', detail: 'ROUTE_REFUSED: protected vault to cloud' });
    const { container } = render(<VerificationPanel verification={updates[1]!} />);
    expect(container.textContent).toContain('ROUTE_REFUSED: protected vault to cloud');
  });

  it('draws no empty parentheses when there is no detail', () => {
    const { container } = render(<VerificationPanel verification={{ status: 'failed', code: 'VERIFY_TIMEOUT' }} />);
    expect(container.textContent).not.toContain('()');
  });
});

describe('runAnswerVerification', () => {
  it('goes pending, then writes the verdict on the message', async () => {
    const updates: MessageVerification[] = [];
    const data = done([claim('supported', 'x y z', 0)]);
    (window.mnemo.model.verifyAnswer as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ success: true, data: (data as { result: VerificationResult }).result });
    await runAnswerVerification('tok', 'x y z', (v) => updates.push(v!));
    expect(updates[0]!.status).toBe('pending');
    expect(updates[1]).toMatchObject({ status: 'done' });
  });

  it('a coded failure from main lands as "failed", with its code', async () => {
    const updates: MessageVerification[] = [];
    (window.mnemo.model.verifyAnswer as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ success: false, error: 'VERIFY_TURN_UNKNOWN' });
    await runAnswerVerification('tok', 'a', (v) => updates.push(v!));
    expect(updates.at(-1)).toEqual({ status: 'failed', code: 'VERIFY_TURN_UNKNOWN' });
  });

  it('stops waiting after its own deadline if main never answers', async () => {
    vi.useFakeTimers();
    const updates: MessageVerification[] = [];
    (window.mnemo.model.verifyAnswer as ReturnType<typeof vi.fn>).mockReturnValueOnce(new Promise(() => {}));
    const p = runAnswerVerification('tok', 'a', (v) => updates.push(v!));
    await act(async () => { await vi.advanceTimersByTimeAsync(VERIFY_RENDERER_TIMEOUT_MS + 1); });
    await p;
    expect(updates.at(-1)).toEqual({ status: 'failed', code: 'VERIFY_TIMEOUT' });
  });
});
