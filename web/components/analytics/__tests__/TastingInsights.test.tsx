import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { TastingAnalytics } from '@/lib/tastings/types';
import { frenchT } from '@/lib/products/__tests__/i18n';

// #700: an average rating reads "4,3" in French, not "4.3".
let t: Awaited<ReturnType<typeof frenchT>>;
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: Record<string, unknown>) => t(k, o), i18n: { language: 'fr' } }),
}));
let data: TastingAnalytics;
const baseData: TastingAnalytics = {
  producerRankings: [{ producer: 'Domaine A', avgRating: 4.3, count: 3 }],
  topItems: [],
  flopItems: [],
  readinessDistribution: { TOO_YOUNG: 0, PERFECT: 0, PEAK: 0, PAST: 0 },
};
vi.mock('@/hooks/useTastings', () => ({ useTastingAnalytics: () => ({ data, isLoading: false }) }));

import { TastingInsights } from '../TastingInsights';

beforeAll(async () => { t = await frenchT(); });
beforeEach(() => { data = baseData; });

describe('TastingInsights', () => {
  it('writes an average rating with the decimal separator of the language', () => {
    render(<TastingInsights />);
    expect(screen.getByText('4,3')).toBeInTheDocument();
  });

  it('FEAT-119-AC3: tastings saved as PERFECT (once « À point ») are counted under « À boire » in the analytics', () => {
    data = { ...baseData, readinessDistribution: { TOO_YOUNG: 0, PERFECT: 2, PEAK: 0, PAST: 0 } };
    render(<TastingInsights />);
    const label = screen.getByText('À boire');
    expect(label.nextElementSibling).toHaveTextContent('2 (100 %)');
    expect(screen.queryByText(/À point/)).toBeNull();
  });
});
