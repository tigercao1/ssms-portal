import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { OnboardingPage } from './OnboardingPage';
import { OnboardingCard } from './OnboardingCard';
import { renderWithProviders } from '@/test/render';
import { server } from '@/test/msw';
import { sizedFile } from '@/test/imageMocks';
import { bodyBytes, patternBytes } from '@/test/bytes';
import type { CertUploadUrlRequest } from '../api';
import { MOCK_STORAGE_ORIGIN, fakeCertUpload } from '../api/fixtures';
import {
  createDocumentsState,
  documentsHandlers,
  type DocumentsMockState,
} from '../api/handlers';

const API = 'http://localhost:3000';
let state: DocumentsMockState;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-12T10:00:00-04:00'));
  state = createDocumentsState({
    meCerts: [
      { org: 'csia', track: 'regular', level: 3 },
      { org: 'casi', track: 'park', level: 2 },
      { org: 'csia', track: 'park', level: 1 },
      { org: 'casi', track: 'regular', level: 2 },
      { org: 'csia', track: 'carving', level: 1 },
      { org: 'casi', track: 'carving', level: 1 },
    ],
  });
  state.certUploads.push(
    fakeCertUpload({
      id: 'cu-x',
      org: 'csia',
      track: 'park',
      reviewStatus: 'approved',
      validUntil: '2026-06-30',
      insertedAt: '2026-10-01T00:00:00Z',
    }),
    fakeCertUpload({
      id: 'cu-r',
      org: 'casi',
      track: 'regular',
      reviewStatus: 'rejected',
      reviewNote: 'Photo is blurry',
      insertedAt: '2026-10-02T00:00:00Z',
    }),
    fakeCertUpload({
      id: 'cu-v',
      org: 'csia',
      track: 'carving',
      reviewStatus: 'approved',
      validUntil: '2027-12-31',
      insertedAt: '2026-10-03T00:00:00Z',
    }),
  );
  server.use(...documentsHandlers(state));
});

afterEach(() => {
  vi.useRealTimers();
});

function row(name: RegExp | string) {
  const el = screen.getByText(name).closest('li');
  if (!el) throw new Error(`no row ${String(name)}`);
  return within(el);
}

