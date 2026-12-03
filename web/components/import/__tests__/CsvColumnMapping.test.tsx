import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import type { CsvColumnChoice, CsvImportColumn, CsvImportPreview, CsvImportRow } from '@/lib/import/types';

// FEAT-116 (#1044, ux-ui.md §10.12.1): the preview lists the columns of the
// file; the member says what each one holds, the server reads the file again
// with it, and "Import" sends the rows of that very preview.

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => (o ? [k, ...Object.values(o)].join('|') : k),
    i18n: { language: 'fr' },
  }),
}));

/** The server: reads the file with the choices it is sent. */
let serve: (choices: readonly CsvColumnChoice[]) => CsvImportPreview = () => { throw new Error('no file'); };
const sent: Array<readonly CsvColumnChoice[]> = [];
const confirmMutate = vi.fn();
/** The server's last refusal, as the mutation reports it. */
const failure = vi.hoisted(() => ({ error: null as Error | null }));
vi.mock('@/hooks/useImport', () => ({
  useCsvPreview: () => ({
    mutate: (
      { choices = [] }: { file: File; choices?: readonly CsvColumnChoice[] },
      { onSuccess, onError }: { onSuccess: (data: CsvImportPreview) => void; onError?: (error: Error) => void },
    ) => {
      sent.push(choices);
      try {
        const data = serve(choices);
        failure.error = null;
        onSuccess(data);
      } catch (error) {
        failure.error = error as Error;
        onError?.(error as Error);
      }
    },
    isPending: false,
    isError: failure.error !== null,
    error: failure.error,
  }),
  useCsvConfirm: () => ({ mutate: confirmMutate, isPending: false }),
}));
const network = vi.hoisted(() => ({ offline: false }));
vi.mock('@/components/offline/OfflineBlockedButton', () => ({ useOfflineBlocked: () => network.offline }));

import { CsvImportStep } from '@/components/onboarding/steps/CsvImportStep';
import { groupCsvRows } from '@shared/import';

const column = (index: number, header: string, sample: string | null, field: CsvImportColumn['field'], state?: CsvImportColumn['state']): CsvImportColumn =>
  ({ index, header, sample, field, state: state ?? (field ? 'recognized' : 'ignored') });

function previewOf(rows: CsvImportRow[], columns: CsvImportColumn[], missingColumns: string[] = []): CsvImportPreview {
  const lines = groupCsvRows(rows).map((line) => ({ ...line, inStock: 0, newCellar: false, tooLarge: false }));
  return {
    valid: rows, errors: missingColumns.length > 0 ? [{ row: 1, reason: 'MISSING_COLUMNS' }] : [], lines, newCellars: [],
    missingColumns, unrecognizedColumns: [], unrecognizedCount: 0, outOfStockRows: 0, columns,
  };
}

function pickFile() {
  const onImported = vi.fn();
  const { container } = render(<CsvImportStep cellarId={null} onImported={onImported} onBack={() => {}} />);
  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File(['x'], 'cave.csv', { type: 'text/csv' })] } });
}

const confirmButton = () => screen.getByTestId('csv-import-confirm');
const isUnavailable = (button: HTMLElement) => button.getAttribute('aria-disabled') === 'true';

/** Opens the choice of a column and picks an option by its text. */
async function choose(selectLabel: RegExp, option: string) {
  fireEvent.click(screen.getByRole('button', { name: selectLabel }));
  await waitFor(() => expect(document.querySelector('[role="listbox"]')).not.toBeNull());
  const match = Array.from(document.querySelectorAll('[role="option"]')).find((node) => node.textContent?.startsWith(option));
  if (!match) throw new Error(`no option ${option}`);
  fireEvent.click(match);
  // The list closes once a choice is made: the next choice opens its own.
  await waitFor(() => expect(document.querySelector('[role="listbox"]')).toBeNull());
}

beforeEach(() => {
  vi.clearAllMocks();
  sent.length = 0;
  failure.error = null;
  network.offline = false;
});

