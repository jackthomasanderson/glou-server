// FEAT-121: pages of the enrichment sources, built for the tests — no test
// reaches the network. Vivino's pages are reduced to what Glou reads: the
// links of a search page, and the state a wine's page assigns (escaped as
// HTML text, as Vivino serves it), with its JSON-LD.

export const VIVINO = 'https://www.vivino.com';

export interface SearchResult {
  slug: string;
  id: number;
  year?: number;
}

/** A result as a search page carries it in `data-ssr-props` (#1126). */
export interface SsrResult {
  id: number;
  name: string;
  winery: string;
  typeId?: number;
  region?: string;
  year?: number | string;
}

/**
 * A search page as Vivino serves it since December 2026: its results in the
 * `data-ssr-props` attribute, escaped as HTML, links rendered for `linked` only.
 */
export function vivinoSsrSearchPage(results: SsrResult[], linked: number[] = []): string {
  const props = {
    locale: 'fr',
    initialExploreResults: {
      records_matched: results.length,
      matches: results.map(({ id, name, winery, typeId, region, year }) => ({
        vintage: {
          year: year ?? 'N.V.',
          grapes: null,
          wine: { id, name, type_id: typeId, region: region ? { name: region } : null, winery: { name: winery } },
        },
      })),
    },
  };
  const links = linked.map((id) => `<a href="/fr/wine/w/${id}">wine</a>`).join('');
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"></head><body><div data-ssr-props="${escapeHtml(JSON.stringify(props))}"></div>${links}</body></html>`;
}

export function vivinoSearchPage(results: SearchResult[]): string {
  const cards = results.map(({ slug, id, year }) =>
    `<div class="card"><a class="wine-card__name" href="/fr/${slug}/w/${id}${year ? `?year=${year}` : ''}"><span>${slug.replace(/-/g, ' ')}</span></a></div>`);
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Recherche</title></head><body>${cards.join('\n')}</body></html>`;
}

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function vivinoWinePage(
  state: unknown,
  options: { jsonLd?: unknown; escaped?: boolean; marker?: 'vintagePageInformation' | 'winePageInformation' } = {},
): string {
  const json = JSON.stringify(state);
  const assigned = options.escaped === false ? json : escapeHtml(json);
  const ld = options.jsonLd ? `<script type="application/ld+json">${JSON.stringify(options.jsonLd)}</script>` : '';
  return `<!DOCTYPE html><html><head><meta charset="utf-8">${ld}</head><body><script>
window.__PRELOADED_STATE__ = window.__PRELOADED_STATE__ || {};
window.__PRELOADED_STATE__.${options.marker ?? 'vintagePageInformation'} = ${assigned};
window.__PRELOADED_STATE__.other = null;
</script></body></html>`;
}

/** A wine's page since December 2026: its state in the `data-page` attribute (Inertia), escaped as HTML. */
export function vivinoInertiaWinePage(pageInformation: unknown): string {
  const page = { component: 'vintages/show', props: { errors: {}, locale: 'fr', page_information: pageInformation }, url: '/fr/w', version: '1' };
  return `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><div id="app" data-page="${escapeHtml(JSON.stringify(page))}"></div></body></html>`;
}

/** A vintage's state as a wine's page assigns it; each part can be replaced. */
export function vintageState(overrides: {
  year?: number | string;
  name?: string;
  typeId?: number;
  winery?: string;
  region?: string | null;
  grapes?: string[];
  alcohol?: number;
  window?: { start_year?: number | null; end_year?: number | null } | null;
  ratings?: { average: number; count: number };
  price?: { amount: number; code: string } | null;
  taste?: unknown;
  image?: unknown;
} = {}): Record<string, unknown> {
  return {
    vintage: {
      id: 5501,
      name: `Château Margaux ${overrides.year ?? 2015}`,
      year: overrides.year ?? 2015,
      statistics: { ratings_count: overrides.ratings?.count ?? 1234, ratings_average: overrides.ratings?.average ?? 4.2 },
      recommended_drinking_window: overrides.window === null ? null : { start_year: 2025, end_year: 2045, ...overrides.window },
      wine_facts: { alcohol: overrides.alcohol ?? 13.5 },
      grapes: (overrides.grapes ?? ['Cabernet Sauvignon', 'Merlot']).map((name, i) => ({ id: i + 1, name })),
      image: overrides.image ?? {
        location: '//images.vivino.com/thumbs/margaux_label.png',
        variations: { bottle_large: '//images.vivino.com/thumbs/margaux_bottle_large.png' },
      },
      wine: {
        id: 1127,
        name: overrides.name ?? 'Château Margaux',
        type_id: overrides.typeId ?? 1,
        winery: { id: 9, name: overrides.winery ?? 'Château Margaux' },
        region: overrides.region === null ? null : { id: 3, name: overrides.region ?? 'Margaux', country: { code: 'fr', name: 'France' } },
        taste: overrides.taste ?? {
          structure: { acidity: 3, fizziness: 2, intensity: 4.6, sweetness: 1, tannin: 5, user_structure_count: 40 },
          flavor: [
            { group: 'oak', stats: { count: 90 } },
            { group: 'black_fruit', stats: { count: 120 } },
            { group: 'earth', stats: { count: 40 } },
            { group: 'spices', stats: { count: 30 } },
            { group: 'red_fruit', stats: { count: 20 } },
            { group: 'floral', stats: { count: 10 } },
            { group: 'unknown_group', stats: { count: 500 } },
          ],
        },
      },
    },
    price: overrides.price === null ? null : { id: 7, amount: overrides.price?.amount ?? 18, currency: { code: overrides.price?.code ?? 'EUR', symbol: '€' } },
  };
}

export const html = (body: string, status = 200, type = 'text/html; charset=utf-8') =>
  new Response(body, { status, headers: { 'content-type': type } });

/**
 * A fake of the outside world for `fetchPage`: each address answers what
 * `route` returns for it (404 otherwise); every request is recorded.
 */
export function fakeWeb(route: (url: string) => Response | Promise<Response> | undefined) {
  const requests: Array<{ url: string; headers: Record<string, string> }> = [];
  const fetchPage = async (url: string, headers: Record<string, string>) => {
    requests.push({ url, headers });
    return (await route(url)) ?? html('<html></html>', 404);
  };
  return { fetchPage, requests };
}
