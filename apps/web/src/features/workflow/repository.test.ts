import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiWorkflowRepository } from './repository';
import { ApiAdminRepository } from '@/features/admin/repository';
import { apiGetAll, setRefreshHandler } from '@/services/api';
import { uploadCertificatePhoto } from '@/services/supabase';
import { RegistrationResultUnknownError } from './domain';
import type { RegistrationInput } from './types';

const registrationInput: RegistrationInput = {
  donorId: 'donor-1',
  donorName: 'Nguyễn Văn A',
  donorPhone: null,
  campaign: {
    id: 'campaign-1',
    name: 'Đợt hiến hôm nay',
    location: 'TP.HCM',
    startsAt: '2026-12-07T09:00:00Z',
    endsAt: '2026-12-07T14:00:00Z',
  },
  slot: {
    id: 'slot-1',
    startsAt: '2026-12-07T10:00:00Z',
    endsAt: '2026-12-07T11:00:00Z',
  },
  health: { answers: { UNWELL_NOW: false }, confirmed: true },
};

const ok = (
  data: unknown,
  meta?: { page: number; limit: number; total: number },
) =>
  new Response(
    JSON.stringify({ success: true, data, ...(meta ? { meta } : {}) }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    },
  );
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  setRefreshHandler(null);
});

describe('real API workflow adapters', () => {
  it('confirms a saved registration after the POST response is lost without posting twice', async () => {
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(ok([{
        id: 'registration-1',
        donorId: 'donor-1',
        campaignId: 'campaign-1',
        timeSlotId: 'slot-1',
        status: 'SCHEDULED',
      }]));
    vi.stubGlobal('fetch', fetchMock);
    const timeout = vi.spyOn(AbortSignal, 'timeout');

    const saved = await new ApiWorkflowRepository().register(registrationInput);

    expect(saved.id).toBe('registration-1');
    expect(saved.status).toBe('SCHEDULED');
    expect(timeout).toHaveBeenCalledWith(30_000);
    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual([
      '/api/registrations',
      '/api/registrations/my?limit=100',
    ]);
    timeout.mockRestore();
  });

  it('does not claim success when a lost POST response cannot be reconciled', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue(ok([]));
    vi.stubGlobal('fetch', fetchMock);

    const result = new ApiWorkflowRepository().register(registrationInput);
    const assertion = expect(result).rejects.toBeInstanceOf(RegistrationResultUnknownError);
    await vi.runAllTimersAsync();
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('loads all pages while preserving campaign filters', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        ok([{ id: 'first' }], { page: 1, limit: 1, total: 2 }),
      )
      .mockResolvedValueOnce(
        ok([{ id: 'second' }], { page: 2, limit: 1, total: 2 }),
      );
    vi.stubGlobal('fetch', fetchMock);
    expect(await apiGetAll('/blood-bags?campaignId=campaign-1')).toEqual([
      { id: 'first' },
      { id: 'second' },
    ]);
    expect(fetchMock.mock.calls[1]?.[0]).toContain('campaignId=campaign-1');
    expect(fetchMock.mock.calls[1]?.[0]).toContain('page=2');
  });

  it('loads later pages concurrently and keeps their order', async () => {
    let finishSecond: ((response: Response) => void) | undefined;
    const second = new Promise<Response>((resolve) => { finishSecond = resolve; });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(ok([{ id: 'first' }], { page: 1, limit: 1, total: 3 }))
      .mockReturnValueOnce(second)
      .mockResolvedValueOnce(ok([{ id: 'third' }], { page: 3, limit: 1, total: 3 }));
    vi.stubGlobal('fetch', fetchMock);

    const result = apiGetAll('/registrations/my');
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    finishSecond!(ok([{ id: 'second' }], { page: 2, limit: 1, total: 3 }));
    expect(await result).toEqual([
      { id: 'first' }, { id: 'second' }, { id: 'third' },
    ]);
  });

  it('finds the actual screening ID through the queue instead of querying by check-in ID', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      ok([
        {
          id: 'checkin-1',
          registrationId: 'registration-1',
          checkedInAt: '2030-01-01T08:00:00Z',
          registration: {
            id: 'registration-1',
            donorId: 'donor-1',
            campaignId: 'campaign-1',
            status: 'CONFIRMED',
          },
          screening: { id: 'screening-1', status: 'WAITING_REVIEW' },
        },
      ]),
    );
    vi.stubGlobal('fetch', fetchMock);
    expect(
      (await new ApiWorkflowRepository().screeningFor('registration-1'))?.id,
    ).toBe('screening-1');
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/screenings/queue');
  });

  it('surfaces failed workflow requests so the UI can display an error and retry', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new Error('Disconnected')),
    );
    const repository = new ApiWorkflowRepository();
    await expect(repository.myRegistrations()).rejects.toThrow('Disconnected');
    await expect(repository.bloodBags()).rejects.toThrow('Disconnected');
    await expect(repository.screeningQueue()).rejects.toThrow('Disconnected');
    await expect(repository.eligibleForBag()).rejects.toThrow('Disconnected');
  });

  it('never presents a failed settings write as a saved setting', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({
              success: false,
              error: { code: 'FORBIDDEN', message: 'Forbidden' },
            }),
            { status: 403 },
          ),
        ),
    );
    await expect(
      new ApiAdminRepository().updateSetting('site_name', { value: 'new' }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('preserves unknown historical volumes instead of inventing a donation volume', async () => {
    const history = [
      {
        id: 'registration-1',
        volumeMl: null,
        bloodGroup: null,
        status: 'COMPLETED',
      },
    ];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok(history)));
    expect(await new ApiWorkflowRepository().history()).toEqual(history);
  });

  it('uploads certificate photos via the backend API instead of anonymous Supabase Storage', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://demo.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');
    vi.stubEnv('VITE_USE_MOCK_WORKFLOW', 'false');

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            publicUrl: 'https://demo.supabase.co/storage/v1/object/public/donor-certificates/u1/cert.png',
            storagePath: 'u1/cert.png',
          },
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const file = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'cert.png', {
      type: 'image/png',
    });
    const result = await uploadCertificatePhoto(file, 'u1');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/certificates/upload-photo');
    expect(result.publicUrl).toContain('/donor-certificates/u1/cert.png');
    expect(result.isLocalFallback).toBe(false);
  });
});
