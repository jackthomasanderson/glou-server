import { CSV_REQUIRED_COLUMNS, type CsvColumnChoice, type CsvImportColumn, type CsvImportField } from '@shared/import';

/**
 * FEAT-116: the choices to send once the member sets `column` to `field`
 * (null = "Ignorée"). An information comes from one column at a time: another
 * column the member had chosen for it goes back to "Ignorée"; a column the
 * import had recognized for it is left to the server, which drops it.
 */
export function chooseColumn(choices: readonly CsvColumnChoice[], column: number, field: CsvImportField | null): CsvColumnChoice[] {
  const others = choices
    .filter((choice) => choice.column !== column)
    .map((choice) => (field !== null && choice.field === field ? { column: choice.column, field: null } : choice));
  return [...others, { column, field }];
}

/** FEAT-116: the columns (by position) that filled `field` before the member chose column `chosen` for it, and no longer do. */
export function displacedHeaders(before: readonly CsvImportColumn[], after: readonly CsvImportColumn[], field: CsvImportField, chosen: number): number[] {
  const now = new Map(after.map((column) => [column.index, column.field]));
  return before
    .filter((column) => column.index !== chosen && column.field === field && now.get(column.index) !== field)
    .map((column) => column.index);
}

/** FEAT-116: the column each required information (name, producer, category) is read from; none = missing. */
export function requiredSources(columns: readonly CsvImportColumn[]) {
  return CSV_REQUIRED_COLUMNS.map((field) => ({ field, column: columns.find((column) => column.field === field) }));
}
