'use client';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Input, ModalBody, ModalContent, ModalFooter, ModalHeader, Spinner } from '@heroui/react';
import { AlertTriangle, Globe, Info, Wine } from 'lucide-react';
import { ENRICHMENT_AUTO_LOOKUP_DELAY_MS, ENRICHMENT_ERROR_CODES, type EnrichmentSourceId, type LinkLookupQuery, type VivinoLookupQuery } from '@shared/enrichment';
import { TOO_MANY_REQUESTS_ERROR } from '@shared/auth';
import { ResponsiveModal } from '@/components/ui/ResponsiveModal';
import { OfflineBlockedButton, useOfflineBlocked } from '@/components/offline/OfflineBlockedButton';
import { useEnrichmentSources } from '@/hooks/useEnrichmentSources';
import { enrichmentClient, type Proposal } from '@/lib/enrichment/client';
import type { ReviewApplied, ReviewCurrent } from '@/lib/enrichment/review';
import { EnrichmentReviewDialog } from './EnrichmentReviewDialog';

// FEAT-121 (ux-ui.md §10.16.2, §10.16.3, §10.16.5): « Compléter depuis… »
// under the description (drawer) and in the add form, with its messages and,
// in the form, the automatic Vivino lookup. Never rendered for a guest.

type Notice = { kind: 'info' | 'warning'; text: string; hint?: string };
type Auto = { key: string; state: 'searching' | 'found' | 'none' | 'unavailable'; proposal?: Proposal };

/** What the automatic lookup calls « nothing found »: anything else is Vivino not answering (ux-ui §10.16.3). */
const NOT_FOUND_CODES: ReadonlySet<string> = new Set([ENRICHMENT_ERROR_CODES.noMatch, ENRICHMENT_ERROR_CODES.otherColorOnly]);

const HTTPS_URL = /^https:\/\/\S+$/i;

function NoticeLine({ value, t }: { value: Notice; t: (key: string) => string }) {
  return (
    <div role="status" className="flex items-start gap-2 text-sm" data-testid="enrichment-notice">
      {value.kind === 'warning' ? <AlertTriangle size={16} className="mt-0.5 shrink-0 text-warning" aria-hidden="true" /> : <Info size={16} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />}
      <div>
        <p>{value.text}</p>
        {value.hint && <p className="text-xs text-foreground-500">{value.hint}</p>}
        <p className="text-xs text-foreground-500">{t('enrichment.message.unchanged')}</p>
      </div>
    </div>
  );
}

interface Props {
  mode: 'drawer' | 'form';
  category: string;
  producer?: string | null;
  name?: string | null;
  vintage?: number | null;
  color?: string | null;
  current: ReviewCurrent;
  /** The wine's name for the review's title. */
  wineName: string;
  /** Writes what the review applied (the form: its values; the drawer: the sheet). */
  onApply: (applied: ReviewApplied, photo: { path?: string }) => void | Promise<void>;
}

export function EnrichmentSection(props: Props) {
  // Nothing is rendered (and nothing else runs) while no source is switched on.
  const sources = useEnrichmentSources();
  return sources.size > 0 ? <EnrichmentPanel {...props} sources={sources} /> : null;
}

