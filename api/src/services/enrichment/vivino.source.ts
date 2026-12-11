import {
  ENRICHMENT_ERROR_CODES, VIVINO_FLAVOR_GROUPS, VIVINO_FLAVOR_GROUPS_MAX, VIVINO_TASTE_AXES, enrichmentSiteName,
  type EnrichmentFields, type VivinoFlavorGroup, type VivinoLookupQuery, type VivinoRatingReading, type VivinoTaste,
} from '../../../../shared/enrichment';
import type { WineColor } from '../../../../shared/inventory';
import { assignedObject, decodeEntities, isOfType, isRecord, jsonLdNodes } from './html';
import { alcohol, colorOfWord, drinkingWindow, folded, grapes, httpsUrl, numberOf, place, price } from './fields';
import { EnrichmentError, normalizeKeyPart, type EnrichmentSource, type PageReader, type SourceProposal } from './source';

// FEAT-121 (#999): Vivino has no public API; its public pages are read. A
// lookup searches (3 search pages at most), then opens the closest wines'
// pages (3 at most) and proposes the first one that is really this wine:
// same producer, same colour. Glou prefers proposing nothing to guessing.
// Vivino's pages can change without notice: a page that cannot be read is
// `ENRICHMENT_SOURCE_CHANGED`, never a wrong proposal.
// Since December 2026 a wine's page no longer carries the wine's own taste:
// once the wine is found, its taste is read from the JSON Vivino's page loads
// it from (one request more, at most; design.md « Sources d'enrichissement »).

const VIVINO_ORIGIN = 'https://www.vivino.com';
export const VIVINO_SEARCHES_MAX = 3;
export const VIVINO_PAGES_MAX = 3;

/**
 * The JSON a wine's page assigns to its state, with the vintage shown: under
 * `vintagePageInformation` when a vintage is asked for, `winePageInformation`
 * otherwise (same shape; seen December 2026).
 */
const STATE_MARKERS = ['vintagePageInformation', 'winePageInformation'];

/** Since December 2026 a wine's page may also serve its state in the `data-page` attribute (Inertia), under `props.page_information`. */
const INERTIA_PAGE = /\bdata-page\s*=\s*"([^"]*)"/gi;

/** The search: wines not for sale on Vivino are left out unless asked for. */
export const searchUrl = (q: string) =>
  `${VIVINO_ORIGIN}/explore?search_term=${encodeURIComponent(q)}&include_non_buyable_wines=true`;

/** Where Vivino's page reads the taste of a wine. */
export const tastesUrl = (wineId: string) => `${VIVINO_ORIGIN}/api/wines/${wineId}/tastes`;

/** The state of a wine's page: the vintage shown, its wine, its price and taste when given. */
export function wineState(html: string): Record<string, unknown> | null {
  for (const marker of STATE_MARKERS) {
    const assigned = assignedObject(html, marker);
    if (assigned) return assigned;
  }
  for (const [, attribute] of html.matchAll(INERTIA_PAGE)) {
    try {
      const page: unknown = JSON.parse(decodeEntities(attribute));
      const props = isRecord(page) && isRecord(page.props) ? page.props : undefined;
      if (props && isRecord(props.page_information)) return props.page_information;
    } catch {
      // Not this attribute: try the next one.
    }
  }
  return null;
}

/** Vivino's wine types: the colour of a still wine, or a sparkling wine. */
const STILL_COLOR_BY_TYPE: Record<number, Exclude<WineColor, 'orange'>> = { 1: 'red', 2: 'white', 4: 'rosé' };
const SPARKLING_TYPE = 3;

/** The word added to a search to find the wine in its colour. */
const COLOR_SEARCH_WORD: Record<WineColor, string> = { red: 'rouge', white: 'blanc', rosé: 'rosé', orange: 'orange' };

/** Words that tell nothing apart (articles). */
const STOP_WORDS = new Set([
  'de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'et', 'en', 'au', 'aux', 'the', 'of', 'and', 'y', 'di', 'del', 'della', 'da',
]);

