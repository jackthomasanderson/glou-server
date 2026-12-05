'use client';
import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Badge, Chip, Popover, PopoverTrigger, PopoverContent } from '@heroui/react';
import { Bell, Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useProducts, useUpdateProduct } from '@/hooks/useProducts';
import { isGone } from '@/lib/products/filters';
import { useHasMounted } from '@/hooks/useHasMounted';
import { useAlerts, useToggleAlertPause } from '@/hooks/useAlerts';
import { useSidebarCounts } from '@/hooks/useSidebarCounts';
import { AlertBottle } from '@/lib/alerts/client';
import { todayLocalIso } from '@/lib/format';
import { computedMaturityStep, maturityUrgency } from '@shared/maturity';
import { MATURITY_STEP_STYLE, maturityStepLabel } from '@/components/inventory/MaturityStep';
import { leaveThen } from '@/lib/leaveGuard';
import { ACCESSIBLE_POPOVER } from '@/components/ui/accessiblePopover';
import { PHONE_ICON_BUTTON } from '@/components/ui/touchTarget';

// #506: only what calls for action now is counted in the badge. A bottle
// "approaching" its window (possibly 15 years ahead) is listed, not counted.
const ACTIONABLE = new Set(['past', 'peak']);

/** Opens the wine's drawer on its own page (same `?scan=` deep link as QR codes). */
function itemHref(id: string, category: string): string {
  return `${category === 'cigar' ? '/cigars' : '/bottles'}?scan=${encodeURIComponent(id)}`;
}

