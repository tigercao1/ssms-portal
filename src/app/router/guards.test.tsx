import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Outlet, Route, Routes } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { RequireOwnInstructorRecord } from './guards';
import { renderWithProviders } from '@/test/render';
import { fakeAdminList, fakeProfile, server } from '@/test/msw';
import { ProfileViewPage } from '@/features/instructor/ProfileViewPage';
import { EditProfilePage } from '@/features/instructor/EditProfilePage';
import { SettingsPage } from '@/features/instructor/SettingsPage';

const API = 'http://localhost:3000';

const session = vi.hoisted(() => ({
  isAdmin: true,
  user: { id: 'auth-coach', email: 'coach@example.com' },
}));

vi.mock('@/auth/SessionProvider', () => ({
  useSession: () => ({
    isAdmin: session.isAdmin,
    user: session.user,
    loading: false,
    signOut: vi.fn(),
  }),
}));

let requests: URL[];

function trackRequests({ request }: { request: Request }) {
  requests.push(new URL(request.url));
}

beforeEach(() => {
  session.isAdmin = true;
  requests = [];
  server.events.on('request:start', trackRequests);
});

afterEach(() => {
  server.events.removeListener('request:start', trackRequests);
});

function meRequests() {
  return requests
    .map((url) => url.pathname)
    .filter((path) => path.startsWith('/me/'));
}

function serveAdminList(authUserIds: string[]) {
  server.use(
    http.get(`${API}/admin/instructors`, () =>
      HttpResponse.json(
        authUserIds.map((authUserId, i) => ({
          ...fakeAdminList[0]!,
          id: `inst-${i}`,
          authUserId,
          email: session.user.email,
        })),
      ),
    ),
  );
}

function renderRoutes(route: string) {
  return renderWithProviders(
    <Routes>
      <Route path="/admin" element={<p>Dashboard page</p>} />
      <Route
        element={
          <RequireOwnInstructorRecord>
            <Outlet />
          </RequireOwnInstructorRecord>
        }
      >
        <Route path="/profile" element={<ProfileViewPage />} />
        <Route path="/profile/edit" element={<EditProfilePage />} />
        <Route path="/onboarding" element={<p>Onboarding page</p>} />
        <Route path="/settings" element={<SettingsPage />} />
      </Route>
    </Routes>,
    { route },
  );
}

async function settle() {
  await waitFor(() =>
    expect(requests.map((url) => url.pathname)).toContain('/admin/instructors'),
  );
  await new Promise((resolve) => setTimeout(resolve, 50));
}

describe('RequireOwnInstructorRecord', () => {
  it.each(['/profile', '/profile/edit', '/onboarding', '/settings'])(
    'sends an admin without a record from %s to /admin without calling /me',
    async (route) => {
      serveAdminList(['auth-someone-else']);
      renderRoutes(route);
      expect(await screen.findByText('Dashboard page')).toBeInTheDocument();
      await settle();
      expect(meRequests()).toEqual([]);
    },
  );

  it('waits for the lookup before loading or redirecting', async () => {
    server.use(
      http.get(`${API}/admin/instructors`, () => new Promise(() => {})),
    );
    renderRoutes('/profile');
    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument();
    await settle();
    expect(screen.queryByText('Dashboard page')).toBeNull();
    expect(meRequests()).toEqual([]);
  });

  it('shows the error state when the lookup fails, without calling /me', async () => {
    server.use(
      http.get(`${API}/admin/instructors`, () =>
        HttpResponse.json({ message: 'boom' }, { status: 500 }),
      ),
    );
    renderRoutes('/profile');
    expect(
      await screen.findByText('Something went wrong.'),
    ).toBeInTheDocument();
    await settle();
    expect(screen.queryByText('Dashboard page')).toBeNull();
    expect(meRequests()).toEqual([]);
  });

  it('lets an admin with a record open and save their own profile', async () => {
    serveAdminList(['auth-someone-else', 'auth-coach']);
    const patches: unknown[] = [];
    server.use(
      http.patch(`${API}/me/instructor`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        patches.push(body);
        return HttpResponse.json({ ...fakeProfile, ...body });
      }),
    );
    renderRoutes('/profile/edit');
    const age = await screen.findByRole('spinbutton', {
      name: /Minimum student age/,
    });
    await userEvent.clear(age);
    await userEvent.type(age, '9');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(patches).toEqual([expect.objectContaining({ minStudentAge: 9 })]),
    );
    expect(
      await screen.findByRole('heading', { name: 'My profile' }),
    ).toBeInTheDocument();
  });

  it('leaves a plain instructor alone, with no admin lookup', async () => {
    session.isAdmin = false;
    renderRoutes('/profile');
    expect(
      await screen.findByRole('heading', { name: 'My profile' }),
    ).toBeInTheDocument();
    expect(
      requests.filter((url) => url.pathname.startsWith('/admin/')),
    ).toEqual([]);
  });
});
