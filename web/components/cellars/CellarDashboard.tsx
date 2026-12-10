'use client';

import { cellarContentsLabel, cellarDeleteConfirmText } from '@/lib/cellars/contents';
import React, { useState, useMemo, useCallback } from 'react';
import {
  Button,
  Input,
  SelectItem,
  Chip,
  Card,
  CardBody,
  Tooltip,
  CircularProgress,
  Table,
  TableHeader,
  TableColumn,
  TableBody,
  TableRow,
  TableCell,
  Divider,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
} from '@heroui/react';
import { ACCESSIBLE_POPOVER } from '@/components/ui/accessiblePopover';
import { PHONE_TARGET } from '@/components/ui/touchTarget';
import {
  Pencil,
  Trash2,
  Warehouse,
  Grid2x2,
  ChevronDown,
  ChevronUp,
  X,
  ClipboardCheck,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatCurrency } from '@/lib/format';
import Link from 'next/link';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import { useCellars, useCreateCellar, useUpdateCellar, useDeleteCellar } from '../../hooks/useCellars';
import { Cellar, CellarType, CELLAR_TYPES } from '@/lib/cellars/types';
import { ViewToggle } from '@/components/ui/ViewToggle';
import { useViewMode } from '@/hooks/useViewMode';
import { useExpertMode } from '@/hooks/useExpertMode';
import { ErrorState } from '@/components/ui/ErrorState';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { ResponsiveModal } from '@/components/ui/ResponsiveModal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DiscardChangesDialog } from '@/components/ui/DiscardChangesDialog';
import { isFormDirty } from '@/lib/forms/dirtyState';
import { SingleSelect } from '@/components/ui/SingleSelect';
import { PageHeader } from '@/components/ui/PageHeader';
import { ImportFileDialog } from '@/components/import/ImportFileDialog';
import { EmptyStateImportActions } from '@/components/import/ImportFileEntries';

interface GridFormData {
  columns: string;
  rows: string;
  hotZoneRows: string;
  coldZoneRows: string;
}

interface HumidorFormData {
  targetHumidityMin: string;
  targetHumidityMax: string;
}

interface FormData {
  name: string;
  description: string;
  type: CellarType;
  grid: GridFormData;
  humidor: HumidorFormData;
}

const EMPTY_CELLAR_FORM: FormData = {
  name: '',
  description: '',
  type: 'VINTAGE',
  grid: { columns: '', rows: '', hotZoneRows: '', coldZoneRows: '' },
  humidor: { targetHumidityMin: '', targetHumidityMax: '' },
};

function parseOptionalInt(value: string): number | null {
  const n = parseInt(value, 10);
  return isNaN(n) || value.trim() === '' ? null : n;
}

type CellarStatusFilter = 'all' | 'alerts' | 'no-alerts' | 'empty';
type CellarTypeFilter = 'all' | CellarType;


