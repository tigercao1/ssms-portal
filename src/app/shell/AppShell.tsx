import { useEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useSession } from '@/auth/SessionProvider';
import { useViewAs } from '@/auth/ViewAsProvider';
import { useT } from '@/i18n/core/I18nProvider';
import { Banner, Brandmark, Contour } from '@/components';
import { LangSwitch } from '@/components/LangSwitch';
import { cn } from '@/lib/cn';
import { useMyChecklist } from '@/features/documents/onboarding/queries';
import { useOwnInstructorRecord } from '@/features/admin/ownInstructor';
import {
  useIsNonAffiliated,
  useProfileFollowsType,
} from '@/features/instructor/api';
import { BugReportButton } from '@/features/bugReports/BugReportButton';
import { AdminNavGroups } from './AdminNavGroups';
import { ADMIN_DASHBOARD } from './adminNav';
import {
  instructorNavItems,
  MY_INSTRUCTOR_PAGES_GROUP_ID,
} from './instructorNav';
import { SidebarLink } from './SidebarLink';
import { ViewAsBar } from './ViewAsBar';

/** App shell (W1.7): navy contour sidebar + topbar; role-aware nav; responsive. */
export function AppShell() {
  const t = useT();
  const { isAdmin, user, signOut } = useSession();
  const { viewing } = useViewAs();
  const [open, setOpen] = useState(false);
  const openButtonRef = useRef<HTMLButtonElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const wasOpen = useRef(false);
  const { pathname } = useLocation();
  const ownRecord = useOwnInstructorRecord();
  const hasOwnInstructorPages = isAdmin && Boolean(ownRecord.data);
  const checklist = useMyChecklist({
    enabled: !isAdmin || hasOwnInstructorPages,
  });
  const instructorType = useIsNonAffiliated({
    enabled: !isAdmin || hasOwnInstructorPages,
  });
  useProfileFollowsType({
    enabled: !isAdmin || hasOwnInstructorPages,
    pathname,
  });
  const instructorItems = instructorNavItems(checklist.data, t, {
    showLessons: instructorType.known && !instructorType.nonAffiliated,
  });

  const closeMenu = () => setOpen(false);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (open) {
      navRef.current?.querySelector('a')?.focus();
    } else if (wasOpen.current) {
      openButtonRef.current?.focus();
    }
    wasOpen.current = open;
    if (!open) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.body.classList.add('overflow-hidden', 'lg:overflow-auto');
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.classList.remove('overflow-hidden', 'lg:overflow-auto');
    };
  }, [open]);

  return (
    <div
      className={cn(
        'grid min-h-screen overflow-x-clip lg:grid-cols-[240px_1fr]',
        viewing && 'pt-12',
      )}
    >
      {viewing && <ViewAsBar viewing={viewing} />}
      {/* Sidebar */}
      <aside
        id="app-nav"
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-64 flex-col overflow-hidden bg-navy text-white',
          'duration-300 ease-out motion-reduce:transition-none',
          'lg:sticky lg:bottom-auto lg:top-0 lg:z-20 lg:h-screen lg:w-auto lg:visible lg:translate-x-0 lg:transition-none',
          viewing && 'bottom-0 top-12 lg:top-12 lg:h-[calc(100vh-3rem)]',
          open
            ? 'visible translate-x-0 transition-transform'
            : 'invisible -translate-x-full transition-[transform,visibility]',
        )}
      >
        <Contour className="pointer-events-none absolute inset-0 h-full w-full text-white" />
        <div className="relative flex items-center gap-2.5 px-5 py-5">
          <Brandmark height={20} pad={7} />
          <span className="rounded-sm bg-white/10 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-white/70">
            {isAdmin ? t.nav.adminArea : t.nav.instructorArea}
          </span>
        </div>
        <nav
          ref={navRef}
          aria-label={isAdmin ? t.nav.adminArea : t.nav.instructorArea}
          className="relative flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3"
        >
          {isAdmin ? (
            <>
              <SidebarLink
                item={{
                  to: ADMIN_DASHBOARD.to,
                  label: t.nav[ADMIN_DASHBOARD.label],
                  end: ADMIN_DASHBOARD.end,
                }}
                onNavigate={closeMenu}
              />
              <AdminNavGroups
                onNavigate={closeMenu}
                extraGroups={
                  hasOwnInstructorPages
                    ? [
                        {
                          id: MY_INSTRUCTOR_PAGES_GROUP_ID,
                          heading: t.nav.groupMyInstructorPages,
                          items: instructorItems,
                        },
                      ]
                    : []
                }
              />
            </>
          ) : (
            instructorItems.map((it) => (
              <SidebarLink key={it.to} item={it} onNavigate={closeMenu} />
            ))
          )}
        </nav>
        <div className="relative shrink-0 px-3 pb-5 pt-2">
          <button
            onClick={signOut}
            className="w-full rounded-md px-3 py-2 text-left text-sm text-white/70 hover:bg-white/5 hover:text-white"
          >
            {t.common.signOut}
          </button>
        </div>
      </aside>

      {/* Main column */}
      <div
        className={cn(
          'relative flex min-w-0 flex-col',
          'transition-transform duration-300 ease-out motion-reduce:transition-none lg:transform-none lg:transition-none',
          open && 'translate-x-64',
        )}
      >
        <div
          data-testid="app-nav-backdrop"
          aria-hidden="true"
          onClick={() => setOpen(false)}
          className={cn(
            'absolute inset-0 z-30 bg-navy/20 transition-opacity duration-300 motion-reduce:transition-none lg:hidden',
            open ? 'opacity-100' : 'pointer-events-none opacity-0',
          )}
        />
        <header className="flex items-center justify-between border-b border-grey/60 bg-surface px-4 py-3 lg:px-8">
          <button
            ref={openButtonRef}
            type="button"
            onClick={() => setOpen((o) => !o)}
            className="rounded-md p-2 text-navy hover:bg-navy-tint lg:hidden"
            aria-label={open ? t.nav.closeMenu : t.nav.openMenu}
            aria-expanded={open}
            aria-controls="app-nav"
          >
            <span className="block h-0.5 w-5 bg-current" />
            <span className="mt-1 block h-0.5 w-5 bg-current" />
            <span className="mt-1 block h-0.5 w-5 bg-current" />
          </button>
          <div className="ml-auto flex items-center gap-4">
            <LangSwitch />
            {user?.email && !viewing && (
              <span
                data-private
                className="hidden font-mono text-xs text-slate sm:inline"
              >
                {user.email}
              </span>
            )}
          </div>
        </header>
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-24 pt-8 lg:px-8">
          {viewing && (
            <div className="mb-6">
              <Banner>{t.viewAs.readOnly}</Banner>
            </div>
          )}
          <Outlet />
        </main>
      </div>
      {!viewing && <BugReportButton />}
    </div>
  );
}
