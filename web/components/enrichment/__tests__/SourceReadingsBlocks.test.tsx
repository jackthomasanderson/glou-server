import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';

// FEAT-121 (ux-ui §10.16.4): « Sur Vivino » and « Goût selon Vivino », read only, apart from the member's data.

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, values?: Record<string, unknown>) => (values ? `${k}:${Object.values(values).join(',')}` : k),
    i18n: { language: 'fr' },
  }),
}));

import { SourceReadingsBlocks } from '../SourceReadingsBlocks';

const origin = { source: 'enrichment', provider: 'vivino', url: 'https://www.vivino.com/w/1' };

describe('SourceReadingsBlocks', () => {
  it('shows nothing while no reading exists', () => {
    const { container } = render(<SourceReadingsBlocks readings={{}} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('FEAT-121-AC7: shows the rating and the price seen with their mention, their date, and that they are not counted', () => {
    render(<SourceReadingsBlocks readings={{
      vivinoRating: 4.2, vivinoRatingCount: 1234, vivinoRatingReadAt: '2026-12-04T10:00:00.000Z',
      seenPrice: 18, seenPriceCurrency: 'EUR', seenPriceReadAt: '2026-12-04T10:00:00.000Z',
      fieldSources: { vivinoRating: origin, seenPrice: origin },
    }} />);
    const block = screen.getByTestId('on-vivino');
    expect(within(block).getByText('enrichment.onVivino.notCounted')).toBeInTheDocument();
    expect(within(block).getByTestId('field-source-enrichment-vivino')).toHaveAttribute('href', origin.url);
    expect(screen.queryByTestId('vivino-taste')).toBeNull();
  });

  it('#1138: a guest reads « la cave », not « votre cave »', () => {
    render(<SourceReadingsBlocks guest readings={{
      vivinoRating: 4.2, vivinoRatingCount: 1234, vivinoRatingReadAt: '2026-12-04T10:00:00.000Z',
      fieldSources: { vivinoRating: origin },
    }} />);
    expect(within(screen.getByTestId('on-vivino')).getByText('enrichment.onVivino.notCountedGuest')).toBeInTheDocument();
  });

  it('reads each slider in words and lists the aromas; fizz only for sparkling wine', () => {
    render(<SourceReadingsBlocks readings={{
      category: 'wine',
      vivinoTaste: { structure: { intensity: 0.9, fizziness: 0.5 }, flavorGroups: ['oak', 'red_fruit'] },
      vivinoTasteReadAt: '2026-12-04T10:00:00.000Z', fieldSources: { vivinoTaste: origin },
    }} />);
    const block = screen.getByTestId('vivino-taste');
    expect(within(block).getByText(/enrichment\.taste\.intensity\.name/)).toBeInTheDocument();
    expect(within(block).queryByText(/enrichment\.taste\.fizziness\.name/)).toBeNull();
    expect(within(block).getAllByRole('listitem').length).toBe(1 + 2);
  });

  it('FEAT-121-AC15: a slider is read in words on five equal steps, never as a figure', () => {
    // 0.9 is « très puissant », 0.7 « plutôt puissant », 0.5 « équilibré ».
    render(<SourceReadingsBlocks readings={{
      category: 'wine',
      vivinoTaste: { structure: { intensity: 0.9, tannin: 0.7, acidity: 0.5 }, flavorGroups: [] },
      vivinoTasteReadAt: '2026-12-04T10:00:00.000Z',
    }} />);
    const block = screen.getByTestId('vivino-taste');
    expect(block.textContent).toContain('enrichment.taste.intensity.name : enrichment.taste.step.very:enrichment.taste.intensity.high');
    expect(block.textContent).toContain('enrichment.taste.tannin.name : enrichment.taste.step.rather:enrichment.taste.tannin.high');
    expect(block.textContent).toContain('enrichment.taste.acidity.name : enrichment.taste.balanced');
    // No figure of the slider is written (the bar is only a visual aid, hidden from screen readers).
    expect(block.textContent).not.toMatch(/0[.,][0-9]|\b[0-9]{2,3} ?%/);
    expect(block.querySelector('[aria-hidden="true"]')).not.toBeNull();
  });
});
