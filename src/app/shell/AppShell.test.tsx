import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  Outlet,
  Route,
  Routes,
  useNavigate,
  type NavigateFunction,
} from 'react-router-dom';
import { useState } from 'react';
import { focusManager, useMutation, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { AppShell } from './AppShell';
import { RequireOwnInstructorRecord } from '@/app/router/guards';
import { AffiliatedOnly } from '@/features/instructor/AffiliatedOnly';
import { renderWithProviders } from '@/test/render';
import { http, HttpResponse } from 'msw';
import { fakeAdminList, fakeProfile, server } from '@/test/msw';
import {
  createDocumentsState,
  documentsHandlers,
  type DocumentsMockState,
} from '@/features/documents/api/handlers';
import { fakeAssignment } from '@/features/documents/api/fixtures';

const API = 'http://localhost:3000';

const session = vi.hoisted(() => ({
  isAdmin: true,
  user: { id: 'auth-admin', email: 'admin@example.com' },
}));

vi.mock('@/auth/SessionProvider', () => ({
  useSession: () => ({
    isAdmin: session.isAdmin,
    user: session.user,
    signOut: vi.fn(),
  }),
}));

beforeEach(() => {
  session.isAdmin = true;
  session.user = { id: 'auth-admin', email: 'admin@example.com' };
});

let navigate: NavigateFunction;

function CaptureNavigate() {
  navigate = useNavigate();
  return null;
}

function renderShell(route = '/admin') {
  return renderWithProviders(
    <>
      <CaptureNavigate />
      <Routes>
        <Route element={<AppShell />}>
          <Route path="/admin" element={<p>Dashboard page</p>} />
          <Route path="/admin/instructors" element={<p>Instructors page</p>} />
          <Route path="*" element={<p>Other admin page</p>} />
        </Route>
      </Routes>
    </>,
    { route },
  );
}

function hamburger() {
  return document.querySelector<HTMLButtonElement>(
    'button[aria-controls="app-nav"]',
  )!;
}

function menu() {
  return document.getElementById('app-nav')!;
}

function mainColumn() {
  return screen.getByRole('main').parentElement!;
}

function expectClosed() {
  expect(menu()).toHaveClass('invisible', '-translate-x-full');
  expect(mainColumn()).not.toHaveClass('translate-x-64');
  expect(mainColumn()).not.toHaveClass('translate-x-0');
}

async function openMenu() {
  await userEvent.click(hamburger());
}

describe('AppShell mobile menu', () => {
  it('starts collapsed', () => {
    renderShell();
    expect(hamburger()).toHaveAttribute('aria-expanded', 'false');
    expect(hamburger()).toHaveAccessibleName('Open menu');
    expectClosed();
    expect(document.body).not.toHaveClass('overflow-hidden');
  });

  it('slides in a drawer that pushes the page right and focuses the first link', async () => {
    renderShell();
    await openMenu();
    expect(hamburger()).toHaveAttribute('aria-expanded', 'true');
    expect(hamburger()).toHaveAccessibleName('Close menu');
    expect(menu()).toHaveClass('visible', 'translate-x-0', 'w-64');
    expect(menu()).not.toHaveClass('invisible', 'inset-0');
    expect(mainColumn()).toHaveClass('translate-x-64');
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveFocus();
    expect(document.body).toHaveClass('overflow-hidden');
  });

  it('has no close button inside the drawer', async () => {
    renderShell();
    await openMenu();
    expect(
      within(menu()).queryByRole('button', { name: 'Close menu' }),
    ).toBeNull();
  });

  it('closes via the menu button and returns focus to it', async () => {
    renderShell();
    await openMenu();
    hamburger().focus();
    await userEvent.keyboard('{Enter}');
    expect(hamburger()).toHaveAttribute('aria-expanded', 'false');
    expectClosed();
    expect(hamburger()).toHaveFocus();
    expect(document.body).not.toHaveClass('overflow-hidden');
  });

  it('closes when the pushed page is tapped', async () => {
    renderShell();
    await openMenu();
    await userEvent.click(screen.getByTestId('app-nav-backdrop'));
    expect(hamburger()).toHaveAttribute('aria-expanded', 'false');
    expectClosed();
  });

  it('closes on Escape', async () => {
    renderShell();
    await openMenu();
    await userEvent.keyboard('{Escape}');
    expect(hamburger()).toHaveAttribute('aria-expanded', 'false');
    expectClosed();
    expect(hamburger()).toHaveFocus();
  });

  it('closes when a nav link is clicked', async () => {
    renderShell();
    await openMenu();
    await userEvent.click(groupToggle('Instructors'));
    await userEvent.click(screen.getByRole('link', { name: 'Instructors' }));
    expect(screen.getByText('Instructors page')).toBeInTheDocument();
    expect(hamburger()).toHaveAttribute('aria-expanded', 'false');
    expectClosed();
  });

  it('closes and releases the scroll lock when the route changes elsewhere', async () => {
    renderShell();
    await openMenu();
    act(() => navigate('/admin/instructors'));
    expect(screen.getByText('Instructors page')).toBeInTheDocument();
    expect(hamburger()).toHaveAttribute('aria-expanded', 'false');
    expectClosed();
    expect(document.body).not.toHaveClass('overflow-hidden');
  });

  it('keeps the desktop sidebar classes whether or not the menu is open', async () => {
    renderShell();
    const desktop = [
      'lg:sticky',
      'lg:top-0',
      'lg:h-screen',
      'lg:z-20',
      'lg:visible',
      'lg:translate-x-0',
    ];
    expect(menu()).toHaveClass(...desktop);
    expect(mainColumn()).toHaveClass('lg:transform-none');
    await openMenu();
    expect(menu()).toHaveClass(...desktop);
    expect(mainColumn()).toHaveClass('lg:transform-none');
  });
});

describe('AppShell sidebar layout', () => {
  it('pins the sidebar to the viewport and keeps Sign out outside the scrolling nav', () => {
    renderShell();
    expect(menu()).toHaveClass('lg:sticky', 'lg:top-0', 'lg:h-screen');
    const nav = within(menu()).getByRole('navigation');
    expect(nav).toHaveClass('min-h-0', 'flex-1', 'overflow-y-auto');
    const signOut = within(menu()).getByRole('button', { name: 'Sign out' });
    expect(nav).not.toContainElement(signOut);
  });
});

const ADMIN_GROUPS: [string, [string, string][]][] = [
  [
    'Booking',
    [
      ['Book a lesson', '/admin/booking'],
      ['Classes', '/admin/classes'],
      ['Customers', '/admin/customers'],
      ['Lesson types', '/admin/lesson-types'],
      ['Import history', '/admin/import-history'],
    ],
  ],
  [
    'Instructors',
    [
      ['Instructors', '/admin/instructors'],
      ['Document review', '/admin/document-review'],
      ['Payroll', '/admin/payroll'],
      ['Lesson insurance', '/admin/insurance'],
    ],
  ],
  [
    'Documents',
    [
      ['Documents', '/admin/documents'],
      ['Signing forms', '/admin/signing-forms'],
      ['Signatures', '/admin/signatures'],
    ],
  ],
  [
    'Website',
    [
      ['Pages', '/admin/pages'],
      ['Shopify sync', '/admin/shopify-sync'],
    ],
  ],
  [
    'Settings',
    [
      ['Reference data', '/admin/reference'],
      ['Google Calendar', '/admin/settings/google'],
      ['API tokens', '/admin/settings/api-tokens'],
    ],
  ],
];

function expectedLinks(group: string) {
  return ADMIN_GROUPS.find(([name]) => name === group)?.[1];
}

function groupToggle(name: string) {
  return within(menu()).getByRole('button', { name });
}

function expandedGroups() {
  return within(menu())
    .getAllByRole('button', { expanded: true })
    .map((button) => button.textContent?.replace(/\d+$/, ''));
}

function linksIn(group: string) {
  return within(screen.getByRole('group', { name: group }))
    .getAllByRole('link')
    .map((link) => [link.textContent, link.getAttribute('href')]);
}

describe('AppShell admin nav', () => {
  it('shows Dashboard first, then the groups with Booking leading', () => {
    renderShell();
    const nav = within(menu()).getByRole('navigation');
    expect(within(nav).getAllByRole('link')[0]).toHaveAttribute(
      'href',
      '/admin',
    );
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute(
      'href',
      '/admin',
    );
    expect(
      within(nav)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-controls')),
    ).toEqual([
      'admin-nav-booking',
      'admin-nav-instructors',
      'admin-nav-documents',
      'admin-nav-website',
      'admin-nav-settings',
      'admin-nav-reports',
    ]);
  });

  it('opens Booking and keeps the other groups collapsed on the dashboard', () => {
    renderShell();
    expect(expandedGroups()).toEqual(['Booking']);
    expect(linksIn('Booking')).toEqual(expectedLinks('Booking'));
    expect(screen.queryByRole('link', { name: 'Payroll' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'API tokens' })).toBeNull();
  });

  it('reaches every admin link through its group, in group order', async () => {
    renderShell();
    for (const [group, links] of ADMIN_GROUPS.slice(1)) {
      await userEvent.click(groupToggle(group));
      expect(groupToggle(group)).toHaveAttribute('aria-expanded', 'true');
      expect(linksIn(group)).toEqual(links);
    }
    expect(within(menu()).getAllByRole('link')).toHaveLength(18);
  });

  it('shows how many links each group holds', () => {
    renderShell();
    expect(groupToggle('Booking')).toHaveTextContent('Booking5');
    expect(groupToggle('Instructors')).toHaveTextContent('Instructors4');
    expect(groupToggle('Website')).toHaveTextContent('Website2');
  });

  it('collapses a group again from its header', async () => {
    renderShell();
    await userEvent.click(groupToggle('Booking'));
    expect(groupToggle('Booking')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link', { name: 'Book a lesson' })).toBeNull();
  });

  it('expands the group holding the current page', () => {
    renderShell('/admin/signatures');
    expect(expandedGroups()).toEqual(['Booking', 'Documents']);
    expect(screen.getByRole('link', { name: 'Signatures' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('expands Instructors on an instructor detail page', () => {
    renderShell('/admin/instructors/abc');
    expect(groupToggle('Instructors')).toHaveAttribute('aria-expanded', 'true');
  });

  it('opens the group of a page reached from elsewhere, even after it was collapsed', async () => {
    localStorage.setItem(
      'ssms.adminNav.groups.v1',
      JSON.stringify({ settings: false }),
    );
    renderShell();
    act(() => navigate('/admin/settings/google'));
    expect(groupToggle('Settings')).toHaveAttribute('aria-expanded', 'true');
    expect(
      screen.getByRole('link', { name: 'Google Calendar' }),
    ).toHaveAttribute('aria-current', 'page');
  });

  it('toggles a group with Enter and Space and keeps focus on its header', async () => {
    renderShell();
    groupToggle('Website').focus();
    await userEvent.keyboard('{Enter}');
    expect(groupToggle('Website')).toHaveAttribute('aria-expanded', 'true');
    expect(groupToggle('Website')).toHaveFocus();
    await userEvent.keyboard(' ');
    expect(groupToggle('Website')).toHaveAttribute('aria-expanded', 'false');
    expect(groupToggle('Website')).toHaveFocus();
  });

  it('moves focus to the header when collapsing a group that holds the focused link', () => {
    renderShell();
    screen.getByRole('link', { name: 'Book a lesson' }).focus();
    fireEvent.click(groupToggle('Booking'));
    expect(groupToggle('Booking')).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(groupToggle('Booking'));
  });

  it('leaves focus alone when collapsing a group that does not hold it', () => {
    renderShell('/admin/signatures');
    const signatures = screen.getByRole('link', { name: 'Signatures' });
    signatures.focus();
    fireEvent.click(groupToggle('Booking'));
    expect(groupToggle('Booking')).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(signatures);
  });

  it('remembers which groups were opened and closed in this browser', async () => {
    const { unmount } = renderShell();
    await userEvent.click(groupToggle('Booking'));
    await userEvent.click(groupToggle('Website'));
    unmount();
    renderShell();
    expect(expandedGroups()).toEqual(['Website']);
  });

  it('falls back to the default groups when the saved state is unreadable', () => {
    localStorage.setItem('ssms.adminNav.groups.v1', '{not json');
    renderShell();
    expect(expandedGroups()).toEqual(['Booking']);
  });

  it('shows the same groups in the mobile menu and keeps it open while toggling', async () => {
    renderShell();
    await openMenu();
    await userEvent.click(groupToggle('Documents'));
    expect(hamburger()).toHaveAttribute('aria-expanded', 'true');
    expect(linksIn('Documents')).toEqual(expectedLinks('Documents'));
    await userEvent.click(screen.getByRole('link', { name: 'Signing forms' }));
    expect(hamburger()).toHaveAttribute('aria-expanded', 'false');
  });

  it('lists Bug reports in the Reports group, last', () => {
    renderShell('/admin/bug-reports');
    const toggles = within(menu()).getAllByRole('button', { expanded: true });
    expect(toggles.at(-1)).toHaveAccessibleName('Reports');
    expect(
      within(screen.getByRole('group', { name: 'Reports' })).getByRole('link', {
        name: 'Bug reports',
      }),
    ).toHaveAttribute('href', '/admin/bug-reports');
  });

  it('names the groups in Chinese', () => {
    localStorage.setItem('ssms.locale', 'zh-CN');
    renderShell();
    expect(
      within(menu())
        .getAllByRole('button', { name: /./ })
        .filter((button) => button.hasAttribute('aria-controls'))
        .map((button) => button.textContent?.replace(/\d+$/, '')),
    ).toEqual(['预约', '教练', '文件与签署', '网站', '设置', '报告']);
  });

  it('labels Document review and Lesson insurance in Chinese', async () => {
    localStorage.setItem('ssms.locale', 'zh-CN');
    renderShell();
    await userEvent.click(groupToggle('教练'));
    expect(screen.getByRole('link', { name: '资料审核' })).toHaveAttribute(
      'href',
      '/admin/document-review',
    );
    expect(screen.getByRole('link', { name: '私课保险' })).toHaveAttribute(
      'href',
      '/admin/insurance',
    );
  });

  it('does not link to Lesson products or Calendar matching', () => {
    renderShell();
    expect(
      screen.queryByRole('link', { name: 'Lesson products' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Calendar matching' }),
    ).not.toBeInTheDocument();
  });
});

const ONBOARDED: Partial<DocumentsMockState> = {
  assignments: [
    fakeAssignment({ templateId: 'tpl-handbook', status: 'completed' }),
  ],
  meCerts: [],
};

describe('AppShell instructor nav', () => {
  function renderInstructorShell(
    meApprovalStatus: 'approved' | 'pending' | 'rejected',
    overrides: Partial<DocumentsMockState> = ONBOARDED,
  ) {
    session.isAdmin = false;
    server.use(
      ...documentsHandlers(
        createDocumentsState({ meApprovalStatus, ...overrides }),
      ),
    );
    renderWithProviders(
      <Routes>
        <Route element={<AppShell />}>
          <Route path="/profile" element={<p>Profile page</p>} />
        </Route>
      </Routes>,
      { route: '/profile' },
    );
  }

  it('shows a lock on Onboarding while the profile is pending approval', async () => {
    renderInstructorShell('pending');
    expect(
      await screen.findByRole('link', {
        name: 'Onboarding Locked until your profile is approved',
      }),
    ).toHaveAttribute('href', '/onboarding');
  });

  it('keeps the lock on Onboarding for a rejected instructor', async () => {
    renderInstructorShell('rejected');
    expect(
      await screen.findByRole('link', {
        name: 'Onboarding Locked until your profile is approved',
      }),
    ).toBeInTheDocument();
  });

  it('lists Lessons & pay right after Onboarding', async () => {
    renderInstructorShell('approved');
    await screen.findByRole('link', { name: 'Lessons & pay' });
    const links = within(
      screen.getByRole('navigation', { name: 'Instructor' }),
    ).getAllByRole('link');
    expect(links.map((l) => l.getAttribute('href'))).toEqual([
      '/profile',
      '/onboarding',
      '/insurance',
      '/lessons',
      '/students',
      '/settings',
    ]);
    const lessons = screen.getByRole('link', { name: 'Lessons & pay' });
    await waitFor(() => expect(lessons.querySelector('svg')).toBeNull());
  });

  it('locks Lessons & pay while the profile is pending approval', async () => {
    renderInstructorShell('pending');
    expect(
      await screen.findByRole('link', {
        name: 'Lessons & pay Locked until your profile is approved',
      }),
    ).toHaveAttribute('href', '/lessons');
  });

  it('locks My students and waivers until the profile is approved', async () => {
    renderInstructorShell('pending');
    expect(
      await screen.findByRole('link', {
        name: 'My students and waivers Locked until your profile is approved',
      }),
    ).toHaveAttribute('href', '/students');
  });

  it('keeps My students and waivers locked once approved, until onboarding is done', async () => {
    renderInstructorShell('approved', {});
    expect(
      await screen.findByRole('link', {
        name: 'My students and waivers Locked until you finish onboarding',
      }),
    ).toHaveAttribute('href', '/students');
  });

  it('unlocks My students and waivers once onboarding is complete', async () => {
    renderInstructorShell('approved');
    const link = await screen.findByRole('link', {
      name: 'My students and waivers',
    });
    await waitFor(() => expect(link.querySelector('svg')).toBeNull());
  });

  it('locks My students and waivers for a non-affiliated person until onboarding is done', async () => {
    server.use(
      http.get(`${API}/me/instructor`, () =>
        HttpResponse.json({ ...fakeProfile, instructorType: 'non_affiliated' }),
      ),
    );
    renderInstructorShell('approved', {});
    expect(
      await screen.findByRole('link', {
        name: 'My students and waivers Locked until you finish onboarding',
      }),
    ).toHaveAttribute('href', '/students');
  });

  it('says why My students and waivers is locked in Chinese', async () => {
    localStorage.setItem('ssms.locale', 'zh-CN');
    renderInstructorShell('approved', {});
    expect(
      await screen.findByRole('link', {
        name: '我的学员与免责声明 完成入职资料后解锁',
      }),
    ).toHaveAttribute('href', '/students');
  });

  it('shows Lessons & pay without a lock for a rejected instructor', async () => {
    renderInstructorShell('rejected');
    await screen.findByRole('link', {
      name: 'Onboarding Locked until your profile is approved',
    });
    const lessons = screen.getByRole('link', { name: 'Lessons & pay' });
    expect(lessons).toHaveAttribute('href', '/lessons');
    expect(lessons.querySelector('svg')).toBeNull();
  });

  it('labels Lessons & pay in Chinese', async () => {
    localStorage.setItem('ssms.locale', 'zh-CN');
    renderInstructorShell('approved');
    expect(
      await screen.findByRole('link', { name: '课程与工资' }),
    ).toHaveAttribute('href', '/lessons');
  });

  it('locks Lesson insurance while pending or rejected', async () => {
    renderInstructorShell('pending');
    expect(
      await screen.findByRole('link', {
        name: 'Lesson insurance Locked until your profile is approved',
      }),
    ).toHaveAttribute('href', '/insurance');
  });

  it('keeps the insurance lock for a rejected instructor', async () => {
    renderInstructorShell('rejected');
    expect(
      await screen.findByRole('link', {
        name: 'Lesson insurance Locked until your profile is approved',
      }),
    ).toHaveAttribute('href', '/insurance');
  });

  it('shows a plain insurance link once approved, in Chinese too', async () => {
    localStorage.setItem('ssms.locale', 'zh-CN');
    renderInstructorShell('approved');
    const link = screen.getByRole('link', { name: '私课投保' });
    expect(link).toHaveAttribute('href', '/insurance');
    await waitFor(() => expect(link.querySelector('svg')).toBeNull());
  });

  it('locks Lessons & pay and insurance for an approved instructor until onboarding is complete', async () => {
    renderInstructorShell('approved', {});
    expect(
      await screen.findByRole('link', {
        name: 'Lessons & pay Locked until you finish onboarding',
      }),
    ).toHaveAttribute('href', '/lessons');
    expect(
      screen.getByRole('link', {
        name: 'Lesson insurance Locked until you finish onboarding',
      }),
    ).toHaveAttribute('href', '/insurance');
    expect(screen.getByRole('link', { name: 'Onboarding' })).toHaveAttribute(
      'href',
      '/onboarding',
    );
  });

  it('says why Lessons & pay and insurance are locked in Chinese', async () => {
    localStorage.setItem('ssms.locale', 'zh-CN');
    renderInstructorShell('approved', {});
    expect(
      await screen.findByRole('link', {
        name: '课程与工资 完成入职资料后解锁',
      }),
    ).toHaveAttribute('href', '/lessons');
    expect(
      screen.getByRole('link', {
        name: '私课投保 完成入职资料后解锁',
      }),
    ).toHaveAttribute('href', '/insurance');
  });

  it('shows a plain Onboarding link once approved', async () => {
    renderInstructorShell('approved');
    const link = screen.getByRole('link', { name: 'Onboarding' });
    await waitFor(() => expect(link.querySelector('svg')).toBeNull());
    expect(
      screen.queryByText('Locked until your profile is approved'),
    ).not.toBeInTheDocument();
  });

  it('shows no Lessons & pay to a non-affiliated instructor, even while the profile loads', async () => {
    let releaseProfile = () => {};
    const profileReady = new Promise<void>((resolve) => {
      releaseProfile = resolve;
    });
    server.use(
      http.get(`${API}/me/instructor`, async () => {
        await profileReady;
        return HttpResponse.json({
          ...fakeProfile,
          instructorType: 'non_affiliated',
        });
      }),
    );
    renderInstructorShell('approved');
    await screen.findByRole('link', { name: 'Onboarding' });
    const nav = screen.getByRole('navigation', { name: 'Instructor' });
    expect(
      within(nav).queryByRole('link', { name: /Lessons & pay/ }),
    ).not.toBeInTheDocument();

    releaseProfile();
    await waitFor(() =>
      expect(
        within(nav)
          .getAllByRole('link')
          .map((l) => l.getAttribute('href')),
      ).toEqual([
        '/profile',
        '/onboarding',
        '/insurance',
        '/students',
        '/settings',
      ]),
    );
  });

  it('updates the tabs when a refetch brings a type changed by an admin', async () => {
    let instructorType = 'affiliated';
    server.use(
      http.get(`${API}/me/instructor`, () =>
        HttpResponse.json({ ...fakeProfile, instructorType }),
      ),
    );
    renderInstructorShell('approved');
    const nav = screen.getByRole('navigation', { name: 'Instructor' });
    expect(
      await within(nav).findByRole('link', { name: 'Lessons & pay' }),
    ).toBeInTheDocument();

    instructorType = 'non_affiliated';
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitFor(() =>
      expect(
        within(nav).queryByRole('link', { name: /Lessons & pay/ }),
      ).not.toBeInTheDocument(),
    );

    instructorType = 'affiliated';
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    expect(
      await within(nav).findByRole('link', { name: 'Lessons & pay' }),
    ).toBeInTheDocument();
    act(() => focusManager.setFocused(undefined));
  });

  it('treats a profile without a type as one of ours', async () => {
    server.use(
      http.get(`${API}/me/instructor`, () =>
        HttpResponse.json({ ...fakeProfile, instructorType: undefined }),
      ),
    );
    renderInstructorShell('approved');
    expect(
      await screen.findByRole('link', { name: 'Lessons & pay' }),
    ).toHaveAttribute('href', '/lessons');
  });
});

describe('AppShell after an admin changes the type', () => {
  let instructorType: 'affiliated' | 'non_affiliated';
  let profileCalls: number;
  let lessonCalls: number;

  function LessonsProbe() {
    const lessons = useMutation({
      mutationFn: () => api('/me/lessons'),
    });
    return (
      <button type="button" onClick={() => lessons.mutate()}>
        Load lessons
      </button>
    );
  }

  function LessonsQueryProbe() {
    const [enabled, setEnabled] = useState(false);
    useQuery({
      queryKey: ['me', 'lessons'],
      queryFn: () => api('/me/lessons'),
      enabled,
    });
    return (
      <button type="button" onClick={() => setEnabled(true)}>
        Open lessons
      </button>
    );
  }

  function renderSwitchedShell(start: 'affiliated' | 'non_affiliated') {
    session.isAdmin = false;
    instructorType = start;
    profileCalls = 0;
    lessonCalls = 0;
    server.use(
      ...documentsHandlers(
        createDocumentsState({ meApprovalStatus: 'approved', ...ONBOARDED }),
      ),
      http.get(`${API}/me/instructor`, () => {
        profileCalls += 1;
        return HttpResponse.json({ ...fakeProfile, instructorType });
      }),
      http.get(`${API}/me/lessons`, () => {
        lessonCalls += 1;
        return HttpResponse.json(
          {
            statusCode: 403,
            message:
              'Lessons and pay are only for instructors who teach for the school',
            reason: 'non_affiliated',
          },
          { status: 403 },
        );
      }),
    );
    renderWithProviders(
      <>
        <CaptureNavigate />
        <Routes>
          <Route element={<AppShell />}>
            <Route
              path="/profile"
              element={
                <>
                  <LessonsProbe />
                  <LessonsQueryProbe />
                </>
              }
            />
            <Route path="/onboarding" element={<p>Onboarding page</p>} />
          </Route>
        </Routes>
      </>,
      { route: '/profile' },
    );
    return screen.getByRole('navigation', { name: 'Instructor' });
  }

  const lessonsTab = (nav: HTMLElement) =>
    within(nav).queryByRole('link', { name: /Lessons & pay/ });

  it('refetches the profile once when a query is refused as non-affiliated, and drops Lessons & pay', async () => {
    const nav = renderSwitchedShell('affiliated');
    await waitFor(() => expect(lessonsTab(nav)).toBeInTheDocument());
    expect(profileCalls).toBe(1);

    instructorType = 'non_affiliated';
    await userEvent.click(screen.getByRole('button', { name: 'Open lessons' }));

    await waitFor(() => expect(lessonsTab(nav)).not.toBeInTheDocument());
    expect(profileCalls).toBe(2);
    expect(lessonCalls).toBe(1);
  });

  it('refetches the profile once when an action is refused as non-affiliated', async () => {
    const nav = renderSwitchedShell('affiliated');
    await waitFor(() => expect(lessonsTab(nav)).toBeInTheDocument());

    instructorType = 'non_affiliated';
    await userEvent.click(screen.getByRole('button', { name: 'Load lessons' }));

    await waitFor(() => expect(lessonsTab(nav)).not.toBeInTheDocument());
    expect(profileCalls).toBe(2);
  });

  it('does not loop when the refetched profile still says affiliated', async () => {
    const nav = renderSwitchedShell('affiliated');
    await waitFor(() => expect(lessonsTab(nav)).toBeInTheDocument());

    await userEvent.click(screen.getByRole('button', { name: 'Open lessons' }));
    await waitFor(() => expect(profileCalls).toBe(2));
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(profileCalls).toBe(2);
    expect(lessonCalls).toBe(1);
    expect(lessonsTab(nav)).toBeInTheDocument();
  });

  it('brings Lessons & pay back on the next page once an admin switches them back', async () => {
    const nav = renderSwitchedShell('non_affiliated');
    await waitFor(() => expect(profileCalls).toBe(1));
    await screen.findByRole('link', { name: 'Onboarding' });
    expect(lessonsTab(nav)).not.toBeInTheDocument();

    instructorType = 'affiliated';
    act(() => navigate('/onboarding'));

    await waitFor(() => expect(lessonsTab(nav)).toBeInTheDocument());
    expect(profileCalls).toBe(2);
    expect(lessonCalls).toBe(0);
  });
});

describe('AppShell my instructor pages', () => {
  const OWN_EMAIL = 'Coach+Snow@Example.com';
  let requests: URL[];

  function trackRequests({ request }: { request: Request }) {
    requests.push(new URL(request.url));
  }

  beforeEach(() => {
    requests = [];
    server.events.on('request:start', trackRequests);
    session.user = { id: 'auth-coach', email: OWN_EMAIL };
  });

  afterEach(() => {
    server.events.removeListener('request:start', trackRequests);
  });

  function meRequests() {
    return requests
      .map((url) => url.pathname)
      .filter((path) => path.startsWith('/me/'));
  }

  function ownRecord(authUserId = 'auth-coach') {
    return {
      ...fakeAdminList[0]!,
      id: 'inst-coach',
      authUserId,
      email: OWN_EMAIL.toLowerCase(),
    };
  }

  function serveAdminList(rows: ReturnType<typeof ownRecord>[]) {
    server.use(
      http.get(`${API}/admin/instructors`, () => HttpResponse.json(rows)),
    );
  }

  function serveChecklist(
    meApprovalStatus: 'approved' | 'pending' | 'rejected',
    overrides: Partial<DocumentsMockState> = ONBOARDED,
  ) {
    server.use(
      ...documentsHandlers(
        createDocumentsState({ meApprovalStatus, ...overrides }),
      ),
    );
  }

  function renderAt(route: string) {
    return renderWithProviders(
      <Routes>
        <Route element={<AppShell />}>
          <Route path="*" element={<p>Some page</p>} />
        </Route>
      </Routes>,
      { route },
    );
  }

  function myGroupToggle(name = 'My instructor pages') {
    return within(menu()).findByRole('button', { name });
  }

  function linkSummary(container: HTMLElement) {
    return within(container)
      .getAllByRole('link')
      .map((link) => [link.textContent, link.getAttribute('href')]);
  }

  const APPROVAL_LOCK = 'Locked until your profile is approved';
  const ONBOARDING_LOCK = 'Locked until you finish onboarding';

  const STATES: [
    string,
    'approved' | 'pending' | 'rejected',
    Partial<DocumentsMockState>,
    [string, string][],
  ][] = [
    [
      'pending',
      'pending',
      ONBOARDED,
      [
        ['My profile', '/profile'],
        [`Onboarding ${APPROVAL_LOCK}`, '/onboarding'],
        [`Lesson insurance ${APPROVAL_LOCK}`, '/insurance'],
        [`Lessons & pay ${APPROVAL_LOCK}`, '/lessons'],
        [`My students and waivers ${APPROVAL_LOCK}`, '/students'],
        ['Settings', '/settings'],
      ],
    ],
    [
      'approved and onboarded',
      'approved',
      ONBOARDED,
      [
        ['My profile', '/profile'],
        ['Onboarding', '/onboarding'],
        ['Lesson insurance', '/insurance'],
        ['Lessons & pay', '/lessons'],
        ['My students and waivers', '/students'],
        ['Settings', '/settings'],
      ],
    ],
    [
      'approved with onboarding unfinished',
      'approved',
      { meCerts: [] },
      [
        ['My profile', '/profile'],
        ['Onboarding', '/onboarding'],
        [`Lesson insurance ${ONBOARDING_LOCK}`, '/insurance'],
        [`Lessons & pay ${ONBOARDING_LOCK}`, '/lessons'],
        [`My students and waivers ${ONBOARDING_LOCK}`, '/students'],
        ['Settings', '/settings'],
      ],
    ],
    ...(['rejected', 'deactivated'] as const).map(
      (label): (typeof STATES)[number] => [
        label,
        label === 'rejected' ? 'rejected' : 'approved',
        { ...ONBOARDED, meIsActive: label !== 'deactivated' },
        [
          ['My profile', '/profile'],
          [`Onboarding ${APPROVAL_LOCK}`, '/onboarding'],
          [`Lesson insurance ${APPROVAL_LOCK}`, '/insurance'],
          ['Lessons & pay', '/lessons'],
          [`My students and waivers ${APPROVAL_LOCK}`, '/students'],
          ['Settings', '/settings'],
        ],
      ],
    ),
  ];

  it.each(STATES)(
    'shows the instructor links, order and locks when %s',
    async (_label, status, overrides, expected) => {
      serveAdminList([ownRecord()]);
      serveChecklist(status, overrides);
      renderAt('/admin');
      await userEvent.click(await myGroupToggle());
      await waitFor(() =>
        expect(
          linkSummary(
            screen.getByRole('group', { name: 'My instructor pages' }),
          ),
        ).toEqual(expected),
      );
    },
  );

  it.each(STATES)(
    'matches what a plain instructor sees when %s',
    async (_label, status, overrides, expected) => {
      session.isAdmin = false;
      serveChecklist(status, overrides);
      renderAt('/settings');
      await waitFor(() =>
        expect(
          linkSummary(screen.getByRole('navigation', { name: 'Instructor' })),
        ).toEqual(expected),
      );
    },
  );

  it('puts the group after the admin groups and keeps it closed on the dashboard', async () => {
    serveAdminList([ownRecord()]);
    serveChecklist('approved');
    renderAt('/admin');
    expect(await myGroupToggle()).toHaveAttribute('aria-expanded', 'false');
    expect(
      within(menu())
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-controls'))
        .filter(Boolean),
    ).toEqual([
      'admin-nav-booking',
      'admin-nav-instructors',
      'admin-nav-documents',
      'admin-nav-website',
      'admin-nav-settings',
      'admin-nav-reports',
      'admin-nav-my-instructor-pages',
    ]);
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute(
      'href',
      '/admin',
    );
  });

  it('opens on its own when one of its pages is active', async () => {
    serveAdminList([ownRecord()]);
    serveChecklist('approved');
    renderAt('/profile/edit');
    expect(await myGroupToggle()).toHaveAttribute('aria-expanded', 'true');
    expect(
      within(
        screen.getByRole('group', { name: 'My instructor pages' }),
      ).getByRole('link', { name: 'My profile' }),
    ).toHaveAttribute('aria-current', 'page');
  });

  it('searches the admin list by the full email and matches on the auth user', async () => {
    serveAdminList([
      { ...ownRecord('auth-someone-else'), id: 'inst-other' },
      ownRecord(),
    ]);
    serveChecklist('approved');
    renderAt('/admin');
    await myGroupToggle();
    const search = requests.find(
      (url) => url.pathname === '/admin/instructors',
    );
    expect(search?.searchParams.get('q')).toBe(OWN_EMAIL);
    expect([...(search?.searchParams.keys() ?? [])]).toEqual(['q']);
  });

  it('names the group in Chinese', async () => {
    localStorage.setItem('ssms.locale', 'zh-CN');
    serveAdminList([ownRecord()]);
    serveChecklist('approved');
    renderAt('/profile');
    await myGroupToggle('我的教练页面');
    expect(
      within(screen.getByRole('group', { name: '我的教练页面' }))
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual([
      '我的资料',
      '入职资料',
      '私课投保',
      '课程与工资',
      '我的学员与免责声明',
      '设置',
    ]);
  });

  it('shows the group in the mobile menu and closes the menu after a pick', async () => {
    serveAdminList([ownRecord()]);
    serveChecklist('approved');
    renderAt('/admin');
    await openMenu();
    await userEvent.click(await myGroupToggle());
    expect(hamburger()).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(
      within(
        screen.getByRole('group', { name: 'My instructor pages' }),
      ).getByRole('link', { name: 'My profile' }),
    );
    expect(hamburger()).toHaveAttribute('aria-expanded', 'false');
  });

  it('shows no group and calls no /me endpoint for an admin without a record', async () => {
    serveAdminList([ownRecord('auth-someone-else')]);
    renderAt('/admin');
    await waitFor(() =>
      expect(requests.map((url) => url.pathname)).toContain(
        '/admin/instructors',
      ),
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(
      within(menu()).queryByRole('button', { name: 'My instructor pages' }),
    ).toBeNull();
    expect(meRequests()).toEqual([]);
  });

  it.each(['/admin', '/profile', '/lessons', '/students'])(
    'sends no /me request for an admin without a record who opens %s',
    async (route) => {
      serveAdminList([ownRecord('auth-someone-else')]);
      renderWithProviders(
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/admin" element={<p>Dashboard page</p>} />
            <Route
              element={
                <RequireOwnInstructorRecord>
                  <Outlet />
                </RequireOwnInstructorRecord>
              }
            >
              <Route path="/profile" element={<p>Profile page</p>} />
              <Route
                path="/lessons"
                element={
                  <AffiliatedOnly>
                    <p>Lessons page</p>
                  </AffiliatedOnly>
                }
              />
              <Route path="/students" element={<p>Students page</p>} />
            </Route>
          </Route>
        </Routes>,
        { route },
      );
      expect(await screen.findByText('Dashboard page')).toBeInTheDocument();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(
        within(menu()).queryByRole('button', { name: 'My instructor pages' }),
      ).toBeNull();
      expect(meRequests()).toEqual([]);
    },
  );

  it('gives an admin who is a non-affiliated instructor their tabs without Lessons & pay', async () => {
    serveAdminList([{ ...ownRecord(), instructorType: 'non_affiliated' }]);
    serveChecklist('approved');
    server.use(
      http.get(`${API}/me/instructor`, () =>
        HttpResponse.json({ ...fakeProfile, instructorType: 'non_affiliated' }),
      ),
    );
    renderAt('/profile');
    expect(await myGroupToggle()).toHaveAttribute('aria-expanded', 'true');
    await waitFor(() => expect(meRequests()).toContain('/me/instructor'));
    await waitFor(() =>
      expect(
        linkSummary(screen.getByRole('group', { name: 'My instructor pages' })),
      ).toEqual([
        ['My profile', '/profile'],
        ['Onboarding', '/onboarding'],
        ['Lesson insurance', '/insurance'],
        ['My students and waivers', '/students'],
        ['Settings', '/settings'],
      ]),
    );
    expect(
      within(menu()).queryByRole('link', { name: /Lessons & pay/ }),
    ).toBeNull();
  });

  it('calls no /me endpoint while the record is still being looked up', async () => {
    server.use(
      http.get(`${API}/admin/instructors`, () => new Promise(() => {})),
    );
    renderAt('/profile');
    await waitFor(() =>
      expect(requests.map((url) => url.pathname)).toContain(
        '/admin/instructors',
      ),
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(meRequests()).toEqual([]);
  });

  it('leaves a plain instructor on the instructor nav without an admin lookup', async () => {
    session.isAdmin = false;
    serveChecklist('approved');
    renderAt('/profile');
    expect(
      await screen.findByRole('navigation', { name: 'Instructor' }),
    ).toBeInTheDocument();
    await waitFor(() => expect(meRequests()).toContain('/me/documents'));
    expect(
      requests.filter((url) => url.pathname.startsWith('/admin/')),
    ).toEqual([]);
    expect(
      within(menu()).queryByRole('button', { name: 'My instructor pages' }),
    ).toBeNull();
  });

  it('adds the group once a session refresh promotes the instructor to admin', async () => {
    session.isAdmin = false;
    serveAdminList([ownRecord()]);
    serveChecklist('approved');
    const view = renderAt('/profile');
    expect(
      screen.getByRole('navigation', { name: 'Instructor' }),
    ).toBeInTheDocument();

    session.isAdmin = true;
    view.rerender(
      <Routes>
        <Route element={<AppShell />}>
          <Route path="*" element={<p>Some page</p>} />
        </Route>
      </Routes>,
    );

    expect(
      screen.getByRole('navigation', { name: 'Admin' }),
    ).toBeInTheDocument();
    expect(await myGroupToggle()).toHaveAttribute('aria-expanded', 'true');
    expect(
      linkSummary(screen.getByRole('group', { name: 'My instructor pages' })),
    ).toHaveLength(6);
  });
});
