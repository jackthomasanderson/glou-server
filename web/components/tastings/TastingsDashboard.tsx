'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button, Spinner, Input,
} from '@heroui/react';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Plus, Wine, Search } from 'lucide-react';
import { useTastings, useDeleteTasting, useBulkDeleteTastings, fetchMatchingTastingIds } from '@/hooks/useTastings';
import { useSelectAll } from '@/hooks/useSelectAll';
import { BatchProgress } from '@/components/ui/BatchProgress';
import type { BatchOutcome } from '@/hooks/useBatchedAction';
import type { BulkDeleteTastingsResult } from '@shared/tastings';
import { useBulkSelection } from '@/hooks/useBulkSelection';
import { TastingNote, TastingFormValues } from '@/lib/tastings/types';
import { tastingToFormValues } from '@/lib/tastings/formValues';
import { TastingCard } from './TastingCard';
import { TastingDetailDrawer } from './TastingDetailDrawer';
import { TastingForm } from './TastingForm';
import { TastingsSelectionBar } from './TastingsSelectionBar';
import { InventoryBulkToggleButton } from '@/components/inventory/InventoryBulkBar';
import { useTranslation } from 'react-i18next';
import { usePageSize } from '@/hooks/usePageSize';
import { PaginationBar } from '@/components/ui/PaginationBar';
import { PageSizeToggle } from '@/components/ui/PageSizeToggle';
import { CreateAction } from '@/components/ui/PageHeader';
import { PHONE_TARGET } from '@/components/ui/touchTarget';
import { ErrorState } from '@/components/ui/ErrorState';

