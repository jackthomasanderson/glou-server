'use client';
import React, { useState, useRef, useEffect } from 'react';
import { Chip, Spinner } from '@heroui/react';
import { Plus, Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Collection } from '@/lib/collections/types';
import { useCollections, useAddProductsToCollection, useRemoveProductFromCollection } from '@/hooks/useCollections';
import { notifyError } from '@/lib/toast';

interface CollectionPickerInlineProps {
  /** #471: the wine: a collection holds wines, with all their bottles. */
  productId: string;
  /** Currently attached collections */
  currentCollections: { id: string; name: string; color: string; icon?: string | null }[];
}

/**
 * Inline collection manager used inside a wine's drawer.
 * Chips are shown for each attached collection with an × to detach.
 * A "+" button opens a compact dropdown listing all available collections to attach.
 */
export function CollectionPickerInline({ productId, currentCollections }: CollectionPickerInlineProps) {
  const { t } = useTranslation();
  const { data: allCollections } = useCollections();
  const addMutation = useAddProductsToCollection();
  const removeMutation = useRemoveProductFromCollection();

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close dropdown when clicking outside
  useEffect(() => {
    if (!dropdownOpen) return;
    const handler = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [dropdownOpen]);

  const currentIds = new Set(currentCollections.map((c) => c.id));
  const available = (allCollections ?? []).filter((c) => !currentIds.has(c.id));

  const isMutating = addMutation.isPending || removeMutation.isPending;

  // On the promise, not `mutate`'s callback: React Query drops that one once
  // the drawer is closed, and the failure went unsaid (#887).
  const reportFailure = (err: unknown) => { notifyError('toast.collection.updateError', undefined, err); };

  const handleRemove = (col: { id: string; name: string }) => {
    removeMutation.mutateAsync({ id: col.id, productId }).catch(reportFailure);
  };

  const handleAdd = (col: Collection) => {
    addMutation.mutateAsync({ id: col.id, productIds: [productId] }).catch(reportFailure);
    setDropdownOpen(false);
  };

  return (
    <div className="flex flex-wrap gap-1.5 items-center">
      {currentCollections.map((col) => (
        <Chip
          key={col.id}
          size="sm"
          variant="bordered"
          onClose={isMutating ? undefined : () => handleRemove(col)}
          style={{
            backgroundColor: `${col.color}22`,
            borderColor: col.color,
            color: col.color,
          }}
          classNames={{ closeButton: 'text-current opacity-60 hover:opacity-100' }}
        >
          {col.icon ? `${col.icon} ` : ''}{col.name}
        </Chip>
      ))}

      {/* Spinner shown during mutation */}
      {isMutating && (
        <div role="status" aria-live="polite"><Spinner size="sm" aria-label={t('status.loading')} /></div>
      )}

      {/* Add button — only shown if there are collections to add */}
      {available.length > 0 && !isMutating && (
        <div className="relative" ref={dropdownRef}>
          {/* #1084: a 24 px pill whose hit area reaches 46 px high on a phone (ux-ui.md §5.4). */}
          <button
            onClick={() => setDropdownOpen((prev) => !prev)}
            aria-label={t('collections.addToItem')}
            className={`max-sm:relative max-sm:after:absolute max-sm:after:inset-x-0 max-sm:after:-inset-y-3 max-sm:after:content-[''] flex items-center gap-0.5 px-2 h-6 rounded-full border border-dashed border-default-300 text-foreground-500 hover:border-primary hover:text-primary transition-colors text-xs font-semibold`}
          >
            <Plus size={11} />
            {t('collections.addToItem')}
          </button>

          {dropdownOpen && (
            <div className="absolute left-0 top-full mt-1 z-[200] bg-content1 border border-divider rounded-xl shadow-lg py-1 min-w-[160px] max-h-52 overflow-y-auto">
              {available.map((col) => (
                <button
                  key={col.id}
                  onClick={() => handleAdd(col)}
                  className="flex items-center gap-2 w-full px-3 py-2 text-sm hover:bg-default-100 transition-colors text-left"
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: col.color }}
                  />
                  {col.icon && <span className="text-base leading-none">{col.icon}</span>}
                  <span className="flex-1 truncate text-xs">{col.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* No collections yet and no available ones to add */}
      {currentCollections.length === 0 && available.length === 0 && !isMutating && (
        <span className="text-xs text-foreground-500 italic">{t('collections.empty')}</span>
      )}

      {/* All collections already attached */}
      {currentCollections.length > 0 && available.length === 0 && !isMutating && (
        <span className="flex items-center gap-1 text-xs text-foreground-500">
          <Check size={11} />
          {t('collections.allAdded')}
        </span>
      )}
    </div>
  );
}
