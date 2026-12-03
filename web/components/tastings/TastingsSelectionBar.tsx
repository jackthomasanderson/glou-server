'use client';
import React from 'react';
import { Button } from '@heroui/react';
import { Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';

interface TastingsSelectionBarProps {
  /** Tastings ticked, on every page and search of the journal. */
  count: number;
  onDelete: () => void;
}

/**
 * FEAT-113: the journal's selection bar, shown for as long as the selection
 * mode is on — the number of tastings ticked and "Supprimer", inactive while
 * none is. Floats at the bottom like the wines' bulk bar (InventoryBulkBar);
 * the selection mode is left from the toolbar's "Annuler".
 */
export function TastingsSelectionBar({ count, onDelete }: TastingsSelectionBarProps) {
  const { t } = useTranslation();
  return (
    <div
      role="region"
      aria-label={t('tastings.selection.region')}
      className="fixed bottom-[calc(var(--bottom-nav-h)_+_1rem)] md:bottom-6 left-1/2 -translate-x-1/2 z-40 bg-content1 px-5 py-3 rounded-2xl shadow-xl flex gap-6 items-center justify-between w-[calc(100vw-32px)] sm:w-auto sm:min-w-[320px]"
    >
      <span className="font-bold text-primary" aria-live="polite">
        {t('tastings.selection.selected', { count })}
      </span>
      <Button
        color="danger"
        variant="solid"
        size="md"
        startContent={<Trash2 size={16} />}
        isDisabled={count === 0}
        onPress={onDelete}
      >
        {t('tastings.selection.delete')}
      </Button>
    </div>
  );
}