describe('CsvImportStep — columns of the file (FEAT-116)', () => {
  // A file whose name column is called "Cuvée perso".
  const custom = (choices: readonly CsvColumnChoice[]) => {
    const named = choices.some((choice) => choice.column === 0 && choice.field === 'name');
    const columns = [
      column(0, 'Cuvée perso', 'Château X', named ? 'name' : null, named ? 'chosen' : 'ignored'),
      column(1, 'Producteur', 'Domaine A', 'producer'),
      column(2, 'Catégorie', 'Vin', 'category'),
    ];
    return named
      ? previewOf([{ name: 'Château X', producer: 'Domaine A', category: 'wine', quantity: 6 }], columns)
      : previewOf([], columns, ['name']);
  };

  it('FEAT-116-AC4: says the name is missing and keeps "Import" unavailable, with the reason written next to it', () => {
    serve = custom;
    pickFile();

    expect(within(screen.getByTestId('csv-required-summary')).getByText('onboarding.csv.columns.missing.name')).toBeInTheDocument();
    expect(screen.getByTestId('csv-confirm-reason')).toHaveTextContent('onboarding.csv.columns.confirmMissing.name');
    expect(isUnavailable(confirmButton())).toBe(true);
    expect(confirmButton()).toHaveAttribute('aria-describedby', screen.getByTestId('csv-confirm-reason').id);
    fireEvent.click(confirmButton());
    expect(confirmMutate).not.toHaveBeenCalled();
  });

  it('FEAT-116-AC4: shows each column with its example and state, its choice named after it', () => {
    serve = custom;
    pickFile();

    const row = screen.getByTestId('csv-column-0');
    expect(within(row).getByText('Cuvée perso')).toBeInTheDocument();
    expect(within(row).getByText('onboarding.csv.columns.example|Château X')).toBeInTheDocument();
    expect(within(row).getByText('onboarding.csv.columns.states.ignored')).toBeInTheDocument();
    expect(within(screen.getByTestId('csv-column-1')).getByText('onboarding.csv.columns.states.recognized')).toBeInTheDocument();
    expect(screen.getByRole('button', {
      name: /onboarding\.csv\.columns\.selectLabel\|Cuvée perso\|Château X\|onboarding\.csv\.columns\.states\.ignored/,
    })).toBeInTheDocument();
  });

  it('FEAT-116-AC4: the column chosen for the name is sent, the counters follow, and "Import" sends that preview\'s rows', async () => {
    serve = custom;
    pickFile();

    await choose(/selectLabel\|Cuvée perso/, 'Nom *');

    expect(sent.at(-1)).toEqual([{ column: 0, field: 'name' }]);
    await waitFor(() => expect(within(screen.getByTestId('csv-column-0')).getByText('onboarding.csv.columns.states.chosen')).toBeInTheDocument());
    expect(within(screen.getByTestId('csv-counters')).getByText('onboarding.csv.rowQuantity|6')).toBeInTheDocument();
    expect(screen.getByText('onboarding.csv.columns.allRequired')).toBeInTheDocument();
    expect(isUnavailable(confirmButton())).toBe(false);
    expect(confirmButton()).toHaveTextContent('onboarding.csv.confirmUnits|onboarding.csv.rowQuantity|6');

    fireEvent.click(confirmButton());
    expect(confirmMutate).toHaveBeenCalledWith(
      { rows: [{ name: 'Château X', producer: 'Domaine A', category: 'wine', quantity: 6 }], cellarId: null, choices: [] },
      expect.anything(),
    );
  });

  it('FEAT-116: a refused change of column keeps the preview and the choices before it, and says why', async () => {
    serve = (choices) => {
      if (choices.some((choice) => choice.column === 1)) throw new Error('UNKNOWN_COLUMN');
      return custom(choices);
    };
    pickFile();
    await choose(/selectLabel\|Cuvée perso/, 'Nom *');
    await waitFor(() => expect(within(screen.getByTestId('csv-column-0')).getByText('onboarding.csv.columns.states.chosen')).toBeInTheDocument());

    await choose(/selectLabel\|Producteur/, 'Notes');

    expect(screen.getByRole('alert')).toHaveTextContent('onboarding.csv.uploadErrors.UNKNOWN_COLUMN');
    expect(within(screen.getByTestId('csv-column-0')).getByText('onboarding.csv.columns.states.chosen')).toBeInTheDocument();
    expect(within(screen.getByTestId('csv-column-1')).getByText('onboarding.csv.columns.states.recognized')).toBeInTheDocument();
    expect(within(screen.getByTestId('csv-counters')).getByText('onboarding.csv.rowQuantity|6')).toBeInTheDocument();

    // The next change starts again from the choices the preview shows.
    serve = custom;
    await choose(/selectLabel\|Catégorie/, 'Notes');
    expect(sent.at(-1)).toEqual([{ column: 0, field: 'name' }, { column: 2, field: 'notes' }]);
  });

  it('FEAT-116-AC5: a second column chosen for the price says the first one is now ignored, on its row', async () => {
    serve = (choices) => {
      const moved = choices.some((choice) => choice.column === 4 && choice.field === 'purchasePrice');
      return previewOf([{ name: 'A', producer: 'P', category: 'wine', purchasePrice: moved ? 12 : 10 }], [
        column(0, 'Nom', 'A', 'name'), column(1, 'Producteur', 'P', 'producer'), column(2, 'Catégorie', 'Vin', 'category'),
        column(3, 'Coût', '10', moved ? null : 'purchasePrice'),
        column(4, 'Prix', '12', moved ? 'purchasePrice' : null, moved ? 'chosen' : 'ignored'),
      ]);
    };
    pickFile();

    await choose(/selectLabel\|Prix\|12/, "Prix d'achat");

    expect(sent.at(-1)).toEqual([{ column: 4, field: 'purchasePrice' }]);
    const displaced = screen.getByTestId('csv-column-3');
    await waitFor(() => expect(within(displaced).getByText(/onboarding\.csv\.columns\.moved\|1\|Prix d'achat\|Prix\|onboarding\.csv\.columns\.quoted\|Coût/)).toBeInTheDocument());
    expect(within(displaced).getByText('onboarding.csv.columns.states.ignored')).toBeInTheDocument();
  });

  it('FEAT-116: tells apart two columns of the same name by their position', () => {
    serve = () => previewOf([{ name: 'A', producer: 'P', category: 'wine' }], [
      column(0, 'Nom', 'A', 'name'), column(1, 'Producteur', 'P', 'producer'), column(2, 'Catégorie', 'Vin', 'category'),
      column(3, 'Prix', '10', 'purchasePrice'), column(4, 'Prix', '12', null),
    ]);
    pickFile();

    expect(screen.getByText('onboarding.csv.columns.nth|Prix|4')).toBeInTheDocument();
    expect(screen.getByText('onboarding.csv.columns.nth|Prix|5')).toBeInTheDocument();
  });

  it('FEAT-116: says when no column was recognized at all', () => {
    serve = () => previewOf([], [column(0, 'A', 'x', null), column(1, 'B', null, null)], ['name', 'producer', 'category']);
    pickFile();

    expect(screen.getByText('onboarding.csv.columns.noneRecognized')).toBeInTheDocument();
    expect(screen.getByText('onboarding.csv.columns.example|onboarding.csv.columns.empty')).toBeInTheDocument();
  });

  it('FEAT-116-AC6: offline, the preview stays and "Import" is unavailable, saying the import needs the network', () => {
    network.offline = true;
    serve = () => previewOf([{ name: 'A', producer: 'P', category: 'wine' }], [
      column(0, 'Nom', 'A', 'name'), column(1, 'Producteur', 'P', 'producer'), column(2, 'Catégorie', 'Vin', 'category'),
    ]);
    pickFile();

    expect(screen.getByTestId('csv-confirm-reason')).toHaveTextContent('importFile.offline');
    expect(isUnavailable(confirmButton())).toBe(true);
    fireEvent.click(confirmButton());
    expect(confirmMutate).not.toHaveBeenCalled();
  });
});
