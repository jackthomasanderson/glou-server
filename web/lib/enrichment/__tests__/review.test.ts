import { describe, it, expect } from 'vitest';
import { applyReview, aromaticProfileText, reviewRows, startsChecked, type ReviewCurrent } from '../review';
import type { Proposal } from '../client';

// FEAT-121 (ux-ui §10.16.1): what the review offers and what « Appliquer » writes.

const flavor = (group: string) => group;
const proposal: Proposal = {
  source: 'vivino', sourceUrl: 'https://www.vivino.com/w/1', siteName: 'Vivino', readAt: '2026-12-09T10:00:00.000Z',
  fields: { color: 'red', grapeVarieties: ['Merlot'], alcoholDegree: 13.5, peakMaturityFrom: 2026, peakMaturityTo: 2035, region: 'Margaux', appellation: 'Margaux' },
  photo: { url: 'https://images.vivino.com/p.png' },
  vivinoRating: { rating: 4.2, ratingCount: 1234 },
  seenPrice: { amount: 18, currency: 'EUR' },
  vivinoTaste: { structure: { intensity: 0.8 }, flavorGroups: ['oak', 'red_fruit'] },
};
const empty: ReviewCurrent = { category: 'wine', expert: true, values: {} };

describe('review rows', () => {
  it('FEAT-121-AC13: a field empty on the sheet starts checked, a filled one starts unchecked', () => {
    const rows = reviewRows(proposal, { ...empty, values: { region: 'Graves', color: undefined } }, flavor);
    const byId = Object.fromEntries(rows.map((row) => [row.id, startsChecked(row)]));
    expect(byId.region).toBe(false);
    expect(byId.appellation).toBe(true);
    expect(byId.color).toBe(true);
  });

  it('keeps one row and one box for both ends of the drinking window', () => {
    const rows = reviewRows(proposal, empty, flavor);
    expect(rows.filter((row) => row.id === 'window')).toHaveLength(1);
    const applied = applyReview(proposal, rows, new Set(['window']));
    expect(applied.values).toEqual({ peakMaturityFrom: 2026, peakMaturityTo: 2035 });
  });

  it('offers a row only for what the source has, in the screen order', () => {
    const rows = reviewRows({ ...proposal, photo: undefined, vivinoRating: undefined, seenPrice: undefined, vivinoTaste: undefined }, empty, flavor);
    expect(rows.map((row) => row.id)).toEqual(['color', 'grapeVarieties', 'alcoholDegree', 'window', 'region', 'appellation']);
  });

  it('leaves out the colour of sparkling wine (the colour typed stays)', () => {
    expect(reviewRows(proposal, { ...empty, category: 'sparkling' }, flavor).some((row) => row.id === 'color')).toBe(false);
  });

  it('#1131: proposes only the fields the category\'s form carries', () => {
    const ids = (category: string) => reviewRows(proposal, { ...empty, category }, flavor).map((row) => row.id);
    expect(ids('sparkling')).not.toContain('grapeVarieties');
    expect(ids('sparkling')).not.toContain('alcoholDegree');
    expect(ids('sparkling')).toContain('window');
    for (const id of ['vintage', 'color', 'grapeVarieties', 'window'] as const) expect(ids('spirit')).not.toContain(id);
    expect(ids('spirit')).toContain('alcoholDegree');
    for (const id of ['color', 'grapeVarieties', 'aromaticProfile', 'alcoholDegree', 'window', 'region', 'taste'] as const) {
      expect(ids('cigar')).not.toContain(id);
    }
  });

  it('#1141: without expert mode, no Appellation row (the form shows that field in expert mode only); nothing else changes', () => {
    const ids = (expert: boolean) => reviewRows(proposal, { ...empty, expert }, flavor).map((row) => row.id);
    expect(ids(true)).toContain('appellation');
    expect(ids(false)).not.toContain('appellation');
    expect(ids(false)).toEqual(ids(true).filter((id) => id !== 'appellation'));
  });

  it('proposes the aromas as the aromatic profile text', () => {
    const rows = reviewRows(proposal, empty, flavor);
    expect(rows.find((row) => row.id === 'aromaticProfile')?.text).toBe('oak, red_fruit');
  });

  it('shows the readings as filled when a reading exists, so they start unchecked', () => {
    const rows = reviewRows(proposal, { ...empty, vivinoRating: { rating: 4, ratingCount: 3, readAt: '2026-01-01' } }, flavor);
    expect(startsChecked(rows.find((row) => row.id === 'rating')!)).toBe(false);
    expect(startsChecked(rows.find((row) => row.id === 'seenPrice')!)).toBe(true);
  });
});

describe('applyReview', () => {
  it('writes only the rows checked, each with its page of origin', () => {
    const rows = reviewRows(proposal, empty, flavor);
    const applied = applyReview(proposal, rows, new Set(['region', 'rating', 'photo']));
    expect(applied.values).toEqual({ region: 'Margaux' });
    expect(applied.fieldSources.region).toEqual({ source: 'enrichment', provider: 'vivino', url: 'https://www.vivino.com/w/1' });
    expect(applied.readings.vivinoRating).toEqual({ rating: 4.2, ratingCount: 1234, readAt: proposal.readAt });
    expect(applied.photo).toEqual({ url: 'https://images.vivino.com/p.png' });
    expect(applied.values).not.toHaveProperty('appellation');
  });

  it('writes nothing when nothing is checked', () => {
    const applied = applyReview(proposal, reviewRows(proposal, empty, flavor), new Set());
    expect(applied.values).toEqual({});
    expect(applied.readings).toEqual({});
    expect(applied.photo).toBeUndefined();
  });
});

describe('aromaticProfileText', () => {
  it('keeps whole aromas within the 500 characters of the field', () => {
    const text = aromaticProfileText(['oak', 'earth', 'spices'], (group) => `${group}-`.padEnd(250, 'x'));
    expect(text.length).toBeLessThanOrEqual(500);
    expect(text.split(', ')).toHaveLength(1);
  });
});
