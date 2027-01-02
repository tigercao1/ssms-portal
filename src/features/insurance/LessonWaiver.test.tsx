import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Route, Routes } from 'react-router-dom';
import { server } from '@/test/msw';
import { renderWithProviders } from '@/test/render';
import { setViewAs } from '@/lib/viewAs';
import { fakeSession, resetAuth, setSession } from '@/test/supabaseAuth';
import { InsurancePage } from './InsurancePage';
import {
  buildRequest,
  CASEY_EMAIL,
  createInsuranceState,
  insuranceHandlers,
  LOCATIONS,
  myInsurance,
  withRequests,
  type InsuranceMockState,
} from './fixtures';
import { DRAFT_KEY_PREFIX } from './draft';
import type { MyInsurance } from './types';

vi.mock('@/auth/SessionProvider', () => ({
  useSession: () => ({ user: { id: 'auth-1' } }),
}));
vi.mock('@/lib/supabase', () => import('@/test/supabaseAuth'));

const API = 'http://localhost:3000';
const DRAFT_KEY = `${DRAFT_KEY_PREFIX}auth-1`;
let state: InsuranceMockState;

function serve(data: MyInsurance = myInsurance()) {
  state = createInsuranceState(data);
  server.use(
    ...insuranceHandlers(state),
    http.get(`${API}/reference/teaching-locations`, () =>
      HttpResponse.json(LOCATIONS),
    ),
  );
}

beforeEach(() =>
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  ),
);
afterEach(() => {
  vi.unstubAllGlobals();
  setViewAs(null);
});

async function renderPage(
  route = '/insurance/new',
  locale = 'en',
  staleTime?: number,
) {
  if (locale === 'zh-CN') localStorage.setItem('ssms.locale', 'zh-CN');
  const user = userEvent.setup();
  const page = <InsurancePage />;
  renderWithProviders(
    <Routes>
      <Route path="/insurance" element={page} />
      <Route path="/insurance/new" element={page} />
      <Route path="/insurance/new/review" element={page} />
    </Routes>,
    { route, staleTime },
  );
  await screen.findAllByRole('heading', { level: 1 });
  return user;
}

async function lessonWithStudent(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
) {
  await user.click(screen.getByTestId('add-lesson'));
  fireEvent.change(screen.getByLabelText('Date'), {
    target: { value: '2027-01-10' },
  });
  await user.click(screen.getByRole('button', { name: '+ Add student' }));
  const input = screen.getByRole('combobox', {
    name: 'Lesson 1 student 1 name',
  });
  await user.type(input, name);
  return input;
}

const row = () => screen.getByTestId('student');

