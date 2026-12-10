import { describe, expect, it } from 'vitest';
import { toBatches } from './batches';

const range = (count: number) => Array.from({ length: count }, (_, i) => i);

describe('toBatches (FEAT-117)', () => {
  it('FEAT-117-AC2: 3 000 wines go in six batches of 500, in order, none left out', () => {
    const batches = toBatches(range(3000), 500);

    expect(batches.map((batch) => batch.length)).toEqual([500, 500, 500, 500, 500, 500]);
    expect(batches.flat()).toEqual(range(3000));
  });

  it('FEAT-117-AC3: 1 200 tastings go in batches of 500, 500 and 200', () => {
    expect(toBatches(range(1200), 500).map((batch) => batch.length)).toEqual([500, 500, 200]);
  });

  it('FEAT-117: a selection within one request makes one batch; none, no batch', () => {
    expect(toBatches(range(30), 500)).toEqual([range(30)]);
    expect(toBatches([], 500)).toEqual([]);
  });

  it('FEAT-117: a batch also stops before its weight goes past the most a request takes', () => {
    // "Marquer comme bus": 1 000 bottles at most per request.
    const wines = [{ count: 400 }, { count: 400 }, { count: 300 }, { count: 100 }];
    const batches = toBatches(wines, 500, (wine) => wine.count, 1000);

    expect(batches).toEqual([[wines[0], wines[1]], [wines[2], wines[3]]]);
  });

  it('FEAT-117: an element heavier than the most a request takes goes alone', () => {
    const batches = toBatches([1, 1200, 1], 500, (n) => n, 1000);

    expect(batches).toEqual([[1], [1200], [1]]);
  });
});
