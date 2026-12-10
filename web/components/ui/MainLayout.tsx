'use client';
import React, { Suspense, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Avatar, Button, Tooltip } from '@heroui/react';
import { ACCESSIBLE_POPOVER } from './accessiblePopover';
import { Search, Lock, House } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useBrowserTabTitle } from '@/hooks/useBrowserTabTitle';
import { Sidebar } from './Sidebar';
import { BottomNav } from './BottomNav';
import { GlobalSearch, MobileSearch } from './GlobalSearch';
import { NotificationBell } from './NotificationBell';
import { ConnectivityIndicator } from './ConnectivityIndicator';
import { PHONE_ICON_BUTTON } from './touchTarget';
import { AuthGuard } from '../auth/AuthGuard';
import { ConflictResolutionModal } from '../offline/ConflictResolutionModal';
import { BackupAlertBanner } from '../admin/BackupAlertBanner';
import { useMe } from '@/hooks/useAuth';
import { useAutoLock } from '@/hooks/useAutoLock';
import { CATEGORY_TITLES } from '@/lib/inventory/category-titles';

interface MainLayoutProps {
  children: React.ReactNode;
  protected?: boolean;
  /** A page under its section (a cellar under "Caves"): its name, last in the breadcrumb and in the tab title. */
  crumb?: string;
}

const PAGE_TITLES: Record<string, string> = {
  '/bottles': 'nav.bottles',
  '/cigars': 'nav.cigars',
  '/cellars': 'nav.caves',
  '/collections': 'nav.collections',
  '/tastings': 'nav.tastings',
  '/analytics-terroirs': 'nav.analytics',
  '/profile': 'nav.profile',
  '/admin': 'nav.admin',
  '/inventory-count': 'inventoryCount.title',
  '/wishlist-budget': 'wishlist.title',
  '/review': 'review.title',
};

// ISSUE_434: /bottles is the one path shared by the 3 category nav
// shortcuts (?category=wine/sparkling/spirit) AND every unfiltered deep
// link into it (search results, alerts, collections, printed QR codes —
// see Sidebar.tsx). The breadcrumb/tab title follows the category when
// one is selected, and falls back to the generic "nav.bottles" label
// otherwise — same `?category=` param useInventoryFilters reads.

function usePageTitle() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { t } = useTranslation();
  const key = Object.keys(PAGE_TITLES).find(k => pathname.startsWith(k));
  if (!key) return null;
  if (key === '/bottles') {
    const category = searchParams.get('category');
    const titleKey = (category && CATEGORY_TITLES[category]) || PAGE_TITLES[key];
    return { label: t(titleKey), href: key };
  }
  return { label: t(PAGE_TITLES[key], key.slice(1)), href: key };
}

/**
 * `usePageTitle` calls `useSearchParams()` (for the `?category=` param —
 * see ISSUE_434 above), which opts a component out of static rendering
 * unless an ancestor is wrapped in `<Suspense>`. Isolated here, with its
 * own boundary in MainLayout's render, rather than forcing every page that
 * renders `<MainLayout>` to add that boundary itself.
 */
function PageBreadcrumb({ appName, crumb }: { appName: string; crumb?: string }) {
  const pathname = usePathname();
  const pageTitle = usePageTitle();
  useBrowserTabTitle(crumb ?? pageTitle?.label);

  return (
    <span className="min-w-0 max-sm:flex-1 text-xs font-bold tracking-[.1rem] uppercase flex items-center gap-1">
      {/* #1049: on a phone a house icon replaces the app name (16 px instead of ~40) so the page names fit; still a link home with the name for screen readers (#913). */}
      {/* #1084: its hit area reaches 44 px on a phone (16 px icon, 6 px padding, 8 px invisible overhang). */}
      <Link href="/" className="shrink-0 max-sm:relative max-sm:p-1.5 max-sm:-m-1.5 max-sm:after:absolute max-sm:after:-inset-2 max-sm:after:content-[''] text-foreground-500 hover:text-foreground transition-colors">
        {pageTitle && <House size={16} aria-hidden="true" className="sm:hidden" />}
        <span className={pageTitle ? 'max-sm:sr-only' : undefined}>{appName}</span>
      </Link>
      {pageTitle && (
        <>
          <span className="shrink-0 text-foreground-400">&gt;</span>
          {pageTitle.href !== pathname ? (
            <Link href={pageTitle.href} className="truncate text-foreground-500 hover:text-foreground transition-colors">
              {pageTitle.label}
            </Link>
          ) : (
            <span className="truncate text-foreground">{pageTitle.label}</span>
          )}
        </>
      )}
      {crumb && (
        <>
          <span className="shrink-0 text-foreground-400">&gt;</span>
          <span className="truncate text-foreground" data-testid="breadcrumb-crumb">{crumb}</span>
        </>
      )}
    </span>
  );
}

