'use client';
import { Button } from '@heroui/react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PHONE_TARGET } from './touchTarget';

interface PaginationBarProps {
  page: number;
  totalPages: number;
  totalItems: number;
  onPrev: () => void;
  onNext: () => void;
  labelPage: string;
  labelOf: string;
  labelItems: string;
}

export function PaginationBar({
  page,
  totalPages,
  totalItems,
  onPrev,
  onNext,
  labelPage,
  labelOf,
  labelItems,
}: PaginationBarProps) {
  const { t } = useTranslation();
  if (totalPages <= 1) return null;

  return (
    <div className="flex items-center justify-between mt-4 px-1">
      <span className="text-xs text-foreground-500">
        {totalItems} {labelItems}
      </span>
      <div className="flex items-center gap-2">
        <Button
          isIconOnly
          size="sm"
          variant="flat"
          className={PHONE_TARGET}
          isDisabled={page <= 1}
          onPress={onPrev}
          aria-label={t('pagination.previous')}
        >
          <ChevronLeft size={16} />
        </Button>
        <span className="text-sm text-foreground-500 tabular-nums">
          {labelPage} {page} {labelOf} {totalPages}
        </span>
        <Button
          isIconOnly
          size="sm"
          variant="flat"
          className={PHONE_TARGET}
          isDisabled={page >= totalPages}
          onPress={onNext}
          aria-label={t('pagination.next')}
        >
          <ChevronRight size={16} />
        </Button>
      </div>
    </div>
  );
}
