import {
  AROMATIC_PROFILE_MAX_LENGTH, VIVINO_TASTE_AXES, vivinoTasteStep,
  type EnrichmentFieldSource, type EnrichmentProposal, type SeenPriceReading, type SourceReadingsInput,
  type VivinoRatingReading, type VivinoTaste, type VivinoFlavorGroup,
} from '@shared/enrichment';
import type { Wire } from '@shared/wire';

// FEAT-121 (ux-ui.md §10.16.1): what the review screen shows and what
// « Appliquer » writes. Pure: no network, no translation (the screen words
// the rows). A source proposes; only the rows checked are written.

type Proposal = Wire<EnrichmentProposal>;

/** The rows of the review, in the order of the screen. */
export const REVIEW_ROWS = [
  'name', 'producer', 'vintage', 'color', 'grapeVarieties', 'aromaticProfile', 'alcoholDegree', 'window',
  'region', 'appellation', 'photo', 'rating', 'seenPrice', 'taste',
] as const;
export type ReviewRowId = (typeof REVIEW_ROWS)[number];

/** The rows kept apart from the member's data (note, price seen, taste): not part of the cellar's value. */
export const READING_ROWS: readonly ReviewRowId[] = ['rating', 'seenPrice', 'taste'];

/**
 * #1131: the rows a category's form has no field for, never proposed (a value
 * checked would be lost, or saved where the member can no longer change it).
 */
const ROWS_WITHOUT_FIELD: Partial<Record<string, readonly ReviewRowId[]>> = {
  sparkling: ['color', 'grapeVarieties', 'alcoholDegree'],
  spirit: ['vintage', 'color', 'grapeVarieties', 'window'],
  cigar: ['vintage', 'color', 'grapeVarieties', 'aromaticProfile', 'alcoholDegree', 'window', 'region', 'rating', 'taste'],
};

/** What the sheet (or the form) holds now, the « valeur actuelle » of the review. */
export interface ReviewCurrent {
  category: string;
  values: Partial<Record<'name' | 'producer' | 'vintage' | 'color' | 'grapeVarieties' | 'aromaticProfile'
    | 'alcoholDegree' | 'peakMaturityFrom' | 'peakMaturityTo' | 'region' | 'appellation' | 'photoUrl', unknown>>;
  vivinoRating?: (VivinoRatingReading & { readAt: string }) | null;
  seenPrice?: (SeenPriceReading & { readAt: string }) | null;
  vivinoTaste?: (VivinoTaste & { readAt: string }) | null;
  /** #1141: the member's expert mode; without it the form has no Appellation field, so none is proposed. */
  expert: boolean;
}

export interface ReviewRow {
  id: ReviewRowId;
  /** The sheet already holds something here: the box starts unchecked and says « Remplacer ». */
  filled: boolean;
  /** The aromas, as the text written in the member's language (only the `aromaticProfile` row). */
  text?: string;
}

const isFilled = (value: unknown): boolean =>
  value != null && value !== '' && !(Array.isArray(value) && value.length === 0);

/** The aromas written as the profile: the groups joined, whole ones only, within the field's limit. */
export function aromaticProfileText(groups: readonly VivinoFlavorGroup[], name: (group: VivinoFlavorGroup) => string): string {
  const kept: string[] = [];
  for (const group of groups) {
    const next = [...kept, name(group)].join(', ');
    if (next.length > AROMATIC_PROFILE_MAX_LENGTH) break;
    kept.push(name(group));
  }
  return kept.join(', ');
}

