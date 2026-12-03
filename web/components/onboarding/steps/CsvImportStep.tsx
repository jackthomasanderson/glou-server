'use client';
import { useId, useRef, useState } from 'react';
import { Button, Chip, Radio, RadioGroup } from '@heroui/react';
import { CheckCircle2, Cigarette, Package, SkipForward, Upload, Warehouse, XCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CSV_COLUMN_CHOICE_ERROR_CODES, CSV_IMPORT_MAX_COLUMNS, CSV_IMPORT_MAX_COPIES, CSV_IMPORT_MAX_ROWS } from '@shared/import';
import { useCsvConfirm, useCsvPreview } from '@/hooks/useImport';
import { CsvColumnChoice, CsvImportColumn, CsvImportError, CsvImportField, CsvImportLine, CsvImportPreview, CsvImportResult, CsvImportRow } from '@/lib/import/types';
import { chooseColumn, displacedHeaders, requiredSources } from '@/lib/import/columns';
import { CsvColumnMapping, type ColumnMove } from '@/components/import/CsvColumnMapping';
import { useOfflineBlocked } from '@/components/offline/OfflineBlockedButton';

/** #1035: reasons about the whole file (row 1, the header line), not about one row. */
const FILE_ERRORS = new Set(['INVALID_ENCODING', 'UNRECOGNIZED_COLUMNS', 'MISSING_COLUMNS', 'TOO_MANY_COLUMNS']);

/** Refusals of the uploaded file that get their own explanation (FEAT-91, #641), and of the column choices sent with it (FEAT-116). */
const EXPLAINED_UPLOAD_ERRORS = new Set<string>(['FILE_TOO_LARGE', 'INVALID_FILE_TYPE', ...CSV_COLUMN_CHOICE_ERROR_CODES]);

interface CsvImportStepProps {
  cellarId: string | null;
  onImported: (result: CsvImportResult) => void;
  onBack: () => void;
  /** The leaving button's label: "Retour" in the wizard, "Annuler" outside it (#641). */
  backLabel?: string;
}

/** "6 bouteilles" or "25 cigares": what a line, or a total, stands for. */
const unitsKey = (kind: CsvImportLine['kind']) => (kind === 'cigar' ? 'onboarding.csv.rowCigars' : 'onboarding.csv.rowQuantity');

/**
 * Step 4/5 (CSV path) — file picker, server-side preview, then
 * confirm-to-create. CSV only in this feature: Excel/.xlsx is an explicitly
 * assumed limitation, communicated via `csvOnlyHint` below.
 *
 * #471 (FEAT-99): the preview lists the groups the import writes — identical
 * rows added up — and counts rows against the cap (500 rows, whatever the
 * bottles). A wine already in the cellar is marked, with "Add these N
 * bottles" / "Ignore (already counted)", Ignore chosen; a cellar the file
 * names that does not exist is announced, and created on confirmation.
 */
