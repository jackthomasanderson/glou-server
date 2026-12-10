import {
  ENRICHMENT_ERROR_CODES, ENRICHMENT_PAGE_MAX_BYTES,
  type EnrichmentErrorCode, type EnrichmentPhotoResult, type EnrichmentProposal, type EnrichmentSourceId,
  type EnrichmentStatus, type LinkLookupQuery, type VivinoLookupQuery,
} from '../../../../shared/enrichment';
import { notFound } from '../../lib/errors';
import { BROWSER_ACCEPT_LANGUAGE, BROWSER_USER_AGENT, readCappedBody } from '../../lib/remote-fetch';
import { IMAGE_CONTENT_TYPES, RemoteImageError, fetchRemoteImage, saveRemoteImage } from '../../lib/remote-image';
import { resolveSafeUrl } from '../../lib/ssrf';
import { systemConfigService } from '../system-config.service';
import { linkSource } from './link.source';
import { EnrichmentError, sourceUnavailable, type EnrichmentSource, type PageRead, type PageReadOptions } from './source';
import { vivinoSource } from './vivino.source';

// FEAT-121 (#999): the only caller of the sources (design.md « Sources
// d'enrichissement »). For each lookup it checks the source's switch, serves
// the memory of lookups, joins an identical lookup in progress, counts the
// member's quota, and lets the source read pages one at a time through its
// queue, spaced and paused after a refusal. Anything a source throws that is
// not one of its codes reads as ENRICHMENT_SOURCE_CHANGED: a page Glou did
// not understand is never a 500. Queue, pause, memory and counters live in
// this process only (the API runs as one process), lost on restart.

/** The memory of lookups: this many answers at most for the instance, the least recently used leaving first. */
export const ENRICHMENT_CACHE_MAX = 500;
const DAY_MS = 24 * 60 * 60 * 1000;
/** A wine found is remembered 30 days, a wine not found 1 day; a failure is never remembered. */
export const FOUND_TTL_MS = 30 * DAY_MS;
export const NOT_FOUND_TTL_MS = DAY_MS;
/** After a refusal (403, 429), Vivino is asked nothing for 15 minutes. */
export const REFUSAL_PAUSE_MS = 15 * 60 * 1000;
/** Lookups that really go out to a source, per member, all sources together. */
export const LOOKUP_QUOTA = 30;
export const LOOKUP_QUOTA_WINDOW_MS = 10 * 60 * 1000;
/** Between two requests to Vivino: 2 to 3 s, drawn at random. */
const VIVINO_SPACING_MS = { min: 2000, spread: 1000 };

const NOT_FOUND_CODES: ReadonlySet<EnrichmentErrorCode> = new Set([
  ENRICHMENT_ERROR_CODES.noMatch, ENRICHMENT_ERROR_CODES.otherColorOnly, ENRICHMENT_ERROR_CODES.noStructuredData,
]);

const HTML_TYPES = new Set(['text/html', 'application/xhtml+xml']);
const JSON_TYPES = new Set(['application/json']);

const PAGE_HEADERS = {
  'User-Agent': BROWSER_USER_AGENT,
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': BROWSER_ACCEPT_LANGUAGE,
};

/** Vivino answers its JSON (the taste of a wine) only when asked for JSON: 415 otherwise. */
const JSON_HEADERS = { ...PAGE_HEADERS, 'Accept': 'application/json' };

/** The member has looked up too much: how long before a new lookup goes out, in seconds. */
export class LookupQuotaError extends Error {
  constructor(readonly retryAfter: number) {
    super('TOO_MANY_LOOKUPS');
    this.name = 'LookupQuotaError';
  }
}

/** What the service reaches outside of itself (replaced in tests: no network there). */
export interface EnrichmentDeps {
  /** One GET through the SSRF guard, redirects re-checked (`resolveSafeUrl`, 10 s). */
  fetchPage(url: string, headers: Record<string, string>): Promise<Response>;
  enabledSources(): Promise<EnrichmentSourceId[]>;
  fetchImage: typeof fetchRemoteImage;
  saveImage: typeof saveRemoteImage;
  now(): number;
  sleep(ms: number): Promise<void>;
  random(): number;
}

const DEFAULT_DEPS: EnrichmentDeps = {
  fetchPage: (url, headers) => resolveSafeUrl(url, headers),
  enabledSources: () => systemConfigService.enabledEnrichmentSources(),
  fetchImage: fetchRemoteImage,
  saveImage: saveRemoteImage,
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  random: Math.random,
};

interface SourceQueries {
  vivino: VivinoLookupQuery;
  link: LinkLookupQuery;
}

const SOURCES: { [S in EnrichmentSourceId]: EnrichmentSource<SourceQueries[S]> } = {
  vivino: vivinoSource,
  link: linkSource,
};

