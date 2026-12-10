/**
 * #962, FEAT-120: a wine as the audit log names it once its rows are gone —
 * "Producer — Name (vintage)", as it was when deleted.
 */
export const WINE_LABEL_SELECT = { producer: true, name: true, vintage: true } as const;

export type WineLabelSource = { producer: string | null; name: string; vintage: number | null };

export const wineLabel = (family: WineLabelSource) =>
  [family.producer, family.name].filter(Boolean).join(' — ') + (family.vintage ? ` (${family.vintage})` : '');
