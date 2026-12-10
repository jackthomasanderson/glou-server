import { VINTAGE_MIN, type WineColor } from '../../../../shared/inventory';
import { NAME_MAX_LENGTH } from '../../../../shared/product';
import type { EnrichmentFields, SeenPriceReading } from '../../../../shared/enrichment';

// FEAT-121: a value is proposed only within the limits the wine's form takes
// (inventory.schema.ts); a value outside them is left out, never corrected.

/** The longest region or appellation, grape name, and the most grapes a wine takes. */
const PLACE_MAX_LENGTH = 200;
const GRAPE_MAX_LENGTH = 100;
const GRAPES_MAX = 10;
/** The drinking window's years the form takes. */
const WINDOW_MIN = 1800;
const WINDOW_MAX = 2200;
/** The largest price a reading takes (`Decimal(12, 2)`). */
const PRICE_MAX = 9_999_999_999.99;

/** A text trimmed, kept only when not empty and within `max` characters. */
export function text(value: unknown, max = NAME_MAX_LENGTH): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.replace(/\s+/g, ' ').trim();
  return trimmed && trimmed.length <= max ? trimmed : undefined;
}

export const place = (value: unknown) => text(value, PLACE_MAX_LENGTH);

/** A number, or a numeric text (`"13,5 % vol"` reads 13.5). */
export function numberOf(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value !== 'string') return undefined;
  const match = value.replace(/\s/g, '').match(/-?\d+(?:[.,]\d+)?/);
  return match ? Number(match[0].replace(',', '.')) : undefined;
}

export function alcohol(value: unknown): number | undefined {
  const degree = numberOf(value);
  return degree !== undefined && degree > 0 && degree <= 100 ? degree : undefined;
}

/** A vintage: a whole year from VINTAGE_MIN to this year. */
export function vintage(value: unknown): number | undefined {
  const year = numberOf(value);
  return year !== undefined && Number.isInteger(year) && year >= VINTAGE_MIN && year <= new Date().getFullYear() ? year : undefined;
}

/** The grapes, as listed: kept only when every one fits and there are at most ten. */
export function grapes(values: unknown[]): string[] | undefined {
  const names: string[] = [];
  for (const value of values) {
    const name = text(value, Number.MAX_SAFE_INTEGER);
    if (!name) continue;
    if (name.length > GRAPE_MAX_LENGTH) return undefined;
    if (!names.some((known) => known.toLowerCase() === name.toLowerCase())) names.push(name);
  }
  return names.length > 0 && names.length <= GRAPES_MAX ? names : undefined;
}

/** The drinking window, one end or both; a window the wrong way round is never proposed. */
export function drinkingWindow(from: unknown, to: unknown): Pick<EnrichmentFields, 'peakMaturityFrom' | 'peakMaturityTo'> {
  const year = (value: unknown) => {
    const n = numberOf(value);
    return n !== undefined && Number.isInteger(n) && n >= WINDOW_MIN && n <= WINDOW_MAX ? n : undefined;
  };
  const start = year(from);
  const end = year(to);
  if (start !== undefined && end !== undefined && start > end) return {};
  return { ...(start !== undefined ? { peakMaturityFrom: start } : {}), ...(end !== undefined ? { peakMaturityTo: end } : {}) };
}

/** A price as a reading: positive, two decimals, in a currency named by its ISO 4217 code. */
export function price(amount: unknown, currency: unknown): SeenPriceReading | undefined {
  const value = numberOf(amount);
  const code = typeof currency === 'string' ? currency.trim().toUpperCase() : '';
  if (value === undefined || value <= 0 || value > PRICE_MAX || !/^[A-Z]{3}$/.test(code)) return undefined;
  return { amount: Math.round(value * 100) / 100, currency: code };
}

/** An address on `https`, read against `base` when relative; any other address is left out. */
export function httpsUrl(value: unknown, base?: string): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  try {
    const url = new URL(value.trim().startsWith('//') ? `https:${value.trim()}` : value.trim(), base);
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** Lower case, without accents, ligatures spelt out: how names are compared. */
export function folded(value: string): string {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/ß/g, 'ss');
}

const COLOR_WORDS: Record<string, WineColor> = {
  rouge: 'red', red: 'red', tinto: 'red', rosso: 'red', rot: 'red',
  blanc: 'white', white: 'white', blanco: 'white', bianco: 'white', weiss: 'white', branco: 'white',
  rose: 'rosé', rosado: 'rosé', rosato: 'rosé', pink: 'rosé',
  orange: 'orange',
};

/** The colour a word names (`rouge`, `white`, `rosé`…), or undefined. */
export function colorOfWord(word: string): WineColor | undefined {
  return COLOR_WORDS[folded(word)];
}

/** The colour a short text names when it names exactly one (`"Vin rouge"` reads red), or undefined. */
export function colorOfText(value: unknown): WineColor | undefined {
  if (typeof value !== 'string') return undefined;
  const colors = new Set(folded(value).split(/[^a-z]+/).map(colorOfWord).filter((color) => color !== undefined));
  return colors.size === 1 ? [...colors][0] : undefined;
}