describe('lesson insurance waivers in the form', () => {
  it('suggests own students with their status and fills the row on pick', async () => {
    serve();
    const user = await renderPage();
    await lessonWithStudent(user, 'ri');
    const list = await screen.findByTestId('student-suggestions');
    expect(within(list).getByText('My students')).toBeInTheDocument();
    const option = within(list).getByRole('option', { name: /Riley Student/ });
    expect(within(option).getByTestId('waiver-tag')).toHaveTextContent(
      '✓ Signed Dec 31, 2026',
    );
    await user.click(option);
    expect(
      screen.getByRole('combobox', { name: 'Lesson 1 student 1 name' }),
    ).toHaveValue('Riley Student');
    await waitFor(() =>
      expect(within(row()).getByTestId('waiver-tag')).toHaveTextContent(
        'Signed Dec 31, 2026',
      ),
    );
    expect(screen.queryByTestId('not-covered')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Review & submit' }));
    await user.click(screen.getByRole('button', { name: 'Submit · $10 due' }));
    await waitFor(() => expect(state.posts).toHaveLength(1));
    expect(state.posts[0]!.lessons[0]!.students).toEqual([
      { name: 'Riley Student', ref: 'ref-riley' },
    ]);
  });

  it('keeps the waiver status out of the way while the suggestions are open', async () => {
    serve();
    const user = await renderPage();
    const input = await lessonWithStudent(user, 'Kai Lin');
    await screen.findByText('None of your students match');
    await waitFor(() =>
      expect(JSON.stringify(state.statusPosts).includes('"Kai Lin"')).toBe(
        true,
      ),
    );
    expect(within(row()).queryByTestId('waiver-tag')).not.toBeInTheDocument();
    expect(screen.queryByTestId('waiver-help')).not.toBeInTheDocument();
    fireEvent.blur(input);
    expect(within(row()).getByTestId('waiver-tag')).toHaveTextContent(
      'Waiting for waiver',
    );
    expect(screen.getByTestId('waiver-help')).toBeInTheDocument();
  });

  it('picks with the keyboard and clears the pick when the name is edited', async () => {
    serve();
    const user = await renderPage();
    const input = await lessonWithStudent(user, 'sam');
    const list = await screen.findByTestId('student-suggestions');
    expect(within(list).getAllByRole('option')).toHaveLength(2);
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(input).toHaveValue('Sam Twin');
    await waitFor(() =>
      expect(within(row()).getByTestId('waiver-tag')).toHaveTextContent(
        'Waiting for waiver',
      ),
    );
    const draft = JSON.parse(localStorage.getItem(DRAFT_KEY)!) as {
      lessons: { students: { ref: string }[] }[];
    };
    expect(draft.lessons[0]!.students[0]!.ref).toBe('ref-sam-b');
    await user.type(input, 'x');
    const edited = JSON.parse(localStorage.getItem(DRAFT_KEY)!) as typeof draft;
    expect(edited.lessons[0]!.students[0]!.ref).toBeNull();
  });

  it('asks which student when two own students share the typed name', async () => {
    serve();
    const user = await renderPage();
    const input = await lessonWithStudent(user, 'Sam Twin');
    fireEvent.blur(input);
    await waitFor(() =>
      expect(within(row()).getByTestId('waiver-tag')).toHaveTextContent(
        'Pick which student',
      ),
    );
    expect(screen.queryByTestId('waiver-help')).not.toBeInTheDocument();
    expect(screen.getByTestId('not-covered')).toHaveTextContent(
      'Not covered until all waivers are signed',
    );
  });

  it('shows an unsigned student as waiting, lets them submit, and checks a waiver by email', async () => {
    serve();
    const user = await renderPage();
    const input = await lessonWithStudent(user, 'Casey Demo');
    fireEvent.blur(input);
    const help = await screen.findByTestId('waiver-help');
    expect(within(row()).getByTestId('waiver-tag')).toHaveTextContent(
      'Waiting for waiver',
    );
    expect(help).toHaveTextContent(
      'Not signed yet? Send them your waiver link.',
    );
    const email = within(help).getByLabelText(
      'Email used on the waiver for Casey Demo',
    );
    await user.type(email, 'someone@example.test');
    await user.click(within(help).getByRole('button', { name: 'Check' }));
    expect(
      await within(help).findByTestId('waiver-check-result'),
    ).toHaveTextContent('No waiver found for this email and name.');
    await user.clear(email);
    await user.type(email, CASEY_EMAIL);
    await user.click(within(help).getByRole('button', { name: 'Check' }));
    await waitFor(() =>
      expect(within(row()).getByTestId('waiver-tag')).toHaveTextContent(
        'Signed Nov 30, 2026',
      ),
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Found Casey Demo. Added to My students.',
    );
    expect(state.checks).toEqual([
      { email: 'someone@example.test', name: 'Casey Demo', date: '2027-01-10' },
      { email: CASEY_EMAIL, name: 'Casey Demo', date: '2027-01-10' },
    ]);
  });

  it('offers the email check for an own student who is still waiting', async () => {
    serve();
    const user = await renderPage();
    const input = await lessonWithStudent(user, 'sam');
    await screen.findByTestId('student-suggestions');
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    fireEvent.blur(input);
    const help = await screen.findByTestId('waiver-help');
    expect(within(row()).getByTestId('waiver-tag')).toHaveTextContent(
      'Waiting for waiver',
    );
    await user.type(
      within(help).getByLabelText('Email used on the waiver for Sam Twin'),
      'sam.family@example.test',
    );
    await user.click(within(help).getByRole('button', { name: 'Check' }));
    expect(
      await within(help).findByTestId('waiver-check-result'),
    ).toHaveTextContent('No waiver found for this email and name.');
    expect(state.checks).toEqual([
      {
        email: 'sam.family@example.test',
        name: 'Sam Twin',
        date: '2027-01-10',
      },
    ]);
  });

  it('keeps the student found by email when an own student has the same name', async () => {
    serve();
    state.students.push({
      ref: 'ref-casey-class',
      name: 'Casey Demo',
      waiver: 'waiting',
      signedAt: null,
    });
    let answer: (() => void) | undefined;
    server.use(
      http.post(`${API}/me/insurance/waiver-check`, async () => {
        state.students.push({
          ref: 'ref-casey',
          name: 'Casey Demo',
          waiver: 'signed',
          signedAt: '2026-11-30T15:00:00Z',
        });
        await new Promise<void>((resolve) => (answer = resolve));
        return HttpResponse.json({
          matched: true,
          student: state.students[state.students.length - 1],
        });
      }),
    );
    const user = await renderPage();
    const input = await lessonWithStudent(user, 'Casey Demo');
    fireEvent.blur(input);
    const help = await screen.findByTestId('waiver-help');
    await user.type(
      within(help).getByLabelText('Email used on the waiver for Casey Demo'),
      CASEY_EMAIL,
    );
    await user.click(within(help).getByRole('button', { name: 'Check' }));
    await waitFor(() => expect(answer).toBeDefined());
    fireEvent(window, new Event('visibilitychange'));
    await waitFor(() =>
      expect(within(row()).getByTestId('waiver-tag')).toHaveTextContent(
        'Pick which student',
      ),
    );
    answer!();
    await waitFor(() =>
      expect(within(row()).getByTestId('waiver-tag')).toHaveTextContent(
        'Signed Nov 30, 2026',
      ),
    );
    const draft = JSON.parse(localStorage.getItem(DRAFT_KEY)!) as {
      lessons: { students: { ref: string }[] }[];
    };
    expect(draft.lessons[0]!.students[0]!.ref).toBe('ref-casey');
  });

  it('says when there were too many email checks', async () => {
    serve();
    const user = await renderPage();
    const input = await lessonWithStudent(user, 'Jordan Sample');
    fireEvent.blur(input);
    const help = await screen.findByTestId('waiver-help');
    await user.type(within(help).getByRole('textbox'), 'limited@example.test');
    await user.click(within(help).getByRole('button', { name: 'Check' }));
    expect(
      await within(help).findByTestId('waiver-check-result'),
    ).toHaveTextContent('Too many checks. Try again in an hour.');
  });

  it('turns Signed by itself when the student signs and the window gets focus', async () => {
    serve();
    const user = await renderPage();
    const input = await lessonWithStudent(user, 'Jordan Sample');
    fireEvent.blur(input);
    await waitFor(() =>
      expect(within(row()).getByTestId('waiver-tag')).toHaveTextContent(
        'Waiting for waiver',
      ),
    );
    state.students.push({
      ref: 'ref-jordan',
      name: 'Jordan Sample',
      waiver: 'signed',
      signedAt: '2027-01-02T15:00:00Z',
    });
    fireEvent(window, new Event('visibilitychange'));
    await waitFor(() =>
      expect(within(row()).getByTestId('waiver-tag')).toHaveTextContent(
        'Signed Jan 2, 2027',
      ),
    );
    expect(screen.queryByTestId('waiver-help')).not.toBeInTheDocument();
  });

  it('opens a draft saved by the previous portal and submits it without vouching', async () => {
    serve();
    localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({
        idempotencyKey: 'old-key',
        savedAt: 1,
        showErrors: false,
        lessons: [
          {
            id: 'l1',
            lessonDate: '2027-01-10',
            durationHours: 1,
            location: '',
            locationOther: '',
            collapsed: false,
            students: [
              { id: 's1', name: 'Riley Student', waiverConfirmed: true },
            ],
          },
        ],
      }),
    );
    const user = await renderPage();
    await waitFor(() =>
      expect(within(row()).getByTestId('waiver-tag')).toHaveTextContent(
        'Signed Dec 31, 2026',
      ),
    );
    await user.click(screen.getByRole('button', { name: 'Review & submit' }));
    await user.click(screen.getByRole('button', { name: 'Submit · $10 due' }));
    await waitFor(() => expect(state.posts).toHaveLength(1));
    expect(state.posts[0]).toEqual({
      idempotencyKey: 'old-key',
      lessons: [
        {
          lessonDate: '2027-01-10',
          durationHours: 1,
          students: [{ name: 'Riley Student' }],
        },
      ],
    });
  });

  it('keeps working without statuses while the API is still the old one', async () => {
    serve();
    server.use(
      http.post(`${API}/me/insurance/waiver-status`, () =>
        HttpResponse.json({ message: 'Cannot POST' }, { status: 404 }),
      ),
      http.get(`${API}/me/insurance/students`, () =>
        HttpResponse.json({ message: 'Cannot GET' }, { status: 404 }),
      ),
    );
    const user = await renderPage();
    await lessonWithStudent(user, 'Riley');
    await user.click(screen.getByRole('button', { name: 'Review & submit' }));
    expect(screen.queryByTestId('waiver-tag')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Submit · $10 due' }),
    ).toBeEnabled();
  });

  it('shows the statuses in Chinese', async () => {
    serve();
    const user = await renderPage('/insurance/new', 'zh-CN');
    await user.click(screen.getByTestId('add-lesson'));
    await user.click(screen.getByRole('button', { name: '＋ 添加学员' }));
    const input = screen.getByRole('combobox', {
      name: '第 1 节第 1 名学员姓名',
    });
    await user.type(input, 'Jordan');
    fireEvent.blur(input);
    await waitFor(() =>
      expect(within(row()).getByTestId('waiver-tag')).toHaveTextContent(
        '等待签署 waiver',
      ),
    );
    expect(screen.getByTestId('not-covered')).toHaveTextContent(
      '所有学员签署 waiver 前不在保障范围内',
    );
  });
});

