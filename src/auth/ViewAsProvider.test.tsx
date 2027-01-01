import type { ReactNode } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query';
import type { Session } from '@supabase/supabase-js';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from '@/test/msw';
import { fakeSession, resetAuth, setSession } from '@/test/supabaseAuth';
import { api } from '@/lib/api';
import { getViewAs, setViewAs } from '@/lib/viewAs';
import { SessionProvider, useSession } from './SessionProvider';
import {
  ViewAsProvider,
  useViewAs,
  type ViewAsNavigate,
} from './ViewAsProvider';

vi.mock('@/lib/supabase', () => import('@/test/supabaseAuth'));

const analytics = vi.hoisted(() => ({
  identifyUser: vi.fn(),
  resetUser: vi.fn(),
  track: vi.fn(),
}));
vi.mock('@/lib/analytics', () => analytics);

const API = 'http://localhost:3000';
const INSTRUCTOR_ID = '2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d';
const SESSION_ID = '5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b';

function adminSession(id = 'auth-admin'): Session {
  const base = fakeSession('admin@example.com');
  return {
    ...base,
    user: { ...base.user, id, app_metadata: { role: 'admin' } },
  };
}

interface Seen {
  method: string;
  path: string;
  viewAs: string | null;
}

let seen: Seen[];
let queryClient: QueryClient;
let navigate: ReturnType<typeof vi.fn<ViewAsNavigate>>;
let releaseAdminProfile: (() => void) | null;

function record(request: Request) {
  const url = new URL(request.url);
  seen.push({
    method: request.method,
    path: url.pathname,
    viewAs: request.headers.get('X-View-As'),
  });
}

function started(expiresInMs = 30 * 60_000) {
  return {
    sessionId: SESSION_ID,
    expiresAt: new Date(Date.now() + expiresInMs).toISOString(),
    instructor: {
      id: INSTRUCTOR_ID,
      name: 'Vera Viewed',
      email: 'viewed@example.com',
    },
  };
}

beforeEach(() => {
  resetAuth();
  setViewAs(null);
  sessionStorage.clear();
  seen = [];
  releaseAdminProfile = null;
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  navigate = vi.fn<ViewAsNavigate>();
  server.events.on('request:start', ({ request }) => record(request));
  server.use(
    http.get(`${API}/me/instructor`, async ({ request }) => {
      if (request.headers.get('X-View-As'))
        return HttpResponse.json({ name: 'Viewed' });
      if (releaseAdminProfile === null) {
        await new Promise<void>((resolve) => {
          releaseAdminProfile = resolve;
        });
      }
      return HttpResponse.json({ name: 'Admin' });
    }),
    http.post(`${API}/admin/view-as`, () => HttpResponse.json(started())),
    http.delete(
      `${API}/admin/view-as/:id`,
      () => new HttpResponse(null, { status: 204 }),
    ),
  );
});

afterEach(() => {
  server.events.removeAllListeners('request:start');
  setViewAs(null);
  vi.clearAllMocks();
});

function Probe() {
  const { isAdmin, signOut } = useSession();
  const { viewing, enter, end } = useViewAs();
  const profile = useQuery({
    queryKey: ['me', 'instructor'],
    queryFn: () => api<{ name: string }>('/me/instructor'),
  });
  return (
    <div>
      <p>admin: {String(isAdmin)}</p>
      <p>viewing: {viewing?.instructor.name ?? 'nobody'}</p>
      <p>profile: {profile.data?.name ?? 'none'}</p>
      <button type="button" onClick={() => void enter(INSTRUCTOR_ID)}>
        View as
      </button>
      <button type="button" onClick={() => void end('exit')}>
        Exit
      </button>
      <button type="button" onClick={() => void signOut()}>
        Sign out
      </button>
    </div>
  );
}

function renderProbe() {
  function Providers({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <ViewAsProvider navigate={navigate}>
          <SessionProvider>{children}</SessionProvider>
        </ViewAsProvider>
      </QueryClientProvider>
    );
  }
  return render(<Probe />, { wrapper: Providers });
}

async function enterViewAs() {
  await userEvent.click(screen.getByRole('button', { name: 'View as' }));
  await screen.findByText('viewing: Vera Viewed');
}