function EnrichmentPanel({ mode, category, producer, name, vintage, color, current, wineName, onApply, sources }: Props & { sources: Set<EnrichmentSourceId> }) {
  const { t } = useTranslation();
  const offline = useOfflineBlocked();
  const [pending, setPending] = useState<EnrichmentSourceId | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkAddress, setLinkAddress] = useState('');
  const [linkNotice, setLinkNotice] = useState<Notice | null>(null);
  const [autoResult, setAuto] = useState<Auto | null>(null);
  const [disabledSources, setDisabledSources] = useState<Set<EnrichmentSourceId>>(new Set());
  const [announcement, setAnnouncement] = useState('');
  // #1137: the input « Propositions prêtes » was announced for: never read once that input changed.
  const [readyFor, setReadyFor] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  // Where the review was opened from: the focus goes back there when it closes (ux-ui §10.16.1).
  const opener = useRef<HTMLElement | null>(null);
  const sectionRef = useRef<HTMLElement | null>(null);
  const rememberOpener = () => { opener.current = document.activeElement as HTMLElement | null; };
  const returnFocus = () => requestAnimationFrame(() => {
    const target = opener.current?.isConnected ? opener.current : sectionRef.current;
    target?.focus();
  });
  const closeReview = () => { setProposal(null); returnFocus(); };

  const hasSource = (id: EnrichmentSourceId) => sources.has(id) && !disabledSources.has(id);
  const vivinoAllowed = hasSource('vivino') && (category === 'wine' || category === 'sparkling');
  const linkAllowed = hasSource('link');
  const producerText = producer?.trim() ?? '';
  const nameText = name?.trim() ?? '';

  const vivinoQuery = (): VivinoLookupQuery => ({
    producer: producerText,
    ...(nameText ? { name: nameText } : {}),
    vintage: vintage ?? null,
    category: category === 'sparkling' ? 'sparkling' : 'wine',
    color: (color as VivinoLookupQuery['color']) ?? null,
  });

  const describe = useCallback((source: EnrichmentSourceId, error: unknown): Notice => {
    const code = error instanceof Error ? error.message : '';
    const site = source === 'vivino' ? 'Vivino' : '';
    switch (code) {
      case ENRICHMENT_ERROR_CODES.noMatch:
        return { kind: 'info', text: t('enrichment.message.noMatch'), hint: t('enrichment.message.noMatchHint') };
      case ENRICHMENT_ERROR_CODES.otherColorOnly: return { kind: 'info', text: t('enrichment.message.otherColor') };
      case ENRICHMENT_ERROR_CODES.sourceChanged: return { kind: 'warning', text: t('enrichment.message.changed') };
      case ENRICHMENT_ERROR_CODES.noStructuredData: return { kind: 'info', text: t('enrichment.message.noData') };
      case ENRICHMENT_ERROR_CODES.pageTooLarge: return { kind: 'warning', text: t('enrichment.message.tooLarge') };
      case ENRICHMENT_ERROR_CODES.sourceDisabled:
        setDisabledSources((prev) => new Set(prev).add(source));
        return { kind: 'info', text: t('enrichment.message.disabled') };
      case TOO_MANY_REQUESTS_ERROR: return { kind: 'warning', text: t('enrichment.message.tooMany') };
      default:
        return { kind: 'warning', text: source === 'link' ? t('enrichment.message.linkUnreachable') : t('enrichment.message.unavailable', { site }) };
    }
  }, [t]);

  // The lookup in progress is given up when the section goes away (closing the drawer or the form writes nothing).
  useEffect(() => () => abort.current?.abort(), []);

  const lookup = async (source: EnrichmentSourceId, query: VivinoLookupQuery | LinkLookupQuery, onError: (n: Notice) => void) => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setPending(source);
    setNotice(null);
    try {
      const found = await enrichmentClient.lookup(source, query as never, controller.signal);
      if (controller.signal.aborted) return;
      setProposal(found);
      setLinkOpen(false);
    } catch (error) {
      if (controller.signal.aborted) return;
      onError(describe(source, error));
    } finally {
      if (abort.current === controller) setPending(null);
    }
  };

  // The automatic lookup of the add form (§10.16.3): name and producer typed, 2 s without a keystroke.
  // #1137: the colour too, as the lookup (and the server's memory of it) depends on it.
  const autoKey = `${category}|${producerText}|${nameText}|${vintage ?? ''}|${color ?? ''}`;
  // A result of another input is not shown (a change of name, producer or vintage retires it at once).
  const auto: Pick<Auto, 'state' | 'proposal'> = autoResult && autoResult.key === autoKey ? autoResult : { state: 'none', proposal: undefined };
  const autoShown = autoResult?.key === autoKey;
  const autoOn = mode === 'form' && vivinoAllowed && !offline && Boolean(producerText && nameText);
  useEffect(() => {
    if (!autoOn) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setAuto({ key: autoKey, state: 'searching' });
      try {
        const found = await enrichmentClient.lookup('vivino', vivinoQuery(), controller.signal);
        if (!controller.signal.aborted) { setAuto({ key: autoKey, state: 'found', proposal: found }); setAnnouncement(''); setReadyFor(autoKey); }
      } catch (error) {
        const code = error instanceof Error ? error.message : '';
        if (!controller.signal.aborted) setAuto({ key: autoKey, state: NOT_FOUND_CODES.has(code) ? 'none' : 'unavailable' });
      }
    }, ENRICHMENT_AUTO_LOOKUP_DELAY_MS);
    return () => { clearTimeout(timer); controller.abort(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoKey, autoOn]);

  if (!vivinoAllowed && !linkAllowed) return null;

  const applyReview = async (applied: ReviewApplied, photo: { path?: string; failed?: 'failed' | 'tooLarge' }) => {
    await onApply(applied, photo);
    setReadyFor(null);
    setAnnouncement(t('enrichment.announce.applied', { count: applied.checkedCount }));
    setProposal(null);
    returnFocus();
    setAuto(null);
    setNotice(photo.failed
      ? { kind: 'warning', text: t(photo.failed === 'tooLarge' ? 'enrichment.message.photoTooLarge' : 'enrichment.message.photoFailed') }
      : null);
  };

  const vivinoReason = offline ? t('offline.blockedSearch') : !producerText ? t('enrichment.reason.producer') : null;
  const linkReason = offline ? t('offline.blockedSearch') : null;
  const showAutoLine = mode === 'form' && vivinoAllowed;



  return (
    <section ref={sectionRef} tabIndex={-1} className="flex flex-col gap-2 outline-none" aria-label={t('enrichment.section')} data-testid="enrichment-section">
      <h3 className="text-sm font-semibold">{t('enrichment.section')}</h3>
      <div className="flex flex-col gap-2 sm:flex-row">
        {vivinoAllowed && (
          <OfflineBlockedButton
            blocked={Boolean(vivinoReason)}
            reason={vivinoReason ?? undefined}
            variant="bordered"
            className="min-h-11 flex-1 whitespace-normal"
            startContent={pending === 'vivino' ? <Spinner size="sm" /> : <Wine className="size-5" aria-hidden="true" />}
            isDisabled={pending === 'vivino'}
            onPress={() => { if (!vivinoReason) { rememberOpener(); void lookup('vivino', vivinoQuery(), setNotice); } }}
          >
            {pending === 'vivino' ? t('enrichment.pending') : t('enrichment.fromVivino')}
          </OfflineBlockedButton>
        )}
        {linkAllowed && (
          <OfflineBlockedButton
            blocked={Boolean(linkReason)}
            reason={linkReason ?? undefined}
            variant="bordered"
            className="min-h-11 flex-1 whitespace-normal"
            startContent={<Globe className="size-5" aria-hidden="true" />}
            onPress={() => { if (!linkReason) { rememberOpener(); setLinkNotice(null); setLinkOpen(true); } }}
          >
            {t('enrichment.fromLink')}
          </OfflineBlockedButton>
        )}
      </div>
      {vivinoReason && vivinoAllowed && <p className="text-xs text-foreground-500">{vivinoReason}</p>}
      {!vivinoReason && linkReason && <p className="text-xs text-foreground-500">{linkReason}</p>}
      <p className="sr-only" aria-live="polite" data-testid="enrichment-announce">{pending === 'vivino' ? t('enrichment.announce.searching') : readyFor === autoKey ? t('enrichment.announce.ready') : announcement}</p>
      {notice && <NoticeLine value={notice} t={t} />}

      {showAutoLine && (
        <div className="min-h-11 text-xs text-foreground-500" role="status" aria-live="polite" data-testid="enrichment-auto">
          {autoShown && auto.state === 'searching' && (
            <span className="flex items-center gap-1"><Spinner size="sm" className="size-3" />{t('enrichment.auto.searching')}</span>
          )}
          {autoShown && auto.state === 'found' && (
            <span className="flex flex-wrap items-center gap-1">
              {t('enrichment.auto.found')}
              <Button size="sm" variant="light" color="primary" className="min-h-11" onPress={() => { rememberOpener(); setProposal(auto.proposal ?? null); }}>
                {t('enrichment.auto.see')}
              </Button>
            </span>
          )}
          {autoShown && auto.state === 'none' && t('enrichment.auto.none')}
          {autoShown && auto.state === 'unavailable' && t('enrichment.auto.unavailable')}
        </div>
      )}

      <EnrichmentReviewDialog
        proposal={proposal}
        current={current}
        wineName={wineName}
        onClose={closeReview}
        onApply={applyReview}
        storePhoto={enrichmentClient.storePhoto}
      />

      <ResponsiveModal isOpen={linkOpen} onClose={() => setLinkOpen(false)} placement="top" size="md">
        <ModalContent>
          <ModalHeader>{t('enrichment.link.title')}</ModalHeader>
          <ModalBody>
            <Input
              label={t('enrichment.link.address')}
              value={linkAddress}
              onValueChange={(value) => { setLinkAddress(value); setLinkNotice(null); }}
              inputMode="url"
              autoFocus
              isInvalid={linkAddress.trim() !== '' && !HTTPS_URL.test(linkAddress.trim())}
              errorMessage={t('enrichment.link.invalid')}
            />
            {linkNotice && <NoticeLine value={linkNotice} t={t} />}
          </ModalBody>
          <ModalFooter className="flex-col items-stretch gap-1 sm:flex-row sm:items-center sm:justify-end">
            {!linkAddress.trim() && <span className="text-xs text-foreground-500">{t('enrichment.link.needAddress')}</span>}
            <Button
              color="primary"
              className="min-h-11"
              isDisabled={!HTTPS_URL.test(linkAddress.trim()) || pending === 'link'}
              startContent={pending === 'link' ? <Spinner size="sm" color="current" /> : undefined}
              onPress={() => void lookup('link', { url: linkAddress.trim() }, setLinkNotice)}
            >
              {pending === 'link' ? t('enrichment.pending') : t('enrichment.link.search')}
            </Button>
          </ModalFooter>
        </ModalContent>
      </ResponsiveModal>
    </section>
  );
}