/** How a source is read: the spacing between two of its requests, and whether a refusal pauses it. */
const POLICIES: Record<EnrichmentSourceId, { spacing: (random: number) => number; pauseOnRefusal: boolean }> = {
  vivino: { spacing: (random) => VIVINO_SPACING_MS.min + random * VIVINO_SPACING_MS.spread, pauseOnRefusal: true },
  // Each pasted page is another site: one request per lookup, no pause for all sites after one refuses.
  link: { spacing: () => 0, pauseOnRefusal: false },
};

/** A lookup's answer as remembered: a proposal, or the code of what was not found. */
type Outcome = { proposal: EnrichmentProposal } | { code: EnrichmentErrorCode };

function mediaType(response: Response): string {
  return response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
}

function decodePage(bytes: Buffer, contentType: string | null): string {
  const charset = /charset\s*=\s*["']?([\w.:-]+)/i.exec(contentType ?? '')?.[1];
  try {
    return new TextDecoder(charset ?? 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

/** One source's queue: one request at a time for the whole instance, spaced, paused after a refusal. */
class SourceGate {
  private queue: Promise<unknown> = Promise.resolve();
  private lastEnd = Number.NEGATIVE_INFINITY;
  private pausedUntil = 0;

  constructor(private readonly id: EnrichmentSourceId, private readonly deps: EnrichmentDeps) {}

  paused(): boolean {
    return this.deps.now() < this.pausedUntil;
  }

  read(url: string, options: PageReadOptions = {}): Promise<PageRead> {
    const run = () => this.readNow(url, options);
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private async readNow(url: string, { json = false }: PageReadOptions): Promise<PageRead> {
    const policy = POLICIES[this.id];
    if (this.paused()) throw sourceUnavailable();
    const wait = this.lastEnd + policy.spacing(this.deps.random()) - this.deps.now();
    if (wait > 0) await this.deps.sleep(wait);
    if (this.paused()) throw sourceUnavailable();
    try {
      let response: Response;
      try {
        response = await this.deps.fetchPage(url, json ? JSON_HEADERS : PAGE_HEADERS);
      } catch (error) {
        // Unreachable, timed out, refused by the SSRF guard: the same to the member.
        throw sourceUnavailable(error);
      }
      const type = mediaType(response);
      if (policy.pauseOnRefusal && (response.status === 403 || response.status === 429)) {
        this.pausedUntil = this.deps.now() + REFUSAL_PAUSE_MS;
        console.warn(`[enrichment] ${this.id} refused a request (${response.status}): paused for 15 minutes`);
        await response.body?.cancel().catch(() => undefined);
        throw sourceUnavailable();
      }
      if (!response.ok || !(json ? JSON_TYPES : HTML_TYPES).has(type)) {
        await response.body?.cancel().catch(() => undefined);
        return { status: response.status, type };
      }
      let body: Buffer | null;
      try {
        body = await readCappedBody(response, ENRICHMENT_PAGE_MAX_BYTES);
      } catch (error) {
        throw sourceUnavailable(error);
      }
      if (!body) throw new EnrichmentError(ENRICHMENT_ERROR_CODES.pageTooLarge);
      const text = decodePage(body, response.headers.get('content-type'));
      if (!json) return { status: response.status, type, html: text };
      try {
        return { status: response.status, type, json: JSON.parse(text) as unknown };
      } catch {
        return { status: response.status, type };
      }
    } finally {
      this.lastEnd = this.deps.now();
    }
  }
}

export function createEnrichmentService(overrides: Partial<EnrichmentDeps> = {}) {
  const deps: EnrichmentDeps = { ...DEFAULT_DEPS, ...overrides };
  const gates: Record<EnrichmentSourceId, SourceGate> = {
    vivino: new SourceGate('vivino', deps),
    link: new SourceGate('link', deps),
  };
  const cache = new Map<string, { outcome: Outcome; expiresAt: number }>();
  const inFlight = new Map<string, Promise<Outcome>>();
  const lookupsByMember = new Map<string, number[]>();

  async function assertOn(source: EnrichmentSourceId): Promise<void> {
    if (!(await deps.enabledSources()).includes(source)) throw notFound(ENRICHMENT_ERROR_CODES.sourceDisabled);
  }

  function remembered(key: string): Outcome | undefined {
    const entry = cache.get(key);
    if (!entry) return undefined;
    cache.delete(key);
    if (entry.expiresAt <= deps.now()) return undefined;
    cache.set(key, entry);
    return entry.outcome;
  }

  function remember(key: string, outcome: Outcome): void {
    const ttl = 'proposal' in outcome ? FOUND_TTL_MS : NOT_FOUND_CODES.has(outcome.code) ? NOT_FOUND_TTL_MS : 0;
    if (ttl === 0) return;
    cache.delete(key);
    cache.set(key, { outcome, expiresAt: deps.now() + ttl });
    while (cache.size > ENRICHMENT_CACHE_MAX) cache.delete(cache.keys().next().value!);
  }

  /** Counts a lookup that goes out, or refuses it when the member has had their share. */
  function count(userId: string): void {
    const now = deps.now();
    const recent = (lookupsByMember.get(userId) ?? []).filter((at) => at > now - LOOKUP_QUOTA_WINDOW_MS);
    if (recent.length >= LOOKUP_QUOTA) {
      lookupsByMember.set(userId, recent);
      throw new LookupQuotaError(Math.max(1, Math.ceil((recent[0] + LOOKUP_QUOTA_WINDOW_MS - now) / 1000)));
    }
    recent.push(now);
    lookupsByMember.set(userId, recent);
  }

  async function run<S extends EnrichmentSourceId>(source: S, query: SourceQueries[S]): Promise<Outcome> {
    const gate = gates[source];
    try {
      const found = await SOURCES[source].lookup(query, (url, options) => gate.read(url, options));
      return { proposal: { ...found, readAt: new Date(deps.now()) } };
    } catch (error) {
      if (error instanceof EnrichmentError) return { code: error.code };
      console.warn(`[enrichment] ${source}: a page was not understood`, error);
      return { code: ENRICHMENT_ERROR_CODES.sourceChanged };
    }
  }

  function answer(outcome: Outcome): EnrichmentProposal {
    if ('proposal' in outcome) return outcome.proposal;
    throw new EnrichmentError(outcome.code);
  }

  /** Whether `url` is the photo of a proposal of `source` in memory (the only photos served or stored). */
  function isProposedPhoto(source: EnrichmentSourceId, url: string): boolean {
    const now = deps.now();
    for (const { outcome, expiresAt } of cache.values()) {
      if (expiresAt > now && 'proposal' in outcome && outcome.proposal.source === source && outcome.proposal.photo?.url === url) return true;
    }
    return false;
  }

  function photoError(error: unknown): EnrichmentError {
    if (error instanceof RemoteImageError && error.code === 'IMAGE_TOO_LARGE') {
      return new EnrichmentError(ENRICHMENT_ERROR_CODES.photoTooLarge);
    }
    console.warn('[enrichment] photo download failed:', error instanceof RemoteImageError ? error.cause ?? error.code : error);
    return new EnrichmentError(ENRICHMENT_ERROR_CODES.photoFailed, { cause: error });
  }

  return {
    async status(): Promise<EnrichmentStatus> {
      return { sources: await deps.enabledSources() };
    },

    /** POST /api/enrichment/:source/lookup: a proposal, or an {@link EnrichmentError}, or a {@link LookupQuotaError}. */
    async lookup<S extends EnrichmentSourceId>(userId: string, source: S, query: SourceQueries[S]): Promise<EnrichmentProposal> {
      await assertOn(source);
      const key = `${source}\u0001${SOURCES[source].cacheKey(query)}`;
      const known = remembered(key);
      if (known) return answer(known);
      const pending = inFlight.get(key);
      if (pending) return answer(await pending);
      // Paused after a refusal: nothing goes out, and nothing is counted.
      if (gates[source].paused()) throw sourceUnavailable();
      count(userId);
      const lookup = run(source, query)
        .then((outcome) => {
          remember(key, outcome);
          return outcome;
        })
        .finally(() => inFlight.delete(key));
      inFlight.set(key, lookup);
      return answer(await lookup);
    },

    /** GET /api/enrichment/photo-preview: the photo of a proposal in memory, downloaded and not stored. */
    async photoPreview(source: EnrichmentSourceId, url: string): Promise<{ bytes: Buffer; contentType: string }> {
      await assertOn(source);
      if (!isProposedPhoto(source, url)) throw notFound();
      try {
        const { bytes, ext } = await deps.fetchImage(url);
        return { bytes, contentType: IMAGE_CONTENT_TYPES[ext] };
      } catch (error) {
        throw photoError(error);
      }
    },

    /** POST /api/enrichment/photo: the photo of a proposal in memory, stored with the products' photos. */
    async storePhoto(source: EnrichmentSourceId, url: string): Promise<EnrichmentPhotoResult> {
      await assertOn(source);
      if (!isProposedPhoto(source, url)) throw new EnrichmentError(ENRICHMENT_ERROR_CODES.photoFailed);
      try {
        return { path: await deps.saveImage(url) };
      } catch (error) {
        throw photoError(error);
      }
    },
  };
}

export type EnrichmentService = ReturnType<typeof createEnrichmentService>;

/** The instance's service: its memory lives as long as the API process. */
export const enrichmentService = createEnrichmentService();
