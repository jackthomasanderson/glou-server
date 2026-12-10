import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'fr' } }) }));

import { ReceivedMentions } from '../ReceivedMentions';

const origin = { source: 'enrichment', provider: 'vivino', url: 'https://www.vivino.com/w/1' };

describe('ReceivedMentions (FEAT-121, ux-ui §10.16.4)', () => {
  it('keeps « selon Vivino » beside a value received and unchanged, as a link to the page of origin', () => {
    render(<ReceivedMentions fieldSources={{ region: origin }} initial={{ region: 'Margaux' }} values={{ region: 'Margaux' }} />);
    expect(screen.getByTestId('field-source-enrichment-vivino')).toHaveAttribute('href', origin.url);
  });

  it('drops the mention as soon as the value is changed by hand', () => {
    const { container } = render(<ReceivedMentions fieldSources={{ region: origin }} initial={{ region: 'Margaux' }} values={{ region: 'Graves' }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
