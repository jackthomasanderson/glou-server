import { readFileSync } from 'node:fs';
import { expect, type APIRequestContext, type Locator, type Page, type TestInfo } from '@playwright/test';
import { CREDS_FILE, type E2ECreds } from '../global-setup';

export function creds(): E2ECreds {
  return JSON.parse(readFileSync(CREDS_FILE, 'utf8')) as E2ECreds;
}

/**
 * #1071: the days the app works with are the instance's (#834: the API's
 * `TZ`, Europe/Paris in the e2e stack), not the runner's (UTC on CI). Between
 * midnight and 1 a.m. in Paris the two differ, so a test must not build
 * "today" from `new Date()` alone. The zone is read once from the API, the
 * way the web app reads it (`instanceTimeZone` of `/api/user/me`).
 */
let instanceZone: string | undefined;
export async function instanceTimeZone(api: APIRequestContext): Promise<string> {
  if (!instanceZone) {
    const res = await api.get('/api/user/me');
    expect(res.ok(), `/api/user/me → ${res.status()}`).toBe(true);
    instanceZone = ((await res.json()).data as { instanceTimeZone: string }).instanceTimeZone;
  }
  return instanceZone;
}

/** `now`'s day in `timeZone`, as `YYYY-MM-DD` (what the date fields show). */
export function dayIn(timeZone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Today where the instance is, as `YYYY-MM-DD`. */
export async function instanceToday(api: APIRequestContext, now: Date = new Date()): Promise<string> {
  return dayIn(await instanceTimeZone(api), now);
}

/** The instance's current month: its year, `MM` and last day `DD`. */
export async function instanceMonth(api: APIRequestContext): Promise<{ year: number; month: string; lastDay: string }> {
  const [y, m] = (await instanceToday(api)).split('-').map(Number);
  return {
    year: y,
    month: String(m).padStart(2, '0'),
    lastDay: String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0'),
  };
}

/**
 * ISSUE_434: the sidebar's single "bottles" entry became 3 category
 * shortcuts (`/bottles?category=wine|sparkling|spirit`) — rendered as
 * `<a role="button" href="/bottles?category=...">`, so neither
 * `getByRole('link')` nor `getByRole('button', { name })` is reliable.
 * Matching on the `/bottles` href prefix (not an exact match) still means
 * the authenticated app shell has mounted, regardless of which category
 * shortcut happens to render first.
 */
export function bottlesNavLink(page: Page) {
  // #492: scoped to the visible navigation — the desktop sidebar, or the
  // bottom bar on a phone (the hidden one is left out by the role query).
  return page.getByRole('navigation').locator('a[href^="/bottles"]').first();
}

/** The authenticated app routes worth smoke-testing / fuzzing. */
export const APP_ROUTES = [
  '/bottles',
  '/cigars',
  '/collections',
  '/cellars',
  '/tastings',
  '/analytics-terroirs',
  '/wishlist-budget',
  '/inventory-count',
  '/profile',
] as const;

/**
 * Attaches listeners that fail the test on an uncaught page exception or a
 * console.error, and records server 5xx responses. Returns a getter for the
 * collected problems so a spec can assert on them explicitly.
 */
export function collectPageProblems(page: Page, testInfo: TestInfo) {
  const problems: string[] = [];

  page.on('pageerror', (err) => {
    // WebKit (mobile-safari) reports a link prefetch (`?_rsc=`) cancelled by
    // the next page.goto as "… due to access control checks": not an app bug.
    if (/_rsc=.*access control checks/.test(err.message)) return;
    problems.push(`[pageerror] ${err.message}`);
  });
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    // Known-noisy, not app bugs: favicon/asset 404s, HMR, extension chatter.
    if (/favicon|Failed to load resource|net::ERR_|\[HMR\]|Download the React DevTools/i.test(text)) return;
    problems.push(`[console.error] ${text}`);
  });
  page.on('response', (res) => {
    if (res.status() >= 500) problems.push(`[${res.status()}] ${res.request().method()} ${res.url()}`);
  });

  return {
    get: () => problems,
    async dump() {
      if (problems.length) {
        await testInfo.attach('page-problems', { body: problems.join('\n'), contentType: 'text/plain' });
      }
    },
  };
}

/**
 * Recette #471 (lot RD point 3): every element matched shows its text whole —
 * not clipped nor cut by an ellipsis (its content is no wider than its box).
 */
export async function expectNotClipped(locator: Locator) {
  const clipped = await locator.evaluateAll((elements) =>
    elements.filter((element) => element.scrollWidth > element.clientWidth + 1).map((element) => element.textContent));
  expect(clipped).toEqual([]);
}

/**
 * #1084 (ux-ui.md §3.0): « Ajouter » of the bottles and cigars pages — the
 * labelled button of the page header from `sm` up, the round floating one
 * below. Only one of the two is shown at a time.
 */
export function inventoryAddButton(page: Page): Locator {
  return page.getByTestId(/^inventory-add-button(-fab)?$/).filter({ visible: true });
}