/**
 * FEAT-30: quick-lock button, accessible from any screen. Only rendered when
 * `MainLayout` is protected (wrapped by `AuthGuard`/`AutoLockProvider`) —
 * `useAutoLock` requires that provider to be mounted above it.
 */
function QuickLockButton() {
  const { t } = useTranslation();
  const { lockNow } = useAutoLock();
  return (
    <Tooltip {...ACCESSIBLE_POPOVER} content={t('lock.buttonLabel')} placement="bottom" delay={500}>
      <Button
        isIconOnly
        size="sm"
        variant="light"
        color="default"
        radius="full"
        onPress={lockNow}
        aria-label={t('lock.buttonLabel')}
        className={PHONE_ICON_BUTTON}
      >
        <Lock size={18} />
      </Button>
    </Tooltip>
  );
}

export const MainLayout: React.FC<MainLayoutProps> = ({ children, protected: isProtected = true, crumb }) => {
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const { data: user } = useMe();
  const { t } = useTranslation();

  const content = (
    <div className="flex min-h-screen bg-background">
      {/* #203: first focusable element, visible only when focused, so keyboard
          users can jump past the navigation, header and search. */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[10000] focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-primary-foreground focus:shadow-lg"
      >
        {t('nav.skipToContent')}
      </a>
      <Sidebar />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Content header */}
        <header className="print:hidden sticky top-0 z-30 flex items-center gap-3 px-4 md:px-6 py-2.5 bg-content1 border-b border-divider"
          style={{ paddingTop: 'calc(0.625rem + env(safe-area-inset-top))' }}
        >
          {/* Breadcrumb */}
          <Suspense fallback={<span className="min-w-0 text-xs font-bold tracking-[.1rem] uppercase">{user?.appName || 'Glou'}</span>}>
            <PageBreadcrumb appName={user?.appName || 'Glou'} crumb={crumb} />
          </Suspense>

          {/* Below `sm` the breadcrumb takes the free room itself: no empty item, so no extra gap. */}
          <div className="flex-1 max-sm:hidden" />
          <GlobalSearch />
          {/* Mobile search trigger */}
          <Button
            isIconOnly
            size="sm"
            variant="light"
            radius="full"
            onClick={() => setMobileSearchOpen(true)}
            aria-label={t('nav.openSearch')}
            className={`sm:hidden ${PHONE_ICON_BUTTON}`}
          >
            <Search size={18} />
          </Button>
          {isProtected && <QuickLockButton />}
          {/* #195: header = visible at every screen size, unlike the sidebar. */}
          <ConnectivityIndicator />
          <NotificationBell />
          {/* Mobile: quick profile access */}
          <Link
            href="/profile"
            aria-label={t('nav.profile')}
            className="md:hidden shrink-0 rounded-full max-sm:p-1.5 max-sm:-m-1.5"
          >
            <Avatar
              src={user?.avatarUrl || undefined}
              name={(!user?.avatarUrl && (user?.username || '?')[0].toUpperCase()) || undefined}
              size="sm"
              radius="full"
              isBordered
              color="secondary"
              className="cursor-pointer"
            />
          </Link>
        </header>

        {/* #671: a failing backup, told to administrators on every page. */}
        <BackupAlertBanner />

        {/* Page content */}
        <main id="main-content" tabIndex={-1} className="flex-1 pb-[var(--bottom-nav-h)] md:pb-0 outline-none">
          {children}
        </main>
      </div>

      <Suspense fallback={null}>
        <BottomNav />
      </Suspense>
      <MobileSearch isOpen={mobileSearchOpen} onClose={() => setMobileSearchOpen(false)} />
      {/* FEAT-16/23: mounted once, globally, so an offline-sync conflict
          surfaces regardless of which page it happens to resolve on. */}
      <ConflictResolutionModal />
    </div>
  );

  if (isProtected) return <AuthGuard>{content}</AuthGuard>;
  return content;
};