/** Words of many wines' names: they neither identify a wine nor set two apart. */
const GENERIC_WORDS = new Set([
  'chateau', 'domaine', 'domaines', 'maison', 'cave', 'caves', 'cellier', 'estate', 'estates', 'winery', 'wines',
  'wine', 'vin', 'vins', 'vineyards', 'vignobles', 'cuvee', 'grand', 'premier', 'cru', 'crus', 'classe', 'gran',
  'reserve', 'reserva', 'riserva', 'brut', 'extra', 'sec', 'demi', 'doux', 'nature', 'aoc', 'aop', 'doc', 'docg',
  'igp', 'superieur', 'superiore', 'vintage', 'nv', 'millesime',
  'bodega', 'bodegas', 'weingut', 'marchesi', 'marchese', 'tenuta', 'cantina', 'cantine', 'azienda', 'agricola',
  'fattoria', 'podere', 'schloss', 'quinta', 'herdade', 'celler', 'cellers',
]);

/** The words of a name as compared: folded, articles left out. */
export function nameWords(value: string): string[] {
  return folded(value).split(/[^a-z0-9]+/).filter((word) => word && !STOP_WORDS.has(word));
}

const isYear = (word: string) => /^\d{4}$/.test(word);
const distinctive = (words: string[]) => words.filter((word) => !GENERIC_WORDS.has(word) && !isYear(word) && !colorOfWord(word));
/** The words that name a producer: an initial (« E. Guigal ») and a word of many houses left aside. */
const producerWords = (value: string) => {
  const words = nameWords(value);
  const own = distinctive(words).filter((word) => word.length > 1);
  return own.length > 0 ? own : words;
};

/** The share of `words` found in `among` (all of them when there are none to find). */
function coverage(words: string[], among: ReadonlySet<string>): number {
  return words.length === 0 ? 1 : words.filter((word) => among.has(word)).length / words.length;
}

/**
 * A wine of a search page. From the page's results (#1126): its winery's name,
 * its own name, its type and region, the grapes of the vintage shown. From a
 * link only (the fallback): the words of its address.
 */
export interface Candidate {
  id: string;
  year?: number;
  words: Set<string>;
  wine?: WineInfo;
}

/** The results the search page carries in its `data-ssr-props` attribute (`initialExploreResults.matches`). */
function ssrCandidates(html: string): Candidate[] {
  const found: Candidate[] = [];
  for (const [, attribute] of html.matchAll(/\bdata-ssr-props\s*=\s*"([^"]*)"/gi)) {
    let props: unknown;
    try {
      props = JSON.parse(decodeEntities(attribute));
    } catch {
      continue;
    }
    const results = isRecord(props) && isRecord(props.initialExploreResults) ? props.initialExploreResults : undefined;
    if (!results || !Array.isArray(results.matches)) continue;
    for (const match of results.matches) {
      const vintage = isRecord(match) && isRecord(match.vintage) ? match.vintage : undefined;
      const wine = vintage && isRecord(vintage.wine) ? vintage.wine : undefined;
      const id = wine ? numberOf(wine.id) : undefined;
      if (!vintage || !wine || id === undefined || !Number.isInteger(id) || id <= 0) continue;
      const name = typeof wine.name === 'string' ? wine.name : '';
      const winery = isRecord(wine.winery) && typeof wine.winery.name === 'string' ? wine.winery.name : '';
      const year = numberOf(vintage.year);
      found.push({
        id: String(id),
        year: year !== undefined && Number.isInteger(year) && year >= 1000 && year <= 9999 ? year : undefined,
        words: new Set(nameWords(`${winery} ${name}`)),
        wine: {
          name,
          winery,
          typeId: numberOf(wine.type_id),
          region: isRecord(wine.region) && typeof wine.region.name === 'string' ? wine.region.name : undefined,
          grapes: (Array.isArray(vintage.grapes) ? vintage.grapes : [])
            .map((grape) => (isRecord(grape) && typeof grape.name === 'string' ? grape.name : ''))
            .filter(Boolean),
        },
      });
    }
  }
  return found;
}

