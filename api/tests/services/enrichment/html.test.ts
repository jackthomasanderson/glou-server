import { describe, it, expect } from 'vitest';
import { jsonLdNodes } from '../../../src/services/enrichment/html';

// FEAT-121: a JSON-LD block some pages wrap in an HTML comment is still read,
// whichever way the comment ends (a browser also ends it with --!>).
const block = (body: string) => `<script type="application/ld+json">${body}</script>`;
const product = '{"@type":"Product","name":"Margaux"}';

describe('jsonLdNodes', () => {
  it.each(['', '<!--', '<!-- '])('reads a block wrapped in a comment closed by --> or --!> (%j)', (open) => {
    for (const close of ['', '-->', '--!>']) {
      const wrapped = open ? `${open}${product}${close || '-->'}` : `${product}${close}`;
      expect(jsonLdNodes(block(wrapped)).map((node) => node.name)).toEqual(['Margaux']);
    }
  });

  it('skips a malformed block and still reads the next one', () => {
    expect(jsonLdNodes(block('{nope') + block(product)).map((node) => node.name)).toEqual(['Margaux']);
  });
});
