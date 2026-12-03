'use client';
import React, { useId } from 'react';
import { Button } from '@heroui/react';
import { Trash2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { MAX_BULK_TASTINGS } from '@shared/tastings';

interface TastingsSelectionBarProps {
  /** Tastings ticked, on every page and search of the journal. */
  count: number;
  onDelete: () => void;
  /** Leaves the selection mode, emptying the selection. */
  onCancel: () => void;
}

/**
 * FEAT-113: the journal's selection bar, shown for as long as the selection
 * mode is on — the number of tastings ticked and "Supprimer", inactive while
 * none is, or while more are ticked than one request takes (with the
 * reason) — and "Annuler", which leaves the mode: the toolbar's own toggle
 * scrolls out of sight on a phone. Floats at the bottom like the wines' bulk
 * bar (InventoryBulkBar); its buttons go under the count when they do not fit.
 */
export function TastingsSelectionBar({ count, onDelete, onCancel }: TastingsSelectionBarProps) {
  const { t } = useTranslation();
  const reasonId = useId();
  // One request deletes at most MAX_BULK_TASTINGS: beyond, say how many to untick.
  const over = count - MAX_BULK_TASTINGS;
  return (
    <div
      role="region"
      aria-label={t('tastings.selection.region')}
      className="fixed bottom-[calc(var(--bottom-nav-h)_+_1rem)] md:bottom-6 left-1/2 -translate-x-1/2 z-40 bg-content1 px-5 py-3 rounded-2xl shadow-xl flex flex-wrap gap-x-4 gap-y-2 items-center justify-between w-[calc(100vw-32px)] sm:w-auto sm:min-w-[320px]"
    >
      <span className="font-bold text-primary" aria-live="polite">
        {t('tastings.selection.selected', { count })}
      </span>
      <div className="flex items-center gap-2 ml-auto">
        <Button variant="light" size="md" startContent={<X size={16} />} onPress={onCancel}>
          {t('actions.cancel')}
        </Button>
        <Button
          color="danger"
          variant="solid"
          size="md"
          startContent={<Trash2 size={16} />}
          isDisabled={count === 0 || over > 0}
          aria-describedby={over > 0 ? reasonId : undefined}
          onPress={onDelete}
        >
          {t('tastings.selection.delete')}
        </Button>
      </div>
      {over > 0 && (
        <p id={reasonId} className="basis-full text-sm text-danger">
          {t('tastings.selection.tooMany', { max: MAX_BULK_TASTINGS, over })}
        </p>
      )}
    </div>
  );
}
