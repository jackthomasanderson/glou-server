'use client';
import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';
import { importClient } from '@/lib/import/client';
import { CsvColumnChoice, CsvImportChoice, CsvImportPreview, CsvImportResult, CsvImportRow } from '@/lib/import/types';
import { notifyError } from '@/lib/toast';
import { invalidateAfterInventoryChange, mutationKeys } from '@/lib/queryKeys';

/** Refusals of the confirmation that get their own message. */
const EXPLAINED_CONFIRM_ERRORS = new Set(['LINE_TOO_LARGE', 'QUANTITY_TOO_LARGE']);

// ─── CSV Import hooks (FEAT-56 Onboarding Setup Wizard) ─────────────────────

/** FEAT-116: the file, read with the columns the member changed (none = as the import recognizes them). */
export interface CsvPreviewInput {
  file: File;
  choices?: readonly CsvColumnChoice[];
}

export function useCsvPreview() {
  return useMutation<CsvImportPreview, Error, CsvPreviewInput>({
    // Said by CsvImportStep.
    meta: { handlesError: true },
    mutationFn: ({ file, choices }) => importClient.previewCsv(file, choices),
  });
}

const CSV_CONFIRM_KEY = mutationKeys.csvConfirm;

export function useCsvConfirm() {
  const queryClient = useQueryClient();
  return useMutation<CsvImportResult, Error, { rows: CsvImportRow[]; cellarId: string | null; choices?: CsvImportChoice[] }>({
    mutationKey: CSV_CONFIRM_KEY,
    meta: { handlesError: true },
    mutationFn: ({ rows, cellarId, choices }) => importClient.confirmCsv(rows, cellarId, choices),
    onSuccess: () => invalidateAfterInventoryChange(queryClient),
    // FEAT-91 (#641): a failed import used to just stop the button spinning.
    // #471 (FEAT-99): a group the import would push past 1,000 copies gets its own explanation.
    onError: (error) => notifyError(
      EXPLAINED_CONFIRM_ERRORS.has(error.message) ? `onboarding.csv.confirmErrors.${error.message}` : 'onboarding.csv.confirmError',
      undefined,
      error,
    ),
  });
}

/**
 * Review of #908: true while an import is being confirmed. A window holding
 * the import stays open meanwhile: closed, its "what was imported" would
 * never show and the member would import the file a second time.
 */
export function useCsvConfirmPending(): boolean {
  return useIsMutating({ mutationKey: CSV_CONFIRM_KEY }) > 0;
}
