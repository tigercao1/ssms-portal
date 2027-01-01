import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { AppShell } from './AppShell';
import { NotWhileViewingAs } from '@/app/router/guards';
import { renderWithProviders } from '@/test/render';
import { server } from '@/test/msw';
import { setViewAs, type ViewAsState } from '@/lib/viewAs';
import { fakeSession, resetAuth, setSession } from '@/test/supabaseAuth';

vi.mock('@/lib/supabase', () => import('@/test/supabaseAuth'));

const API = 'http://localhost:3000';

vi.mock('@/auth/SessionProvider', () => ({
  useSession: () => ({
    isAdmin: false,
    user: { id: 'auth-admin', email: 'admin@example.com' },
    signOut: vi.fn(),
  }),
}));

const VIEWING: ViewAsState = {
  sessionId: 'sess-1',
  expiresAt: new Date(Date.now() + 24 * 60_000 + 30_000).toISOString(),
  actorUserId: 'auth-admin',
  instructor: {
    id: 'inst-1',
    name: 'Vera Viewed',
    email: 'viewed@example.com',
  },
};

function renderShell(route = '/profile') {
  const navigate = vi.fn();
  renderWithProviders(
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/profile" element={<p>Profile page</p>} />
        <Route
          path="/profile/edit"
          element={
            <NotWhileViewingAs to="/profile">
              <p>Edit page</p>
            </NotWhileViewingAs>
          }
        />
      </Route>
    </Routes>,
    { route, navigate },
  );
  return navigate;
}

beforeEach(() => {
  resetAuth();
  const base = fakeSession('admin@example.com');
  setSession({ ...base, user: { ...base.user, id: 'auth-admin' } });
  server.use(
    http.delete(
      `${API}/admin/view-as/:id`,
      () => new HttpResponse(null, { status: 204 }),
    ),
  );
});
afterEach(() => setViewAs(null));

describe('View as in the app shell', () => {
  it('shows a fixed bar with the person, the time left and Exit, in English', async () => {
    setViewAs(VIEWING);
    const navigate = renderShell();
    const bar = screen.getByRole('region', {
      name: 'Viewing as Vera Viewed (read-only)',
    });
    expect(bar).toHaveClass('fixed', 'top-0');
    expect(
      within(bar).getByText('Viewing as Vera Viewed (read-only)'),
    ).toHaveClass('line-clamp-2', 'break-words');
    expect(within(bar).getByText('25 min left')).toBeInTheDocument();
    expect(
      screen.getByText(
        /Saving, signing, uploading and submitting are turned off/,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('admin@example.com')).toBeNull();
    expect(
      screen.queryByRole('button', { name: /report a problem/i }),
    ).toBeNull();

    await userEvent.click(within(bar).getByRole('button', { name: 'Exit' }));
    expect(navigate).toHaveBeenCalledWith('/admin/instructors/inst-1', {
      viewAsEnded: { reason: 'exit', name: 'Vera Viewed' },
    });
    expect(screen.queryByRole('region', { name: /Viewing as/ })).toBeNull();
  });

  it('has no bar when not viewing', () => {
    renderShell();
    expect(screen.queryByRole('region', { name: /Viewing as/ })).toBeNull();
    expect(screen.getByText('admin@example.com')).toBeInTheDocument();
  });

  it('sends pages that only change things back while viewing', () => {
    setViewAs(VIEWING);
    renderShell('/profile/edit');
    expect(screen.getByText('Profile page')).toBeInTheDocument();
    expect(screen.queryByText('Edit page')).toBeNull();
  });
});