describe('ViewAsProvider', () => {
  it('starts as the admin, then reads only as the viewed person, never mixing caches', async () => {
    setSession(adminSession());
    renderProbe();
    await screen.findByText('admin: true');
    await waitFor(() =>
      expect(seen.some((s) => s.path === '/me/instructor')).toBe(true),
    );

    await enterViewAs();
    expect(screen.getByText('admin: false')).toBeInTheDocument();
    expect(navigate).toHaveBeenCalledWith('/profile');
    expect(await screen.findByText('profile: Viewed')).toBeInTheDocument();

    await act(async () => {
      releaseAdminProfile?.();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.getByText('profile: Viewed')).toBeInTheDocument();
    expect(queryClient.getQueryData(['me', 'instructor'])).toEqual({
      name: 'Viewed',
    });

    const post = seen.find((s) => s.method === 'POST');
    expect(post).toEqual({
      method: 'POST',
      path: '/admin/view-as',
      viewAs: null,
    });
    expect(
      seen.filter((s) => s.path === '/me/instructor').map((s) => s.viewAs),
    ).toEqual([null, SESSION_ID]);
    expect(analytics.identifyUser).toHaveBeenCalledTimes(1);
    expect(analytics.identifyUser).toHaveBeenCalledWith('auth-admin', 'admin');
  });

  it('keeps the session in this tab only and ends it on Exit, back on the admin page', async () => {
    setSession(adminSession());
    renderProbe();
    await enterViewAs();
    expect(JSON.parse(sessionStorage.getItem('ssms.viewAs.v1')!)).toMatchObject(
      { sessionId: SESSION_ID, actorUserId: 'auth-admin' },
    );
    expect(localStorage.getItem('ssms.viewAs.v1')).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Exit' }));
    await screen.findByText('viewing: nobody');
    expect(screen.getByText('admin: true')).toBeInTheDocument();
    expect(navigate).toHaveBeenLastCalledWith(
      `/admin/instructors/${INSTRUCTOR_ID}`,
      { viewAsEnded: { reason: 'exit', name: 'Vera Viewed' } },
    );
    await waitFor(() =>
      expect(seen.find((s) => s.method === 'DELETE')).toEqual({
        method: 'DELETE',
        path: `/admin/view-as/${SESSION_ID}`,
        viewAs: null,
      }),
    );
    expect(sessionStorage.getItem('ssms.viewAs.v1')).toBeNull();
    expect(queryClient.getQueryData(['me', 'instructor'])).not.toEqual({
      name: 'Viewed',
    });
  });

  it('exits cleanly to the admin page when the API says the session ended', async () => {
    setSession(adminSession());
    renderProbe();
    await enterViewAs();
    server.use(
      http.get(`${API}/me/documents`, () =>
        HttpResponse.json(
          { statusCode: 403, code: 'view_as_ended', message: 'ended' },
          { status: 403 },
        ),
      ),
    );
    await act(async () => {
      await api('/me/documents').catch(() => undefined);
    });
    await screen.findByText('viewing: nobody');
    expect(navigate).toHaveBeenLastCalledWith(
      `/admin/instructors/${INSTRUCTOR_ID}`,
      { viewAsEnded: { reason: 'ended', name: 'Vera Viewed' } },
    );
  });

  it('does not end on a read-only refusal', async () => {
    setSession(adminSession());
    renderProbe();
    await enterViewAs();
    server.use(
      http.patch(`${API}/me/instructor`, () =>
        HttpResponse.json(
          { statusCode: 403, code: 'view_as_read_only', message: 'no' },
          { status: 403 },
        ),
      ),
    );
    await act(async () => {
      await api('/me/instructor', { method: 'PATCH', body: {} }).catch(
        () => undefined,
      );
    });
    expect(screen.getByText('viewing: Vera Viewed')).toBeInTheDocument();
  });

  it('ends after the session expires, telling the server why', async () => {
    const endUrls: string[] = [];
    server.use(
      http.post(`${API}/admin/view-as`, () => HttpResponse.json(started(150))),
      http.delete(`${API}/admin/view-as/:id`, ({ request }) => {
        endUrls.push(new URL(request.url).search);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    setSession(adminSession());
    renderProbe();
    await enterViewAs();
    await screen.findByText('viewing: nobody', undefined, { timeout: 2000 });
    expect(navigate).toHaveBeenLastCalledWith(
      `/admin/instructors/${INSTRUCTOR_ID}`,
      { viewAsEnded: { reason: 'expired', name: 'Vera Viewed' } },
    );
    await waitFor(() => expect(endUrls).toEqual(['?reason=expired']));
  });

  it('ends the session on the server as a sign-out before signing out', async () => {
    const endUrls: string[] = [];
    server.use(
      http.delete(`${API}/admin/view-as/:id`, ({ request }) => {
        record(request);
        endUrls.push(new URL(request.url).search);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    setSession(adminSession());
    renderProbe();
    await enterViewAs();
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(getViewAs()).toBeNull());
    const deleteAt = seen.findIndex((s) => s.method === 'DELETE');
    expect(deleteAt).toBeGreaterThanOrEqual(0);
    expect(seen[deleteAt]!.viewAs).toBeNull();
    expect(endUrls).toEqual(['?reason=signed_out']);
  });

  it('drops the session when someone else signs in in this tab', async () => {
    setSession(adminSession());
    renderProbe();
    await enterViewAs();
    act(() => setSession(adminSession('auth-other-admin')));
    await screen.findByText('viewing: nobody');
  });
});
