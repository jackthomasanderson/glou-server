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

/** #1132: a site's icon is never a wine's photo. */
function photoUrl(value: unknown, base: string): string | undefined {
  const url = httpsUrl(value, base);
  if (!url) return undefined;
  const path = new URL(url).pathname.toLowerCase();
  return path.endsWith('.ico') || path.includes('favicon') ? undefined : url;
}

/** The first `https` image of a JSON-LD `image` (an address, an ImageObject, or a list of them). */
function imageOf(value: unknown, base: string): string | undefined {
  for (const item of Array.isArray(value) ? value : [value]) {
    const url = photoUrl(isRecord(item) ? item.url ?? item.contentUrl : item, base);
    if (url) return url;
  }
  return undefined;
}

/** Letters and digits only, folded: how a site's name is compared (« Le Carré Des Vins » is « lecarredesvins »). */
const compact = (value: string) => folded(value).replace(/[^a-z0-9]/g, '');

/**
 * #1132: the site's own name, from `og:site_name` and from its address
 * (« lecarredesvins.com »), as compared; a shop may publish it as the name or
 * the brand of a site-wide `Product` (its own reviews and rating).
 */
function siteNames(meta: Map<string, string>, address: string): Set<string> {
  const names = new Set<string>();
  const declared = meta.get('og:site_name');
  if (declared && compact(declared)) names.add(compact(declared));
  const labels = new URL(address).hostname.replace(/^www\./, '').split('.');
  if (labels.length > 1 && compact(labels.slice(0, -1).join(''))) names.add(compact(labels.slice(0, -1).join('')));
  return names;
}

/** A title without its site's name at the end (« Château Gloria 2018 - Le Carré Des Vins »). */
function withoutSiteName(title: unknown, isSite: (value: string) => boolean): unknown {
  if (typeof title !== 'string') return title;
  const ending = title.match(/^(.*\S)\s+[-|–—:]\s+([^-|–—:]+)$/);
  return ending && isSite(ending[2]) ? ending[1] : title;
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
  const meta = metaContents(html);
  const sites = siteNames(meta, address);
  const isSite = (value: unknown) => typeof value === 'string' && sites.has(compact(value));
  // #1132: a `Product` named after the site, with no offer or no photo but an icon, is the shop, not the wine: the
  // page's OpenGraph tags tell the wine. A domaine selling its own wine under its name keeps its Product.
  const isShop = (node: Record<string, unknown>) =>
    isSite(nameOf(node.name)) && (node.offers === undefined || !imageOf(node.image, address));
  const product = jsonLdNodes(html).find((node) => isOfType(node, 'Product') && !isShop(node));
  const fields: EnrichmentFields = {};

  const title = withoutSiteName(product?.name ?? meta.get('og:title'), isSite);
  if (!isSite(title)) Object.assign(fields, nameAndVintage(title));
  const producer = text(nameOf(product?.brand) ?? nameOf(product?.manufacturer) ?? meta.get('product:brand') ?? meta.get('og:brand'));
  // A domaine's own site may sell its wine under its own name: the brand stays, the shop's Product is already left out.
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

  const photo = imageOf(product?.image, address) ?? photoUrl(meta.get('og:image:secure_url') ?? meta.get('og:image'), address);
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
