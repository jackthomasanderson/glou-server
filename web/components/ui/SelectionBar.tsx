'use client';
import React, { useEffect, useRef } from 'react';
import { Button } from '@heroui/react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatNumber } from '@/lib/format';
import type { SelectAll } from '@/hooks/useSelectAll';

/** What a card of the screen is: wines (Bouteilles), references (Cigares) or tastings (journal). */
export type SelectionUnit = 'wine' | 'cigar' | 'tasting';

interface SelectionBarProps {
  regionLabel: string;
  /** The count as shown ("3 sélectionnés"). */
  counter: string;
  unit: SelectionUnit;
  selectAll: SelectAll;
  /** Leaves the selection mode, emptying the selection. */
  onExit: () => void;
  /** The bar's action, the only solid button of the bar (ux-ui.md §5.1). */
  action: React.ReactNode;
  /** Under the bar's line: the progress of an action (BatchProgress). */
  children?: React.ReactNode;
}

/** 44 px at least (ux-ui.md §5.4); a label too long goes on two lines rather than being cut. */
const TARGET = 'min-h-11 h-auto py-2 whitespace-normal';

/**
 * FEAT-117 (ux-ui.md §7.4): the bar of a selection mode — the count and the
 * way out, then "Tout sélectionner sur la page" before the action, and the
 * line "Sélectionner les N qui correspondent aux filtres" / "Effacer la
 * sélection" under them. Floats at the bottom of the screen; on a phone each
 * group takes its own line, without any sideways scrolling.
 *
 * The count is a polite live region: "142 sélectionnés, tous ceux qui
 * correspondent aux filtres", "Sélection effacée, 0 sélectionné". The focus
 * stays on the button pressed, or moves to the one replacing it.
 */
export function SelectionBar({ regionLabel, counter, unit, selectAll, onExit, action, children }: SelectionBarProps) {
  const { t, i18n } = useTranslation();
  const context = unit === 'wine' ? undefined : unit;
  const pageButton = useRef<HTMLButtonElement>(null);
  const clearButton = useRef<HTMLButtonElement>(null);
  const focusNext = useRef<'page' | 'clear' | null>(null);
  const { line, allMatching, cleared } = selectAll;

  useEffect(() => {
    if (focusNext.current === 'clear' && line === 'all') {
      clearButton.current?.focus();
      focusNext.current = null;
    } else if (focusNext.current === 'page' && line !== 'all') {
      pageButton.current?.focus();
      focusNext.current = null;
    }
  }, [line]);

  return (
    <div
      role="region"
      aria-label={regionLabel}
      data-testid="selection-bar"
      className="fixed bottom-[calc(var(--bottom-nav-h)_+_1rem)] md:bottom-6 left-1/2 -translate-x-1/2 z-40 bg-content1 px-4 py-3 rounded-2xl shadow-xl flex flex-col gap-2 w-[calc(100vw-32px)] sm:w-[min(40rem,calc(100vw-32px))]"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="font-bold text-primary" aria-live="polite" aria-atomic="true" data-testid="selection-count">
          {cleared && <span className="sr-only">{t('selectAll.clearedPrefix')}</span>}
          <span>{counter}</span>
          {allMatching && <span className="sr-only">{t('selectAll.allMatchingSuffix', { context })}</span>}
        </span>
        <Button variant="light" className={TARGET} startContent={<X size={16} />} onPress={onExit}>
          {t('actions.cancel')}
        </Button>
      </div>
      <div className="flex flex-wrap items-stretch gap-2 [&>*]:flex-1 sm:[&>*]:flex-none">
        <Button
          ref={pageButton}
          variant="bordered"
          className={TARGET}
          isDisabled={selectAll.pageCount === 0}
          onPress={selectAll.togglePage}
        >
          {selectAll.pageSelected ? t('selectAll.unselectPage') : t('selectAll.selectPage')}
        </Button>
        {action}
      </div>
      {line && (
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-1 sm:gap-x-3 text-sm" data-testid="select-all-line">
          <p>
            {line === 'offer'
              ? t('selectAll.pageSelected', { count: selectAll.pageCount, context })
              : t('selectAll.allSelected', { count: selectAll.selectedCount, context })}
          </p>
          {line === 'offer' ? (
            <Button
              variant="light"
              color="primary"
              className={`${TARGET} w-full sm:w-auto`}
              isLoading={selectAll.loading}
              onPress={() => {
                focusNext.current = 'clear';
                void selectAll.selectAllMatching();
              }}
            >
              {t('selectAll.selectMatching', { n: formatNumber(selectAll.matchingCount, i18n.language) })}
            </Button>
          ) : (
            <Button
              ref={clearButton}
              variant="light"
              color="primary"
              className={`${TARGET} w-full sm:w-auto`}
              onPress={() => {
                focusNext.current = 'page';
                selectAll.clearSelection();
              }}
            >
              {t('selectAll.clear')}
            </Button>
          )}
        </div>
      )}
      {selectAll.loading && <p className="sr-only" role="status">{t('selectAll.loading')}</p>}
      {selectAll.failed && <p role="alert" className="text-sm text-danger">{t('selectAll.loadError')}</p>}
      {children}
    </div>
  );
}