/** The wines a search page links to (`/w/<id>`), from the words of their address. */
function linkCandidates(html: string): Candidate[] {
  const found: Candidate[] = [];
  for (const [, href] of html.matchAll(/href\s*=\s*["']([^"']*\/w\/\d+[^"']*)["']/gi)) {
    let url: URL;
    try {
      url = new URL(decodeEntities(href), VIVINO_ORIGIN);
    } catch {
      continue;
    }
    if (!/(^|\.)vivino\.com$/.test(url.hostname)) continue;
    const parts = url.pathname.split('/').filter(Boolean);
    const at = parts.lastIndexOf('w');
    const id = parts[at + 1];
    if (at < 1 || !id || !/^\d{1,12}$/.test(id)) continue;
    const year = url.searchParams.get('year');
    found.push({
      id,
      year: year && /^\d{4}$/.test(year) ? Number(year) : undefined,
      words: new Set(nameWords(parts[at - 1].replace(/-/g, ' '))),
    });
  }
  return found;
}

/**
 * The wines a search page finds, in the page's order, each once: its results
 * first, then the wines it only links to. A page shows links for some results
 * only, or none (#1126).
 */
export function searchCandidates(html: string): Candidate[] {
  const found = new Map<string, Candidate>();
  for (const candidate of [...ssrCandidates(html), ...linkCandidates(html)]) {
    if (!found.has(candidate.id)) found.set(candidate.id, candidate);
  }
  return [...found.values()];
}

/** The colour the member typed, as compared with Vivino's (an orange wine is looked for among the whites). */
function wantedColor(query: VivinoLookupQuery): Exclude<WineColor, 'orange'> | undefined {
  if (query.category !== 'wine' || !query.color) return undefined;
  return query.color === 'orange' ? 'white' : query.color;
}

/**
 * Words that never make a wine another one: those of a house, of a label, and
 * « brut », a champagne's style unless another word says otherwise (Dom
 * Pérignon's wine is « Brut Champagne »; « Brut Rosé », « Brut Nature » are not).
 */
const HOUSE_WORDS = new Set([
  'chateau', 'domaine', 'domaines', 'maison', 'cave', 'caves', 'cellier', 'estate', 'estates', 'winery', 'wines', 'wine',
  'vin', 'vins', 'vineyards', 'vignobles', 'aoc', 'aop', 'doc', 'docg', 'igp', 'brut',
  'bodega', 'bodegas', 'weingut', 'marchesi', 'marchese', 'tenuta', 'cantina', 'cantine', 'azienda', 'agricola',
  'fattoria', 'podere', 'schloss', 'quinta', 'herdade', 'celler', 'cellers',
]);

/** Words of a name typed that say the vintage, typed apart: never looked for in Vivino's name. */
const VINTAGE_WORDS = new Set(['vintage', 'millesime', 'nv']);

const withoutBrackets = (value: string) => value.replace(/\([^)]*\)/g, ' ');

/** What Vivino tells of a wine, in its search results or on its page. */
export interface WineInfo {
  name: string;
  winery: string;
  typeId?: number;
  region?: string;
  grapes: string[];
}

/** How a wine Vivino tells of compares with the wine typed. */
interface Comparison {
  /** The producer typed is the winery: every word of it is a word of the winery's. */
  sameProducer: boolean;
  /** Sparkling where a still wine is typed, or the reverse. */
  otherKind: boolean;
  otherColor: boolean;
  /** The wine typed, as far as names tell: the producer's, the name typed. */
  isTheWine: boolean;
  /** How well the names match, to open the closest first. */
  score: number;
}

/**
 * Compares a wine with the wine typed (#1126). The producer is the winery's.
 * When the name typed adds nothing to the producer, or only words of many
 * wines (« Reserva », « Brut Nature ») or of the wine's region (« Bandol »),
 * the name decides: every word typed must be in Vivino's name, and a wine
 * whose own name carries a word nobody typed, that is neither its region's,
 * one of its grapes', its colour (when a colour is typed) nor a word of a house
 * (« Musar Jeune », « Gran Reserva », « Rosé Brut », « Y d'Yquem »), or that
 * repeats its winery's name (« Echo de Lynch-Bages », « Margaux du Château
 * Margaux »), is another wine of the producer's unless its name is the one
 * typed. Otherwise such words only rank it lower.
 */