export function CsvImportStep({ cellarId, onImported, onBack, backLabel }: CsvImportStepProps) {
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const preview = useCsvPreview();
  const confirm = useCsvConfirm();
  const [fileName, setFileName] = useState<string | null>(null);
  // FEAT-116: the file stays at hand, to be read again with each change of column.
  const [file, setFile] = useState<File | null>(null);
  const [choices, setChoices] = useState<CsvColumnChoice[]>([]);
  const [columns, setColumns] = useState<CsvImportColumn[]>([]);
  const [move, setMove] = useState<ColumnMove | null>(null);
  /** Only the answer to the last request is shown: an older one arriving late is dropped. */
  const latest = useRef(0);
  const offline = useOfflineBlocked();
  const reasonId = useId();
  const [rows, setRows] = useState<CsvImportRow[]>([]);
  const [lines, setLines] = useState<CsvImportLine[]>([]);
  const [errors, setErrors] = useState<CsvImportError[]>([]);
  // #1035: what the header line lacked, and the headers left out.
  const [missingColumns, setMissingColumns] = useState<string[]>([]);
  const [unrecognizedColumns, setUnrecognizedColumns] = useState<string[]>([]);
  const [unrecognizedCount, setUnrecognizedCount] = useState(0);
  const [outOfStockRows, setOutOfStockRows] = useState(0);
  /** Keys of the lines of a wine already in the cellar that the member chose to add. */
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set());
  // A second click before the first one's answer must not send the import twice.
  const sending = useRef(false);
  const overLimit = rows.length > CSV_IMPORT_MAX_ROWS;
  // #1035: the counters say what the import will add with the current
  // choices — a line of a wine already in the cellar only once "Add" is chosen.
  const addedLines = lines.filter((line) => line.inStock === 0 || added.has(line.key));
  const rowsToImport = addedLines.reduce((n, line) => n + line.rowCount, 0);
  const skippedRows = rows.length - rowsToImport;
  const bottles = addedLines.reduce((n, line) => n + (line.kind === 'bottle' ? line.units : 0), 0);
  const cigars = addedLines.reduce((n, line) => n + (line.kind === 'cigar' ? line.units : 0), 0);
  const tooLarge = lines.some((line) => line.tooLarge);
  // The cellars created are those of the lines written: a wine already in
  // the cellar creates its cellar only once the member adds it (QP3).
  const newCellars = [...new Map(
    lines.flatMap(({ newCellar, inStock, key, row: { cellar } }) =>
      newCellar && cellar && (inStock === 0 || added.has(key)) ? [[cellar.trim().toLowerCase(), cellar.trim()] as const] : []),
  ).values()];

  const reset = () => {
    latest.current += 1;
    setFileName(null);
    setFile(null);
    setChoices([]);
    setColumns([]);
    setMove(null);
    setRows([]);
    setLines([]);
    setErrors([]);
    setMissingColumns([]);
    setUnrecognizedColumns([]);
    setUnrecognizedCount(0);
    setOutOfStockRows(0);
    setAdded(new Set());
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  /**
   * Reads `picked` with the column choices `next`; `then` runs on the answer,
   * if it is still the last one asked. On a refusal, `failed` keeps what was
   * shown (a change of column); without it, the preview is emptied (a new file).
   */
  const read = (picked: File, next: CsvColumnChoice[], then?: (data: CsvImportPreview) => void, failed?: () => void) => {
    const request = ++latest.current;
    preview.mutate({ file: picked, choices: next }, {
      onSuccess: (data) => {
        if (request !== latest.current) return;
        setRows(data.valid);
        setLines(data.lines);
        setErrors(data.errors);
        setMissingColumns(data.missingColumns ?? []);
        setUnrecognizedColumns(data.unrecognizedColumns ?? []);
        setUnrecognizedCount(data.unrecognizedCount ?? data.unrecognizedColumns?.length ?? 0);
        setOutOfStockRows(data.outOfStockRows ?? 0);
        setColumns(data.columns ?? []);
        then?.(data);
      },
      onError: () => {
        if (request !== latest.current) return;
        if (failed) {
          failed();
          return;
        }
        setRows([]); setLines([]); setErrors([]); setMissingColumns([]); setUnrecognizedColumns([]); setUnrecognizedCount(0); setOutOfStockRows(0);
        setColumns([]);
      },
    });
  };

  const handleFile = (picked: File) => {
    setFileName(picked.name);
    setFile(picked);
    setChoices([]);
    setMove(null);
    setAdded(new Set());
    read(picked, []);
  };

  /** FEAT-116: the member says what a column holds; the server reads the file again with it. */
  const handleChoose = (column: number, field: CsvImportField | null) => {
    if (!file) return;
    const next = chooseColumn(choices, column, field);
    const before = columns;
    const previous = choices;
    const previousAdded = added;
    setChoices(next);
    setMove(null);
    setAdded(new Set());
    read(file, next, (data) => {
      if (field) setMove({ field, column, displaced: displacedHeaders(before, data.columns ?? [], field, column) });
    }, () => {
      // The preview shown is still that of the choices before: they are restored with it.
      setChoices(previous);
      setAdded(previousAdded);
    });
  };

  const choose = (key: string, add: boolean) => {
    setAdded((current) => {
      const next = new Set(current);
      if (add) next.add(key);
      else next.delete(key);
      return next;
    });
  };

  /** #1035: a reason in words, never its code; a refused row names its wine and its column when it can. */
  const reasonText = (reason: string) => (reason === 'MISSING_COLUMNS'
    ? t('onboarding.csv.errorCodes.MISSING_COLUMNS', {
      count: missingColumns.length,
      columns: missingColumns.map((column) => t(`onboarding.csv.requiredColumns.${column}`)).join(', '),
    })
    : t(`onboarding.csv.errorCodes.${reason}`, { max: CSV_IMPORT_MAX_COLUMNS, defaultValue: t('onboarding.csv.errorCodes.INVALID_ROW') }));
  const errorText = ({ row, reason, name, column }: CsvImportError) => {
    const text = reasonText(reason);
    if (name && column) return t('onboarding.csv.errorReasonNamedColumn', { row, name, column, reason: text });
    if (column) return t('onboarding.csv.errorReasonColumn', { row, column, reason: text });
    if (name) return t('onboarding.csv.errorReasonNamed', { row, name, reason: text });
    return t('onboarding.csv.errorReason', { row, reason: text });
  };
  // What is wrong with the file itself (its encoding, its header line) is said
  // once, above the list — not as a row, nor counted as one.
  // FEAT-116: with the column list, the summary above it says what the header line lacks.
  const fileErrors = errors.filter((e) => FILE_ERRORS.has(e.reason) && (columns.length === 0 || e.reason === 'INVALID_ENCODING'));
  const missingField = columns.length > 0 ? requiredSources(columns).find(({ column }) => !column)?.field : undefined;
  const updating = preview.isPending && fileName !== null && columns.length > 0;
  // Why "Import" cannot be pressed, said next to it (ux-ui.md §10.12.1): the most useful to fix first.
  const blockedReason = offline
    ? t('importFile.offline')
    : missingField
      ? t(`onboarding.csv.columns.confirmMissing.${missingField}`)
      : updating
        ? t('onboarding.csv.columns.confirmUpdating')
        : fileName && !preview.isPending && rows.length === 0 && columns.length > 0
          ? t('onboarding.csv.noValidRows')
          : null;
  const unavailable = rowsToImport === 0 || overLimit || tooLarge || preview.isPending || offline || missingField !== undefined;
  const confirmLabel = bottles > 0 && cigars > 0
    ? t('onboarding.csv.confirmBoth', { bottles: t('onboarding.csv.rowQuantity', { count: bottles }), cigars: t('onboarding.csv.rowCigars', { count: cigars }) })
    : bottles > 0 || cigars > 0
      ? t('onboarding.csv.confirmUnits', { what: t(bottles > 0 ? 'onboarding.csv.rowQuantity' : 'onboarding.csv.rowCigars', { count: bottles || cigars }) })
      : t('onboarding.csv.confirmButton');
  const rowErrors = errors.filter((e) => !FILE_ERRORS.has(e.reason));

  const handleConfirm = () => {
    if (sending.current || offline) return;
    sending.current = true;
    const choices = lines
      .filter((line) => line.inStock > 0)
      .map((line) => ({ key: line.key, inStock: line.inStock, add: added.has(line.key) }));
    confirm.mutate(
      { rows, cellarId, choices },
      {
        onSuccess: (result) => onImported(result),
        onSettled: () => { sending.current = false; },
      },
    );
  };

  return (
    <div className="flex flex-col gap-5 py-8 px-6">
      <div className="text-center">
        <h2 className="text-lg font-bold">{t('onboarding.csv.title')}</h2>
        <p className="text-sm text-foreground-500 mt-1">{t('onboarding.csv.subtitle')}</p>
        <p className="text-xs text-foreground-400 mt-1">{t('onboarding.csv.csvOnlyHint')}</p>
      </div>

      {!fileName && (
        <div className="flex flex-col items-center gap-3 border-2 border-dashed border-default-300 rounded-xl py-8">
          <Upload size={28} className="text-foreground-400" />
          <Button
            color="primary"
            variant="bordered"
            radius="md"
            startContent={<Upload size={16} />}
            onPress={() => fileInputRef.current?.click()}
          >
            {t('onboarding.csv.chooseFile')}
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }}
          />
        </div>
      )}

      {fileName && (
        <>
          <div className="flex items-center justify-between bg-default-50 rounded-lg px-4 py-2">
            <span className="text-sm font-medium truncate">{fileName}</span>
            <Button size="sm" variant="light" onPress={reset} isDisabled={preview.isPending || confirm.isPending}>
              {t('onboarding.csv.chooseAnother')}
            </Button>
          </div>

          {preview.isPending && !updating && (
            <p className="text-sm text-foreground-500 text-center">{t('onboarding.csv.parsing')}</p>
          )}

          {preview.isError && (
            <p role="alert" className="text-sm text-danger text-center">
              {preview.error && EXPLAINED_UPLOAD_ERRORS.has(preview.error.message)
                ? t(`onboarding.csv.uploadErrors.${preview.error.message}`)
                : t('status.error')}
            </p>
          )}

          {(!preview.isPending || updating) && (rows.length > 0 || errors.length > 0 || unrecognizedColumns.length > 0 || outOfStockRows > 0 || columns.length > 0) && (
            <div className="flex flex-col gap-3">
              {columns.length > 0 && (
                <CsvColumnMapping columns={columns} move={move} onChoose={handleChoose} isDisabled={confirm.isPending} />
              )}

              {/* The counters stay while they are worked out again, said politely once updated. */}
              <div className="flex gap-2 justify-center items-center flex-wrap" aria-live="polite" data-testid="csv-counters">
                {updating && <span className="text-xs text-foreground-500">{t('onboarding.csv.columns.updating')}</span>}
                <Chip color={overLimit ? 'danger' : 'success'} variant="flat" size="sm" startContent={<CheckCircle2 size={14} />}>
                  {t('onboarding.csv.rowsToImport', { count: rowsToImport })}
                </Chip>
                {bottles > 0 && (
                  <Chip color="primary" variant="flat" size="sm" startContent={<Package size={14} />}>
                    {t('onboarding.csv.rowQuantity', { count: bottles })}
                  </Chip>
                )}
                {cigars > 0 && (
                  <Chip color="primary" variant="flat" size="sm" startContent={<Cigarette size={14} />}>
                    {t('onboarding.csv.rowCigars', { count: cigars })}
                  </Chip>
                )}
                {skippedRows > 0 && (
                  <Chip color="default" variant="flat" size="sm" startContent={<SkipForward size={14} />}>
                    {t('onboarding.csv.skippedRows', { count: skippedRows })}
                  </Chip>
                )}
                {rowErrors.length > 0 && (
                  <Chip color="warning" variant="flat" size="sm" startContent={<XCircle size={14} />}>
                    {t('onboarding.csv.errorRows', { count: rowErrors.length })}
                  </Chip>
                )}
              </div>

              {fileErrors.map((e) => (
                <p key={e.reason} role="alert" className="text-sm text-danger text-center">{reasonText(e.reason)}</p>
              ))}

              {unrecognizedColumns.length > 0 && columns.length === 0 && (
                <p className="text-xs text-foreground-500 text-center break-words">
                  {unrecognizedCount > unrecognizedColumns.length
                    ? t('onboarding.csv.unrecognizedColumnsMore', {
                      count: unrecognizedCount - unrecognizedColumns.length, columns: unrecognizedColumns.join(', '),
                    })
                    : t('onboarding.csv.unrecognizedColumns', { count: unrecognizedColumns.length, columns: unrecognizedColumns.join(', ') })}
                </p>
              )}

              {outOfStockRows > 0 && (
                <p className="text-xs text-foreground-500 text-center">{t('onboarding.csv.outOfStockRows', { count: outOfStockRows })}</p>
              )}

              {newCellars.length > 0 && (
                <p className="text-sm text-foreground-600 flex items-center gap-2 justify-center">
                  <Warehouse size={16} className="text-primary shrink-0" />
                  {t('onboarding.csv.newCellars', { count: newCellars.length, names: newCellars.join(', ') })}
                </p>
              )}

              {(lines.length > 0 || rowErrors.length > 0) && (
                <ul className="max-h-72 overflow-y-auto border border-divider rounded-lg divide-y divide-divider">
                  {lines.map((line) => (
                    <li key={line.key} className="px-3 py-2 text-sm flex flex-col gap-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate">{line.row.name} — {line.row.producer}</span>
                        <span className="text-foreground-400 text-xs shrink-0 flex items-center gap-2">
                          {line.units > 1 && (
                            <span className="font-medium text-foreground-600">{t(unitsKey(line.kind), { count: line.units })}</span>
                          )}
                          {line.rowCount > 1 && <span>{t('onboarding.csv.mergedRows', { count: line.rowCount })}</span>}
                          <span>
                            {t(`categories.${line.row.category}`)}
                            {line.row.vintage ? ` · ${line.row.vintage}` : ''}
                            {line.row.cellar ? ` · ${line.row.cellar}` : ''}
                          </span>
                        </span>
                      </div>
                      {line.tooLarge && (
                        <span role="alert" className="text-xs text-danger">
                          {t(line.kind === 'cigar' ? 'onboarding.csv.lineTooLargeCigars' : 'onboarding.csv.lineTooLarge', { total: line.count, max: CSV_IMPORT_MAX_COPIES })}
                        </span>
                      )}
                      {line.inStock > 0 && (
                        <div className="flex flex-col gap-1 bg-warning-50 rounded-md px-2 py-1">
                          <span className="text-xs font-medium text-warning-700">
                            {t(line.kind === 'cigar' ? 'onboarding.csv.alreadyInCellarCigars' : 'onboarding.csv.alreadyInCellar', { count: line.inStock })}
                          </span>
                          <RadioGroup
                            size="sm"
                            orientation="horizontal"
                            aria-label={t('onboarding.csv.alreadyInCellarChoice', { name: line.row.name })}
                            value={added.has(line.key) ? 'add' : 'ignore'}
                            onValueChange={(value) => choose(line.key, value === 'add')}
                          >
                            <Radio value="add">
                              {t(line.kind === 'cigar' ? 'onboarding.csv.addCigars' : 'onboarding.csv.addBottles', { count: line.units })}
                            </Radio>
                            <Radio value="ignore">
                              {t(line.kind === 'cigar' ? 'onboarding.csv.ignoreCigars' : 'onboarding.csv.ignoreBottles')}
                            </Radio>
                          </RadioGroup>
                        </div>
                      )}
                    </li>
                  ))}
                  {rowErrors.map((e) => (
                    <li key={`err-${e.row}`} className="px-3 py-2 text-sm text-danger bg-danger-50 break-words">
                      {errorText(e)}
                    </li>
                  ))}
                </ul>
              )}

              {rows.length === 0 && (
                <p className="text-sm text-warning-600 text-center">{t('onboarding.csv.noValidRows')}</p>
              )}

              {rows.length > 0 && rowsToImport === 0 && (
                <p className="text-sm text-warning-600 text-center">{t('onboarding.csv.nothingToAdd')}</p>
              )}

              {overLimit && (
                <p role="alert" className="text-sm text-danger text-center">
                  {t('onboarding.csv.tooManyRows', { count: rows.length, max: CSV_IMPORT_MAX_ROWS })}
                </p>
              )}
            </div>
          )}
        </>
      )}

      {/* On a phone the foot stays in view while a long list of columns scrolls (ux-ui.md §10.12.1). */}
      <div className="sticky bottom-0 z-10 -mx-6 mt-2 flex flex-col gap-2 bg-content1 px-6 py-3">
        {blockedReason && fileName && (
          <p id={reasonId} className="text-xs text-foreground-600 sm:text-right" data-testid="csv-confirm-reason">{blockedReason}</p>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <Button variant="light" onPress={onBack} isDisabled={confirm.isPending}>{backLabel ?? t('onboarding.back')}</Button>
          <Button
            color="primary"
            variant="solid"
            data-testid="csv-import-confirm"
            // Kept reachable with the keyboard while unavailable, its reason read with it (ux-ui.md §10.12.1).
            className={`max-sm:w-full ${unavailable ? 'opacity-disabled cursor-not-allowed' : ''}`}
            aria-disabled={unavailable || undefined}
            aria-describedby={blockedReason && fileName ? reasonId : undefined}
            isLoading={confirm.isPending}
            onPress={() => { if (!unavailable) handleConfirm(); }}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
