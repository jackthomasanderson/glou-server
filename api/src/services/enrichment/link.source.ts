import {
  ENRICHMENT_ERROR_CODES, enrichmentSiteName,
  type EnrichmentFields, type LinkLookupQuery, type SeenPriceReading,
} from '../../../../shared/enrichment';
import { isOfType, isRecord, jsonLdNodes, metaContents } from './html';
import { alcohol, colorOfText, folded, grapes, httpsUrl, place, price, text, vintage } from './fields';
import { EnrichmentError, sourceUnavailable, type EnrichmentSource, type SourceProposal } from './source';

// FEAT-121 (#999): « Compléter depuis un lien ». The member pastes the address
// of a wine's page; Glou reads only what the page publishes about itself for
// machines — a JSON-LD `Product`, else its OpenGraph tags — and proposes
// what the wine's form can take. One page per lookup, read through the SSRF
// guard (the member chooses the address), at most 5 MB.

/** The address read and remembered: `https`, without its fragment. */
export function linkAddress(url: string): string {
  const address = new URL(url);
  if (address.protocol === 'http:') address.protocol = 'https:';
  address.hash = '';
  return address.toString();
}

const nameOf = (value: unknown): unknown => (isRecord(value) ? value.name : Array.isArray(value) ? nameOf(value[0]) : value);

/** The first `https` image of a JSON-LD `image` (an address, an ImageObject, or a list of them). */
function imageOf(value: unknown, base: string): string | undefined {
  for (const item of Array.isArray(value) ? value : [value]) {
    const url = httpsUrl(isRecord(item) ? item.url ?? item.contentUrl : item, base);
    if (url) return url;
  }
  return undefined;
}

/** The lowest price of a JSON-LD `offers` (an Offer, an AggregateOffer or a list), in the first currency met. */
function offerPrice(offers: unknown): SeenPriceReading | undefined {
  const readings: SeenPriceReading[] = [];
  const collect = (value: unknown, depth: number) => {
    if (depth > 2) return;
    for (const offer of Array.isArray(value) ? value : [value]) {
      if (!isRecord(offer)) continue;
      const specification = isRecord(offer.priceSpecification) ? offer.priceSpecification : {};
      const reading = price(
        offer.price ?? offer.lowPrice ?? specification.price,
        offer.priceCurrency ?? specification.priceCurrency,
      );
      if (reading) readings.push(reading);
      if (offer.offers !== undefined) collect(offer.offers, depth + 1);
    }
  };
  collect(offers, 0);
  const currency = readings[0]?.currency;
  return readings.filter((reading) => reading.currency === currency).sort((a, b) => a.amount - b.amount)[0];
}

/** A list of grapes as a page writes it: a list, or a text (« Merlot 60 %, Cabernet franc »). */
function grapesOf(value: unknown): string[] | undefined {
  const items = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/\s*[,;/+]\s*|\s+(?:et|and|&)\s+/i) : [];
  return grapes(items.map((item) => (typeof item === 'string' ? item.replace(/\(?\s*\d+(?:[.,]\d+)?\s*%\s*\)?/g, '') : nameOf(item))));
}

/** What an `additionalProperty` says, by the name a shop gives it (French or English). */
const PROPERTY_FIELDS: Array<[RegExp, (value: unknown, fields: EnrichmentFields) => void]> = [
  [/alcool|alcohol|abv|degre|titre/, (value, fields) => { fields.alcoholDegree ??= alcohol(value); }],
  [/cepage|grape|variet|assemblage|blend/, (value, fields) => { fields.grapeVarieties ??= grapesOf(value); }],
  [/appellation|aoc|aop|denomination/, (value, fields) => { fields.appellation ??= place(value); }],
  [/region/, (value, fields) => { fields.region ??= place(value); }],
  [/couleur|colou?r|type de vin|wine type/, (value, fields) => { fields.color ??= colorOfText(value); }],
  [/millesime|vintage/, (value, fields) => { fields.vintage ??= vintage(value); }],
  [/producteur|producer|winery|vigneron/, (value, fields) => { fields.producer ??= text(value); }],
];

/** The wine's name without its vintage, and that vintage (« Château X 2018 »). */
function nameAndVintage(raw: unknown): Pick<EnrichmentFields, 'name' | 'vintage'> {
  const full = text(raw, Number.MAX_SAFE_INTEGER);
  if (!full) return {};
  const year = full.match(/\b(1[89]\d{2}|20\d{2})\b/);
  const found = year ? vintage(Number(year[1])) : undefined;
  const name = text(found ? full.replace(year![0], ' ') : full);
  return { ...(name ? { name } : {}), ...(found ? { vintage: found } : {}) };
}

/** What a page proposes, or null when it publishes nothing the form can take. */
export function readLinkPage(html: string, address: string): SourceProposal | null {
  const product = jsonLdNodes(html).find((node) => isOfType(node, 'Product'));
  const meta = metaContents(html);
  const fields: EnrichmentFields = {};

  Object.assign(fields, nameAndVintage(product?.name ?? meta.get('og:title')));
  const producer = text(nameOf(product?.brand) ?? nameOf(product?.manufacturer) ?? meta.get('product:brand') ?? meta.get('og:brand'));
  if (producer) fields.producer = producer;
  const color = colorOfText(product?.color);
  if (color) fields.color = color;
  for (const property of Array.isArray(product?.additionalProperty) ? product.additionalProperty : []) {
    if (!isRecord(property) || typeof property.name !== 'string') continue;
    const key = folded(property.name);
    PROPERTY_FIELDS.find(([pattern]) => pattern.test(key))?.[1](property.value, fields);
  }
  for (const key of Object.keys(fields) as Array<keyof EnrichmentFields>) {
    if (fields[key] === undefined) delete fields[key];
  }

  const photo = imageOf(product?.image, address) ?? httpsUrl(meta.get('og:image:secure_url') ?? meta.get('og:image'), address);
  const seenPrice = offerPrice(product?.offers)
    ?? price(meta.get('product:price:amount') ?? meta.get('og:price:amount'), meta.get('product:price:currency') ?? meta.get('og:price:currency'));

  if (Object.keys(fields).length === 0 && !photo && !seenPrice) return null;
  return {
    source: 'link',
    sourceUrl: address,
    siteName: enrichmentSiteName({ provider: 'link', url: address }),
    fields,
    ...(photo ? { photo: { url: photo } } : {}),
    ...(seenPrice ? { seenPrice } : {}),
  };
}

export const linkSource: EnrichmentSource<LinkLookupQuery> = {
  id: 'link',

  cacheKey: (query) => linkAddress(query.url),

  async lookup(query, read) {
    const address = linkAddress(query.url);
    const page = await read(address);
    if (page.status < 200 || page.status >= 300) throw sourceUnavailable();
    const proposal = page.html === undefined ? null : readLinkPage(page.html, address);
    if (!proposal) throw new EnrichmentError(ENRICHMENT_ERROR_CODES.noStructuredData);
    return proposal;
  },
};