export function compareWine(wine: WineInfo, query: VivinoLookupQuery): Comparison {
  const producerAll = nameWords(query.producer);
  const producer = producerWords(query.producer);
  // « Grand vin » names the estate's own wine, never a word of it.
  const typedNameText = (query.name ?? '').replace(/\bgrand\s+vin\b/gi, ' ');
  const nameAll = nameWords(typedNameText);
  const name = distinctive(nameAll).filter((word) => !producer.includes(word));
  const regionWords = new Set(nameWords(wine.region ?? ''));
  const wineryAll = new Set(nameWords(wine.winery));
  const wineryOwn = producerWords(wine.winery);
  const toFind = producer.filter((word) => !regionWords.has(word));
  const producerSet = new Set(producerAll);
  // Every word of the producer typed is the winery's, a word of a house and an initial aside (« Bodegas Muga » is
  // « Muga »). Never the reverse: « Louis Latour » is not « Château Latour ».
  const sameProducer = (toFind.length > 0 ? toFind : producer).every((word) => wineryAll.has(word));
  const nameShare = coverage(name, new Set([...wineryAll, ...nameWords(wine.name)]));

  const sparkling = wine.typeId === SPARKLING_TYPE;
  const otherKind = wine.typeId !== undefined && (query.category === 'sparkling' ? !sparkling : sparkling);
  const color = wine.typeId !== undefined ? STILL_COLOR_BY_TYPE[wine.typeId] : undefined;
  const typed = query.category === 'wine' ? query.color ?? undefined : undefined;
  const wanted = wantedColor(query);
  const otherColor = !otherKind && Boolean(wanted && color && color !== wanted);
  // A colour word says nothing more when it is the colour typed, or, a colour and a name being typed, the wine's
  // own (« Côtes-du-Rhône Rouge » is « Côtes du Rhône » in another colour; « Blanc de Lynch-Bages » is not
  // « Château Lynch-Bages » in another colour).
  const ownColorSaysNothing = Boolean(typed) && !nameInProducer(query);
  const saysColor = (word: string) => {
    const said = colorOfWord(word);
    return Boolean(said) && Boolean(typed) && (said === typed || (ownColorSaysNothing && said === color));
  };

  const whole = (value: string) => folded(withoutBrackets(value)).split(/[^a-z0-9]+/)
    // A lone « y » is kept: « Y d'Yquem » is not « Yquem ».
    .filter((word) => word && (!STOP_WORDS.has(word) || word === 'y') && !isYear(word) && !saysColor(word));
  const strip = (words: string[]) => words.filter((word) => !GENERIC_WORDS.has(word)).join(' ');
  const full = whole(wine.name);
  const local = full.filter((word) => !regionWords.has(word));
  const typedName = whole(typedNameText);
  // The name typed, or the producer's: word for word, or once the words of many wines are left aside on both
  // sides (« Romanée-Conti Grand Cru » is « Romanée-Conti »; « Gran Reserva » is not « Reserva »). Without its
  // region, the name typed only, word for word (« Brut Réserve Champagne » is « Brut Réserve »; « Pauillac de
  // Lynch-Bages » is not « Lynch-Bages »).
  const exact = [typedName, whole(query.producer)].filter((words) => words.length > 0).some((words) =>
    words.join(' ') === full.join(' ') || (strip(words) !== '' && strip(words) === strip(full)))
    || (typedName.length > 0 && local.length > 0 && typedName.join(' ') === local.join(' '));

  const own = nameWords(withoutBrackets(wine.name)).filter((word) => !isYear(word));
  const explained = new Set([...producerAll, ...nameAll, ...regionWords, ...wine.grapes.flatMap(nameWords)]);
  const unexplained = own.filter((word) => !explained.has(word) && !wineryAll.has(word) && !HOUSE_WORDS.has(word) && !saysColor(word));
  const extra = unexplained.filter((word) => !GENERIC_WORDS.has(word)).length;
  const sibling = unexplained.length > 0 || own.some((word) => wineryOwn.includes(word));
  const strict = nameInProducer(query) || name.every((word) => regionWords.has(word));
  const inVivinoName = new Set([...nameWords(wine.name), ...regionWords, ...wineryAll]);
  const missing = nameAll.filter((word) => !producerSet.has(word) && !VINTAGE_WORDS.has(word) && !saysColor(word) && !isYear(word)
    && !inVivinoName.has(word));
  return {
    sameProducer,
    otherKind,
    otherColor,
    isTheWine: sameProducer && nameShare >= 0.5 && (!strict || (missing.length === 0 && (exact || !sibling))),
    score: 2 * nameShare + (exact ? 1.5 : 0) - 0.5 * extra - (otherColor ? 1 : 0),
  };
}