export const CellarDashboard: React.FC = () => {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const { data: cellars, isLoading, isError, error: loadError, refetch, isRefetching } = useCellars();
  const createMutation = useCreateCellar();
  const updateMutation = useUpdateCellar();
  const deleteMutation = useDeleteCellar();
  const isExpert = useExpertMode();

  // #515: a humidor is a cigar lover's basic need, not an expert option —
  // the type is always offered; only the humidity target range and its
  // monitoring stay behind expert mode (see the form below).
  const cellarTypeOptions = useMemo(
    () => CELLAR_TYPES.map((key) => ({ key, label: t(`cellars.types.${key}`) })),
    [t],
  );

  const typeFilterOptions = useMemo(
    () => [{ key: 'all', label: t('cellars.filters.allTypes') }, ...cellarTypeOptions],
    [cellarTypeOptions, t],
  );

  const [viewMode, setViewMode] = useViewMode('cellars');
  const [openForm, setOpenForm] = useState(false);
  // FEAT-116: the file import, from the empty page.
  const [importOpen, setImportOpen] = useState(false);
  const [showGridConfig, setShowGridConfig] = useState(false);
  const [editingCellar, setEditingCellar] = useState<Cellar | null>(null);

  const [typeFilter, setTypeFilter] = useState<CellarTypeFilter>('all');
  const [statusFilter, setStatusFilter] = useState<CellarStatusFilter>('all');
  const [deletingCellar, setDeletingCellar] = useState<Cellar | null>(null);
  // Its name and counts stay in the dialog while it closes (« la cave «  » ? » during the animation).
  const [deletingShown, setDeletingShown] = useState<Pick<Cellar, 'name' | 'stats'>>({ name: '' });

  // Parsing filters out of the URL query string is adjusted during render
  // (React's documented pattern) rather than in an effect, guarded against
  // the previous render's searchParams so it only re-parses when navigation
  // actually changes the query string. It starts at null so the first render
  // (arriving from another page with filters in the URL) is parsed too.
  const [prevSearchParams, setPrevSearchParams] = useState<typeof searchParams | null>(null);
  if (searchParams !== prevSearchParams) {
    setPrevSearchParams(searchParams);
    setTypeFilter((searchParams.get('type') ?? 'all') as CellarTypeFilter);
    setStatusFilter((searchParams.get('status') ?? 'all') as CellarStatusFilter);
  }

  const pushParams = useCallback(
    (type: CellarTypeFilter, status: CellarStatusFilter) => {
      const params = new URLSearchParams();
      if (type !== 'all') params.set('type', type);
      if (status !== 'all') params.set('status', status);
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname);
    },
    [router, pathname]
  );

  const handleType = useCallback(
    (v: CellarTypeFilter) => { setTypeFilter(v); pushParams(v, statusFilter); },
    [pushParams, statusFilter]
  );
  const handleStatus = useCallback(
    (v: CellarStatusFilter) => { setStatusFilter(v); pushParams(typeFilter, v); },
    [pushParams, typeFilter]
  );

  const clearFilters = useCallback(() => {
    setTypeFilter('all'); setStatusFilter('all');
    router.replace(pathname);
  }, [router, pathname]);

  const hasActiveFilters = typeFilter !== 'all' || statusFilter !== 'all';

  const filteredCellars = useMemo(() => {
    if (!cellars) return [];
    let result = cellars;

    if (typeFilter !== 'all') {
      result = result.filter((c) => c.type === typeFilter);
    }

    if (statusFilter === 'alerts') {
      result = result.filter((c) => (c.stats?.alertCount ?? 0) > 0);
    } else if (statusFilter === 'no-alerts') {
      result = result.filter((c) => (c.stats?.alertCount ?? 0) === 0 && (c.stats?.totalItems ?? 0) > 0);
    } else if (statusFilter === 'empty') {
      result = result.filter((c) => (c.stats?.totalItems ?? 0) === 0);
    }

    return result;
  }, [cellars, typeFilter, statusFilter]);
  const [formData, setFormData] = useState<FormData>(EMPTY_CELLAR_FORM);
  // ISSUE_119: values the form opened with, to detect unsaved input on close.
  const [formBaseline, setFormBaseline] = useState<FormData>(EMPTY_CELLAR_FORM);
  // #657: Save stays clickable; a click with the name empty shows the field in red.
  const [formTried, setFormTried] = useState(false);

  const hotZone = parseOptionalInt(formData.grid.hotZoneRows) ?? 0;
  const coldZone = parseOptionalInt(formData.grid.coldZoneRows) ?? 0;
  const totalRows = parseOptionalInt(formData.grid.rows);
  const zonesExceedRows = totalRows != null && hotZone + coldZone > totalRows;

  const handleOpenForm = (cellar?: Cellar) => {
    if (cellar) {
      setEditingCellar(cellar);
      const hasGrid = cellar.columns != null || cellar.rows != null;
      setShowGridConfig(hasGrid);
      const nextForm: FormData = {
        name: cellar.name,
        description: cellar.description || '',
        type: cellar.type,
        grid: {
          columns: cellar.columns?.toString() ?? '',
          rows: cellar.rows?.toString() ?? '',
          hotZoneRows: cellar.hotZoneRows?.toString() ?? '',
          coldZoneRows: cellar.coldZoneRows?.toString() ?? '',
        },
        humidor: {
          targetHumidityMin: cellar.targetHumidityMin?.toString() ?? '',
          targetHumidityMax: cellar.targetHumidityMax?.toString() ?? '',
        },
      };
      setFormData(nextForm);
      setFormBaseline(nextForm);
    } else {
      setEditingCellar(null);
      setShowGridConfig(false);
      setFormData(EMPTY_CELLAR_FORM);
      setFormBaseline(EMPTY_CELLAR_FORM);
    }
    setFormTried(false);
    setOpenForm(true);
  };

  const handleCloseForm = () => {
    setOpenForm(false);
  };

  // ISSUE_119: a backdrop click or Escape must not silently drop a started entry.
  const formGuard = useUnsavedChangesGuard({
    isOpen: openForm,
    isDirty: isFormDirty(formBaseline, formData),
    onClose: handleCloseForm,
    isLocked: createMutation.isPending || updateMutation.isPending,
  });

  const parseOptionalFloat = (value: string): number | null => {
    const n = parseFloat(value);
    return isNaN(n) || value.trim() === '' ? null : n;
  };

  const isHumidorType = formData.type === 'HUMIDOR';

  const handleSubmit = async () => {
    if (!formData.name.trim()) { setFormTried(true); return; }
    const payload = {
      name: formData.name.trim(),
      description: formData.description || null,
      type: formData.type,
      columns: showGridConfig ? parseOptionalInt(formData.grid.columns) : null,
      rows: showGridConfig ? parseOptionalInt(formData.grid.rows) : null,
      hotZoneRows: showGridConfig ? parseOptionalInt(formData.grid.hotZoneRows) : null,
      coldZoneRows: showGridConfig ? parseOptionalInt(formData.grid.coldZoneRows) : null,
      // Task 4 (data-model audit) — humidor monitoring target range, expert mode only.
      targetHumidityMin: isHumidorType ? parseOptionalFloat(formData.humidor.targetHumidityMin) : null,
      targetHumidityMax: isHumidorType ? parseOptionalFloat(formData.humidor.targetHumidityMax) : null,
    };

    try {
      if (editingCellar) {
        await updateMutation.mutateAsync({ id: editingCellar.id, data: payload });
      } else {
        await createMutation.mutateAsync(payload);
      }
      handleCloseForm();
    } catch {
      /* toast raised by useCreateCellar / useUpdateCellar */
    }
  };

  const handleDelete = (cellar: Cellar) => {
    setDeletingCellar(cellar);
    setDeletingShown(cellar);
  };

  const confirmDelete = async () => {
    if (!deletingCellar) return;
    try {
      await deleteMutation.mutateAsync(deletingCellar.id);
      setDeletingCellar(null);
    } catch {
      /* toast raised by useDeleteCellar */
    }
  };

  if (isLoading) {
    return (
      <div className="flex justify-center p-8" role="status" aria-live="polite">
        <CircularProgress aria-label={t('status.loading')} />
      </div>
    );
  }
  if (isError) {
    return (
      <ErrorState
        error={loadError}
        message={t('cellars.errors.load')}
        onRetry={() => { void refetch(); }}
        isRetrying={isRefetching}
      />
    );
  }

  return (
    <div>
      {/* Header — #701: the create button is the empty state's own while there is no cellar. */}
      <PageHeader
        icon={Warehouse}
        title={t('cellars.title')}
        actions={
          <>
            <ViewToggle value={viewMode} onChange={setViewMode} />
            <Button
              as={Link}
              href="/inventory-count"
              variant="bordered"
              color="primary"
              startContent={<ClipboardCheck size={16} />}
              className="hidden sm:flex"
            >
              {t('inventoryCount.accessButton')}
            </Button>
          </>
        }
        create={cellars?.length ? { label: t('cellars.addCellar'), onPress: () => handleOpenForm() } : undefined}
      />

      {/* Filters (only shown when there are cellars) */}
      {(cellars?.length ?? 0) > 0 && (
        <div className="flex flex-col sm:flex-row gap-2 mb-5">
          <SingleSelect
            size="sm"
            variant="bordered"
            selectedKeys={[typeFilter]}
            onSelectionChange={(keys) => handleType(Array.from(keys)[0] as CellarTypeFilter)}
            className="w-full sm:w-64"
            // Recette n°5 bis of #847: « Vieillissement / … », « Armoire Climatis… » were cut.
            listboxProps={{ itemClasses: { title: 'whitespace-normal' } }}
            aria-label={t('cellars.filterByType')}
          >
            {typeFilterOptions.map((opt) => (
              <SelectItem key={opt.key}>{opt.label}</SelectItem>
            ))}
          </SingleSelect>
          <SingleSelect
            size="sm"
            variant="bordered"
            selectedKeys={[statusFilter]}
            onSelectionChange={(keys) => handleStatus(Array.from(keys)[0] as CellarStatusFilter)}
            className="w-full sm:w-44"
            aria-label={t('cellars.filterByStatus')}
          >
            <SelectItem key="all">{t('cellars.filters.allStates')}</SelectItem>
            <SelectItem key="alerts">{t('cellars.status.withAlerts')}</SelectItem>
            <SelectItem key="no-alerts">{t('cellars.status.noAlerts')}</SelectItem>
            <SelectItem key="empty">{t('cellars.status.empty')}</SelectItem>
          </SingleSelect>
          {hasActiveFilters && (
            <Button size="sm" variant="light" isIconOnly onPress={clearFilters} aria-label={t('actions.clearAll')} className={PHONE_TARGET}>
              <X size={14} />
            </Button>
          )}
        </div>
      )}

      {/* Result count */}
      {hasActiveFilters && (cellars?.length ?? 0) > 0 && (
        <p className="text-xs text-foreground-500 mb-4" role="status" aria-live="polite">
          {filteredCellars.length > 0
            ? t('cellars.nFound', { count: filteredCellars.length })
            : t('cellars.noResults')}
        </p>
      )}

      {/* Empty state */}
      {cellars?.length === 0 ? (
        <div className="text-center py-16 px-4 border-2 border-dashed border-default-300 rounded-xl bg-default-50 mt-4">
          <h2 className="text-lg font-semibold text-foreground-500 mb-1">{t('cellars.noCellars')}</h2>
          <p className="text-sm text-foreground-500 mb-6">{t('cellars.noCellarsDesc')}</p>
          {/* FEAT-116 (ux-ui.md §9.3): the file's cellars are created by the import. */}
          <EmptyStateImportActions
            createLabel={t('cellars.addCellar')}
            onCreate={() => handleOpenForm()}
            onImport={() => setImportOpen(true)}
            hint={t('importFile.emptyHintCellars')}
          />
        </div>
      ) : filteredCellars.length === 0 && hasActiveFilters ? (
        <div className="text-center py-16 border-2 border-dashed border-default-300 rounded-xl bg-default-50">
          <Warehouse size={40} className="text-foreground-400 mx-auto mb-3" />
          <p className="text-base font-semibold text-foreground-500">{t('cellars.noResults')}</p>
          <Button size="sm" variant="light" color="primary" onPress={clearFilters} className="mt-3">
            {t('actions.clearAll')}
          </Button>
        </div>
      ) : viewMode === 'grid' ? (
        /* Grid view */
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-6">
          {filteredCellars.map((cellar) => (
            // #656: not one big button containing other buttons (invalid HTML,
            // Edit and Delete unreachable with a screen reader). The name is the
            // "open" button, stretched over the card by an ::after overlay; the
            // actions sit above it.
            <Card
              key={cellar.id}
              className="h-full relative transition-shadow hover:shadow-lg"
            >
              <CardBody className="flex flex-col gap-2 p-4">
                {/* Title row */}
                <div className="flex items-center gap-2 mb-1">
                  <Warehouse size={18} className="text-primary shrink-0" />
                  <button
                    type="button"
                    onClick={() => router.push(`/cellars/${cellar.id}`)}
                    title={cellar.name}
                    className="text-base font-semibold flex-1 min-w-0 truncate text-left rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-focus after:absolute after:inset-0 after:content-['']"
                  >
                    {cellar.name}
                  </button>
                  {cellar.columns && cellar.rows && (
                    <Chip size="sm" variant="flat" className="shrink-0">
                      {t('cellars.grid.configured', { cols: cellar.columns, rows: cellar.rows })}
                    </Chip>
                  )}
                </div>

                <span className="text-sm text-foreground-500">{t(`cellars.types.${cellar.type}`)}</span>

                {cellar.description && (
                  <p className="text-sm">{cellar.description}</p>
                )}

                {cellar.stats && (
                  <div className="flex gap-1.5 mt-1 flex-wrap">
                    <Chip size="sm" variant="flat">
                      {cellarContentsLabel(cellar.stats, t)}
                    </Chip>
                    {cellar.stats.alertCount > 0 && (
                      <Chip size="sm" color="warning" variant="flat">
                        {t('cellars.stats.alertCount', { count: cellar.stats.alertCount })}
                      </Chip>
                    )}
                    {cellar.stats.estimatedValue != null && (
                      <Chip size="sm" variant="bordered">
                        ~{formatCurrency(Math.round(cellar.stats.estimatedValue), i18n.language, 0)}
                      </Chip>
                    )}
                  </div>
                )}

                {/* Actions */}
                <div className="relative z-10 flex gap-1 mt-2 pt-2 border-t border-default-100">
                  <Tooltip {...ACCESSIBLE_POPOVER} delay={500} content={t('actions.edit')}>
                    <Button
                      isIconOnly
                      size="sm"
                      variant="light"
                      onPress={() => handleOpenForm(cellar)}
                      aria-label={t('actions.edit')}
                      className={PHONE_TARGET}
                    >
                      <Pencil size={14} />
                    </Button>
                  </Tooltip>
                  <Tooltip {...ACCESSIBLE_POPOVER} delay={500} content={t('actions.delete')}>
                    <Button
                      isIconOnly
                      size="sm"
                      variant="light"
                      color="danger"
                      onPress={() => handleDelete(cellar)}
                      aria-label={t('actions.delete')}
                      className={PHONE_TARGET}
                    >
                      <Trash2 size={14} />
                    </Button>
                  </Tooltip>
                </div>
              </CardBody>
            </Card>
          ))}
        </div>
      ) : (
        /* List / table view */
        <Table
          aria-label={t('cellars.title')}
          isStriped
          removeWrapper
          className="border border-default-200 rounded-xl overflow-hidden"
          onRowAction={(key) => router.push(`/cellars/${String(key)}`)}
        >
          <TableHeader>
            <TableColumn className="w-10"> </TableColumn>
            <TableColumn>{t('cellars.name')}</TableColumn>
            <TableColumn>{t('cellars.type')}</TableColumn>
            <TableColumn className="hidden sm:table-cell">{t('cellars.description')}</TableColumn>
            <TableColumn className="text-right">{t('cellars.stats.items')}</TableColumn>
            <TableColumn className="text-right">{t('cellars.stats.alerts')}</TableColumn>
            <TableColumn className="text-right">{t('admin.maturityRefs.columns.actions')}</TableColumn>
          </TableHeader>
          <TableBody>
            {filteredCellars.map((cellar) => (
              <TableRow
                key={cellar.id}
                className="cursor-pointer hover:bg-default-50"
              >
                <TableCell>
                  <Warehouse size={16} className="text-primary" />
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-1">
                    <span className="text-sm font-semibold">{cellar.name}</span>
                    {cellar.columns && cellar.rows && (
                      <Tooltip {...ACCESSIBLE_POPOVER} delay={500} content={t('cellars.grid.configured', { cols: cellar.columns, rows: cellar.rows })}>
                        <button
                          type="button"
                          aria-label={t('cellars.grid.configured', { cols: cellar.columns, rows: cellar.rows })}
                          className="flex items-center rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-focus"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Grid2x2 size={12} className="text-foreground-500" />
                        </button>
                      </Tooltip>
                    )}
                  </div>
                </TableCell>
                <TableCell>
                  <Chip size="sm" variant="bordered">
                    {t(`cellars.types.${cellar.type}`)}
                  </Chip>
                </TableCell>
                <TableCell className="hidden sm:table-cell">
                  <span className="text-sm text-foreground-500 line-clamp-1 max-w-xs block">
                    {cellar.description ?? '—'}
                  </span>
                </TableCell>
                <TableCell className="text-right">
                  <span className="text-sm">{cellarContentsLabel(cellar.stats ?? { bottles: 0, cigars: 0 }, t)}</span>
                </TableCell>
                <TableCell className="text-right">
                  {cellar.stats?.alertCount ? (
                    <Chip size="sm" color="warning" variant="flat">
                      {cellar.stats.alertCount}
                    </Chip>
                  ) : (
                    <span className="text-sm text-foreground-500">—</span>
                  )}
                </TableCell>
                <TableCell
                  className="text-right"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex gap-1 justify-end">
                    <Tooltip {...ACCESSIBLE_POPOVER} delay={500} content={t('actions.edit')}>
                      <Button
                        isIconOnly
                        size="sm"
                        variant="light"
                        onPress={() => handleOpenForm(cellar)}
                        aria-label={t('actions.edit')}
                        className={PHONE_TARGET}
                      >
                        <Pencil size={14} />
                      </Button>
                    </Tooltip>
                    <Tooltip {...ACCESSIBLE_POPOVER} delay={500} content={t('actions.delete')}>
                      <Button
                        isIconOnly
                        size="sm"
                        variant="light"
                        color="danger"
                        onPress={() => handleDelete(cellar)}
                        aria-label={t('actions.delete')}
                        className={PHONE_TARGET}
                      >
                        <Trash2 size={14} />
                      </Button>
                    </Tooltip>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      {/* Form Modal */}
      <ResponsiveModal
        isOpen={openForm && !formGuard.isConfirmOpen}
        onClose={formGuard.requestClose}
        {...formGuard.dismissProps}
        size="md"
        placement="top"
        scrollBehavior="inside"
      >
        <ModalContent>
          <ModalHeader>
            {editingCellar ? t('cellars.editCellar') : t('cellars.addCellar')}
          </ModalHeader>
          <ModalBody>
            <div className="flex flex-col gap-4 pt-1">
              <Input
                label={t('cellars.name')}
                value={formData.name}
                onValueChange={(v) => setFormData({ ...formData, name: v })}
                isRequired
                validationBehavior="aria"
                isInvalid={formTried && !formData.name.trim()}
                errorMessage={t('inventory.validation.required')}
              />

              <SingleSelect
                label={t('cellars.type')}
                selectedKeys={[formData.type]}
                onSelectionChange={(keys) => {
                  const val = Array.from(keys)[0] as CellarType;
                  if (val) setFormData({ ...formData, type: val });
                }}
              >
                {cellarTypeOptions.map((opt) => (
                  <SelectItem key={opt.key}>{opt.label}</SelectItem>
                ))}
              </SingleSelect>

              <Input
                label={t('cellars.description')}
                value={formData.description}
                onValueChange={(v) => setFormData({ ...formData, description: v })}
              />

              {/* Humidor target hygrometry (Task 4, expert mode only) */}
              {isExpert && isHumidorType && (
                <div className="flex flex-col gap-2 p-3 bg-default-50 rounded-xl">
                  <p className="text-xs text-foreground-500">{t('cellars.humidor.targetRangeHint')}</p>
                  <div className="flex gap-3">
                    <Input
                      label={t('cellars.humidor.targetHumidityMin')}
                      type="number" min={0} max={100}
                      value={formData.humidor.targetHumidityMin}
                      onValueChange={(v) => setFormData({ ...formData, humidor: { ...formData.humidor, targetHumidityMin: v } })}
                      placeholder="68"
                    />
                    <Input
                      label={t('cellars.humidor.targetHumidityMax')}
                      type="number" min={0} max={100}
                      value={formData.humidor.targetHumidityMax}
                      onValueChange={(v) => setFormData({ ...formData, humidor: { ...formData.humidor, targetHumidityMax: v } })}
                      placeholder="72"
                    />
                  </div>
                </div>
              )}

              <Divider />

              {/* Grid config toggle */}
              <div>
                <Button
                  size="sm"
                  variant="light"
                  startContent={showGridConfig ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  onPress={() => setShowGridConfig((v) => !v)}
                  className="px-0 text-sm"
                >
                  {showGridConfig ? t('cellars.grid.hideConfig') : t('cellars.grid.showConfig')}
                </Button>
              </div>

              {showGridConfig && (
                <div className="flex flex-col gap-4">
                  <p className="text-xs text-foreground-500">{t('cellars.grid.configHint')}</p>
                  <div className="flex gap-3">
                    <Input
                      label={t('cellars.grid.columns')}
                      type="number"
                      min={1}
                      max={30}
                      value={formData.grid.columns}
                      onValueChange={(v) =>
                        setFormData({ ...formData, grid: { ...formData.grid, columns: v } })
                      }
                      placeholder="—"
                    />
                    <Input
                      label={t('cellars.grid.rows')}
                      type="number"
                      min={1}
                      max={30}
                      value={formData.grid.rows}
                      onValueChange={(v) =>
                        setFormData({ ...formData, grid: { ...formData.grid, rows: v } })
                      }
                      placeholder="—"
                    />
                  </div>
                  <div className="flex gap-3">
                    <Input
                      label={t('cellars.grid.hotZoneRows')}
                      type="number"
                      min={0}
                      max={30}
                      value={formData.grid.hotZoneRows}
                      onValueChange={(v) =>
                        setFormData({ ...formData, grid: { ...formData.grid, hotZoneRows: v } })
                      }
                      placeholder="0"
                      isDisabled={!formData.grid.rows}
                      description={t('cellars.grid.hotZoneRowsHint')}
                    />
                    <Input
                      label={t('cellars.grid.coldZoneRows')}
                      type="number"
                      min={0}
                      max={30}
                      value={formData.grid.coldZoneRows}
                      onValueChange={(v) =>
                        setFormData({ ...formData, grid: { ...formData.grid, coldZoneRows: v } })
                      }
                      placeholder="0"
                      isDisabled={!formData.grid.rows}
                      description={t('cellars.grid.coldZoneRowsHint')}
                    />
                  </div>
                  {zonesExceedRows && (
                    <div role="alert" className="rounded-lg bg-danger-50 border border-danger-200 px-3 py-2 text-danger-700 text-sm">
                      {t('cellars.grid.zonesExceedError')}
                    </div>
                  )}
                </div>
              )}
            </div>
          </ModalBody>
          <ModalFooter>
            <Button variant="light" onPress={formGuard.requestClose}>
              {t('actions.cancel')}
            </Button>
            <Button
              color="primary"
              onPress={handleSubmit}
              isDisabled={zonesExceedRows}
              isLoading={createMutation.isPending || updateMutation.isPending}
            >
              {editingCellar ? t('actions.save') : t('actions.add')}
            </Button>
          </ModalFooter>
        </ModalContent>
      </ResponsiveModal>

      <DiscardChangesDialog
        isOpen={formGuard.isConfirmOpen}
        onCancel={formGuard.cancelDiscard}
        onConfirm={formGuard.confirmDiscard}
      />

      {/* Delete confirm */}
      <ConfirmDialog
        isOpen={!!deletingCellar}
        onClose={() => setDeletingCellar(null)}
        onConfirm={confirmDelete}
        isPending={deleteMutation.isPending}
        title={t('cellars.deleteTitle')}
        message={cellarDeleteConfirmText(deletingShown, t)}
        confirmLabel={t('actions.delete')}
      />

      {/* FEAT-116: kept out of the empty state, which the import's cellars replace while it reports. */}
      <ImportFileDialog isOpen={importOpen} onClose={() => setImportOpen(false)} />
    </div>
  );
};
