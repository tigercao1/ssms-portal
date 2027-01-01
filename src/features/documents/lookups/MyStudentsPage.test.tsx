import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw';
import { renderWithProviders } from '@/test/render';
import {
  createLookupsState,
  lookupsHandlers,
  type LookupsMockState,
} from './fixtures';
import { SEARCH_QUERY_MAX } from './api';
import { MyStudentsPage } from './MyStudentsPage';

vi.mock('@/auth/SessionProvider', () => ({
  useSession: () => ({ user: { id: 'auth-1' } }),
}));

const API = 'http://localhost:3000';

let state: LookupsMockState;

function setup(overrides: Partial<LookupsMockState> = {}) {
  state = createLookupsState(overrides);
  server.use(...lookupsHandlers(state));
  renderWithProviders(<MyStudentsPage />);
}

function student(name: string) {
  return within(screen.getByRole('list', { name: 'Students' })).getByRole(
    'listitem',
    { name },
  );
}

beforeEach(() => {
  state = createLookupsState();
});

describe('MyStudentsPage', () => {
  it('explains a waiver link that was never opened instead of showing an error', async () => {
    setup();
    server.use(
      http.get(`${API}/me/students/waiver-link`, () =>
        HttpResponse.json(
          {
            statusCode: 404,
            message: 'This waiver link has not been opened yet',
            reason: 'not_created',
          },
          { status: 404 },
        ),
      ),
    );
    expect(
      await screen.findByText(
        'This person has not opened their waiver link yet, so there is no link to show.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('lists students with a Signed or Not signed badge and the signed date', async () => {
    setup();
    expect(
      await screen.findByRole('list', { name: 'Students' }),
    ).toBeInTheDocument();
    const lily = student('Lily Chen');
    expect(within(lily).getByText('Signed')).toBeVisible();
    expect(within(lily).getByText('Nov 7, 2026')).toBeVisible();
    const max = student('Max Müller');
    expect(within(max).getByText('Not signed')).toBeVisible();
    expect(within(max).queryByText(/2026/)).toBeNull();
    expect(state.studentQueries).toEqual([null]);
  });

  it('asks for a re-sign when the waiver was signed before this waiver year', async () => {
    setup();
    const ava = await waitFor(() => student('Ava Brown'));
    expect(within(ava).getByText('Needs re-sign')).toBeVisible();
    expect(within(ava).queryByText('Signed')).toBeNull();
    expect(within(ava).queryByText(/2026/)).toBeNull();
  });

  it('falls back to the signed flag when the API sends no status', async () => {
    setup({
      students: [
        { name: 'Lily Chen', signed: true, signedAt: '2026-11-08T03:30:00Z' },
        { name: 'Max Müller', signed: false, signedAt: null },
      ],
    });
    const lily = await waitFor(() => student('Lily Chen'));
    expect(within(lily).getByText('Signed')).toBeVisible();
    expect(within(student('Max Müller')).getByText('Not signed')).toBeVisible();
  });

  it('shows no emails or download links', async () => {
    setup();
    await screen.findByRole('list', { name: 'Students' });
    expect(screen.queryByText(/@/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Download/ })).toBeNull();
  });

  it('searches by name after typing stops', async () => {
    const user = userEvent.setup();
    setup();
    await screen.findByRole('list', { name: 'Students' });
    await user.type(
      screen.getByRole('searchbox', { name: 'Search by name' }),
      'wang',
    );
    await waitFor(() =>
      expect(
        within(screen.getByRole('list', { name: 'Students' })).getAllByRole(
          'listitem',
        ),
      ).toHaveLength(1),
    );
    expect(student('Wang Fang')).toBeVisible();
    expect(state.studentQueries).toEqual([null, 'wang']);
  });

  it('caps the search at the API maximum length', async () => {
    const user = userEvent.setup();
    setup();
    await screen.findByRole('list', { name: 'Students' });
    const box = screen.getByRole('searchbox', { name: 'Search by name' });
    await user.type(box, 'w'.repeat(SEARCH_QUERY_MAX + 5));
    expect(box).toHaveValue('w'.repeat(SEARCH_QUERY_MAX));
    await waitFor(() =>
      expect(state.studentQueries).toEqual([
        null,
        'w'.repeat(SEARCH_QUERY_MAX),
      ]),
    );
  });

  it('says when no student matches the search', async () => {
    const user = userEvent.setup();
    setup();
    await screen.findByRole('list', { name: 'Students' });
    await user.type(
      screen.getByRole('searchbox', { name: 'Search by name' }),
      'zzz',
    );
    expect(
      await screen.findByRole('heading', { name: 'No students match “zzz”' }),
    ).toBeInTheDocument();
  });

  it('shows an empty state when there are no students', async () => {
    setup({ students: [] });
    expect(
      await screen.findByRole('heading', { name: 'No students yet' }),
    ).toBeInTheDocument();
  });

  it('says the list is capped at 100 students', async () => {
    setup({
      students: Array.from({ length: 100 }, (_, i) => ({
        name: `Student ${i + 1}`,
        signed: false,
        signedAt: null,
      })),
    });
    expect(
      await screen.findByText(
        'Showing the first 100 students. Search by name to find others.',
      ),
    ).toBeVisible();
  });

  it('shows the review lock while the profile is pending approval', async () => {
    setup({ meStatus: 'pending' });
    expect(
      await screen.findByText('Your profile is being reviewed'),
    ).toBeVisible();
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it('shows the review lock when there is no instructor profile', async () => {
    setup({ meStatus: 'none' });
    expect(
      await screen.findByText('Your profile is being reviewed', undefined, {
        timeout: 3000,
      }),
    ).toBeVisible();
  });

  it('says a rejected profile cannot see students', async () => {
    setup({ meStatus: 'rejected' });
    expect(
      await screen.findByText("Your profile wasn't approved"),
    ).toBeVisible();
  });

  it('shows the onboarding lock with what is missing until onboarding is complete', async () => {
    server.use(
      http.get(`${API}/me/students/signatures`, () =>
        HttpResponse.json(
          { message: 'Finish onboarding', reason: 'onboarding_incomplete' },
          { status: 403 },
        ),
      ),
      http.get(`${API}/me/documents`, () =>
        HttpResponse.json({
          season: '2026/27',
          locked: false,
          lockReason: null,
          complete: false,
          items: [],
          missingBasics: ['dateOfBirth'],
        }),
      ),
    );
    renderWithProviders(<MyStudentsPage />);
    expect(
      await screen.findByText(
        'Finish onboarding to see your students and waivers',
      ),
    ).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'Go to onboarding' }),
    ).toHaveAttribute('href', '/onboarding');
    expect(
      await screen.findByText(
        'To finish onboarding, we still need your date of birth.',
      ),
    ).toBeVisible();
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it('shows the onboarding lock in Chinese', async () => {
    localStorage.setItem('ssms.locale', 'zh-CN');
    server.use(
      http.get(`${API}/me/students/signatures`, () =>
        HttpResponse.json({ reason: 'onboarding_incomplete' }, { status: 403 }),
      ),
      http.get(`${API}/me/documents`, () =>
        HttpResponse.json({
          season: '2026/27',
          locked: false,
          lockReason: null,
          complete: false,
          items: [],
          missingBasics: [],
        }),
      ),
    );
    renderWithProviders(<MyStudentsPage />);
    expect(
      await screen.findByText('完成入职资料后即可查看学员与免责声明'),
    ).toBeVisible();
  });

  it('offers a retry when loading fails', async () => {
    const user = userEvent.setup();
    server.use(
      http.get(`${API}/me/students/signatures`, () =>
        HttpResponse.json({ message: 'boom' }, { status: 500 }),
      ),
    );
    renderWithProviders(<MyStudentsPage />);
    expect(
      await screen.findByText('Could not load your students.'),
    ).toBeVisible();
    server.use(...lookupsHandlers(state));
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(
      await screen.findByRole('list', { name: 'Students' }),
    ).toBeInTheDocument();
  });

  it('shows the badges in Chinese', async () => {
    localStorage.setItem('ssms.locale', 'zh-CN');
    setup();
    const list = await screen.findByRole('list', { name: '学员' });
    expect(within(list).getAllByText('已签署')).toHaveLength(2);
    expect(within(list).getByText('未签署')).toBeVisible();
    expect(within(list).getByText('需重新签署')).toBeVisible();
    expect(
      screen.getByRole('heading', { name: '我的学员与免责声明' }),
    ).toBeInTheDocument();
  });

  describe('personal waiver link', () => {
    it('copies the Chinese and English links with the code and says what they do', async () => {
      const user = userEvent.setup();
      setup();
      expect(
        await screen.findByText(
          'Your own waiver link: students who sign through it show up in this list.',
        ),
      ).toBeVisible();
      const zh = screen.getByRole('button', {
        name: 'Copy your Chinese waiver link',
      });
      await waitFor(() => expect(zh).toBeEnabled());
      await user.click(zh);
      expect(await navigator.clipboard.readText()).toBe(
        'https://sign.ssnow.club/w/waiver?lang=zh&i=abcdefghjk23',
      );
      expect(screen.getByText('Copied the Chinese link')).toBeVisible();
      await user.click(
        screen.getByRole('button', { name: 'Copy your English waiver link' }),
      );
      expect(await navigator.clipboard.readText()).toBe(
        'https://sign.ssnow.club/w/waiver?lang=en&i=abcdefghjk23',
      );
      expect(screen.getByText('Copied the English link')).toBeVisible();
    });

    it('points the empty state to the waiver link', async () => {
      setup({ students: [] });
      expect(
        await screen.findByText(
          'Copy your waiver link above and send it to your students. They show up here once they sign.',
        ),
      ).toBeVisible();
    });

    it.each([
      [
        'en',
        'Students who sign the waiver through your personal link show up here.',
      ],
      ['zh-CN', '学员通过你的专属免责声明链接签署后会出现在这里。'],
    ])(
      'does not point to a link above when the link cannot load, in %s',
      async (locale, hint) => {
        localStorage.setItem('ssms.locale', locale);
        setup({ students: [], waiverLinkFails: true });
        expect(await screen.findByText(hint)).toBeVisible();
        expect(screen.queryByText(/above|上方/)).not.toBeInTheDocument();
        expect(
          screen.queryByRole('button', { name: /waiver link|免责声明链接/ }),
        ).toBeNull();
      },
    );

    it('leaves the hint out of an empty search result', async () => {
      const user = userEvent.setup();
      setup();
      await screen.findByRole('list', { name: 'Students' });
      await user.type(
        screen.getByRole('searchbox', { name: 'Search by name' }),
        'zzz',
      );
      await screen.findByRole('heading', { name: 'No students match “zzz”' });
      expect(
        screen.queryByText(/Copy your waiver link above/),
      ).not.toBeInTheDocument();
    });

    it('hides the link while onboarding is not finished', async () => {
      setup({ waiverCode: null });
      await screen.findByRole('list', { name: 'Students' });
      await waitFor(() => expect(state.waiverLinkRequests).toBe(1));
      await waitFor(() =>
        expect(screen.queryByText(/Your own waiver link/)).toBeNull(),
      );
      expect(
        screen.queryByRole('button', { name: 'Copy your Chinese waiver link' }),
      ).toBeNull();
    });

    it('hides the link with the rest of the page when locked', async () => {
      setup({ meStatus: 'pending' });
      await screen.findByText('Your profile is being reviewed');
      expect(screen.queryByText(/Your own waiver link/)).toBeNull();
    });

    it('offers a retry when the link cannot be loaded', async () => {
      const user = userEvent.setup();
      setup({ waiverLinkFails: true });
      expect(
        await screen.findByText('Could not load your waiver link.'),
      ).toBeVisible();
      state.waiverLinkFails = false;
      await user.click(screen.getByRole('button', { name: 'Try again' }));
      expect(
        await screen.findByRole('button', {
          name: 'Copy your Chinese waiver link',
        }),
      ).toBeEnabled();
    });

    it('shows the link text in Chinese', async () => {
      localStorage.setItem('ssms.locale', 'zh-CN');
      setup();
      expect(
        await screen.findByText(
          '你的专属免责声明链接：学员通过它签署后会出现在此列表中。',
        ),
      ).toBeVisible();
      expect(
        screen.getByRole('button', { name: '复制你的中文免责声明链接' }),
      ).toBeInTheDocument();
    });
  });
});
