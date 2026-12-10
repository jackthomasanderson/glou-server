import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { BatchOutcome } from './useBatchedAction';
import type { BulkDeleteTastingsResult } from '@shared/tastings';

// FEAT-117-AC3: the journal's bulk delete has no cap — the real hook, over the
// real HTTP client, the API answered by a stubbed fetch held request by request.

const toast = vi.hoisted(() => ({ notifySuccess: vi.fn(), notifyError: vi.fn(), notifyWarning: vi.fn() }));
vi.mock('@/lib/toast', () => toast);

import { useBulkDeleteTastings } from './useTastings';

let requests: { url: string; method: string; ids: string[] }[];
let release: Array<() => void>;
beforeEach(() => {
  requests = [];
  release = [];
  toast.notifySuccess.mockClear();
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const { ids } = JSON.parse(init!.body as string) as { ids: string[] };
    requests.push({ url, method: init?.method ?? 'GET', ids });
    await new Promise<void>((resolve) => { release.push(resolve); });
    return new Response(JSON.stringify({ data: { deleted: ids.length, notFound: 0 } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); });

/** Lets the request answered settle, and the next one go out. */
const answerNext = () => act(async () => {
  release.shift()?.();
  for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
});

describe('useBulkDeleteTastings (FEAT-117)', () => {
  it('FEAT-117-AC3: 1 200 tastings go in requests of 500, 500 and 200, the progress counting "500 / 1 200" then "1 000 / 1 200"', async () => {
    const queryClient = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useBulkDeleteTastings(), { wrapper });
    const ids = Array.from({ length: 1200 }, (_, i) => `t${i}`);

    let run: Promise<BatchOutcome<BulkDeleteTastingsResult>> | undefined;
    await act(async () => { run = result.current.run(ids); await Promise.resolve(); });
    const seen = [result.current.progress];
    await answerNext();
    seen.push(result.current.progress);
    await answerNext();
    seen.push(result.current.progress);
    await answerNext();
    const outcome = await run!;

    for (const request of requests) {
      expect(request.method).toBe('POST');
      expect(request.url).toMatch(/\/tastings\/bulk-delete$/);
    }
    expect(requests.map((request) => request.ids.length)).toEqual([500, 500, 200]);
    expect(requests.flatMap((request) => request.ids)).toEqual(ids);
    expect(seen.map((progress) => `${progress?.done} / ${progress?.total} ${progress?.status}`)).toEqual([
      '0 / 1200 running', '500 / 1200 running', '1000 / 1200 running',
    ]);
    expect(outcome).toMatchObject({ complete: true, done: 1200, total: 1200 });
    expect(result.current.progress).toBeNull();
    expect(toast.notifySuccess).toHaveBeenCalledWith('toast.tasting.bulkDeleteSuccess', { count: 1200 });
  });
});
