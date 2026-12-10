'use client';
import React from 'react';
import { Button } from '@heroui/react';
import { Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { SelectionBar } from '@/components/ui/SelectionBar';
import type { SelectAll } from '@/hooks/useSelectAll';

interface TastingsSelectionBarProps {
  /** Tastings ticked, on every page and search of the journal. */
  count: number;
  /** FEAT-117: "Tout sélectionner sur la page", then every tasting matching the search. */
  selectAll: SelectAll;
  onDelete: () => void;
  /** Leaves the selection mode, emptying the selection. */
  onCancel: () => void;
}

/**
 * FEAT-113: the journal's selection bar, shown for as long as the selection
 * mode is on — the number of tastings ticked, "Supprimer" (inactive while
 * none is) and "Annuler", which leaves the mode: the toolbar's own toggle
 * scrolls out of sight on a phone. FEAT-117: no cap on the number deleted,
 * and the select-all of ux-ui.md §7.4 (SelectionBar).
 */
export function TastingsSelectionBar({ count, selectAll, onDelete, onCancel }: TastingsSelectionBarProps) {
  const { t } = useTranslation();
  return (
    <SelectionBar
      regionLabel={t('tastings.selection.region')}
      counter={t('tastings.selection.selected', { count })}
      unit="tasting"
      selectAll={selectAll}
      onExit={onCancel}
      action={(
        <Button
          color="danger"
          variant="solid"
          className="min-h-11 h-auto py-2 whitespace-normal"
          startContent={<Trash2 size={16} />}
          isDisabled={count === 0}
          onPress={onDelete}
        >
          {t('tastings.selection.delete')}
        </Button>
      )}
    />
  );
}
