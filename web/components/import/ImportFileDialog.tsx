'use client';
import { ModalBody, ModalContent } from '@heroui/react';
import { useTranslation } from 'react-i18next';
import { ResponsiveModal } from '@/components/ui/ResponsiveModal';
import { CsvImportStep } from '@/components/onboarding/steps/CsvImportStep';
import { useCsvConfirmPending } from '@/hooks/useImport';
import { importedText } from '@/lib/import/summary';
import type { CsvImportResult } from '@/lib/import/types';
import { notifySuccess } from '@/lib/toast';

/**
 * #641, FEAT-116: the file import outside the first-run wizard — the one
 * window Profile → Data, the bottles, cigars and cellars pages all open. It
 * closes on what was imported; the page behind shows it at once (the import
 * refreshes the cellar's queries, `invalidateAfterInventoryChange`).
 */
export function ImportFileDialog({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const importing = useCsvConfirmPending();

  const handleImported = (result: CsvImportResult) => {
    onClose();
    const what = importedText(result, t);
    notifySuccess(what ? 'onboarding.summary.imported' : 'onboarding.summary.nothingImported', what ? { what } : undefined);
  };

  return (
    <ResponsiveModal
      isOpen={isOpen}
      onClose={() => { if (!importing) onClose(); }}
      // Review of #908: closed while the import is confirmed, its result would never show.
      isDismissable={!importing}
      isKeyboardDismissDisabled={importing}
      hideCloseButton={importing}
      size="2xl"
      scrollBehavior="inside"
      aria-label={t('gdpr.importTitle')}
    >
      <ModalContent>
        <ModalBody className="p-0">
          <CsvImportStep cellarId={null} onImported={handleImported} onBack={onClose} backLabel={t('actions.cancel')} />
        </ModalBody>
      </ModalContent>
    </ResponsiveModal>
  );
}
