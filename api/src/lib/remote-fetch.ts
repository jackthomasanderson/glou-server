/**
 * #999 (FEAT-121): how the server presents itself when it reads a third-party
 * page — the image search and photo download, and the enrichment sources —
 * as an ordinary browser (decision of the owner, `design.md` « Politesse
 * réseau »). One value for the whole API, so no copy drifts.
 */
export const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

/** The languages that browser asks for. */
export const BROWSER_ACCEPT_LANGUAGE = 'fr-FR,fr;q=0.9,en;q=0.8';

/**
 * The body of a remote answer, read to its end, or `null` when it is larger
 * than `maxBytes` — declared so by `Content-Length` (nothing is read) or
 * found so while reading (the reading stops there): a large or endless
 * answer never fills the server's memory.
 */
export async function readCappedBody(response: Response, maxBytes: number): Promise<Buffer | null> {
  const declaredLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    return null;
  }
  if (!response.body) return Buffer.alloc(0);
  const chunks: Buffer[] = [];
  let total = 0;
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock?.();
  }
  return Buffer.concat(chunks);
}
