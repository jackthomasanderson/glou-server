/**
 * FEAT-117 (ux-ui.md §7.4): a bulk action has no cap for the member, but each
 * request of the API takes a bounded number of elements (MAX_BULK_WINES,
 * MAX_BULK_TASTINGS…). A selection larger than that is sent in batches, one
 * after the other, in the order given.
 *
 * `maxCount`: elements per batch. `weightOf` and `maxWeight`, when a request
 * also bounds a total (the bottles drunk at once, the bottle lines of the
 * wines edited): a batch stops before its weight would go past `maxWeight`.
 * An element heavier than `maxWeight` alone makes a batch of its own (the API
 * says why it refuses it).
 */
export function toBatches<T>(
  items: readonly T[],
  maxCount: number,
  weightOf?: (item: T) => number,
  maxWeight = Number.POSITIVE_INFINITY,
): T[][] {
  const batches: T[][] = [];
  let current: T[] = [];
  let weight = 0;
  for (const item of items) {
    const itemWeight = weightOf ? weightOf(item) : 0;
    if (current.length > 0 && (current.length >= maxCount || weight + itemWeight > maxWeight)) {
      batches.push(current);
      current = [];
      weight = 0;
    }
    current.push(item);
    weight += itemWeight;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}
