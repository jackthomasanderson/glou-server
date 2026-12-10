import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cellarMemoryKind, rememberLastCellar, rememberedCellar } from '../lastCellar';

// FEAT-118 (#1045, ux-ui.md §10.4.1): the cellar of the last add is kept on
// this device, one for the bottles and one for the cigars.

const CELLARS = [{ id: 'garage' }, { id: 'kitchen' }, { id: 'humidor' }];

beforeEach(() => window.localStorage.clear());

describe('FEAT-118 last cellar on this device', () => {
  it('FEAT-118-AC1 offers the cellar of the last add', () => {
    rememberLastCellar('bottles', 'garage');
    expect(rememberedCellar('bottles', CELLARS)).toBe('garage');
  });

  it('FEAT-118-AC2 is kept in the browser storage, so it is still there once the app is reopened', () => {
    rememberLastCellar('bottles', 'garage');
    // What a new page load reads: the stored value, nothing in memory.
    expect(window.localStorage.getItem('glou:add-form:last-cellar')).toBe(JSON.stringify({ bottles: 'garage' }));
    expect(rememberedCellar('bottles', CELLARS)).toBe('garage');
  });

  it('FEAT-118-AC3 the cellar chosen next replaces it', () => {
    rememberLastCellar('bottles', 'garage');
    rememberLastCellar('bottles', 'kitchen');
    expect(rememberedCellar('bottles', CELLARS)).toBe('kitchen');
  });

  it('FEAT-118-AC5 a cellar deleted or no longer among the member\'s cellars gives "Aucune cave", without error', () => {
    rememberLastCellar('bottles', 'garage');
    expect(rememberedCellar('bottles', [{ id: 'kitchen' }])).toBeNull();
    // Cellars not loaded yet: nothing to check against, no cellar offered.
    expect(rememberedCellar('bottles', undefined)).toBeNull();
  });

  it('FEAT-118-AC6 nothing remembered on a device where no add was validated', () => {
    expect(rememberedCellar('bottles', CELLARS)).toBeUndefined();
    expect(rememberedCellar('cigars', CELLARS)).toBeUndefined();
  });

  it('FEAT-118-AC6 nothing is sent to the server: the memory lives in this browser only', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    rememberLastCellar('bottles', 'garage');
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('FEAT-118-AC7 one memory for the bottles, one for the cigars; "Aucune cave" is kept as such', () => {
    rememberLastCellar(cellarMemoryKind('wine'), 'garage');
    rememberLastCellar(cellarMemoryKind('cigar'), 'humidor');
    expect(rememberedCellar('bottles', CELLARS)).toBe('garage');
    expect(rememberedCellar('cigars', CELLARS)).toBe('humidor');

    rememberLastCellar(cellarMemoryKind('wine'), null);
    expect(rememberedCellar('bottles', CELLARS)).toBeNull();
    expect(rememberedCellar('cigars', CELLARS)).toBe('humidor');
  });

  it('FEAT-118-AC7 wines, sparkling and spirits share the bottles\' memory; cigars have their own', () => {
    expect(cellarMemoryKind('wine')).toBe('bottles');
    expect(cellarMemoryKind('sparkling')).toBe('bottles');
    expect(cellarMemoryKind('spirit')).toBe('bottles');
    expect(cellarMemoryKind(undefined)).toBe('bottles');
    expect(cellarMemoryKind('cigar')).toBe('cigars');
  });

  it('a damaged stored value is ignored', () => {
    window.localStorage.setItem('glou:add-form:last-cellar', '{not json');
    expect(rememberedCellar('bottles', CELLARS)).toBeUndefined();
    window.localStorage.setItem('glou:add-form:last-cellar', '["garage"]');
    expect(rememberedCellar('bottles', CELLARS)).toBeUndefined();
    rememberLastCellar('bottles', 'garage');
    expect(rememberedCellar('bottles', CELLARS)).toBe('garage');
  });

  it('blocked storage: nothing remembered, nothing thrown', () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('blocked', 'SecurityError'); });
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('blocked', 'SecurityError'); });
    try {
      expect(() => rememberLastCellar('bottles', 'garage')).not.toThrow();
      expect(rememberedCellar('bottles', CELLARS)).toBeUndefined();
    } finally {
      getItem.mockRestore();
      setItem.mockRestore();
    }
  });
});