/** Whether every word of the name typed is already a word of the producer's (« Château Margaux », « Château Margaux »). */
function nameInProducer(query: VivinoLookupQuery): boolean {
  const producer = new Set(nameWords(query.producer));
  return nameWords(query.name ?? '').every((word) => producer.has(word));
}

/**
 * How close a search result is to the wine typed, and whether it is close
 * enough to open its page: a result of the page's own (#1126) is compared as
 * its page will be (`compareWine`), one known by its link only from the words
 * of its address. A result whose type contradicts what was typed is not opened.
 */
export function rankCandidate(
  candidate: Candidate, query: VivinoLookupQuery,
): { close: boolean; score: number; otherColor: boolean; sameColorOfProducer?: boolean } {
  const yearScore = query.vintage && candidate.year === query.vintage ? 0.25 : 0;
  if (candidate.wine) {
    const compared = compareWine(candidate.wine, query);
    return {
      // A wine of the producer's in the colour typed: the producer is not known in another colour only.
      sameColorOfProducer: compared.sameProducer && !compared.otherKind && !compared.otherColor,
      close: compared.isTheWine && !compared.otherKind,
      otherColor: compared.otherColor,
      score: 3 + compared.score + yearScore,
    };
  }

  const producerAll = nameWords(query.producer);
  const producer = distinctive(producerAll).length > 0 ? distinctive(producerAll) : producerAll;
  const nameAll = nameWords(query.name ?? '');
  const name = distinctive(nameAll).filter((word) => !producer.includes(word));
  const producerShare = coverage(producer, candidate.words);
  const nameShare = coverage(name, candidate.words);
  const known = new Set([...producerAll, ...nameAll]);
  const extra = [...candidate.words].filter((word) => !known.has(word) && distinctive([word]).length > 0).length;
  const colors = new Set([...candidate.words].map(colorOfWord).filter(Boolean));
  const wanted = wantedColor(query);
  // Only a colour that contradicts counts: a word such as « rouge » is also part of names (« Pavillon Rouge »).
  const otherColor = Boolean(wanted && colors.size === 1 && !colors.has(wanted));
  return {
    close: producerShare >= 0.5 && nameShare >= 0.5,
    otherColor,
    score: 3 * producerShare + 2 * nameShare - 0.5 * extra - (otherColor ? 1 : 0) + yearScore,
  };
}

/**
 * The searches tried in turn: the wine with its vintage, without it, then
 * with its colour. A name whose words are all the producer's is not repeated:
 * Vivino then no longer finds the wine (« Château Margaux Château Margaux »).
 */
export function searchQueries(query: VivinoLookupQuery): string[] {
  const join = (...parts: Array<string | number | null | undefined>) =>
    parts.filter((part) => part !== undefined && part !== null && String(part).trim() !== '').join(' ').replace(/\s+/g, ' ').trim();
  const color = query.category === 'wine' && query.color ? COLOR_SEARCH_WORD[query.color] : undefined;
  const name = nameInProducer(query) ? undefined : query.name;
  const queries = [
    join(query.producer, name, query.vintage),
    join(query.producer, name),
    color ? join(query.producer, name, color) : '',
  ];
  return [...new Set(queries.filter(Boolean))].slice(0, VIVINO_SEARCHES_MAX);
}

type Verdict = 'match' | 'otherColor' | 'otherWine';

