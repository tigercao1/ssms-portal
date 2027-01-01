import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '@/i18n/core/I18nProvider';
import { http, HttpResponse } from 'msw';
import { renderWithProviders } from '@/test/render';
import { server } from '@/test/msw';
import { fakeSession, resetAuth, setSession } from '@/test/supabaseAuth';
import { getViewAs, setViewAs } from '@/lib/viewAs';
import { ViewAsButton, ViewAsEndedBanner } from './ViewAsButton';

vi.mock('@/lib/supabase', () => import('@/test/supabaseAuth'));

const API = 'http://localhost:3000';
const ID = '2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d';

let allowedQueries: string[];

function serveAllowed(allowed: boolean) {
  server.use(
    http.get(`${API}/admin/view-as`, ({ request }) => {
      allowedQueries.push(new URL(request.url).search);
      return HttpResponse.json({ allowed });
    }),
  );
}

beforeEach(() => {
  resetAuth();
  allowedQueries = [];
  const base = fakeSession('admin@example.com');
  setSession({
    ...base,
    user: { ...base.user, id: 'auth-admin', app_metadata: { role: 'admin' } },
  });
});
afterEach(() => setViewAs(null));

describe('ViewAsButton', () => {
  it('asks the API about this person and shows nothing unless allowed', async () => {
    serveAllowed(false);
    renderWithProviders(<ViewAsButton instructorId={ID} />);
    await waitFor(() =>
      expect(allowedQueries).toEqual([`?instructorId=${ID}`]),
    );
    expect(screen.queryByRole('button', { name: 'View as' })).toBeNull();
  });

  it('starts viewing and opens the person’s profile when allowed', async () => {
    serveAllowed(true);
    const bodies: unknown[] = [];
    server.use(
      http.post(`${API}/admin/view-as`, async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({
          sessionId: 'sess-1',
          expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
          instructor: { id: ID, name: 'Vera', email: 'viewed@example.com' },
        });
      }),
    );
    const navigate = vi.fn();
    renderWithProviders(<ViewAsButton instructorId={ID} />, { navigate });
    await userEvent.click(
      await screen.findByRole('button', { name: 'View as' }),
    );
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/profile'));
    expect(bodies).toEqual([{ instructorId: ID }]);
    expect(getViewAs()).toMatchObject({
      sessionId: 'sess-1',
      actorUserId: 'auth-admin',
      instructor: { id: ID },
    });
  });

  it('says so when the API refuses to start', async () => {
    serveAllowed(true);
    server.use(
      http.post(`${API}/admin/view-as`, () =>
        HttpResponse.json(
          { code: 'view_as_target_not_allowed' },
          { status: 403 },
        ),
      ),
    );
    renderWithProviders(<ViewAsButton instructorId={ID} />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'View as' }),
    );
    expect(
      await screen.findByText('Could not start View as. Try again.'),
    ).toBeInTheDocument();
    expect(getViewAs()).toBeNull();
  });
});

describe('ViewAsEndedBanner', () => {
  it.each([
    ['exit', 'You stopped viewing as Vera.'],
    ['ended', 'Viewing as Vera ended.'],
    ['expired', 'Viewing as Vera ended after 30 minutes.'],
  ])('explains a %s', (reason, text) => {
    render(
      <I18nProvider>
        <MemoryRouter
          initialEntries={[
            {
              pathname: `/admin/instructors/${ID}`,
              state: { viewAsEnded: { reason, name: 'Vera' } },
            },
          ]}
        >
          <ViewAsEndedBanner />
        </MemoryRouter>
      </I18nProvider>,
    );
    expect(screen.getByRole('status')).toHaveTextContent(text);
  });
});
