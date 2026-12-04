import { glouKey, safeReadStorage, safeWriteStorage } from '@/lib/safe-storage';
import type { InventoryCategory } from '@/lib/inventory/types';

// ─── FEAT-118 (#1045, ux-ui.md §10.4.1): the last cellar, on this device ─────
// The cellar of the last validated add is offered by the next add form. A
// device preference, like the scan's default cellar (FEAT-04): kept in this
// browser only, never sent to the server, so another device offers nothing.

const STORAGE_KEY = glouKey('add-form:last-cellar');

/** One memory for the bottles (wines, sparkling, spirits), one for the cigars. */
export type CellarMemoryKind = 'bottles' | 'cigars';

/** What is remembered: a cellar, or `null` when "Aucune cave" was chosen. */
type LastCellarMap = Partial<Record<CellarMemoryKind, string | null>>;

export const cellarMemoryKind = (category: InventoryCategory | string | null | undefined): CellarMemoryKind =>
  category === 'cigar' ? 'cigars' : 'bottles';

function readMap(): LastCellarMap {
  const raw = safeReadStorage('local', STORAGE_KEY);
  if (raw === null) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as LastCellarMap : {};
  } catch {
    return {};
  }
}

/** Remembers the cellar an add was validated with (`null`: "Aucune cave", kept as such). */
export function rememberLastCellar(kind: CellarMemoryKind, cellarId: string | null): void {
  safeWriteStorage('local', STORAGE_KEY, JSON.stringify({ ...readMap(), [kind]: cellarId }));
}

/**
 * The cellar to offer when nothing else says where the bottles go:
 * `undefined` when no add was validated on this device yet (the field starts
 * as before), `null` for "Aucune cave" — also when the remembered cellar is
 * gone or no longer among the member's cellars, without any message.
 */
export function rememberedCellar(
  kind: CellarMemoryKind,
  cellars: readonly { id: string }[] | undefined,
): string | null | undefined {
  const map = readMap();
  if (!(kind in map)) return undefined;
  const id = map[kind];
  if (typeof id !== 'string') return null;
  return cellars?.some((cellar) => cellar.id === id) ? id : null;
}