/**
 * Whether a wine's page is the wine typed: the same producer, sparkling or
 * still as typed, in the colour typed, and, when the page names the wine, the
 * wine typed rather than another of the producer's (`compareWine`, #1126).
 */
function judge(wine: Record<string, unknown>, grapeList: unknown[], query: VivinoLookupQuery): Verdict {
  const winery = isRecord(wine.winery) && typeof wine.winery.name === 'string' ? wine.winery.name : undefined;
  const compared = compareWine({
    name: typeof wine.name === 'string' ? wine.name : '',
    winery: winery ?? '',
    typeId: numberOf(wine.type_id),
    region: isRecord(wine.region) && typeof wine.region.name === 'string' ? wine.region.name : undefined,
    grapes: grapeList.map((grape) => (isRecord(grape) && typeof grape.name === 'string' ? grape.name : '')).filter(Boolean),
  }, query);
  if (winery !== undefined && !compared.sameProducer) return 'otherWine';
  if (compared.otherKind) return 'otherWine';
  // Another wine of the producer's is not this wine in another colour.
  if (winery !== undefined && typeof wine.name === 'string' && wine.name.trim() && !compared.isTheWine) return 'otherWine';
  return compared.otherColor ? 'otherColor' : 'match';
}

/** A slider of Vivino's (1 to 5) brought to 0 to 1. */
const slider = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= 5
    ? Math.round(((value - 1) / 4) * 1000) / 1000
    : undefined;

const FLAVOR_GROUP_SET: ReadonlySet<string> = new Set(VIVINO_FLAVOR_GROUPS);

/** « Goût selon Vivino »: the sliders given for this wine (effervescence for a sparkling wine only), the groups most cited. */
export function tasteOf(taste: unknown, sparkling: boolean): VivinoTaste | undefined {
  if (!isRecord(taste)) return undefined;
  const structure: VivinoTaste['structure'] = {};
  // Counted from no rating at all, the sliders are the average of the wine's style, not the wine's.
  const counted = isRecord(taste.structure)
    && !(numberOf(taste.structure.user_structure_count) === 0 && (numberOf(taste.structure.calculated_structure_count) ?? 0) === 0);
  if (isRecord(taste.structure) && counted) {
    for (const axis of VIVINO_TASTE_AXES) {
      if (axis === 'fizziness' && !sparkling) continue;
      const value = slider(taste.structure[axis]);
      if (value !== undefined) structure[axis] = value;
    }
  }
  const cited = (Array.isArray(taste.flavor) ? taste.flavor : [])
    .filter(isRecord)
    .map((entry) => ({ group: entry.group, count: isRecord(entry.stats) ? numberOf(entry.stats.count) ?? 0 : 0 }))
    .filter((entry): entry is { group: VivinoFlavorGroup; count: number } => typeof entry.group === 'string' && FLAVOR_GROUP_SET.has(entry.group))
    .sort((a, b) => b.count - a.count);
  const flavorGroups = [...new Set(cited.map((entry) => entry.group))].slice(0, VIVINO_FLAVOR_GROUPS_MAX);
  return Object.keys(structure).length > 0 || flavorGroups.length > 0 ? { structure, flavorGroups } : undefined;
}

function ratingOf(statistics: unknown, html: string): VivinoRatingReading | undefined {
  const reading = (rating: unknown, count: unknown): VivinoRatingReading | undefined => {
    const value = numberOf(rating);
    const ratingCount = numberOf(count);
    return value !== undefined && value > 0 && value <= 5 && ratingCount !== undefined && Number.isInteger(ratingCount) && ratingCount > 0
      ? { rating: value, ratingCount }
      : undefined;
  };
  if (isRecord(statistics)) {
    const fromState = reading(statistics.ratings_average, statistics.ratings_count);
    if (fromState) return fromState;
  }
  const product = jsonLdNodes(html).find((node) => isOfType(node, 'Product'));
  const aggregate = product && isRecord(product.aggregateRating) ? product.aggregateRating : undefined;
  return aggregate ? reading(aggregate.ratingValue, aggregate.ratingCount ?? aggregate.reviewCount) : undefined;
}