/** The rows a proposal offers for what the sheet holds: only those the source has a value for. */
export function reviewRows(
  proposal: Proposal, current: ReviewCurrent, flavorName: (group: VivinoFlavorGroup) => string,
): ReviewRow[] {
  const { fields } = proposal;
  const held = current.values;
  const rows: ReviewRow[] = [];
  const without: readonly ReviewRowId[] = [...(ROWS_WITHOUT_FIELD[current.category] ?? []), ...(current.expert ? [] : ['appellation' as const])];
  const add = (id: ReviewRowId, filled: boolean, text?: string) => {
    if (!without.includes(id)) rows.push({ id, filled, ...(text ? { text } : {}) });
  };

  if (fields.name) add('name', isFilled(held.name));
  if (fields.producer) add('producer', isFilled(held.producer));
  if (fields.vintage != null) add('vintage', isFilled(held.vintage));
  // Sparkling keeps the colour typed (Vivino's colour is a still wine's): ROWS_WITHOUT_FIELD.
  if (fields.color) add('color', isFilled(held.color));
  if (fields.grapeVarieties && fields.grapeVarieties.length > 0) add('grapeVarieties', isFilled(held.grapeVarieties));
  const aromas = proposal.vivinoTaste?.flavorGroups ?? [];
  const profile = fields.aromaticProfile ?? (aromas.length > 0 ? aromaticProfileText(aromas, flavorName) : '');
  if (profile) add('aromaticProfile', isFilled(held.aromaticProfile), profile);
  if (fields.alcoholDegree != null) add('alcoholDegree', isFilled(held.alcoholDegree));
  if (fields.peakMaturityFrom != null || fields.peakMaturityTo != null) {
    add('window', isFilled(held.peakMaturityFrom) || isFilled(held.peakMaturityTo));
  }
  if (fields.region) add('region', isFilled(held.region));
  if (fields.appellation) add('appellation', isFilled(held.appellation));
  if (proposal.photo) add('photo', isFilled(held.photoUrl));
  if (proposal.vivinoRating) add('rating', current.vivinoRating != null);
  if (proposal.seenPrice) add('seenPrice', current.seenPrice != null);
  if (proposal.vivinoTaste && Object.keys(proposal.vivinoTaste.structure).length > 0) add('taste', current.vivinoTaste != null);
  return rows;
}

/** Empty on the sheet: checked at the start; filled: the member checks it to replace. */
export const startsChecked = (row: ReviewRow): boolean => !row.filled;

/** What « Appliquer » writes for the rows checked. */
export interface ReviewApplied {
  /** The page of origin, the provenance of the photo too. */
  origin: EnrichmentFieldSource;
  /** Description fields to write (never the photo: it is stored first, see `photo`). */
  values: Record<string, unknown>;
  /** The provenance of each field written, and of each reading. */
  fieldSources: Record<string, EnrichmentFieldSource>;
  readings: SourceReadingsInput;
  /** How many boxes were checked (« 4 champs appliqués »). */
  checkedCount: number;
  /** The photo to store with Glou's photos, when its row is checked. */
  photo?: { url: string };
}

export function applyReview(proposal: Proposal, rows: readonly ReviewRow[], checked: ReadonlySet<ReviewRowId>): ReviewApplied {
  const origin: EnrichmentFieldSource = { source: 'enrichment', provider: proposal.source, url: proposal.sourceUrl };
  const { fields } = proposal;
  const applied: ReviewApplied = { origin, values: {}, fieldSources: {}, readings: {}, checkedCount: rows.filter((row) => checked.has(row.id)).length };
  const put = (keys: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(keys)) {
      applied.values[key] = value;
      applied.fieldSources[key] = origin;
    }
  };
  for (const row of rows) {
    if (!checked.has(row.id)) continue;
    switch (row.id) {
      case 'name': put({ name: fields.name }); break;
      case 'producer': put({ producer: fields.producer }); break;
      case 'vintage': put({ vintage: fields.vintage }); break;
      case 'color': put({ color: fields.color }); break;
      case 'grapeVarieties': put({ grapeVarieties: fields.grapeVarieties }); break;
      case 'aromaticProfile': put({ aromaticProfile: row.text }); break;
      case 'alcoholDegree': put({ alcoholDegree: fields.alcoholDegree }); break;
      case 'window':
        put({
          ...(fields.peakMaturityFrom != null ? { peakMaturityFrom: fields.peakMaturityFrom } : {}),
          ...(fields.peakMaturityTo != null ? { peakMaturityTo: fields.peakMaturityTo } : {}),
        });
        break;
      case 'region': put({ region: fields.region }); break;
      case 'appellation': put({ appellation: fields.appellation }); break;
      case 'photo': applied.photo = { url: proposal.photo!.url }; break;
      case 'rating':
        applied.readings.vivinoRating = { ...proposal.vivinoRating!, readAt: proposal.readAt };
        applied.fieldSources.vivinoRating = origin;
        break;
      case 'seenPrice':
        applied.readings.seenPrice = { ...proposal.seenPrice!, readAt: proposal.readAt };
        applied.fieldSources.seenPrice = origin;
        break;
      case 'taste':
        applied.readings.vivinoTaste = { ...proposal.vivinoTaste!, readAt: proposal.readAt };
        applied.fieldSources.vivinoTaste = origin;
        break;
    }
  }
  return applied;
}

/** The axes of a taste that Vivino gave, in the screen's order, each with its step (« veryLow » … « veryHigh »). */
export function tasteSteps(taste: VivinoTaste) {
  return VIVINO_TASTE_AXES.filter((axis) => taste.structure[axis] != null)
    .map((axis) => ({ axis, value: taste.structure[axis]!, step: vivinoTasteStep(taste.structure[axis]!) }));
}