describe('registered lessons', () => {
  const waiting = () =>
    myInsurance({
      owedCents: 1000,
      unpaidCents: 1000,
      requests: [
        buildRequest(
          {
            id: 'req-w',
            requestNo: 'INS-20270101-0001',
            createdAt: '2027-01-01T15:00:00Z',
            paymentStatus: 'paid',
          },
          [
            {
              lessonDate: '2027-01-10',
              durationHours: 1,
              students: [
                {
                  id: 'st-1',
                  name: 'Sam Twin',
                  waiverConfirmed: false,
                  waiver: 'waiting',
                  signedAt: null,
                  ref: null,
                  match: 'ambiguous',
                },
              ],
            },
          ],
        ),
      ],
    });

  it('lets the instructor pick who a waiting student is on a paid lesson', async () => {
    serve(waiting());
    const user = await renderPage('/insurance');
    const entry = screen.getByTestId('entry');
    expect(within(entry).getByTestId('entry-missing')).toHaveTextContent(
      'Waivers missing: 1',
    );
    await user.click(within(entry).getByRole('button', { expanded: false }));
    expect(within(entry).getByTestId('not-covered')).toBeInTheDocument();
    await user.click(within(entry).getByTestId('pick-student'));
    const panel = within(entry).getByTestId('pick-panel');
    const options = await within(panel).findAllByRole('option');
    await user.click(options[0]!);
    await waitFor(() =>
      expect(state.picks).toEqual([
        { recordId: 'req-w-l1', studentId: 'st-1', ref: 'ref-sam-a' },
      ]),
    );
    await waitFor(() =>
      expect(within(entry).getByTestId('waiver-tag')).toHaveTextContent(
        'Signed Nov 2, 2026',
      ),
    );
    expect(within(entry).queryByTestId('not-covered')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Updated Sam Twin');
  });

  it('turns a registered student Signed when the instructor comes back to the tab', async () => {
    serve(waiting());
    const lesson = state.data.requests[0]!.lessons[0]!;
    const student = lesson.students[0]!;
    Object.assign(student, { name: 'Theo Park', match: 'none' });
    const user = await renderPage('/insurance', 'en', 30_000);
    const entry = screen.getByTestId('entry');
    await user.click(within(entry).getByRole('button', { expanded: false }));
    expect(within(entry).getByTestId('waiver-tag')).toHaveTextContent(
      'Waiting for waiver',
    );
    Object.assign(student, {
      waiver: 'signed',
      signedAt: '2027-01-02T15:00:00Z',
      ref: 'ref-theo',
      match: 'name',
    });
    lesson.waiversComplete = true;
    fireEvent(window, new Event('visibilitychange'));
    await waitFor(() =>
      expect(within(entry).getByTestId('waiver-tag')).toHaveTextContent(
        'Signed Jan 2, 2027',
      ),
    );
    expect(within(entry).queryByTestId('not-covered')).not.toBeInTheDocument();
  });

  it('shows statuses but no pick while an admin views as the instructor', async () => {
    serve(waiting());
    resetAuth();
    setSession(fakeSession());
    setViewAs({
      sessionId: 'sess-1',
      expiresAt: '2999-01-01T00:00:00Z',
      actorUserId: 'auth-1',
      instructor: { id: 'inst-1', name: 'Jane', email: 'jane@example.com' },
    });
    const user = await renderPage('/insurance');
    const entry = screen.getByTestId('entry');
    await user.click(within(entry).getByRole('button', { expanded: false }));
    expect(within(entry).getByTestId('waiver-tag')).toHaveTextContent(
      'Pick which student',
    );
    expect(within(entry).queryByTestId('pick-student')).not.toBeInTheDocument();
  });

  it('shows a record from before this release as confirmed by the instructor', async () => {
    serve(withRequests);
    const user = await renderPage('/insurance');
    const entry = screen.getAllByTestId('entry')[0]!;
    await user.click(within(entry).getByRole('button', { expanded: false }));
    const tags = within(entry).getAllByTestId('waiver-tag');
    expect(tags.length).toBeGreaterThan(0);
    for (const tag of tags)
      expect(tag).toHaveTextContent('Confirmed by instructor');
    expect(
      within(entry).queryByTestId('entry-missing'),
    ).not.toBeInTheDocument();
    expect(within(entry).queryByTestId('pick-student')).not.toBeInTheDocument();
  });
});