/** The photo of the bottle, on Vivino's own image hosts only. */
function photoOf(image: unknown): string | undefined {
  if (!isRecord(image)) return undefined;
  const variations = isRecord(image.variations) ? image.variations : {};
  for (const candidate of [variations.bottle_large, variations.bottle_medium, image.location]) {
    const url = httpsUrl(candidate);
    if (url && /(^|\.)vivino\.com$/.test(new URL(url).hostname)) return url;
  }
  return undefined;
}

/** What a wine's page proposes (null when the page cannot be read). */
export function readWinePage(html: string, query: VivinoLookupQuery, pageUrl: string): SourceProposal | 'otherColor' | 'otherWine' | null {
  const state = wineState(html);
  const vintage = state && isRecord(state.vintage) ? state.vintage : undefined;
  const wine = vintage && isRecord(vintage.wine) ? vintage.wine : undefined;
  if (!vintage || !wine) return null;

  const grapeList = Array.isArray(vintage.grapes) ? vintage.grapes : Array.isArray(wine.grapes) ? wine.grapes : [];
  const verdict = judge(wine, grapeList, query);
  if (verdict !== 'match') return verdict;

  // The rating, the price, the window, the degree and the photo are the
  // vintage's: those of another vintage are not proposed for this one.
  const sameVintage = !query.vintage || numberOf(vintage.year) === query.vintage;
  const fields: EnrichmentFields = {};
  const type = numberOf(wine.type_id);
  const color = type !== undefined ? STILL_COLOR_BY_TYPE[type] : undefined;
  // A sparkling wine keeps the colour typed; an orange wine is never proposed another colour.
  if (query.category === 'wine' && query.color !== 'orange' && color) fields.color = color;
  const grapeNames = grapes(grapeList.map((grape) => (isRecord(grape) ? grape.name : undefined)));
  if (grapeNames) fields.grapeVarieties = grapeNames;
  const region = isRecord(wine.region) ? place(wine.region.name) : undefined;
  if (region) {
    // The most precise region Vivino knows, often the appellation: proposed for both (owner's decision).
    fields.region = region;
    fields.appellation = region;
  }
  if (sameVintage) {
    const degree = isRecord(vintage.wine_facts) ? alcohol(vintage.wine_facts.alcohol) : undefined;
    if (degree !== undefined) fields.alcoholDegree = degree;
    const window = isRecord(vintage.recommended_drinking_window) ? vintage.recommended_drinking_window : {};
    Object.assign(fields, drinkingWindow(window.start_year, window.end_year));
  }

  const photo = sameVintage ? photoOf(vintage.image) : undefined;
  const vivinoRating = sameVintage ? ratingOf(vintage.statistics, html) : undefined;
  const offer = state && isRecord(state.price) ? state.price : undefined;
  const seenPrice = sameVintage && offer ? price(offer.amount, isRecord(offer.currency) ? offer.currency.code : undefined) : undefined;
  const vivinoTaste = tasteOf(wine.taste ?? vintage.taste ?? state?.tastes ?? state?.taste, query.category === 'sparkling');

  return {
    source: 'vivino',
    sourceUrl: pageUrl,
    siteName: enrichmentSiteName({ provider: 'vivino', url: pageUrl }),
    fields,
    ...(photo ? { photo: { url: photo } } : {}),
    ...(vivinoRating ? { vivinoRating } : {}),
    ...(seenPrice ? { seenPrice } : {}),
    ...(vivinoTaste ? { vivinoTaste } : {}),
  };
}

const sourceChanged = () => new EnrichmentError(ENRICHMENT_ERROR_CODES.sourceChanged);

/** Reads a page of Vivino; an answer that is not an HTML page means Vivino changed. */
async function readPage(read: PageReader, url: string): Promise<{ status: number; html?: string }> {
  try {
    const page = await read(url);
    if (page.status >= 200 && page.status < 300 && page.html === undefined) throw sourceChanged();
    return page;
  } catch (error) {
    // A page of Vivino too large to read is not a page Glou knows.
    if (error instanceof EnrichmentError && error.code === ENRICHMENT_ERROR_CODES.pageTooLarge) throw sourceChanged();
    throw error;
  }
}

