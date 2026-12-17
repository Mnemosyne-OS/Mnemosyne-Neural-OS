// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ScamCheckWidget.test.tsx — the « Check a message » window and its model
 * (doc 243 lot 1).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import ScamCheckWidget from '../ScamCheckWidget';
import { LEVEL_TONE, errorKey, readItems, reasonLine } from './scamCheckModel';

vi.mock('../WidgetShell', () => ({
  default: ({ children, title }: { children: React.ReactNode; title: string }) => <div data-testid="shell" data-title={title}>{children}</div>,
}));
const props = {} as ComponentProps<typeof ScamCheckWidget>;
const analyze = () => window.mnemo.scamCheck.analyze as unknown as ReturnType<typeof vi.fn>;

const LEVEL3 = {
  level: 3,
  reasons: [
    { id: 'lookalike_domain', strength: 'strong', evidence: 'ameli-renouvellement.com ~ ameli', detail: { host: 'ameli-renouvellement.com', officialDomain: 'ameli.fr' } },
    { id: 'urgency_words', strength: 'weak', evidence: 'sous 24h' },
  ],
  extracted: { linkHosts: ['ameli-renouvellement.com'], emails: [], phones: ['06 12 34 56 78'], ipLinks: [] },
};

beforeEach(() => { analyze().mockReset(); });

function paste(text: string): void {
  fireEvent.change(document.getElementById('scam-text')!, { target: { value: text } });
}

describe('scamCheckModel', () => {
  it('never paints level 0 as a success: no signal found proves nothing', () => {
    expect(LEVEL_TONE[0]).toBe('neutral');
    expect(LEVEL_TONE[3]).toBe('danger');
  });
  it('names the host and the real domain in the sentence, and shows the excerpt of the others', () => {
    expect(reasonLine(LEVEL3.reasons[0] as never)).toEqual({
      key: 'scamCheck.reason.lookalike_domain',
      params: { evidence: 'ameli-renouvellement.com ~ ameli', host: 'ameli-renouvellement.com', official: 'ameli.fr' },
      excerpt: null,
    });
    expect(reasonLine(LEVEL3.reasons[1] as never).excerpt).toBe('sous 24h');
    expect(reasonLine({ id: 'addresses_ai_blocked', strength: 'strong', evidence: 'PromptShield' }).excerpt).toBeNull();
  });
  it('reads an unknown error or a timeout as the generic failure', () => {
    expect(errorKey('TOO_LONG')).toBe('scamCheck.error.TOO_LONG');
    expect(errorKey('ANALYZE_FAILED')).toBe('scamCheck.error.failed');
    expect(errorKey(undefined)).toBe('scamCheck.error.failed');
    expect(readItems(LEVEL3 as never)).toEqual(['ameli-renouvellement.com', '06 12 34 56 78']);
  });
});

describe('ScamCheckWidget', () => {
  it('checks only once something is pasted, then shows the level and its reasons', async () => {
    analyze().mockResolvedValue({ success: true, data: LEVEL3 });
    const { container } = render(<ScamCheckWidget {...props} />);
    const button = container.querySelector('.scam-btn') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    paste('Ameli : mettez a jour votre carte sur ameli-renouvellement.com sous 24h');
    fireEvent.change(document.getElementById('scam-sender')!, { target: { value: '  06 12 34 56 78 ' } });
    fireEvent.click(button);
    await waitFor(() => expect(container.querySelector('.scam-level')).not.toBeNull());
    expect(analyze()).toHaveBeenCalledWith({ text: 'Ameli : mettez a jour votre carte sur ameli-renouvellement.com sous 24h', sender: '06 12 34 56 78' });
    expect(container.querySelector('.scam-result')?.className).toContain('tone-danger');
    expect(container.querySelector('.scam-level')?.getAttribute('data-level')).toBe('3');
    const items = [...container.querySelectorAll('.scam-reasons li')];
    expect(items).toHaveLength(2);
    expect(items[0]!.textContent).toContain('ameli-renouvellement.com');
    expect(items[0]!.textContent).toContain('ameli.fr');
    expect(items[1]!.querySelector('.scam-chip')?.textContent).toBe('sous 24h');
  });

  it('shows what it read as plain text, never as a link', async () => {
    analyze().mockResolvedValue({ success: true, data: LEVEL3 });
    const { container } = render(<ScamCheckWidget {...props} />);
    paste('x');
    fireEvent.click(container.querySelector('.scam-btn')!);
    await waitFor(() => expect(container.querySelector('.scam-read')).not.toBeNull());
    expect(container.querySelectorAll('a')).toHaveLength(0);
    expect(container.querySelector('.scam-read')?.textContent).toContain('06 12 34 56 78');
  });

  it('paints level 0 in the neutral tone, with no reason listed', async () => {
    analyze().mockResolvedValue({ success: true, data: { level: 0, reasons: [], extracted: { linkHosts: [], emails: [], phones: [], ipLinks: [] } } });
    const { container } = render(<ScamCheckWidget {...props} />);
    paste('Coucou');
    fireEvent.click(container.querySelector('.scam-btn')!);
    await waitFor(() => expect(container.querySelector('.scam-result')).not.toBeNull());
    expect(container.querySelector('.scam-result')?.className).toContain('tone-neutral');
    expect(container.querySelector('.scam-reasons')).toBeNull();
  });

  it('shows an error when main refuses or the call fails, and clears it on the next edit', async () => {
    analyze().mockResolvedValueOnce({ success: false, error: 'TOO_LONG' }).mockRejectedValueOnce(new Error('timeout'));
    const { container } = render(<ScamCheckWidget {...props} />);
    paste('long');
    fireEvent.click(container.querySelector('.scam-btn')!);
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    const first = screen.getByRole('alert').textContent;
    paste('long again');
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(container.querySelector('.scam-btn')!);
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect(screen.getByRole('alert').textContent).not.toBe(first);
  });
});
