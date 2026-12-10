'use client';
import { useCallback, useEffect, useState, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button, Tab } from '@heroui/react';
import { ClipboardCheck, Leaf, Wine } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CATEGORY_TITLES } from '@/lib/inventory/category-titles';
import { MainLayout } from '@/components/ui/MainLayout';
import { PageHeader, PageTabs, type PageCreateAction } from '@/components/ui/PageHeader';
import { InventoryDashboard } from './InventoryDashboard';
import { InventoryTrash } from './InventoryTrash';
import { ImportFileDialog } from '@/components/import/ImportFileDialog';
import { ImportFileHeaderButton, PageMoreActionsMenu } from '@/components/import/ImportFileEntries';

type TabKey = 'items' | 'trash';

/**
 * The bottles and cigars pages: the shared header (#701), with the
 * inventory / trash tabs under the title rather than above it. The trash
 * gets its own breadcrumb step and browser tab title.
 */
export function InventoryPage({ lockedCategories }: { lockedCategories: string[] }) {
  // `useSearchParams` (the category title) needs a boundary above it, or the
  // statically rendered page fails to build.
  return (
    <Suspense fallback={null}>
      <InventoryPageContent lockedCategories={lockedCategories} />
    </Suspense>
  );
}

function InventoryPageContent({ lockedCategories }: { lockedCategories: string[] }) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<TabKey>('items');
  const isCigarPage = lockedCategories.includes('cigar');
  // #503: the heading follows the category tab, like the breadcrumb does.
  const category = useSearchParams().get('category');
  // #1042: cigars live on their own page; a typed `/bottles?category=cigar` goes there instead of an empty list.
  const router = useRouter();
  const wrongPage = !isCigarPage && category === 'cigar';
  useEffect(() => {
    if (wrongPage) router.replace('/cigars');
  }, [wrongPage, router]);
  const bottlesTitle = t((category && CATEGORY_TITLES[category]) || 'nav.bottles');
  // FEAT-116: the file import, opened from the header or the empty page.
  const [importOpen, setImportOpen] = useState(false);
  const openImport = useCallback(() => setImportOpen(true), []);
  // ux-ui.md §3.0: while the page shows its empty state, the header has no
  // action. Only then: a list not read (still loading, in error) or the trash
  // keeps them, so "Comptage" never goes missing from a page that has bottles.
  const [pageEmpty, setPageEmpty] = useState<boolean | null>(null);
  // #1084 (ux-ui.md §3.0): « Ajouter », handed over by the dashboard, ends the header's actions.
  const [addAction, setAddAction] = useState<PageCreateAction>();

  return (
    <MainLayout crumb={tab === 'trash' ? t('inventory.tabs.trash') : undefined}>
      <div className="px-4 pt-4 sm:px-6 sm:pt-6">
        <PageHeader
          icon={isCigarPage ? Leaf : Wine}
          title={isCigarPage ? t('nav.cigars') : bottlesTitle}
          className="mb-0"
          actions={pageEmpty !== true ? (
            <>
              <Button
                as={Link}
                href="/inventory-count"
                variant="bordered"
                color="primary"
                startContent={<ClipboardCheck size={16} />}
                className="hidden sm:flex"
              >
                {t('inventoryCount.accessButton')}
              </Button>
              <ImportFileHeaderButton onPress={openImport} />
              <PageMoreActionsMenu onImport={openImport} />
            </>
          ) : undefined}
          create={pageEmpty !== true ? addAction : undefined}
        >
          <PageTabs
            selectedKey={tab}
            onSelectionChange={(key) => setTab(key as TabKey)}
            aria-label={t('inventory.tabsAria')}
          >
            <Tab key="items" title={t('inventory.tabs.items')} />
            <Tab key="trash" title={t('inventory.tabs.trash')} />
          </PageTabs>
        </PageHeader>
      </div>

      {tab === 'items' ? (
        <Suspense fallback={null}>
          <InventoryDashboard t={t} lockedCategories={lockedCategories} onImport={openImport} onEmptyChange={setPageEmpty} onAddActionChange={setAddAction} />
        </Suspense>
      ) : (
        <div className="p-4 pb-24 sm:p-6">
          <InventoryTrash t={t} lockedCategories={lockedCategories} />
        </div>
      )}
      <ImportFileDialog isOpen={importOpen} onClose={() => setImportOpen(false)} />
    </MainLayout>
  );
}
