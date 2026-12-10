import { describe, it, expect } from 'vitest';
import type { CsvImportColumn } from '@shared/import';
import { chooseColumn, displacedHeaders, requiredSources } from '@/lib/import/columns';

// FEAT-116 (#1044): what the column list sends the server, and reads back.

const column = (index: number, header: string, field: CsvImportColumn['field'], state: CsvImportColumn['state'] = field ? 'recognized' : 'ignored'): CsvImportColumn =>
  ({ index, header, sample: null, field, state });

describe('chooseColumn', () => {
  it('FEAT-116-AC4: adds the member\'s choice for a column', () => {
    expect(chooseColumn([], 0, 'name')).toEqual([{ column: 0, field: 'name' }]);
  });

  it('FEAT-116-AC5: sets back to "Ignorée" another chosen column of that information, so it is never sent twice', () => {
    expect(chooseColumn([{ column: 3, field: 'purchasePrice' }], 4, 'purchasePrice')).toEqual([
      { column: 3, field: null },
      { column: 4, field: 'purchasePrice' },
    ]);
  });

  it('FEAT-116: replaces an earlier choice for the same column', () => {
    expect(chooseColumn([{ column: 0, field: 'name' }], 0, null)).toEqual([{ column: 0, field: null }]);
  });
});

describe('displacedHeaders', () => {
  it('FEAT-116-AC5: names the columns that filled the information before and no longer do', () => {
    const before = [column(3, 'Coût', 'purchasePrice'), column(4, 'Prix', null)];
    const after = [column(3, 'Coût', null), column(4, 'Prix', 'purchasePrice', 'chosen')];
    expect(displacedHeaders(before, after, 'purchasePrice', 4)).toEqual([3]);
  });

  it('FEAT-116: names none when the information was free', () => {
    expect(displacedHeaders([column(0, 'A', null)], [column(0, 'A', 'name', 'chosen')], 'name', 0)).toEqual([]);
  });
});

describe('requiredSources', () => {
  it('FEAT-116-AC4: says which column fills the name, the producer and the category, or none', () => {
    const sources = requiredSources([column(0, 'Cuvée perso', null), column(1, 'Producteur', 'producer'), column(2, 'Catégorie', 'category')]);
    expect(sources.map(({ field, column: source }) => [field, source?.header])).toEqual([
      ['name', undefined], ['producer', 'Producteur'], ['category', 'Catégorie'],
    ]);
  });
});