/** The proposal with the wine's taste read apart; without it when the taste cannot be read (the rest stays good). */
async function withTaste(proposal: SourceProposal, wineId: string, query: VivinoLookupQuery, read: PageReader): Promise<SourceProposal> {
  try {
    const answer = await read(tastesUrl(wineId), { json: true });
    const tastes = isRecord(answer.json) ? answer.json.tastes : undefined;
    const vivinoTaste = answer.status >= 200 && answer.status < 300 ? tasteOf(tastes, query.category === 'sparkling') : undefined;
    return vivinoTaste ? { ...proposal, vivinoTaste } : proposal;
  } catch {
    return proposal;
  }
}

export const vivinoSource: EnrichmentSource<VivinoLookupQuery> = {
  id: 'vivino',

  cacheKey: (query) =>
    [query.producer, query.name, query.vintage, query.category, query.color].map(normalizeKeyPart).join('\u0000'),

  async lookup(query, read) {
    const candidates = new Map<string, { candidate: Candidate } & ReturnType<typeof rankCandidate>>();
    for (const q of searchQueries(query)) {
      const page = await readPage(read, searchUrl(q));
      if (page.status < 200 || page.status >= 300 || page.html === undefined) {
        throw new EnrichmentError(ENRICHMENT_ERROR_CODES.sourceUnavailable);
      }
      for (const candidate of searchCandidates(page.html)) {
        if (!candidates.has(candidate.id)) candidates.set(candidate.id, { candidate, ...rankCandidate(candidate, query) });
      }
      // A close wine whose address does not name another colour: no need to search further.
      if ([...candidates.values()].some((entry) => entry.close && !entry.otherColor)) break;
    }

    // #1133: when Vivino knows a winery by the very name typed (« Petrus »), a winery that adds a word of its
    // own to it (« Château Petrus Gaïa ») is another producer. Without one, the producer typed may be a short
    // form of the winery's name (« Jaboulet » for « Paul Jaboulet Aîné »).
    const typedProducer = new Set(producerWords(query.producer));
    const wineries = [...candidates.values()].flatMap(({ candidate }) => (candidate.wine ? [producerWords(candidate.wine.winery)] : []));
    const knownByName = wineries.some((words) => words.length === typedProducer.size && words.every((word) => typedProducer.has(word)));
    const otherHouse = (entry: { candidate: Candidate }) =>
      knownByName && entry.candidate.wine !== undefined && producerWords(entry.candidate.wine.winery).some((word) => !typedProducer.has(word));
    const kept = [...candidates.values()].filter((entry) => !otherHouse(entry));

    // A result whose type already says another colour is not opened: it only tells the producer is known so.
    const typedOtherColor = (entry: { candidate: Candidate; otherColor: boolean }) =>
      entry.otherColor && entry.candidate.wine?.typeId !== undefined;
    const close = kept.filter((entry) => entry.close);
    const toOpen = close
      .filter((entry) => !typedOtherColor(entry))
      .sort((a, b) => b.score - a.score)
      .slice(0, VIVINO_PAGES_MAX);
    let otherColor = close.some(typedOtherColor) && !kept.some((entry) => entry.sameColorOfProducer);
    for (const { candidate } of toOpen) {
      const pageUrl = `${VIVINO_ORIGIN}/w/${candidate.id}${query.vintage ? `?year=${query.vintage}` : ''}`;
      const page = await readPage(read, pageUrl);
      if (page.status === 404 || page.status === 410) continue;
      if (page.status < 200 || page.status >= 300 || page.html === undefined) {
        throw new EnrichmentError(ENRICHMENT_ERROR_CODES.sourceUnavailable);
      }
      const result = readWinePage(page.html, query, pageUrl);
      if (result === null) throw sourceChanged();
      if (result === 'otherColor') otherColor = true;
      else if (result !== 'otherWine') return result.vivinoTaste ? result : withTaste(result, candidate.id, query, read);
    }
    throw new EnrichmentError(otherColor ? ENRICHMENT_ERROR_CODES.otherColorOnly : ENRICHMENT_ERROR_CODES.noMatch);
  },
};
