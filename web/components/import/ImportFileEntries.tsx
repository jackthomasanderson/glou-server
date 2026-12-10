'use client';
import React, { useId } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Dropdown, DropdownItem, DropdownMenu, DropdownTrigger } from '@heroui/react';
import { ClipboardCheck, MoreVertical, Plus, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { OfflineBlockedButton, useOfflineBlocked } from '@/components/offline/OfflineBlockedButton';
import { ACCESSIBLE_POPOVER } from '@/components/ui/accessiblePopover';
import { PHONE_TARGET } from '@/components/ui/touchTarget';

// FEAT-116 (ux-ui.md §3.0, §9.3, §10.12.2): where « Importer un fichier » is
// found outside Profile → Data. Offline, each entry stays in view, unavailable,
// with « L'import a besoin du réseau ». A guest never reaches these pages.

/** On a computer (from `sm`): next to « Inventaire physique », same weight and height as « Ajouter » (#1084). */
export function ImportFileHeaderButton({ onPress }: { onPress: () => void }) {
  const { t } = useTranslation();
  const offline = useOfflineBlocked();
  return (
    <OfflineBlockedButton
      blocked={offline}
      reason={t('importFile.offline')}
      variant="bordered"
      color="primary"
      startContent={<Upload className="size-5" aria-hidden="true" />}
      className="hidden sm:flex"
      data-testid="import-file-header"
      onPress={onPress}
    >
      {t('importFile.button')}
    </OfflineBlockedButton>
  );
}

/**
 * On a phone (below `sm`): « Inventaire physique » and « Importer un fichier »
 * behind one round « Plus d'actions » button; offline, the import entry is
 * unavailable and says why under its name.
 */
export function PageMoreActionsMenu({ onImport }: { onImport: () => void }) {
  const { t } = useTranslation();
  const router = useRouter();
  const offline = useOfflineBlocked();
  return (
    <Dropdown placement="bottom-end" {...ACCESSIBLE_POPOVER}>
      <DropdownTrigger>
        <Button isIconOnly radius="full" variant="bordered" color="primary" className={`sm:hidden ${PHONE_TARGET}`} aria-label={t('importFile.moreActions')} data-testid="page-more-actions">
          <MoreVertical size={20} aria-hidden="true" />
        </Button>
      </DropdownTrigger>
      <DropdownMenu
        aria-label={t('importFile.moreActions')}
        disabledKeys={offline ? ['import'] : []}
        itemClasses={{ base: 'min-h-11' }}
        onAction={(key) => {
          if (key === 'count') router.push('/inventory-count');
          else if (key === 'import' && !offline) onImport();
        }}
      >
        <DropdownItem key="count" startContent={<ClipboardCheck size={18} aria-hidden="true" />}>
          {t('inventoryCount.accessButton')}
        </DropdownItem>
        <DropdownItem
          key="import"
          data-testid="page-more-actions-import"
          startContent={<Upload size={18} aria-hidden="true" />}
          description={offline ? t('importFile.offline') : undefined}
          // Disabled items are dimmed by the menu: the reason stays readable at full contrast.
          classNames={{ description: 'text-xs text-foreground-600 opacity-100' }}
        >
          {t('importFile.button')}
        </DropdownItem>
      </DropdownMenu>
    </Dropdown>
  );
}

interface EmptyStateImportActionsProps {
  /** The page's create action, the one solid button: « Ajouter », « Créer une cave ». */
  createLabel: string;
  onCreate: () => void;
  onImport: () => void;
  /** The help line under the buttons: what file to bring. */
  hint: string;
  /** Anything under the help line (a way to all bottles). */
  children?: React.ReactNode;
}

/**
 * An empty page's two buttons (ux-ui.md §9.3): create first and solid,
 * import after it and bordered; stacked full width when they do not fit on
 * one line. Offline, the reason takes the help line's place, readable
 * without hovering.
 */
export function EmptyStateImportActions({ createLabel, onCreate, onImport, hint, children }: EmptyStateImportActionsProps) {
  const { t } = useTranslation();
  const offline = useOfflineBlocked();
  const reasonId = useId();
  return (
    <div className="flex w-full flex-col items-center gap-3">
      <div className="flex w-full max-w-sm flex-col gap-3 sm:w-auto sm:max-w-none sm:flex-row sm:justify-center">
        <Button color="primary" variant="solid" startContent={<Plus size={16} aria-hidden="true" />} onPress={onCreate} className={`w-full sm:w-auto ${PHONE_TARGET}`}>
          {createLabel}
        </Button>
        <Button
          color="primary"
          variant="bordered"
          startContent={<Upload className="size-5" aria-hidden="true" />}
          className={`w-full sm:w-auto ${PHONE_TARGET} ${offline ? 'opacity-disabled cursor-not-allowed' : ''}`}
          aria-disabled={offline || undefined}
          aria-describedby={reasonId}
          data-testid="import-file-empty"
          onPress={() => { if (!offline) onImport(); }}
        >
          {t('importFile.button')}
        </Button>
      </div>
      <p id={reasonId} className="text-xs text-foreground-500" data-testid="import-file-empty-hint">
        {offline ? t('importFile.offline') : hint}
      </p>
      {children}
    </div>
  );
}
