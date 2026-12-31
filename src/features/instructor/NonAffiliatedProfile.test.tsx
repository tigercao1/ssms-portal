import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import { focusManager } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Route, Routes } from 'react-router-dom';
import { ProfileViewPage } from './ProfileViewPage';
import { EditProfilePage } from './EditProfilePage';
import { AffiliatedOnly } from './AffiliatedOnly';
import { renderWithProviders } from '@/test/render';
import { fakeProfile, server } from '@/test/msw';
import type { InstructorProfile, UpdateProfileBody } from '@/lib/types';
import type {
  CertificationChecklistItem,
  MissingBasic,
  MyChecklist,
} from '@/features/documents/api';

const API = 'http://localhost:3000';

const basic: InstructorProfile = {
  ...fakeProfile,
  instructorType: 'non_affiliated',
  firstName: 'Nia',
  lastName: 'Basin',
  dateOfBirth: '1990-04-12',
  bioEn: 'Should not show',
  minStudentAge: 8,
};

const pendingCard: CertificationChecklistItem = {
  type: 'certification',
  org: 'csia',
  track: 'regular',
  level: 4,
  uploadId: 'cu-1',
  reviewStatus: null,
  reviewNote: null,
  validUntil: '2027-06-30',
  state: 'pending',
};

let requested: string[] = [];
const onRequest = ({ request }: { request: Request }) => {
  requested.push(new URL(request.url).pathname);
};

beforeEach(() => {
  requested = [];
  server.events.on('request:start', onRequest);
});
afterEach(() => {
  server.events.removeListener('request:start', onRequest);
  focusManager.setFocused(undefined);
});

function serve(
  profile: Partial<InstructorProfile> = {},
  missingBasics: MissingBasic[] = [],
  locked = false,
) {
  const patches: UpdateProfileBody[] = [];
  server.use(
    http.get(`${API}/me/instructor`, () =>
      HttpResponse.json({ ...basic, ...profile }),
    ),
    http.patch(`${API}/me/instructor`, async ({ request }) => {
      const body = (await request.json()) as UpdateProfileBody;
      patches.push(body);
      return HttpResponse.json({ ...basic, ...profile, ...body });
    }),
    http.get(`${API}/me/documents`, () =>
      HttpResponse.json({
        season: '2026/27',
        locked,
        lockReason: locked ? 'pending_approval' : null,
        complete: false,
        items: [pendingCard],
        missingBasics,
      } satisfies MyChecklist),
    ),
  );
  return patches;
}

