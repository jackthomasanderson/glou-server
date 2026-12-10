import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import i18next, { type i18n as I18n } from 'i18next';
import en from '../../../public/locales/en/common.json';
import fr from '../../../public/locales/fr/common.json';
import type { AuditLogResponse } from '@/hooks/useAdmin';

// FEAT-120: a tasting deleted for good is gone from the journal; the audit
// log names the action in the admin's language and says what was deleted.

let i18n: I18n;
let lang: 'en' | 'fr' = 'en';
let isMobile = false;
const member = { username: 'bob', displayName: null };
const response: AuditLogResponse = {
  items: [
    {
      id: 1, userId: 'u2', user: member, bottleId: null, action: 'TASTING_DELETE', status: 'success', ip: '10.0.0.2',
      details: { tastingId: 't1', label: 'Cuvée X (2020)', tastedAt: '2026-10-12T12:00:00.000Z' }, createdAt: '2026-12-04T10:00:00.000Z',
    },
    {
      id: 2, userId: 'u2', user: member, bottleId: null, action: 'TASTING_BULK_DELETE', status: 'success', ip: '10.0.0.2',
      details: { tastings: 14, notFound: 0, tastingIds: [] }, createdAt: '2026-12-04T09:00:00.000Z',
    },
    {
      id: 3, userId: 'u2', user: member, bottleId: null, action: 'TASTING_DELETE', status: 'not_found', ip: '10.0.0.2',
      details: { tastingId: 'gone' }, createdAt: '2026-12-04T08:00:00.000Z',
    },
  ],
  meta: { page: 1, limit: 50, total: 3, pages: 1 },
};
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => (i18n.t as unknown as (k: string, o?: unknown) => string)(k, o),
    i18n: { language: lang },
  }),
}));
vi.mock('@/hooks/useHasMounted', () => ({ useHasMounted: () => true }));
vi.mock('@/hooks/useIsMobile', () => ({ useIsMobile: () => isMobile }));
vi.mock('@/hooks/useAdmin', () => ({ useAdminAuditLogs: () => ({ data: response, isLoading: false }) }));

import { AuditLogSection } from '../AuditLogSection';

async function speak(language: 'en' | 'fr') {
  lang = language;
  i18n = i18next.createInstance();
  await i18n.init({ lng: language, resources: { en: { common: en }, fr: { common: fr } }, defaultNS: 'common', interpolation: { escapeValue: false } });
}

beforeEach(async () => { isMobile = false; await speak('en'); });

describe('AuditLogSection — tasting deletions (FEAT-120)', () => {
  it('FEAT-120-AC1: a tasting deleted reads "Tasting deleted", by the member, with the wine and the day tasted', () => {
    render(<AuditLogSection />);
    const row = screen.getAllByRole('row')[1];
    expect(within(row).getByText('Tasting deleted')).toBeInTheDocument();
    expect(row).toHaveTextContent('bob');
    expect(within(row).getByText('Cuvée X (2020), tasted on 12 October 2026')).toBeInTheDocument();
  });

  it('FEAT-120-AC2: a bulk delete reads "Tastings deleted at once", with the number deleted', () => {
    render(<AuditLogSection />);
    const row = screen.getAllByRole('row')[2];
    expect(within(row).getByText('Tastings deleted at once')).toBeInTheDocument();
    expect(within(row).getByText('14 tastings deleted')).toBeInTheDocument();
  });

  it('FEAT-120-AC1/AC2: the detail line is on the cards too, on a phone', () => {
    isMobile = true;
    render(<AuditLogSection />);
    const [one, bulk] = screen.getAllByRole('listitem');
    expect(one).toHaveTextContent('Cuvée X (2020), tasted on 12 October 2026');
    expect(bulk).toHaveTextContent('14 tastings deleted');
  });

  it('FEAT-120-AC3: both labels, in English and in French, also in the action filter', async () => {
    expect(en.admin.auditLog.actions.TASTING_DELETE).toBe('Tasting deleted');
    expect(en.admin.auditLog.actions.TASTING_BULK_DELETE).toBe('Tastings deleted at once');
    expect(fr.admin.auditLog.actions.TASTING_DELETE).toBe('Dégustation supprimée');
    expect(fr.admin.auditLog.actions.TASTING_BULK_DELETE).toBe('Dégustations supprimées en une fois');

    await speak('fr');
    render(<AuditLogSection />);
    const table = screen.getByRole('grid');
    expect(within(table).getAllByText('Dégustation supprimée')).toHaveLength(2);
    expect(within(table).getByText('Dégustations supprimées en une fois')).toBeInTheDocument();
    expect(within(table).getByText('Cuvée X (2020), dégustée le 12 octobre 2026')).toBeInTheDocument();
    expect(within(table).getByText('14 dégustations supprimées')).toBeInTheDocument();
    // The action filter lists its options in a hidden native select as well.
    const options = Array.from(document.querySelectorAll('option'), (o) => o.textContent);
    expect(options).toEqual(expect.arrayContaining(['Dégustation supprimée', 'Dégustations supprimées en une fois']));
  });

  it('FEAT-120-AC6: a deletion of a tasting already gone reads "Not found", in text, without a detail line', () => {
    render(<AuditLogSection />);
    const row = screen.getAllByRole('row')[3];
    expect(within(row).getByText('Tasting deleted')).toBeInTheDocument();
    expect(within(row).getByText('Not found')).toBeInTheDocument();
    expect(row).not.toHaveTextContent('tasted on');
  });
});
