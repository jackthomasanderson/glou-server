import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';

let collections: { id: string; name: string }[] = [];
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/hooks/useCollections', () => ({
  useCollections: () => ({ data: collections, isLoading: false, isError: false, error: null, refetch: vi.fn(), isRefetching: false }),
  useCreateCollection: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateCollection: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteCollection: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('@/hooks/usePageSize', () => ({ usePageSize: () => [24, vi.fn()] }));
vi.mock('@/components/ui/PageSizeToggle', () => ({ PageSizeToggle: () => null }));
vi.mock('@/components/ui/PageHeader', () => ({ PageHeader: ({ actions }: { actions?: ReactNode }) => <header>{actions}</header> }));
vi.mock('@/components/ui/ConfirmDialog', () => ({ ConfirmDialog: () => null }));
vi.mock('../CollectionForm', () => ({ CollectionForm: () => null }));
vi.mock('../CollectionCard', () => ({
  CollectionCard: ({ collection }: { collection: { name: string } }) => <div data-testid="collection">{collection.name}</div>,
}));
vi.mock('@/components/ui/PaginationBar', () => ({
  PaginationBar: ({ page, totalPages, onNext }: { page: number; totalPages: number; onNext: () => void }) => (
    <>
      <span data-testid="pager">{`${page}/${totalPages}`}</span>
      <button type="button" onClick={onNext}>next page</button>
    </>
  ),
}));

import { CollectionsDashboard } from '../CollectionsDashboard';

// #1077: deleting the only collection of the last page lands on the new last
// page, with its collections, not on a blank page numbered past the end.
describe('deleting the last collection of the last page (#1077)', () => {
  const many = Array.from({ length: 25 }, (_, i) => ({ id: `c${i}`, name: `Collection ${i}` }));

  it('lands on the new last page with its collections', () => {
    collections = many;
    const { rerender } = render(<CollectionsDashboard />);
    fireEvent.click(screen.getByRole('button', { name: 'next page' }));
    expect(screen.getByTestId('pager')).toHaveTextContent('2/2');
    expect(screen.getAllByTestId('collection')).toHaveLength(1);

    collections = many.slice(0, 24);
    rerender(<CollectionsDashboard />);
    expect(screen.getByTestId('pager')).toHaveTextContent('1/1');
    expect(screen.getAllByTestId('collection')).toHaveLength(24);
  });
});