describe('OnboardingPage', () => {
  it('groups documents and certifications and counts required progress', async () => {
    renderWithProviders(<OnboardingPage />);
    expect(
      await screen.findByRole('heading', {
        name: 'Onboarding · season 2026/27',
      }),
    ).toBeInTheDocument();
    expect(screen.getByText('Documents to read')).toBeInTheDocument();
    expect(screen.getByText('Documents to sign')).toBeInTheDocument();
    expect(screen.getByText('Membership cards')).toBeInTheDocument();
    expect(
      screen.getByText('4 of 9 done · 1 awaiting review'),
    ).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute(
      'aria-valuenow',
      '4',
    );

    expect(
      row('Instructor handbook').getByText('Completed'),
    ).toBeInTheDocument();
    expect(
      row('Instructor handbook').getByRole('link', { name: /Open/ }),
    ).toHaveAttribute('href', '/onboarding/asg-handbook');
    expect(
      row('Liability waiver').getByText('In progress'),
    ).toBeInTheDocument();
    expect(
      row('Liability waiver').getByRole('link', { name: /Continue/ }),
    ).toHaveAttribute('href', '/onboarding/asg-waiver');
  });

  it('names the missing basics and does not call the checklist done', async () => {
    state.meCerts = [{ org: 'csia', track: 'carving', level: 1 }];
    state.assignments = [];
    state.meMissingBasics = ['legalName', 'dateOfBirth'];
    renderWithProviders(<OnboardingPage />);
    const banner = (
      await screen.findByText('A few details are missing')
    ).closest('[role="status"]') as HTMLElement;
    expect(banner).toHaveTextContent(
      'To open lesson insurance, we still need your legal name and your date of birth.',
    );
    expect(
      within(banner).getByRole('link', { name: 'Edit profile' }),
    ).toHaveAttribute('href', '/profile/edit');
    expect(
      screen.queryByText('All required items are done.'),
    ).not.toBeInTheDocument();
  });

  it.each([
    ['en', '3 of 4 done'],
    ['zh-CN', '已完成 3 / 4'],
  ])(
    'counts a missing basic as not done in the %s header',
    async (locale, header) => {
      localStorage.setItem('ssms.locale', locale);
      state.assignments = state.assignments.filter(
        (a) => a.status === 'completed',
      );
      state.certUploads = [
        fakeCertUpload({ reviewStatus: 'approved', validUntil: '2027-12-31' }),
      ];
      state.meCerts = [{ org: 'csia', track: 'regular', level: 3 }];
      state.meMissingBasics = ['dateOfBirth'];
      renderWithProviders(<OnboardingPage />);
      expect(await screen.findByText(header)).toBeInTheDocument();
      const bar = screen.getByRole('progressbar', { name: header });
      expect(bar).toHaveAttribute('aria-valuenow', '3');
      expect(bar).toHaveAttribute('aria-valuemax', '4');
      expect(
        screen.queryByText('All required items are done.'),
      ).not.toBeInTheDocument();
    },
  );

  it('names a missing membership card while the profile is in review', async () => {
    state.meApprovalStatus = 'pending';
    state.meMissingBasics = ['membershipCard'];
    renderWithProviders(<OnboardingPage />);
    expect(
      await screen.findByText(
        'To open lesson insurance, we still need a membership card.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Your profile is being reviewed'),
    ).toBeInTheDocument();
  });

  it('says documents will appear here once sent, with nothing to do for now', async () => {
    state.meCerts = [{ org: 'csia', track: 'carving', level: 1 }];
    state.assignments = [];
    state.meMissingBasics = ['documents'];
    renderWithProviders(<OnboardingPage />);
    expect(
      await screen.findByText('Your documents are on the way'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Your safety documents will appear here once they are sent to you. Nothing is needed from you for now.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('A few details are missing'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('All required items are done.'),
    ).not.toBeInTheDocument();
  });

  it('says documents are on the way in Chinese', async () => {
    localStorage.setItem('ssms.locale', 'zh-CN');
    state.assignments = [];
    state.meMissingBasics = ['documents'];
    renderWithProviders(<OnboardingPage />);
    expect(
      await screen.findByText(
        '安全文件发给您后会显示在这里，目前无需您做任何事。',
      ),
    ).toBeInTheDocument();
  });

  it('shows no basics banner for our instructors', async () => {
    renderWithProviders(<OnboardingPage />);
    await screen.findByText('Membership cards');
    expect(
      screen.queryByText('A few details are missing'),
    ).not.toBeInTheDocument();
  });

  it('shows every certification state with the right action', async () => {
    renderWithProviders(<OnboardingPage />);
    await screen.findByText('Membership cards');
    expect(
      row('CSIA Level 3').getByText('Awaiting review'),
    ).toBeInTheDocument();
    expect(
      row('CSIA Level 3').getByText('Valid until Jun 30, 2027'),
    ).toBeInTheDocument();
    expect(
      row('CASI Park Level 2').getByText('Expiring soon'),
    ).toBeInTheDocument();
    expect(row('CSIA Park Level 1').getByText('Expired')).toBeInTheDocument();
    expect(
      row('CSIA Park Level 1').getByRole('button', { name: /Upload new/ }),
    ).toBeInTheDocument();
    expect(row('CASI Level 2').getByText('Rejected')).toBeInTheDocument();
    expect(
      row('CASI Level 2').getByText('Reviewer note: Photo is blurry'),
    ).toBeInTheDocument();
    expect(
      row('CSIA Carving Level 1').getByText('Verified'),
    ).toBeInTheDocument();
    expect(row('CSIA Carving Level 1').queryByRole('button')).toBeNull();
    expect(
      row('CASI Carving Level 1').getByText('Not uploaded'),
    ).toBeInTheDocument();
    expect(
      row('CASI Carving Level 1').getByRole('button', {
        name: 'Upload: CASI Carving Level 1',
      }),
    ).toBeInTheDocument();
  });

  it('marks an upload awaiting review in yellow and keeps it out of the done count', async () => {
    state.assignments = state.assignments.filter(
      (a) => a.status === 'completed',
    );
    state.certUploads = [fakeCertUpload({ validUntil: '2027-12-31' })];
    state.meCerts = [{ org: 'csia', track: 'regular', level: 3 }];
    renderWithProviders(<OnboardingPage />);
    const pill = await screen.findByText('Awaiting review');
    expect(pill.closest('span')!.style.borderColor).toBe(
      'var(--status-pending)',
    );
    const marker = screen
      .getByText('CSIA Level 3')
      .closest('li')!
      .querySelector('[aria-hidden]')!;
    expect(marker).toHaveClass('border-status-pending');
    expect(marker).toHaveTextContent('');
    expect(
      screen.getByText('2 of 3 done · 1 awaiting review'),
    ).toBeInTheDocument();
    const bar = screen.getByRole('progressbar', {
      name: '2 of 3 done · 1 awaiting review',
    });
    expect(bar).toHaveAttribute('aria-valuenow', '2');
    expect(
      bar.querySelector<HTMLElement>('.bg-status-pending')!.style.width,
    ).toMatch(/^33\.3/);
    expect(screen.queryByText('All required items are done.')).toBeNull();
  });

  it('says all required items are done once nothing is awaiting review', async () => {
    state.assignments = state.assignments.filter(
      (a) => a.status === 'completed',
    );
    state.certUploads = [
      fakeCertUpload({ reviewStatus: 'approved', validUntil: '2027-12-31' }),
    ];
    state.meCerts = [{ org: 'csia', track: 'regular', level: 3 }];
    renderWithProviders(<OnboardingPage />);
    expect(
      await screen.findByText('All required items are done.'),
    ).toBeInTheDocument();
    expect(screen.getByText('3 of 3 done')).toBeInTheDocument();
    const marker = screen
      .getByText('CSIA Level 3')
      .closest('li')!
      .querySelector('[aria-hidden]')!;
    expect(marker).toHaveTextContent('✓');
    expect(
      screen.getByRole('progressbar').querySelector('.bg-status-pending'),
    ).toBeNull();
  });

  it('requires a file and a valid-until date of today or later, then uploads', async () => {
    const user = userEvent.setup();
    let ticket: CertUploadUrlRequest | undefined;
    let putType: string | null = null;
    let putBody: Uint8Array | undefined;
    let confirmed = false;
    server.use(
      http.post(
        `${API}/me/certification-uploads/upload-url`,
        async ({ request }) => {
          ticket = (await request.json()) as CertUploadUrlRequest;
          return HttpResponse.json({
            uploadId: 'cu-new',
            uploadUrl: `${MOCK_STORAGE_ORIGIN}/upload/certifications/cu-new?sig=mock`,
            expiresAt: '2026-10-12T15:00:00Z',
          });
        },
      ),
      http.put(
        `${MOCK_STORAGE_ORIGIN}/upload/certifications/cu-new`,
        async ({ request }) => {
          putType = request.headers.get('content-type');
          putBody = await bodyBytes(request);
          return new HttpResponse(null, { status: 200 });
        },
      ),
      http.post(`${API}/me/certification-uploads/cu-new/confirm`, () => {
        confirmed = true;
        return HttpResponse.json(
          fakeCertUpload({ id: 'cu-new', org: 'casi', track: 'carving' }),
        );
      }),
    );
    renderWithProviders(<OnboardingPage />);
    await user.click(
      await screen.findByRole('button', {
        name: 'Upload: CASI Carving Level 1',
      }),
    );
    const dialog = screen.getByRole('dialog', {
      name: 'Upload membership card · CASI Carving Level 1',
    });
    expect(
      within(dialog).getByText(
        /Upload your CASI membership card for the 2026\/27 season/,
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('img', { name: /Example CASI membership card/ }),
    ).toBeInTheDocument();
    const date = within(dialog).getByLabelText(/Valid until/);
    expect(date).toHaveAttribute('min', '2026-10-12');
    expect(date).toBeRequired();

    await user.click(within(dialog).getByRole('button', { name: 'Upload' }));
    expect(within(dialog).getByText('Choose a file.')).toBeInTheDocument();
    expect(
      within(dialog).getByText('This field is required.'),
    ).toBeInTheDocument();

    const pdf = new File([patternBytes(4321)], 'cert.pdf', {
      type: 'application/pdf',
    });
    await user.upload(within(dialog).getByLabelText(/Membership card/), pdf);
    await user.type(date, '2026-10-11');
    await user.click(within(dialog).getByRole('button', { name: 'Upload' }));
    expect(
      within(dialog).getByText('Must be today or later.'),
    ).toBeInTheDocument();
    expect(ticket).toBeUndefined();

    await user.clear(date);
    await user.type(date, '2026-10-12');
    await user.click(within(dialog).getByRole('button', { name: 'Upload' }));
    expect(
      await screen.findByText('Membership card uploaded — awaiting review.'),
    ).toBeInTheDocument();
    expect(ticket).toEqual({
      org: 'casi',
      track: 'carving',
      validUntil: '2026-10-12',
      contentType: 'application/pdf',
      contentLength: 4321,
    });
    expect(putType).toBe('application/pdf');
    expect(putBody).toEqual(patternBytes(4321));
    expect(confirmed).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('sets the valid-until minimum to the Toronto date', async () => {
    vi.setSystemTime(new Date('2026-10-13T22:00:00-04:00'));
    const user = userEvent.setup();
    renderWithProviders(<OnboardingPage />);
    await user.click(
      await screen.findByRole('button', {
        name: 'Upload: CASI Carving Level 1',
      }),
    );
    expect(
      within(screen.getByRole('dialog')).getByLabelText(/Valid until/),
    ).toHaveAttribute('min', '2026-10-13');
  });

  it('shows an upload failure inside the sheet', async () => {
    const user = userEvent.setup();
    server.use(
      http.post(`${API}/me/certification-uploads/upload-url`, () =>
        HttpResponse.json({ message: 'nope' }, { status: 500 }),
      ),
    );
    renderWithProviders(<OnboardingPage />);
    await user.click(
      await screen.findByRole('button', {
        name: 'Upload: CASI Carving Level 1',
      }),
    );
    const dialog = screen.getByRole('dialog');
    await user.upload(
      within(dialog).getByLabelText(/Membership card/),
      sizedFile('c.pdf', 'application/pdf', 10),
    );
    await user.type(within(dialog).getByLabelText(/Valid until/), '2027-01-01');
    await user.click(within(dialog).getByRole('button', { name: 'Upload' }));
    expect(
      await within(dialog).findByText('Upload failed. Try again.'),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('renders in Chinese', async () => {
    localStorage.setItem('ssms.locale', 'zh-CN');
    renderWithProviders(<OnboardingPage />);
    expect(
      await screen.findByRole('heading', { name: '入职资料 · 2026/27 雪季' }),
    ).toBeInTheDocument();
    expect(screen.getByText('已完成 4 / 9 · 1 项待审核')).toBeInTheDocument();
    expect(row('CSIA 级别 3').getByText('待审核')).toBeInTheDocument();
    expect(row('CSIA 刻滑 级别 1').getByText('已验证')).toBeInTheDocument();
    expect(screen.getByText('教练手册')).toBeInTheDocument();
    expect(screen.getAllByText('已过期').length).toBeGreaterThan(0);
  });

  it('offers a retry when the checklist fails to load', async () => {
    server.use(
      http.get(`${API}/me/documents`, () =>
        HttpResponse.json({}, { status: 500 }),
      ),
    );
    renderWithProviders(<OnboardingPage />);
    expect(
      await screen.findByText('Your onboarding checklist could not be loaded.'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Try again' }),
    ).toBeInTheDocument();
  });

  it('shows an empty state', async () => {
    server.use(
      http.get(`${API}/me/documents`, () =>
        HttpResponse.json({
          season: '2026/27',
          locked: false,
          lockReason: null,
          items: [],
        }),
      ),
    );
    renderWithProviders(<OnboardingPage />);
    expect(
      await screen.findByText('Nothing to do right now.'),
    ).toBeInTheDocument();
  });
});

describe('OnboardingCard', () => {
  it('summarises progress and links to the checklist', async () => {
    renderWithProviders(<OnboardingCard />);
    expect(
      await screen.findByText('4 of 9 done · 1 awaiting review'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Go to onboarding' }),
    ).toHaveAttribute('href', '/onboarding');
  });

  it('says all done when every required item is complete', async () => {
    state.assignments = state.assignments.filter(
      (a) => a.status === 'completed',
    );
    state.meCerts = [{ org: 'csia', track: 'carving', level: 1 }];
    renderWithProviders(<OnboardingCard />);
    expect(await screen.findByText('All done')).toBeInTheDocument();
  });

  it.each([
    ['en', '1 of 2 done'],
    ['zh-CN', '已完成 1 / 2'],
  ])(
    'does not say all done while a basic is missing, in %s',
    async (locale, progress) => {
      localStorage.setItem('ssms.locale', locale);
      state.meCerts = [{ org: 'csia', track: 'carving', level: 1 }];
      state.assignments = [];
      state.meMissingBasics = ['legalName'];
      renderWithProviders(<OnboardingCard />);
      expect(await screen.findByText(progress)).toBeInTheDocument();
      expect(screen.queryByText('All done')).not.toBeInTheDocument();
    },
  );

  it('renders nothing without items', async () => {
    server.use(
      http.get(`${API}/me/documents`, () =>
        HttpResponse.json({
          season: '2026/27',
          locked: false,
          lockReason: null,
          items: [],
        }),
      ),
    );
    const { container } = renderWithProviders(<OnboardingCard />);
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });
});

describe('locked onboarding while pending approval', () => {
  beforeEach(() => {
    state.meApprovalStatus = 'pending';
    state.meCerts = [
      { org: 'csia', track: 'regular', level: 2 },
      { org: 'casi', track: 'park', level: 1 },
    ];
  });

  it('shows the review banner and greyed, non-clickable preview rows', async () => {
    renderWithProviders(<OnboardingPage />);
    expect(
      await screen.findByText('Your profile is being reviewed'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "These open once an admin approves you. We'll email you.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Onboarding' }),
    ).toBeInTheDocument();
    const rows = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(rows.map((r) => r.textContent)).toEqual([
      'Instructor handbookRead',
      'Code of conductSign',
      'CSIA Level 2Upload',
      'CASI Park Level 1Upload',
    ]);
    for (const r of rows) expect(r).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('shows "Nothing to complete yet" when nothing is published', async () => {
    state.templates = [];
    state.meCerts = [];
    renderWithProviders(<OnboardingPage />);
    expect(
      await screen.findByRole('heading', { name: 'Nothing to complete yet' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Your profile is being reviewed.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('renders the locked preview in Chinese', async () => {
    localStorage.setItem('ssms.locale', 'zh-CN');
    renderWithProviders(<OnboardingPage />);
    expect(await screen.findByText('你的资料正在审核中')).toBeInTheDocument();
    expect(screen.getByText('行为准则')).toBeInTheDocument();
    expect(screen.getAllByText('上传')).toHaveLength(2);
  });

  it('shows a locked profile card with document and certification counts', async () => {
    renderWithProviders(<OnboardingCard />);
    expect(
      await screen.findByRole('heading', { name: 'Onboarding · 4 items' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Unlocks when your profile is approved'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "2 documents to sign and 2 membership cards to upload. We'll email you when you can start.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('shows the locked card in Chinese and without counts when empty', async () => {
    localStorage.setItem('ssms.locale', 'zh-CN');
    const { unmount } = renderWithProviders(<OnboardingCard />);
    expect(
      await screen.findByText('审核通过后即可填写 2 份文件并上传 2 张会员卡。'),
    ).toBeInTheDocument();
    unmount();
    state.templates = [];
    state.meCerts = [];
    renderWithProviders(<OnboardingCard />);
    expect(
      await screen.findByRole('heading', { name: '入职资料' }),
    ).toBeInTheDocument();
    expect(screen.getByText('资料审核通过后解锁')).toBeInTheDocument();
    expect(screen.queryByText(/份文件/)).not.toBeInTheDocument();
  });
});

describe('locked onboarding for a rejected instructor', () => {
  beforeEach(() => {
    state.meApprovalStatus = 'rejected';
  });

  it('shows the not-approved banner with no preview rows', async () => {
    renderWithProviders(<OnboardingPage />);
    expect(
      await screen.findByText("Your profile wasn't approved"),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Contact SSnow if you think this is a mistake.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(
      screen.queryByText('Nothing to complete yet'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('Your profile is being reviewed'),
    ).not.toBeInTheDocument();
  });

  it('shows a rejected profile card in en and zh', async () => {
    const { unmount } = renderWithProviders(<OnboardingCard />);
    expect(
      await screen.findByRole('heading', { name: 'Onboarding' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Your profile wasn't approved"),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Contact SSnow if you think this is a mistake.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Unlocks when your profile is approved'),
    ).not.toBeInTheDocument();
    unmount();
    localStorage.setItem('ssms.locale', 'zh-CN');
    renderWithProviders(<OnboardingCard />);
    expect(await screen.findByText('您的资料未通过审核')).toBeInTheDocument();
    expect(screen.getByText('如有疑问，请联系 SSnow。')).toBeInTheDocument();
  });
});

describe('locked onboarding for a deactivated instructor', () => {
  it('shows the deactivated banner with no rows or upload actions', async () => {
    state.meIsActive = false;
    renderWithProviders(<OnboardingPage />);
    expect(
      await screen.findByText('Your profile is deactivated'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/can't sign documents or upload membership cards/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(
      screen.queryByText('Your profile is being reviewed'),
    ).not.toBeInTheDocument();
  });

  it('shows the deactivated lock even for an approved profile', async () => {
    state.meIsActive = false;
    state.meApprovalStatus = 'approved';
    renderWithProviders(<OnboardingPage />);
    expect(
      await screen.findByText('Your profile is deactivated'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Upload:/)).not.toBeInTheDocument();
  });

  it('shows a deactivated profile card in en and zh', async () => {
    state.meIsActive = false;
    const { unmount } = renderWithProviders(<OnboardingCard />);
    expect(
      await screen.findByRole('heading', { name: 'Onboarding' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Your profile is deactivated')).toBeInTheDocument();
    expect(
      screen.queryByText('Unlocks when your profile is approved'),
    ).not.toBeInTheDocument();
    unmount();
    localStorage.setItem('ssms.locale', 'zh-CN');
    renderWithProviders(<OnboardingCard />);
    expect(await screen.findByText('您的资料已下线')).toBeInTheDocument();
    expect(
      screen.getByText(/下线期间无法签署文件或上传会员卡/),
    ).toBeInTheDocument();
  });

  it('shows the deactivated lock when an upload is refused', async () => {
    const user = userEvent.setup();
    renderWithProviders(<OnboardingPage />);
    await user.click(
      await screen.findByRole('button', {
        name: 'Upload: CASI Carving Level 1',
      }),
    );
    state.meIsActive = false;
    const dialog = screen.getByRole('dialog');
    await user.upload(
      within(dialog).getByLabelText(/Membership card/),
      sizedFile('c.pdf', 'application/pdf', 10),
    );
    await user.type(within(dialog).getByLabelText(/Valid until/), '2027-01-01');
    await user.click(within(dialog).getByRole('button', { name: 'Upload' }));
    expect(
      await within(dialog).findByText('Your profile is deactivated'),
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByText('Upload failed. Try again.'),
    ).not.toBeInTheDocument();
  });
});