describe('Non-affiliated profile page', () => {
  it('shows only the basics and none of the teaching cards', async () => {
    serve({ approvalStatus: 'approved' });
    renderWithProviders(<ProfileViewPage />);

    expect(
      await screen.findByRole('heading', { name: 'Nia Basin' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Legal name')).toBeInTheDocument();
    expect(screen.getByText('Date of birth')).toBeInTheDocument();
    expect(screen.getByText('Apr 12, 1990')).toBeInTheDocument();
    const cards = screen
      .getByRole('heading', { name: 'Membership cards' })
      .closest('div')!;
    expect(within(cards).getByText('CSIA Level 4')).toBeInTheDocument();
    expect(
      await within(cards).findByText('Awaiting review'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Preferred language')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Used for emails from SSMS. To change the language of this portal, use the language switch in the header.',
      ),
    ).toBeInTheDocument();

    for (const hidden of [
      'Letter of engagement',
      'Earnings statements',
      'Google Calendar',
      'Bio',
      'Teaching locations',
      'Languages',
      'Course levels offered',
      'Trainer status',
      'Minimum student age',
      'Should not show',
      'Not live',
    ])
      expect(screen.queryByText(hidden)).not.toBeInTheDocument();
  });

  it('asks nothing of the endpoints that refuse them', async () => {
    serve({ approvalStatus: 'approved' });
    renderWithProviders(<ProfileViewPage />);
    await screen.findByRole('heading', { name: 'Nia Basin' });
    await waitFor(() => expect(requested).toContain('/me/documents'));
    for (const path of [
      '/me/go-live',
      '/me/employment-letter',
      '/me/earnings-statements',
      '/me/instructor/calendar',
      '/me/lessons',
    ])
      expect(requested).not.toContain(path);
  });

  it('says onboarding opens on approval, without going live', async () => {
    serve({ approvalStatus: 'pending' });
    renderWithProviders(<ProfileViewPage />);
    expect(
      await screen.findByText(
        'Your profile is pending review. You can keep editing. Onboarding opens once an admin approves it.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/goes live/)).not.toBeInTheDocument();
  });

  it('names the missing basics while the profile is pending, so they can fix them early', async () => {
    serve({ approvalStatus: 'pending' }, ['legalName', 'membershipCard'], true);
    renderWithProviders(<ProfileViewPage />);
    expect(
      await screen.findByText(
        /Your profile also needs: your legal name and a membership card\./,
      ),
    ).toBeInTheDocument();
  });

  it('names the missing basics on the onboarding card', async () => {
    serve({ approvalStatus: 'approved' }, ['dateOfBirth', 'membershipCard']);
    renderWithProviders(<ProfileViewPage />);
    expect(
      await screen.findByText(
        /Your profile also needs: your date of birth and a membership card\./,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('All done')).not.toBeInTheDocument();
    expect(screen.queryByText(/official website/)).not.toBeInTheDocument();
  });

  it('says on the onboarding card that documents are on their way', async () => {
    serve({ approvalStatus: 'approved' }, ['documents']);
    renderWithProviders(<ProfileViewPage />);
    expect(
      await screen.findByText(
        'Your safety documents will appear on the Onboarding page once they are sent to you. Nothing is needed from you for now.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('All done')).not.toBeInTheDocument();
    expect(screen.queryByText(/0 of 0/)).not.toBeInTheDocument();
  });

  it('shows a deactivated account without the public directory', async () => {
    serve({ approvalStatus: 'approved', isActive: false });
    renderWithProviders(<ProfileViewPage />);
    expect(
      await screen.findByText('Your account is deactivated.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/public directory/)).not.toBeInTheDocument();
  });

  it('shows the basics in Chinese', async () => {
    localStorage.setItem('ssms.locale', 'zh-CN');
    serve({ approvalStatus: 'pending' }, ['legalName']);
    renderWithProviders(<ProfileViewPage />);
    expect(
      await screen.findByText(
        '您的资料正在审核中。您可以继续编辑，管理员通过后即可开始填写入职资料。',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '会员卡' })).toBeInTheDocument();
  });
});

describe('Non-affiliated profile edit', () => {
  it('asks only for legal name, date of birth and certifications', async () => {
    serve();
    renderWithProviders(<EditProfilePage />);
    expect(
      await screen.findByRole('heading', { name: 'Basic information' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/First name/)).toHaveValue('Nia');
    expect(screen.getByLabelText(/Last name/)).toHaveValue('Basin');
    expect(screen.getByLabelText(/Date of birth/)).toHaveValue('1990-04-12');
    expect(
      screen.getByText(
        'Add each certification you hold. You upload its membership card on the Onboarding page.',
      ),
    ).toBeInTheDocument();
    for (const hidden of [
      /Display name/,
      /Bio/,
      /Minimum student age/,
      /Profile photo/,
    ])
      expect(screen.queryByLabelText(hidden)).not.toBeInTheDocument();
    for (const hidden of [
      'Teaching',
      'Teaching locations',
      'Trainer status',
      'More photos',
    ])
      expect(screen.queryByText(hidden)).not.toBeInTheDocument();
  });

  function renderEdit() {
    return renderWithProviders(
      <Routes>
        <Route path="/profile/edit" element={<EditProfilePage />} />
        <Route path="/profile" element={<p>Profile page</p>} />
      </Routes>,
      { route: '/profile/edit' },
    );
  }

  it('saves only the fields that changed', async () => {
    const patches = serve();
    const user = userEvent.setup();
    renderEdit();
    const dob = await screen.findByLabelText(/Date of birth/);
    await user.clear(dob);
    await user.type(dob, '1991-05-06');
    await user.clear(screen.getByLabelText(/Last name/));
    await user.type(screen.getByLabelText(/Last name/), 'Delta');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Profile page')).toBeInTheDocument();
    expect(patches).toEqual([{ lastName: 'Delta', dateOfBirth: '1991-05-06' }]);
  });

  it('returns to the profile without a request when nothing changed', async () => {
    const patches = serve();
    renderEdit();
    await screen.findByLabelText(/Date of birth/);
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Profile page')).toBeInTheDocument();
    expect(patches).toEqual([]);
  });

  it('shows newer data that arrives while editing and keeps the edit', async () => {
    let profile: InstructorProfile = { ...basic };
    const patches: UpdateProfileBody[] = [];
    server.use(
      http.get(`${API}/me/instructor`, () => HttpResponse.json(profile)),
      http.patch(`${API}/me/instructor`, async ({ request }) => {
        const body = (await request.json()) as UpdateProfileBody;
        patches.push(body);
        return HttpResponse.json({ ...profile, ...body });
      }),
    );
    const user = userEvent.setup();
    renderEdit();
    const dob = await screen.findByLabelText(/Date of birth/);
    await user.clear(dob);
    await user.type(dob, '1991-05-06');

    profile = { ...profile, lastName: 'Admin' };
    act(() => focusManager.setFocused(false));
    act(() => focusManager.setFocused(true));

    await waitFor(() =>
      expect(screen.getByLabelText(/Last name/)).toHaveValue('Admin'),
    );
    expect(screen.getByLabelText(/Date of birth/)).toHaveValue('1991-05-06');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Profile page')).toBeInTheDocument();
    expect(patches).toEqual([{ dateOfBirth: '1991-05-06' }]);
  });
});

describe('Lessons & pay for a non-affiliated instructor', () => {
  function renderLessons() {
    renderWithProviders(
      <Routes>
        <Route
          path="/lessons"
          element={
            <AffiliatedOnly>
              <p>Lessons page</p>
            </AffiliatedOnly>
          }
        />
        <Route path="/profile" element={<p>Profile page</p>} />
      </Routes>,
      { route: '/lessons' },
    );
  }

  it('sends them to their profile instead of a broken page', async () => {
    serve();
    renderLessons();
    expect(await screen.findByText('Profile page')).toBeInTheDocument();
    expect(screen.queryByText('Lessons page')).not.toBeInTheDocument();
    expect(requested).not.toContain('/me/lessons');
  });

  it('opens the page for our instructors and for a profile without a type', async () => {
    serve({ instructorType: undefined });
    renderLessons();
    expect(await screen.findByText('Lessons page')).toBeInTheDocument();
  });
});
