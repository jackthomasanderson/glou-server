import fs from 'fs';
import path from 'path';
import { assertUrlAllowed, resolveSafeUrl } from './ssrf';
import { BROWSER_ACCEPT_LANGUAGE, BROWSER_USER_AGENT, readCappedBody } from './remote-fetch';
import { inspectImage } from './upload';
import { PRODUCTS_UPLOAD_DIR } from '../middleware/upload.middleware';

/** The largest photo downloaded, the same as a photo sent by hand (`productImageUpload`). */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** #862: answers that are surely a page, not an image. */
const NOT_AN_IMAGE_TYPES = new Set(['text/html', 'application/xhtml+xml', 'application/json']);

/** Why a remote photo was not taken (the codes of POST /api/search/images/save). */
export type RemoteImageFailure = 'INVALID_URL' | 'FETCH_FAILED' | 'INVALID_IMAGE_TYPE' | 'IMAGE_TOO_LARGE' | 'IMAGE_DAMAGED';

export class RemoteImageError extends Error {
  constructor(readonly code: RemoteImageFailure, options?: { cause?: unknown }) {
    super(code, options);
    this.name = 'RemoteImageError';
  }
}

/** The content type an image is served with, from its real type (never the remote host's word). */
export const IMAGE_CONTENT_TYPES: Record<string, string> = {
  jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif',
};

/**
 * Downloads the photo at `url` (#862, #886, FEAT-121): `https` only, through
 * the SSRF guard (`assertUrlAllowed`, then `resolveSafeUrl` re-checks every
 * redirect, DNS-resolved, against all IANA special-use ranges — a member
 * cannot use it as a pivot into the Docker network), a page refused before
 * it is read, at most {@link MAX_IMAGE_BYTES}, and only bytes that are those
 * of an image readable to its end, typed from their content.
 */
export async function fetchRemoteImage(url: string): Promise<{ bytes: Buffer; ext: string }> {
  if (!url.startsWith('https://')) throw new RemoteImageError('INVALID_URL');
  let response: Response;
  try {
    await assertUrlAllowed(url);
    response = await resolveSafeUrl(url, {
      'User-Agent': BROWSER_USER_AGENT,
      'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
      'Accept-Language': BROWSER_ACCEPT_LANGUAGE,
    });
  } catch (error) {
    // An SSRF rejection and an unreachable host read the same to the caller,
    // deliberately; the reason is kept for the log.
    throw new RemoteImageError('FETCH_FAILED', { cause: error });
  }
  if (!response.ok || !response.body) throw new RemoteImageError('FETCH_FAILED');

  // #862: a page (hotlink protection, an error) is refused before it is
  // read; any other answer, even mislabelled, is judged on its bytes below.
  const rawType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
  if (NOT_AN_IMAGE_TYPES.has(rawType)) {
    await response.body.cancel().catch(() => undefined);
    throw new RemoteImageError('INVALID_IMAGE_TYPE');
  }

  let bytes: Buffer | null;
  try {
    bytes = await readCappedBody(response, MAX_IMAGE_BYTES);
  } catch (error) {
    throw new RemoteImageError('FETCH_FAILED', { cause: error });
  }
  if (!bytes) throw new RemoteImageError('IMAGE_TOO_LARGE');

  // #862, #886: only a file whose bytes are those of an image, readable to
  // its end, is taken, under the extension of what it really is: a broken
  // photo (a page, a download cut short) is never attached.
  const inspection = await inspectImage(bytes);
  if (!inspection.ok) throw new RemoteImageError(inspection.reason === 'DAMAGED' ? 'IMAGE_DAMAGED' : 'INVALID_IMAGE_TYPE');
  return { bytes, ext: inspection.ext };
}

/** Downloads the photo at `url` ({@link fetchRemoteImage}) and stores it with the products' photos; returns its path. */
export async function saveRemoteImage(url: string): Promise<string> {
  const { bytes, ext } = await fetchRemoteImage(url);
  const filename = `${crypto.randomUUID()}.${ext}`;
  fs.mkdirSync(PRODUCTS_UPLOAD_DIR, { recursive: true });
  fs.writeFileSync(path.join(PRODUCTS_UPLOAD_DIR, filename), bytes);
  return `/uploads/products/${filename}`;
}
