// FEAT-121: reading what a page publishes about itself — the JSON a script
// assigns, JSON-LD blocks and <meta> tags — without an HTML parser (no new
// dependency). Every reader is linear in the page size (at most 5 MB) and
// never throws on a malformed page: what cannot be read is left out.

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', rsquo: '\u2019', lsquo: '\u2018', laquo: '\u00ab', raquo: '\u00bb',
  // The accented letters of French, Spanish and Italian wine names.
  agrave: 'à', acirc: 'â', ccedil: 'ç', eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë', icirc: 'î', iuml: 'ï',
  ocirc: 'ô', ugrave: 'ù', ucirc: 'û', uuml: 'ü', ntilde: 'ñ', oelig: 'œ', Eacute: 'É',
};

/** Decodes the character references of HTML text (`&quot;`, `&#39;`, `&#x27;`…); an unknown one is kept as is. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#[xX][0-9a-fA-F]{1,6}|#\d{1,7}|[a-zA-Z]{2,8});/g, (whole, ref: string) => {
    if (ref.startsWith('#')) {
      const code = ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return NAMED_ENTITIES[ref] ?? NAMED_ENTITIES[ref.toLowerCase()] ?? whole;
  });
}

/** The JSON object that starts at the first `{` at or after `from` (strings and escapes skipped), or null. */
export function balancedObject(text: string, from: number): string | null {
  const start = text.indexOf('{', from);
  if (start < 0 || text.slice(from, start).trim() !== '') return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

/**
 * The object a page's script assigns after `marker` (`… = {…}`), parsed, or
 * null. Some pages escape it as HTML text (`&quot;`): it is decoded first.
 * The marker may also appear before, elsewhere than in an assignment (#1123):
 * each occurrence is tried in turn.
 */
export function assignedObject(html: string, marker: string): Record<string, unknown> | null {
  for (let at = html.indexOf(marker); at >= 0; at = html.indexOf(marker, at + marker.length)) {
    const scriptEnd = html.indexOf('</script', at);
    const script = html.slice(at + marker.length, scriptEnd < 0 ? undefined : scriptEnd);
    const equals = script.indexOf('=');
    if (equals < 0 || script.slice(0, equals).trim() !== '') continue;
    for (const text of [script, decodeEntities(script)]) {
      const json = balancedObject(text, equals + 1);
      if (!json) continue;
      try {
        const value: unknown = JSON.parse(json);
        if (isRecord(value)) return value;
      } catch {
        // Try the decoded text, then the next occurrence.
      }
    }
  }
  return null;
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const JSON_LD_SCRIPT = /<script\b[^>]*?\btype\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/gi;

/** Every object of the page's JSON-LD blocks, those of a `@graph` or a list included. */
export function jsonLdNodes(html: string): Record<string, unknown>[] {
  const nodes: Record<string, unknown>[] = [];
  const collect = (value: unknown, depth: number): void => {
    if (depth > 3) return;
    if (Array.isArray(value)) {
      for (const item of value) collect(item, depth + 1);
    } else if (isRecord(value)) {
      nodes.push(value);
      if (value['@graph'] !== undefined) collect(value['@graph'], depth + 1);
    }
  };
  for (const [, body] of html.matchAll(JSON_LD_SCRIPT)) {
    const text = body.trim().replace(/^<!--/, '').replace(/--!?>$/, '').replace(/^\s*(?:\/\/)?\s*<!\[CDATA\[/, '').replace(/(?:\/\/)?\s*\]\]>\s*$/, '');
    try {
      collect(JSON.parse(text), 0);
    } catch {
      // A malformed block is skipped; the others are still read.
    }
  }
  return nodes;
}

/** Whether a JSON-LD node is of `type` (`@type` may be a list). */
export function isOfType(node: Record<string, unknown>, type: string): boolean {
  const types = Array.isArray(node['@type']) ? node['@type'] : [node['@type']];
  return types.some((value) => typeof value === 'string' && value.replace(/^.*[/#:]/, '') === type);
}

const ATTRIBUTE = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;

/** The content of each `<meta property|name|itemprop>` of the page, by lower-case key (the first one wins). */
export function metaContents(html: string): Map<string, string> {
  const contents = new Map<string, string>();
  for (const [, tag] of html.matchAll(/<meta\b([^>]*)>/gi)) {
    const attributes = new Map<string, string>();
    for (const [, name, double, single, bare] of tag.matchAll(ATTRIBUTE)) {
      attributes.set(name.toLowerCase(), double ?? single ?? bare ?? '');
    }
    const key = (attributes.get('property') ?? attributes.get('name') ?? attributes.get('itemprop'))?.toLowerCase();
    const content = attributes.get('content');
    const value = content === undefined ? '' : decodeEntities(content).trim();
    // #1132: an empty tag (`og:image` content="") does not hide a later one with a value.
    if (key && value && !contents.has(key)) contents.set(key, value);
  }
  return contents;
}
