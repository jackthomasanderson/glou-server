'use client';
import React from 'react';
import { Button, Dropdown, DropdownItem, DropdownMenu, DropdownTrigger } from '@heroui/react';
import { ArrowRightLeft, GlassWater, List, Pencil, Trash2, X } from 'lucide-react';
import { InventoryItem } from '@/lib/inventory/types';
import type { BulkWinesActionName } from './BulkWinesDialog';
import dynamic from 'next/dynamic';
import { useOfflineBlocked } from '@/components/offline/OfflineBlockedButton';
import { ACCESSIBLE_POPOVER } from '@/components/ui/accessiblePopover';
import { PHONE_TARGET } from '@/components/ui/touchTarget';
import { SelectionBar } from '@/components/ui/SelectionBar';
import { BatchProgress } from '@/components/ui/BatchProgress';
import type { SelectAll } from '@/hooks/useSelectAll';
import type { BatchProgressState } from '@/hooks/useBatchedAction';

const BulkActionDialog = dynamic(() => import('./BulkActionDialog').then((m) => m.BulkActionDialog), { ssr: false, loading: () => null });

export interface InventoryBulkToggleButtonProps {
  bulkMode: boolean;
  onToggle: () => void;
  t: (key: string, options?: Record<string, unknown>) => string;
}

/** The "Select" / "Cancel" button that turns bulk-selection mode on/off. */
export function InventoryBulkToggleButton({ bulkMode, onToggle, t }: InventoryBulkToggleButtonProps) {
  return (
    <Button
      variant={bulkMode ? 'solid' : 'bordered'}
      color={bulkMode ? 'secondary' : 'primary'}
      startContent={bulkMode ? <X size={14} /> : <List size={14} />}
      onPress={onToggle}
      size="sm"
      className={PHONE_TARGET}
    >
      {bulkMode ? t('actions.cancel') : t('actions.select')}
    </Button>
  );
}

export interface InventoryBulkBarProps {
  t: (key: string, options?: Record<string, unknown>) => string;
  bulkMode: boolean;
  /** Ids of the bottles the bulk action applies to. */
  selectedIds: Set<string>;
  /** What the pill counts (the wines selected); the bottles' number by default. */
  selectedCount?: number;
  items?: InventoryItem[];
  /** #471: the selection is wines (see BulkActionDialog). */
  wineSelection?: boolean;
  /** The dialog's subtitle ("3 vins, 14 bouteilles"). */
  subtitle?: string;
  isBulkDialogOpen: boolean;
  onOpenDialog: () => void;
  onCloseDialog: () => void;
  onApply: (patch: Partial<InventoryItem>) => void;
  isSubmitting: boolean;
  /**
   * #471 (FEAT-111): the actions on every bottle in the cellar of the wines
   * selected ("Déplacer", "Marquer comme bus", "Mettre à la corbeille"),
   * next to the bulk edit (tags, presets). Disabled when none of the wines
   * selected has any bottle left.
   */
  onWinesAction: (action: BulkWinesActionName) => void;
  /** Cigars page: "Marquer comme fumés". */
  cigars?: boolean;
  /** FEAT-117 (ux-ui.md §7.4): "Tout sélectionner sur la page", then every wine matching the filters. */
  selectAll: SelectAll;
  /** Leaves the selection mode, emptying the selection. */
  onExit: () => void;
  /** FEAT-117: the bulk edit's progress, when sent in batches. */
  editProgress?: BatchProgressState | null;
  onResumeEdit?: () => void;
}

const WINES_ACTIONS: ReadonlyArray<{ key: BulkWinesActionName | 'edit'; icon: React.ReactElement }> = [
  { key: 'move', icon: <ArrowRightLeft size={15} /> },
  { key: 'drink', icon: <GlassWater size={15} /> },
  { key: 'trash', icon: <Trash2 size={15} /> },
  { key: 'edit', icon: <Pencil size={15} /> },
];

/**
 * Floating bulk-selection action bar: shows the "N selected" pill + the
 * menu of bulk actions (#471, FEAT-111: move, mark as drunk, trash, edit),
 * and the bulk edit dialog itself.
 *
 * The post-update confirmation is a plain success toast raised by the
 * dashboard through the shared notification system. It deliberately offers
 * no "Undo" (`notifyUndoable`): a bulk update cannot be undone (ISSUE_124).
 * The before/after recap in `BulkActionDialog` is the safeguard instead.
 */
export function InventoryBulkBar({
  t,
  bulkMode,
  selectedIds,
  selectedCount = selectedIds.size,
  items,
  wineSelection,
  subtitle,
  isBulkDialogOpen,
  onOpenDialog,
  onCloseDialog,
  onApply,
  isSubmitting,
  onWinesAction,
  cigars = false,
  selectAll,
  onExit,
  editProgress = null,
  onResumeEdit = () => {},
}: InventoryBulkBarProps) {
  const context = cigars ? 'cigar' : undefined;
  // FEAT-108 (§10.8): the bulk actions are written at once, never queued: offline they are listed but disabled, with the reason.
  const offline = useOfflineBlocked();
  return (
    <>
      {/* Bulk floating bar: for as long as the selection mode is on (FEAT-117: 0 selected included). */}
      {bulkMode && (
        <SelectionBar
          regionLabel={t('selectAll.region', { context })}
          counter={t('bulk.selected', { count: selectedCount, context })}
          unit={cigars ? 'cigar' : 'wine'}
          selectAll={selectAll}
          onExit={onExit}
          action={(
            // Wines with nothing left only: no bottle to change.
            <Dropdown {...ACCESSIBLE_POPOVER} placement="top">
              <DropdownTrigger>
                <Button
                  color="primary"
                  className="min-h-11 h-auto py-2 whitespace-normal"
                  isDisabled={selectedIds.size === 0}
                  data-testid="bulk-actions-menu"
                >
                  {t('bulk.title')}
                </Button>
              </DropdownTrigger>
              <DropdownMenu
                aria-label={t('bulk.title')}
                disabledKeys={offline ? WINES_ACTIONS.map(({ key }) => key) : []}
                onAction={(key) => (key === 'edit' ? onOpenDialog() : onWinesAction(key as BulkWinesActionName))}
              >
                {WINES_ACTIONS.map(({ key, icon }) => (
                  <DropdownItem
                    key={key}
                    startContent={icon}
                    color={key === 'trash' ? 'danger' : 'default'}
                    className={key === 'trash' ? 'text-danger' : undefined}
                    description={offline ? t('offline.blocked') : undefined}
                  >
                    {t(`bulkWines.${key}.action`, { context })}
                  </DropdownItem>
                ))}
              </DropdownMenu>
            </Dropdown>
          )}
        />
      )}

      {/* Mounted only while open (#637): the chunk is downloaded on first use. */}
      {isBulkDialogOpen && (
        <BulkActionDialog
          open
          onClose={onCloseDialog}
          selectedItems={items?.filter(b => selectedIds.has(b.id)) || []}
          onApply={onApply}
          isSubmitting={isSubmitting}
          t={t}
          wineSelection={wineSelection}
          subtitle={subtitle}
          progress={<BatchProgress progress={editProgress} unit={cigars ? 'cigar' : 'wine'} onResume={onResumeEdit} />}
          isInterrupted={editProgress?.status === 'interrupted'}
        />
      )}
    </>
  );
}