export function TastingsDashboard() {
  const { t } = useTranslation();
  const [pageSize, setPageSize] = usePageSize('tastings');
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [viewing, setViewing] = useState<TastingNote | null>(null);
  const [editing, setEditing] = useState<TastingNote | null>(null);
  const [deleting, setDeleting] = useState<TastingNote | null>(null);
  const [confirmingBulkDelete, setConfirmingBulkDelete] = useState(false);

  // Debounce the free-text search (filters history by dish/foodPairing or
  // bottle name/producer, FEAT-09 acceptance criterion 4) before hitting the
  // server, since filtering happens server-side to stay correct across pages.
  useEffect(() => {
    const handle = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(handle);
  }, [searchInput]);

  const { data, isLoading, isError, error: loadError, refetch, isRefetching } = useTastings(page, pageSize, undefined, search);
  const deleteMutation = useDeleteTasting();
  const bulkDeleteMutation = useBulkDeleteTastings();
  // FEAT-113: the selection lives here, above the page and the search, so it
  // survives both. One card at a time: no range (Shift+click) is taken.
  const { bulkMode, setBulkMode, selectedIds, setSelectedIds, toggleBulkMode, handleSelectToggle, clearSelection } =
    useBulkSelection<TastingNote>(data?.notes ?? []);

  // FEAT-117 (ux-ui.md §7.4): the page, then every tasting matching the
  // search (its total is known), fetched at the click. A search change
  // empties a selection of every match.
  const pageIds = useMemo(() => (data?.notes ?? []).map((note) => note.id), [data?.notes]);
  const loadMatchingIds = useCallback(() => fetchMatchingTastingIds(search || undefined), [search]);
  const selectAll = useSelectAll({
    selectedIds,
    setSelectedIds,
    pageIds,
    matchingCount: data?.total ?? 0,
    filterKey: search,
    loadMatchingIds,
  });

  // A deletion can leave the page looked at past the last one: go to the last
  // (adjusted while rendering, React's pattern for state derived from data).
  // Only once the page is loaded: while it loads, there is no total to go by.
  const lastPage = data ? Math.max(1, Math.ceil(data.total / data.limit)) : null;
  if (lastPage !== null && page > lastPage) setPage(lastPage);

  const handleEdit = (note: TastingNote) => setEditing(note);

  const handleDelete = async () => {
    if (!deleting) return;
    try {
      await deleteMutation.mutateAsync(deleting.id);
      // Deleted from its own card in selection mode: it leaves the selection too,
      // or the bar and the bulk confirmation would still count it.
      const deletedId = deleting.id;
      setSelectedIds((ids) => {
        if (!ids.has(deletedId)) return ids;
        const next = new Set(ids);
        next.delete(deletedId);
        return next;
      });
      setDeleting(null);
    } catch {
      /* toast raised by useDeleteTasting */
    }
  };

  // FEAT-117: all deleted, the selection mode closes; stopped part way, the
  // confirmation says how many are deleted and offers the rest.
  const finishBulkDelete = (outcome: BatchOutcome<BulkDeleteTastingsResult>) => {
    if (!outcome.complete) return; /* told by useBulkDeleteTastings; the selection stays for a retry */
    setConfirmingBulkDelete(false);
    clearSelection();
    setBulkMode(false);
  };
  const handleBulkDelete = () => {
    if (bulkDeleteMutation.progress?.status === 'interrupted') void bulkDeleteMutation.resume().then(finishBulkDelete);
    else void bulkDeleteMutation.run([...selectedIds]).then(finishBulkDelete);
  };
  const closeBulkDelete = () => {
    if (bulkDeleteMutation.isPending) return;
    // Stopped part way: what was deleted is gone, the selection is over.
    if (bulkDeleteMutation.progress?.status === 'interrupted') {
      clearSelection();
      setBulkMode(false);
    }
    bulkDeleteMutation.reset();
    setConfirmingBulkDelete(false);
  };

  const editValues: { id: string; values: TastingFormValues } | undefined = editing
    ? { id: editing.id, values: tastingToFormValues(editing) }
    : undefined;

  const totalPages = data ? Math.ceil(data.total / data.limit) : 0;

  return (
    // In selection mode, room under the list for the floating selection bar.
    <div className={`max-w-7xl mx-auto px-4 pt-6 ${bulkMode ? 'pb-44 md:pb-28' : 'pb-24 md:pb-6'}`}>
      {/* Toolbar — #701: the page title and tabs are in TastingsClient's header;
          the create button is the empty state's own while there is no note. */}
      <div className="flex flex-wrap items-center gap-3 mb-6">
        <h2 className="sr-only">{t('tastings.title')}</h2>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          {data && (
            <span className="text-sm text-foreground-500">
              {t('tastings.total', { count: data.total })}
            </span>
          )}
          {/* #708: nothing to page through, no page size. */}
          {!!data?.total && (
            <PageSizeToggle value={pageSize} onChange={(s) => { setPageSize(s); setPage(1); }} />
          )}
          {(!!data?.total || bulkMode) && (
            <InventoryBulkToggleButton bulkMode={bulkMode} onToggle={toggleBulkMode} t={t} />
          )}
          {(data?.notes.length ?? 0) > 0 && (
            <CreateAction label={t('tastings.create')} onPress={() => setFormOpen(true)} />
          )}
        </div>
      </div>

      {/* Search — filters the history by dish (foodPairing) or bottle (name/producer) */}
      <Input
        value={searchInput}
        onValueChange={setSearchInput}
        placeholder={t('tastings.filters.searchPlaceholder')}
        startContent={<Search size={16} className="text-foreground-500" />}
        variant="flat"
        size="sm"
        radius="full"
        isClearable
        onClear={() => setSearchInput('')}
        className="mb-4 max-w-md"
        aria-label={t('tastings.filters.searchPlaceholder')}
      />

      {/* Error banner */}
      {isError && (
        <ErrorState
          error={loadError}
          className="mb-4"
          message={t('tastings.errors.load')}
          onRetry={() => { void refetch(); }}
          isRetrying={isRefetching}
        />
      )}

      {/* Loading */}
      {isLoading ? (
        <div className="flex justify-center py-16" role="status" aria-live="polite">
          <Spinner size="lg" aria-label={t('status.loading')} />
        </div>
      ) : !data?.notes.length && search ? (
        /* No results for the active search (met/bouteille) */
        <div className="flex flex-col items-center py-16 text-center">
          <Search size={64} className="text-foreground-400 mb-4" />
          <p className="text-lg font-semibold text-foreground-500">
            {t('tastings.filters.noResults', { query: search })}
          </p>
          <Button
            variant="light"
            color="primary"
            className="mt-4"
            onPress={() => setSearchInput('')}
          >
            {t('actions.clearAll')}
          </Button>
        </div>
      ) : !data?.notes.length ? (
        /* Empty state */
        <div className="flex flex-col items-center py-16 text-center">
          <Wine size={64} className="text-foreground-400 mb-4" />
          <p className="text-lg font-semibold text-foreground-500">{t('tastings.empty')}</p>
          <p className="text-sm text-foreground-500 mb-6">{t('tastings.emptyHint')}</p>
          <Button
            color="primary"
            variant="solid"
            startContent={<Plus size={16} />}
            onPress={() => setFormOpen(true)}
            className={PHONE_TARGET}
          >
            {t('tastings.create')}
          </Button>
        </div>
      ) : (
        <>
          {/* Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {data.notes.map((note) => (
              <TastingCard
                key={note.id}
                note={note}
                onView={setViewing}
                onEdit={handleEdit}
                onDelete={setDeleting}
                selection={bulkMode ? { isSelected: selectedIds.has(note.id), onToggle: handleSelectToggle } : undefined}
              />
            ))}
          </div>

          <PaginationBar
            page={page}
            totalPages={totalPages}
            totalItems={data?.total ?? 0}
            onPrev={() => setPage((p) => Math.max(1, p - 1))}
            onNext={() => setPage((p) => Math.min(totalPages, p + 1))}
            labelPage={t('pagination.page')}
            labelOf={t('pagination.of')}
            labelItems={t('pagination.items')}
          />
        </>
      )}

      {bulkMode && (
        <TastingsSelectionBar count={selectedIds.size} selectAll={selectAll} onDelete={() => setConfirmingBulkDelete(true)} onCancel={toggleBulkMode} />
      )}

      {/* Detail drawer */}
      <TastingDetailDrawer
        note={viewing}
        open={!!viewing}
        onClose={() => setViewing(null)}
        onEdit={(note) => { setViewing(null); setEditing(note); }}
      />

      {/* Create form */}
      <TastingForm open={formOpen} onClose={() => setFormOpen(false)} />

      {/* Edit form */}
      <TastingForm
        open={!!editing}
        onClose={() => setEditing(null)}
        editNote={editValues}
      />

      {/* Delete confirm */}
      <ConfirmDialog
        isOpen={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={handleDelete}
        isPending={deleteMutation.isPending}
        title={t('tastings.deleteTitle')}
        message={t('tastings.deleteConfirm')}
        confirmLabel={t('actions.delete')}
      />

      {/* FEAT-113: deleting the selection — the exact number, and for good. Cancel leaves the selection as it was.
          FEAT-117: a large selection shows its progress here, and an interruption the rest to relaunch. */}
      <ConfirmDialog
        isOpen={confirmingBulkDelete}
        onClose={closeBulkDelete}
        onConfirm={handleBulkDelete}
        isPending={bulkDeleteMutation.isPending}
        isConfirmDisabled={bulkDeleteMutation.progress?.status === 'interrupted'}
        title={t('tastings.bulkDelete.title', { count: selectedIds.size })}
        message={t('tastings.bulkDelete.confirm', { count: selectedIds.size })}
        confirmLabel={t('actions.delete')}
        confirmTestId="tastings-bulk-delete-confirm"
      >
        <BatchProgress progress={bulkDeleteMutation.progress} unit="tasting" onResume={handleBulkDelete} />
      </ConfirmDialog>
    </div>
  );
}
