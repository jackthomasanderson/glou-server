'use client';
import React from 'react';
import { Switch } from '@heroui/react';
import { Globe } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { EnrichmentSourceId } from '@shared/enrichment';
import { configClient, type AdminReauth, type EnrichmentConfig, type SystemConfigPublic } from '@/lib/config/client';
import { useAdminStepUp } from '@/components/admin/AdminStepUpDialog';
import { notifySuccess } from '@/lib/toast';
import { ConfigCard, SaveBar, useConfigForm, useConfigSaved } from '../shared';
import { useGuardedSave } from '../useGuardedSave';

const toForm = (cfg: SystemConfigPublic): EnrichmentConfig => ({
  enrichmentVivinoEnabled: cfg.enrichmentVivinoEnabled,
  enrichmentLinkEnabled: cfg.enrichmentLinkEnabled,
});

/** One line per source, in this order; a future source adds a line. */
const SOURCES: ReadonlyArray<{ id: EnrichmentSourceId; field: keyof EnrichmentConfig }> = [
  { id: 'vivino', field: 'enrichmentVivinoEnabled' },
  { id: 'link', field: 'enrichmentLinkEnabled' },
];

/**
 * FEAT-121 (ux-ui §10.16.6): « Compléter les fiches depuis des sites » — a
 * switch per source, off by default, each with what it sends where. The
 * administrator's choice stands for the members' consent; every save is
 * confirmed (a source sends data out of the instance, as Gotify does).
 */
export function EnrichmentSourcesCard({ config }: { config: SystemConfigPublic }) {
  const { t } = useTranslation();
  const { form, update, reset, isDirty } = useConfigForm(toForm(config));
  const onSaved = useConfigSaved();
  const stepUp = useAdminStepUp();
  const { submit, saving } = useGuardedSave(stepUp);

  const save = () => {
    const values = { ...form };
    // The confirmation says what leaves: Vivino's when its switch changes, else the pasted pages'.
    const changed = values.enrichmentVivinoEnabled !== config.enrichmentVivinoEnabled ? 'vivino' : 'link';
    submit(true, t(`adminConfig.stepUp.enrichment.${changed}`), async (reauth?: AdminReauth) => {
      const updated = await configClient.updateEnrichment(values, reauth!);
      onSaved(updated);
      reset(toForm(updated));
      notifySuccess('adminConfig.enrichment.saved');
    });
  };

  return (
    <ConfigCard id="config-enrichment" icon={Globe} title={t('adminConfig.enrichment.title')} description={t('adminConfig.enrichment.description')} isDirty={isDirty}>
      <ul className="flex flex-col gap-4">
        {SOURCES.map(({ id, field }) => {
          const name = t(`adminConfig.enrichment.sources.${id}.name`);
          const state = form[field] ? t('adminConfig.enrichment.on') : t('adminConfig.enrichment.off');
          return (
            <li key={id} className="flex flex-col gap-1">
              <Switch
                isSelected={form[field]}
                onValueChange={(on) => update({ [field]: on } as Partial<EnrichmentConfig>)}
                size="sm"
                aria-label={t('adminConfig.enrichment.switchLabel', { source: name, state: state.toLocaleLowerCase() })}
                classNames={{ base: 'min-h-11 max-w-none' }}
                data-testid={`enrichment-switch-${id}`}
              >
                <span className="font-medium">{name}</span>
                <span className="ms-2 text-sm text-foreground-500">{state}</span>
              </Switch>
              <p className="text-sm text-foreground-600">{t(`adminConfig.enrichment.sources.${id}.explanation`)}</p>
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-foreground-500">{t('adminConfig.enrichment.note')}</p>
      <SaveBar isDirty={isDirty} isSaving={saving} onSave={save} />
      {stepUp.dialog}
    </ConfigCard>
  );
}
