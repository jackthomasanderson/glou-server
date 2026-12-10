'use client';
import React from 'react';
import { Progress } from '@heroui/react';
import { useTranslation } from 'react-i18next';
import { formatNumber } from '@/lib/format';
import { OfflineBlockedButton, useOfflineBlocked } from '@/components/offline/OfflineBlockedButton';
import type { BatchProgressState } from '@/hooks/useBatchedAction';
import type { SelectionUnit } from './SelectionBar';

interface BatchProgressProps {
  progress: BatchProgressState | null;
  unit: SelectionUnit;
  /** "Relancer le reste" after an interruption. */
  onResume: () => void;
}

/**
 * FEAT-117 (ux-ui.md §7.4): the progress of a bulk action sent in batches —
 * "1 200 / 3 000" in words, not only as a bar, in a polite live region — and,
 * when it stopped part way, how many are done and "Relancer le reste".
 * Nothing while no action runs, or when it was done in one request.
 */
export function BatchProgress({ progress, unit, onResume }: BatchProgressProps) {
  const { t, i18n } = useTranslation();
  const offline = useOfflineBlocked();
  if (!progress) return null;
  const context = unit === 'wine' ? undefined : unit;
  const done = formatNumber(progress.done, i18n.language);
  const total = formatNumber(progress.total, i18n.language);
  if (progress.status === 'interrupted') {
    return (
      <div className="flex flex-col gap-2" data-testid="batch-interrupted">
        {/* Keyed on the attempt: a relaunch that fails again is a new alert, read out again. */}
        <p key={progress.attempt} role="alert" className="text-sm text-warning-600">
          {t('batchProgress.interrupted', { count: progress.done, done, total, context })}
          {' '}
          {t(progress.reason ?? 'batchProgress.reason.other')}
        </p>
        <OfflineBlockedButton blocked={offline} color="primary" variant="flat" className="min-h-11 h-auto py-2 whitespace-normal" onPress={onResume}>
          {t('batchProgress.resume')}
        </OfflineBlockedButton>
      </div>
    );
  }
  return (
    <div role="status" aria-live="polite" data-testid="batch-progress">
      <Progress
        size="sm"
        label={t('batchProgress.label')}
        value={progress.done}
        maxValue={Math.max(progress.total, 1)}
        showValueLabel
        valueLabel={t('batchProgress.value', { done, total })}
        aria-label={t('batchProgress.label')}
      />
    </div>
  );
}
