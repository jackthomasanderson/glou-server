'use client';
import { Chip, SelectItem, SelectSection } from '@heroui/react';
import { AlertTriangle, Check, Info } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CSV_EXPORT_HEADERS, CSV_IMPORT_FIELDS, CSV_REQUIRED_COLUMNS, type CsvExportLang } from '@shared/import';
import { SingleSelect } from '@/components/ui/SingleSelect';
import { requiredSources } from '@/lib/import/columns';
import type { CsvImportColumn, CsvImportField } from '@/lib/import/types';

/** The key of "Ignorée" in a column's choice (no information is named so). */
export const IGNORED_KEY = '__ignored';

/** What the member just moved: `field` now comes from column `column`, the `displaced` ones no longer fill it. */
export interface ColumnMove {
  field: CsvImportField;
  column: number;
  displaced: number[];
}

interface CsvColumnMappingProps {
  columns: CsvImportColumn[];
  /** The last move, said until the next change (ux-ui.md §10.12.1). */
  move: ColumnMove | null;
  onChoose: (column: number, field: CsvImportField | null) => void;
  isDisabled?: boolean;
}

const STATE_CHIP = { recognized: 'success', chosen: 'primary', ignored: 'default' } as const;
const REQUIRED: readonly string[] = CSV_REQUIRED_COLUMNS;

/**
 * FEAT-116 (ux-ui.md §10.12.1): the columns of the file, each with an
 * example value and the information of Glou it fills, which the member can
 * change; above them, which column fills the name, the producer and the
 * category. One column per row on a phone, never scrolled sideways.
 */
export function CsvColumnMapping({ columns, move, onChoose, isDisabled }: CsvColumnMappingProps) {
  const { t, i18n } = useTranslation();
  const lang: CsvExportLang = i18n?.language?.startsWith('en') ? 'en' : 'fr';
  const label = (field: CsvImportField) => CSV_EXPORT_HEADERS[lang][field];
  // Two columns of the same name are told apart by their position.
  const repeated = new Set(columns.map((column) => column.header).filter((header, i, all) => all.indexOf(header) !== i));
  const nameOf = (column: CsvImportColumn) =>
    (repeated.has(column.header) ? t('onboarding.csv.columns.nth', { header: column.header, position: column.index + 1 }) : column.header);
  const byIndex = new Map(columns.map((column) => [column.index, column]));
  const sources = requiredSources(columns);
  const noneRecognized = columns.every((column) => column.field === null);
  const takenBy = new Map(columns.flatMap((column) => (column.field ? [[column.field, column] as const] : [])));
  const moveText = move && t('onboarding.csv.columns.moved', {
    count: move.displaced.length,
    field: label(move.field),
    header: nameOf(byIndex.get(move.column) ?? columns[0]),
    displaced: move.displaced.map((index) => t('onboarding.csv.columns.quoted', { header: nameOf(byIndex.get(index) ?? columns[0]) })).join(', '),
  });

  return (
    <section className="flex flex-col gap-3" aria-labelledby="csv-columns-title">
      <h3 id="csv-columns-title" className="text-sm font-semibold">{t('onboarding.csv.columns.title')}</h3>

      {/* The required information, each with its column, or what is missing. */}
      <div className="flex flex-col gap-1 rounded-lg bg-default-50 px-3 py-2 text-sm" data-testid="csv-required-summary">
        {noneRecognized && <p className="text-danger">{t('onboarding.csv.columns.noneRecognized')}</p>}
        {sources.every(({ column }) => column) ? (
          <p className="flex items-center gap-2 text-success-700 dark:text-success">
            <Check size={16} aria-hidden="true" className="shrink-0" />
            {t('onboarding.csv.columns.allRequired')}
          </p>
        ) : sources.map(({ field, column }) => (column ? (
          <p key={field} className="break-words">{t('onboarding.csv.columns.requiredFrom', { field: label(field), header: nameOf(column) })}</p>
        ) : (
          <p key={field} className="flex items-center gap-2 text-danger">
            <AlertTriangle size={16} aria-hidden="true" className="shrink-0" />
            {t(`onboarding.csv.columns.missing.${field}`)}
          </p>
        )))}
      </div>

      {/* Said politely, once per change; it stays until the next one. */}
      <p className="sr-only" aria-live="polite">{moveText ?? ''}</p>

      <ul className="flex flex-col divide-y divide-divider rounded-lg border border-divider" data-testid="csv-columns">
        {columns.map((column) => {
          const name = nameOf(column);
          const state = t(`onboarding.csv.columns.states.${column.state}`);
          const displaced = move?.displaced.includes(column.index);
          return (
            <li
              key={column.index}
              data-testid={`csv-column-${column.index}`}
              className={`grid grid-cols-1 gap-2 px-3 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)_auto] sm:items-center ${column.state === 'ignored' ? 'text-foreground-600' : ''}`}
            >
              <div className="min-w-0">
                <p className="line-clamp-2 break-words text-sm font-semibold" title={name}>{name}</p>
                {displaced && moveText ? (
                  <p className="flex items-start gap-1 text-xs text-foreground-600">
                    <Info size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
                    <span className="break-words">{moveText}</span>
                  </p>
                ) : (
                  <p className="truncate text-xs text-foreground-500">
                    {column.sample === null
                      ? t('onboarding.csv.columns.example', { value: t('onboarding.csv.columns.empty') })
                      : t('onboarding.csv.columns.example', { value: column.sample })}
                  </p>
                )}
              </div>
              <SingleSelect
                aria-label={column.sample === null
                  ? t('onboarding.csv.columns.selectLabelEmpty', { header: name, state })
                  : t('onboarding.csv.columns.selectLabel', { header: name, sample: column.sample, state })}
                size="md"
                variant="bordered"
                isDisabled={isDisabled}
                selectedKeys={[column.field ?? IGNORED_KEY]}
                onSelectionChange={(keys) => {
                  const [key] = Array.from(keys as Iterable<unknown>);
                  onChoose(column.index, key === IGNORED_KEY || key == null ? null : (String(key) as CsvImportField));
                }}
                classNames={{ trigger: 'min-h-11' }}
                // Every option in the page (no virtual list): a long list scrolls, each option is found by its name.
                isVirtualized={false}
                listboxProps={{ itemClasses: { base: 'min-h-11', title: 'whitespace-normal' } }}
                className="w-full"
                data-testid={`csv-column-select-${column.index}`}
              >
                <SelectSection showDivider>
                  {CSV_IMPORT_FIELDS.map((field) => {
                    const from = takenBy.get(field);
                    return (
                      <SelectItem
                        key={field}
                        textValue={label(field)}
                        description={from && from.index !== column.index ? t('onboarding.csv.columns.takenBy', { header: nameOf(from) }) : undefined}
                      >
                        {REQUIRED.includes(field) ? `${label(field)} *` : label(field)}
                      </SelectItem>
                    );
                  })}
                </SelectSection>
                <SelectSection>
                  <SelectItem key={IGNORED_KEY} textValue={t('onboarding.csv.columns.ignored')}>{t('onboarding.csv.columns.ignored')}</SelectItem>
                </SelectSection>
              </SingleSelect>
              <Chip
                size="sm"
                variant="flat"
                color={STATE_CHIP[column.state]}
                startContent={column.state === 'recognized' ? <Check size={12} aria-hidden="true" /> : undefined}
                className="justify-self-start"
              >
                {state}
              </Chip>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
