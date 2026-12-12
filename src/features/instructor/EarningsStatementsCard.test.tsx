import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { SettingsPage } from './SettingsPage';
import { ProfileViewPage } from './ProfileViewPage';
import { EarningsStatementsCard } from './EarningsStatementsCard';
import { renderWithProviders } from '@/test/render';
import { server } from '@/test/msw';
import type { EarningsStatementPeriod, EarningsStatements } from '@/lib/types';

const API = 'http://localhost:3000';

vi.mock('@/auth/SessionProvider', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useSession: () => ({ user: { email: 'jane@example.com' } }),
}));

const newest: EarningsStatementPeriod = {
  id: 'p3',
  startsOn: '2026-11-23',
  endsOn: '2026-12-06',
  paidOn: '2026-12-08',
  gross: 1234.5,
  currency: 'CAD',
  issuedOn: null,
};
const middle: EarningsStatementPeriod = {
  id: 'p2',
  startsOn: '2026-11-09',
  endsOn: '2026-11-22',
  paidOn: '2026-11-24',
  gross: 300,
  currency: 'CAD',
  issuedOn: null,
};
const oldest: EarningsStatementPeriod = {
  id: 'p1',
  startsOn: '2026-10-26',
  endsOn: '2026-11-08',
  paidOn: '2026-11-10',
  gross: 56,
  currency: 'CAD',
  issuedOn: null,
};

function statements(body: EarningsStatements) {
  server.use(
    http.get(`${API}/me/earnings-statements`, () => HttpResponse.json(body)),
  );
}

function servePdf() {
  const requested: (string | null)[] = [];
  server.use(
    http.get(`${API}/me/earnings-statements/statement.pdf`, ({ request }) => {
      requested.push(new URL(request.url).searchParams.get('periods'));
      return new HttpResponse(new Uint8Array([0x25, 0x50, 0x44, 0x46]), {
        headers: { 'Content-Type': 'application/pdf' },
      });
    }),
  );
  return requested;
}

function captureDownloads() {
  const names: string[] = [];
  Object.assign(URL, {
    createObjectURL: vi.fn(() => 'blob:statement'),
    revokeObjectURL: vi.fn(),
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    names.push(this.download);
  });
  return names;
}

const download = () => screen.getByRole('button', { name: 'Download PDF' });