export function NotificationBell() {
  const { t } = useTranslation();
  // #380: the badge count comes from the lightweight /stats/counts endpoint
  // (kept fresh app-wide by the sidebar's subscription); the wines are only fetched
  // once the panel is actually opened, to build the detailed reminder list.
  // #471 (W4): the reminder is on the wine, so one wine in stock is one
  // reminder here too, exactly as the badge counts it (never one per bottle).
  const [isOpen, setIsOpen] = useState(false);
  const { data: sidebarCounts } = useSidebarCounts();
  const { data: products } = useProducts({ enabled: isOpen });
  const { data: apogeeAlerts } = useAlerts();
  const togglePause = useToggleAlertPause();
  const updateProduct = useUpdateProduct();
  const router = useRouter();
  const hasMounted = useHasMounted();

  const reminderItems = useMemo(() => {
    if (!products || !hasMounted) return [];
    const today = todayLocalIso();
    return products.filter((p) => !isGone(p) && p.reminderDate && p.reminderDate.split('T')[0] <= today);
  }, [products, hasMounted]);

  const alertItems: AlertBottle[] = useMemo(() => {
    if (!apogeeAlerts || !hasMounted) return [];
    return [...apogeeAlerts].sort((a, b) => maturityUrgency(a.alertStatus, a.readiness) - maturityUrgency(b.alertStatus, b.readiness));
  }, [apogeeAlerts, hasMounted]);

  const actionableAlerts = alertItems.filter((a) => ACTIONABLE.has(a.alertStatus ?? ''));
  const badgeCount = (sidebarCounts?.remindersToday ?? 0) + actionableAlerts.length;
  const count = isOpen ? reminderItems.length + actionableAlerts.length : badgeCount;

  const go = (href: string) => {
    // #759: unsaved changes (admin settings) are not dropped without a question.
    if (!leaveThen(() => router.push(href))) return;
    setIsOpen(false);
  };

  // Avoid hydration mismatch — render plain button until mounted
  if (!hasMounted) {
    return (
      <Button isIconOnly size="sm" variant="light" radius="full" aria-label={t('inventory.alerts.title')} className={PHONE_ICON_BUTTON}>
        <Bell size={18} />
      </Button>
    );
  }

  const isEmpty = alertItems.length === 0 && reminderItems.length === 0;

  // #506: a panel of real buttons (each row opens the bottle, its action is
  // a separate button reachable with Tab) instead of buttons nested inside
  // menu items, which the keyboard could not reach.
  return (
    <Popover {...ACCESSIBLE_POPOVER} placement="bottom-end" isOpen={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger>
        <Button isIconOnly size="sm" variant="light" radius="full" aria-label={t('inventory.alerts.title')} className={`overflow-visible ${PHONE_ICON_BUTTON}`}>
          {count > 0 ? (
            <Badge content={count} color="danger" size="sm" placement="top-right">
              <Bell size={18} />
            </Badge>
          ) : (
            <Bell size={18} />
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0">
        <div className="w-full max-h-96 overflow-y-auto py-2" aria-label={t('inventory.alerts.title')}>
          {isEmpty ? (
            <p className="px-4 py-3 text-sm text-foreground-500">{t('inventory.noNotifications')}</p>
          ) : (
            <>
              <p className="px-4 pb-1 text-xs font-semibold text-foreground-500">{t('alerts.title')}</p>
              <ul className="flex flex-col">
                {alertItems.slice(0, 5).map((alert) => {
                  // FEAT-119: the same four words as the cards (ux-ui.md §10.14).
                  const step = computedMaturityStep(alert.alertStatus, alert.readiness);
                  const StepIcon = step ? MATURITY_STEP_STYLE[step].Icon : null;
                  return (
                  <li key={`apogee-${alert.id}`} className="flex items-center gap-1 px-2">
                    <button
                      type="button"
                      onClick={() => go(itemHref(alert.id, alert.category))}
                      className="flex-1 min-w-0 flex items-start gap-2 text-left rounded-lg px-2 py-2 hover:bg-default-100 focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      {step && (
                        <Chip
                          size="sm"
                          color={MATURITY_STEP_STYLE[step].color}
                          variant={MATURITY_STEP_STYLE[step].variant}
                          startContent={StepIcon && <StepIcon size={12} aria-hidden="true" />}
                          className="shrink-0"
                          data-step={step}
                        >
                          {maturityStepLabel(step, t)}
                        </Chip>
                      )}
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold truncate">{alert.name}</span>
                        <span className="block text-xs text-foreground-500 truncate">
                          {`${alert.producer}${alert.vintage ? ` · ${alert.vintage}` : ''}${alert.peakMaturityFrom ? ` · ${alert.peakMaturityFrom}–${alert.peakMaturityTo}` : ''}`}
                        </span>
                      </span>
                    </button>
                    <Button
                      isIconOnly size="sm" variant="light" color="primary"
                      onPress={() => togglePause.mutate(alert.id)}
                      isDisabled={togglePause.isPending}
                      aria-label={`${t('alerts.pauseAlert')} — ${alert.name}`}
                      title={t('alerts.pauseAlert')}
                    >
                      <Bell size={14} />
                    </Button>
                  </li>
                  );
                })}
                {reminderItems.slice(0, 5).map((item) => (
                  <li key={`reminder-${item.id}`} className="flex items-center gap-1 px-2">
                    <button
                      type="button"
                      onClick={() => go(itemHref(item.id, item.category))}
                      className="flex-1 min-w-0 flex items-start gap-2 text-left rounded-lg px-2 py-2 hover:bg-default-100 focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      <Bell size={14} className="text-danger shrink-0 mt-0.5" aria-hidden="true" />
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold truncate">{item.name}</span>
                        <span className="block text-xs text-foreground-500 truncate">{item.producer}</span>
                      </span>
                    </button>
                    <Button
                      isIconOnly size="sm" variant="light" color="success"
                      onPress={() => updateProduct.mutate({ id: item.id, patch: { reminderDate: null } })}
                      isDisabled={updateProduct.isPending}
                      aria-label={`${t('inventory.alerts.reminderDone')} — ${item.name}`}
                      title={t('inventory.alerts.reminderDone')}
                    >
                      <Check size={14} />
                    </Button>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="border-t border-divider mt-1 pt-1 px-2">
            <button
              type="button"
              onClick={() => go('/bottles?filter=alerts')}
              className="w-full rounded-lg px-2 py-2 text-sm font-bold text-primary text-center hover:bg-default-100 focus-visible:outline-2 focus-visible:outline-primary"
            >
              {t('inventory.alerts.viewAll')}
            </button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
