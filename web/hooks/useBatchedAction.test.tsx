import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { toBatches } from '@/lib/bulk/batches';
import { useBatchedAction, type BatchOutcome } from './useBatchedAction';

const range = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i);

function setup(send: (batch: number[]) => Promise<number>) {
  const onSettled = vi.fn();
  const hook = renderHook(() => useBatchedAction<number[], number[], number>({
    split: (ids) => toBatches(ids, 500),
    send,
    sizeOf: (batch) => batch.length,
    onSettled,
  }));
  return { ...hook, onSettled };
}

describe('useBatchedAction (FEAT-117)', () => {
  it('FEAT-117-AC2: sends every batch in turn and counts the elements done, "1 500 / 3 000" on the way', async () => {
    const pending: Array<() => void> = [];
    const send = vi.fn((batch: number[]) => new Promise<number>((resolve) => { pending.push(() => resolve(batch.length)); }));
    const { result, onSettled } = setup(send);

    let run: Promise<BatchOutcome<number>> | undefined;
    act(() => { run = result.current.run(range(0, 3000)); });
    const seen = [result.current.progress];
    for (let i = 0; i < 5; i += 1) {
      await act(async () => { pending.shift()?.(); await Promise.resolve(); });
      seen.push(result.current.progress);
    }
    await act(async () => { pending.shift()?.(); await run; });

    expect(send).toHaveBeenCalledTimes(6);
    expect(seen.map((p) => `${p?.done} / ${p?.total}`)).toEqual([
      '0 / 3000', '500 / 3000', '1000 / 3000', '1500 / 3000', '2000 / 3000', '2500 / 3000',
    ]);
    expect(seen.every((p) => p?.status === 'running')).toBe(true);
    expect(await run).toMatchObject({ complete: true, done: 3000, total: 3000, results: [500, 500, 500, 500, 500, 500] });
    expect(result.current.progress).toBeNull();
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it('FEAT-117-AC3: an interruption says how many are done; resuming sends the rest only, never a batch twice', async () => {
    const sent: number[][] = [];
    let failOnce = true;
    const { result, onSettled } = setup(async (batch) => {
      if (batch[0] === 500 && failOnce) {
        failOnce = false;
        throw new Error('Network Error');
      }
      sent.push(batch);
      return batch.length;
    });

    let outcome: BatchOutcome<number> | undefined;
    await act(async () => { outcome = await result.current.run(range(0, 1200)); });

    expect(outcome).toMatchObject({ complete: false, done: 500, total: 1200 });
    expect(result.current.progress).toEqual({ done: 500, total: 1200, status: 'interrupted' });
    expect(onSettled).toHaveBeenLastCalledWith(expect.objectContaining({ complete: false, done: 500 }), range(0, 1200));

    await act(async () => { outcome = await result.current.resume(); });

    expect(outcome).toMatchObject({ complete: true, done: 1200, total: 1200, results: [500, 500, 200] });
    expect(sent).toEqual([range(0, 500), range(500, 500), range(1000, 200)]);
    expect(result.current.progress).toBeNull();
  });

  it('FEAT-117: a failure before anything is done leaves no progress (nothing was changed)', async () => {
    const { result } = setup(async () => { throw new Error('boom'); });
    let outcome: BatchOutcome<number> | undefined;
    await act(async () => { outcome = await result.current.run([1, 2]); });

    expect(outcome).toMatchObject({ complete: false, done: 0, total: 2 });
    expect(result.current.progress).toBeNull();
  });
});