describe('EarningsStatementsCard', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is hidden while the feature is disabled', async () => {
    let asked = false;
    server.use(
      http.get(`${API}/me/earnings-statements`, () => {
        asked = true;
        return HttpResponse.json({ state: 'disabled', periods: [] });
      }),
    );
    renderWithProviders(<EarningsStatementsCard />);
    await waitFor(() => expect(asked).toBe(true));
    expect(screen.queryByText('Earnings statements')).not.toBeInTheDocument();
  });

  it('lists paid periods and downloads the most recent one', async () => {
    statements({ state: 'ready', periods: [newest, middle, oldest] });
    const requested = servePdf();
    const names = captureDownloads();
    const user = userEvent.setup();
    renderWithProviders(<EarningsStatementsCard />);

    expect(await screen.findByText('Earnings statements')).toBeInTheDocument();
    expect(
      screen.getByText(
        "Programs like Arc'teryx PRO accept statements paid within the last month.",
      ),
    ).toBeInTheDocument();
    const row = screen.getByRole('checkbox', {
      name: /Nov 23 – Dec 6, 2026/,
    });
    expect(row.closest('label')).toHaveTextContent('Paid Dec 8, 2026');
    expect(row.closest('label')).toHaveTextContent('$1,234.50');
    expect(row.closest('label')).not.toHaveTextContent('Issued');
    expect(download()).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Most recent' }));
    expect(row).toBeChecked();
    expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(1);
    await user.click(download());

    await waitFor(() =>
      expect(names).toEqual(['earnings-statement-2026-11-23_2026-12-06.pdf']),
    );
    expect(requested).toEqual(['p3']);
  });

  it('shows the issue date of a period already issued', async () => {
    statements({
      state: 'ready',
      periods: [{ ...newest, issuedOn: '2026-12-10' }, middle],
    });
    renderWithProviders(<EarningsStatementsCard />);
    const issued = await screen.findByRole('checkbox', {
      name: /Nov 23 – Dec 6, 2026/,
    });
    expect(issued.closest('label')).toHaveTextContent('Issued Dec 10, 2026');
    const notIssued = screen.getByRole('checkbox', {
      name: /Nov 9/,
    });
    expect(notIssued.closest('label')).not.toHaveTextContent('Issued');
  });

  it('shows the issue date in Chinese', async () => {
    localStorage.setItem('ssms.locale', 'zh-CN');
    statements({
      state: 'ready',
      periods: [{ ...newest, issuedOn: '2026-12-10' }],
    });
    renderWithProviders(<EarningsStatementsCard />);
    expect(await screen.findByText(/^出具于 /)).toBeInTheDocument();
  });

  it('refreshes the periods after a download', async () => {
    let listRequests = 0;
    server.use(
      http.get(`${API}/me/earnings-statements`, () => {
        listRequests += 1;
        return HttpResponse.json({ state: 'ready', periods: [newest] });
      }),
    );
    servePdf();
    captureDownloads();
    const user = userEvent.setup();
    renderWithProviders(<EarningsStatementsCard />);
    await user.click(
      await screen.findByRole('button', { name: 'Most recent' }),
    );
    await user.click(download());
    await waitFor(() => expect(listRequests).toBe(2));
  });

  it('downloads several chosen periods in one PDF', async () => {
    statements({ state: 'ready', periods: [newest, middle, oldest] });
    const requested = servePdf();
    const names = captureDownloads();
    const user = userEvent.setup();
    renderWithProviders(<EarningsStatementsCard />);

    const fieldset = await screen.findByRole('group', { name: 'Pay periods' });
    const boxes = within(fieldset).getAllByRole('checkbox');
    await user.click(boxes[2] as HTMLElement);
    await user.click(boxes[0] as HTMLElement);
    await user.click(download());

    await waitFor(() =>
      expect(names).toEqual(['earnings-statement-2026-10-26_2026-12-06.pdf']),
    );
    expect(requested).toEqual(['p3,p1']);

    await user.click(boxes[0] as HTMLElement);
    await user.click(boxes[2] as HTMLElement);
    expect(download()).toBeDisabled();
  });

  it('caps a download at 26 periods', async () => {
    const many = Array.from({ length: 27 }, (_, i) => ({
      ...oldest,
      id: `m${i}`,
      gross: i + 1,
    }));
    statements({ state: 'ready', periods: many });
    const user = userEvent.setup();
    renderWithProviders(<EarningsStatementsCard />);
    const boxes = await screen.findAllByRole('checkbox');
    for (const box of boxes.slice(0, 26)) await user.click(box);
    expect(boxes[26]).toBeDisabled();
    expect(
      screen.getByText('You can download up to 26 periods at once.'),
    ).toBeInTheDocument();
  });

  it('shows an error when the statement cannot be generated', async () => {
    statements({ state: 'ready', periods: [newest] });
    server.use(
      http.get(`${API}/me/earnings-statements/statement.pdf`, () =>
        HttpResponse.json({ message: 'boom' }, { status: 500 }),
      ),
    );
    const user = userEvent.setup();
    renderWithProviders(<EarningsStatementsCard />);
    await user.click(
      await screen.findByRole('button', { name: 'Most recent' }),
    );
    await user.click(download());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'We couldn’t create your statement. Please try again.',
    );
  });

  it('says so when nothing has been paid yet', async () => {
    statements({ state: 'ready', periods: [] });
    renderWithProviders(<EarningsStatementsCard />);
    expect(
      await screen.findByText(
        'Statements appear here once a pay period with your lessons is paid.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Download PDF' }),
    ).not.toBeInTheDocument();
  });

  it('asks for the legal name instead of listing periods', async () => {
    statements({ state: 'legal_name_missing', periods: [] });
    renderWithProviders(<EarningsStatementsCard />);
    expect(
      await screen.findByText(
        'Add your legal first and last name to your profile before you request an earnings statement.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Add legal name' }),
    ).toHaveAttribute('href', '/profile/edit');
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('explains when the instructor is not eligible yet', async () => {
    statements({ state: 'not_eligible', periods: [] });
    renderWithProviders(<EarningsStatementsCard />);
    expect(
      await screen.findByText(
        'Earnings statements are available once your profile is approved and your account is active.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Download PDF' }),
    ).not.toBeInTheDocument();
  });

  it('sends the instructor to onboarding until it is complete', async () => {
    statements({ state: 'onboarding_incomplete', periods: [newest] });
    renderWithProviders(<EarningsStatementsCard />);
    expect(
      await screen.findByText(
        'Finish your onboarding (documents and certificates) to request this.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Go to onboarding' }),
    ).toHaveAttribute('href', '/onboarding');
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Download PDF' }),
    ).not.toBeInTheDocument();
  });

  it('sends the instructor to onboarding in Chinese', async () => {
    localStorage.setItem('ssms.locale', 'zh-CN');
    statements({ state: 'onboarding_incomplete', periods: [] });
    renderWithProviders(<EarningsStatementsCard />);
    expect(
      await screen.findByText('完成入职资料（文件和证书）后即可申请。'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '前往入职资料' })).toHaveAttribute(
      'href',
      '/onboarding',
    );
  });

  it('is translated into Chinese', async () => {
    localStorage.setItem('ssms.locale', 'zh-CN');
    statements({ state: 'ready', periods: [newest] });
    renderWithProviders(<EarningsStatementsCard />);
    expect(await screen.findByText('收入明细')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: '最近一期' }),
    ).toBeInTheDocument();
  });

  it('appears on the profile page below the letter', async () => {
    statements({ state: 'ready', periods: [newest] });
    server.use(
      http.get(`${API}/me/employment-letter`, () =>
        HttpResponse.json({
          state: 'ready',
          legalName: 'Jane Snow',
          certifications: [],
          lettersPerSeason: 2,
          lettersRemaining: 2,
          issuedToday: false,
        }),
      ),
    );
    renderWithProviders(<ProfileViewPage />);
    const heading = await screen.findByRole('heading', {
      name: 'Earnings statements',
    });
    const letter = await screen.findByRole('heading', {
      name: 'Letter of engagement',
    });
    expect(
      letter.compareDocumentPosition(heading) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('is no longer on the settings page', () => {
    statements({ state: 'ready', periods: [newest] });
    renderWithProviders(<SettingsPage />);
    expect(screen.getByText('jane@example.com')).toBeInTheDocument();
    expect(screen.queryByText('Earnings statements')).not.toBeInTheDocument();
  });
});
