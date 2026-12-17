// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * Filing a meeting's appointments (doc 153 §5): Google first so the local copy
 * carries its id (no duplicate at the next sync), a Google refusal still filed
 * locally and NAMED, a local refusal never reported done.
 */
import { describe, it, expect, vi } from 'vitest';
import { fileAppointments, type FileDeps } from './meetingAppointments';
import type { AppointmentDraft } from './meetingPlan';

const A: AppointmentDraft = { title: 'Suivi', startAt: Date.UTC(2026, 9, 20, 8), allDay: false };
const B: AppointmentDraft = { title: 'Rendu', startAt: Date.UTC(2026, 9, 30), allDay: true };
const okLocal: FileDeps['fileLocally'] = async (events) => ({ ok: true, added: events.length, skipped: 0, truncated: 0, filed: [] });

describe('fileAppointments', () => {
  it('local only: nothing goes to Google', async () => {
    const createInGoogle = vi.fn();
    const fileLocally = vi.fn(okLocal);
    const r = await fileAppointments([A], false, { createInGoogle, fileLocally });
    expect(createInGoogle).not.toHaveBeenCalled();
    expect(fileLocally.mock.calls[0]![0][0]).not.toHaveProperty('sourceId');
    expect(r).toEqual({ added: 1, inGoogle: 0, googleFailed: [], localError: null });
  });

  it('also in Google: the local copy carries the Google id, so a sync recognises it', async () => {
    const createInGoogle = vi.fn(async () => ({ success: true, data: { id: 'g1', calendarId: 'primary', title: 'Suivi', startAt: A.startAt, allDay: false, htmlLink: 'https://calendar.google.com/g1' } }));
    const fileLocally = vi.fn(okLocal);
    const r = await fileAppointments([A], true, { createInGoogle, fileLocally });
    expect(fileLocally.mock.calls[0]![0][0]).toMatchObject({ sourceId: 'google:primary:g1', sourceUrl: 'https://calendar.google.com/g1' });
    expect(r.inGoogle).toBe(1);
  });

  it('a Google refusal for one is still filed locally, and named', async () => {
    const createInGoogle = vi.fn()
      .mockResolvedValueOnce({ success: false, error: 'API_NOT_ENABLED' })
      .mockResolvedValueOnce({ success: true, data: { id: 'g2', calendarId: 'primary', title: 'Rendu', startAt: B.startAt, allDay: true } });
    const fileLocally = vi.fn(okLocal);
    const r = await fileAppointments([A, B], true, { createInGoogle, fileLocally });
    expect(fileLocally.mock.calls[0]![0]).toHaveLength(2);
    expect(r).toEqual({ added: 2, inGoogle: 1, googleFailed: [{ title: 'Suivi', code: 'API_NOT_ENABLED' }], localError: null });
  });

  it('a local refusal is reported, never « added »', async () => {
    const r = await fileAppointments([A], false, {
      createInGoogle: vi.fn(),
      fileLocally: async () => ({ ok: false, error: 'WRITE_FAILED', skipped: 0, truncated: 0 }),
    });
    expect(r).toEqual({ added: 0, inGoogle: 0, googleFailed: [], localError: 'WRITE_FAILED' });
  });
});
