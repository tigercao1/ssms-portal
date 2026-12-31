import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { focusManager } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { useState } from 'react';
import { Route, Routes } from 'react-router-dom';
import { AdminDetailPage } from './AdminDetailPage';
import { renderWithProviders } from '@/test/render';
import { fakeAdminList, fakeProfile, server } from '@/test/msw';
import type {
  AdminInstructorRecord,
  InstructorProfile,
  UserRole,
} from '@/lib/types';

const API = 'http://localhost:3000';

const session = vi.hoisted(() => ({ userId: 'admin-self' }));

vi.mock('@/auth/SessionProvider', () => ({
  useSession: () => ({
    isAdmin: true,
    user: { id: session.userId, email: 'admin@example.com' },
    signOut: vi.fn(),
  }),
}));

function serveRecord(
  overrides: Partial<AdminInstructorRecord>,
  initialRole: UserRole = 'instructor',
  profileOverrides: Partial<InstructorProfile> = {},
) {
  let profile: InstructorProfile = { ...fakeProfile, ...profileOverrides };
  const calls: string[] = [];
  const uploads: string[] = [];
  const profileBodies: unknown[] = [];
  let record: AdminInstructorRecord = {
    ...(fakeAdminList[0] as AdminInstructorRecord),
    ...overrides,
  };
  let role = initialRole;
  const activationBodies: unknown[] = [];
  const approvalBodies: unknown[] = [];
  const roleBodies: unknown[] = [];
  server.use(
    http.patch(`${API}/admin/instructors/:id/approval`, async ({ request }) => {
      const body = (await request.json()) as {
        approvalStatus: AdminInstructorRecord['approvalStatus'];
      };
      approvalBodies.push(body);
      record = { ...record, approvalStatus: body.approvalStatus };
      return HttpResponse.json(record);
    }),
    http.get(`${API}/admin/instructors/:id`, () => HttpResponse.json(record)),
    http.get(`${API}/admin/instructors/:id/profile`, () =>
      HttpResponse.json(profile),
    ),
    http.patch(`${API}/admin/instructors/:id`, async ({ request, params }) => {
      const body = (await request.json()) as Partial<InstructorProfile>;
      calls.push(`PATCH /admin/instructors/${params.id}`);
      profileBodies.push(body);
      profile = { ...profile, ...body } as InstructorProfile;
      return HttpResponse.json(profile);
    }),
    http.post(
      `${API}/admin/instructors/:id/photo/signed-upload-url`,
      async ({ request, params }) => {
        calls.push(
          `POST /admin/instructors/${params.id}/photo/signed-upload-url`,
        );
        expect(await request.json()).toEqual({
          contentType: 'image/png',
          contentLength: 4,
        });
        return HttpResponse.json({
          uploadUrl: 'http://storage.test/upload',
          token: 'tok',
          publicUrl: 'http://storage.test/photo.png',
          path: 'inst-1/photo.png',
        });
      },
    ),
    http.put('http://storage.test/upload', async ({ request }) => {
      calls.push('PUT storage');
      uploads.push(await request.text());
      return new HttpResponse(null, { status: 200 });
    }),
    http.post(`${API}/admin/instructors/:id/photo/confirm`, ({ params }) => {
      calls.push(`POST /admin/instructors/${params.id}/photo/confirm`);
      profile = {
        ...profile,
        profilePhotoUrl: 'http://storage.test/photo.png',
      };
      return HttpResponse.json(profile);
    }),
    http.post(`${API}/me/instructor/photo/*`, () => {
      calls.push('instructor photo route');
      return HttpResponse.json({}, { status: 500 });
    }),
    http.patch(
      `${API}/admin/instructors/:id/activation`,
      async ({ request }) => {
        const body = (await request.json()) as { isActive: boolean };
        activationBodies.push(body);
        record = {
          ...record,
          isActive: body.isActive,
          updatedAt: new Date().toISOString(),
        };
        return HttpResponse.json(record);
      },
    ),
    http.get(`${API}/admin/users/:id/role`, () => HttpResponse.json({ role })),
    http.patch(`${API}/admin/users/:id/role`, async ({ request, params }) => {
      const body = (await request.json()) as { role: UserRole };
      roleBodies.push({ userId: params.id, ...body });
      const previousRole = role;
      role = body.role;
      return HttpResponse.json({
        userId: params.id,
        role,
        previousRole,
        changed: previousRole !== role,
      });
    }),
  );
  return {
    activationBodies,
    approvalBodies,
    roleBodies,
    profileBodies,
    calls,
    uploads,
    editElsewhere: (patch: Partial<InstructorProfile>) => {
      profile = { ...profile, ...patch };
    },
  };
}

async function refetchOnFocus() {
  act(() => focusManager.setFocused(false));
  act(() => focusManager.setFocused(true));
}

function renderDetail() {
  return renderWithProviders(
    <Routes>
      <Route path="/admin/instructors/:id" element={<AdminDetailPage />} />
    </Routes>,
    { route: '/admin/instructors/inst-1' },
  );
}

beforeEach(() => {
  session.userId = 'admin-self';
});

afterEach(() => {
  focusManager.setFocused(undefined);
});

describe('AdminDetailPage actions', () => {
  it('takes an active instructor offline only after confirming', async () => {
    const { activationBodies: bodies } = serveRecord({
      approvalStatus: 'approved',
      isActive: true,
    });
    renderDetail();

    expect(await screen.findByText('Active')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Put online' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('switch', { name: 'Activate' }),
    ).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Take offline' }));
    expect(screen.getByText(/notified by email/)).toBeInTheDocument();
    expect(bodies).toHaveLength(0);

    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(bodies).toEqual([{ isActive: false }]));
    expect(
      await screen.findByRole('button', { name: 'Put online' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Inactive')).toBeInTheDocument();
  });

  it('puts an inactive instructor back online after confirming', async () => {
    const { activationBodies: bodies } = serveRecord({
      approvalStatus: 'approved',
      isActive: false,
    });
    renderDetail();

    expect(await screen.findByText('Inactive')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Put online' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(bodies).toEqual([{ isActive: true }]));
  });

  it('cancelling the confirm step sends nothing', async () => {
    const { activationBodies: bodies } = serveRecord({
      approvalStatus: 'approved',
      isActive: true,
    });
    renderDetail();

    await userEvent.click(
      await screen.findByRole('button', { name: 'Take offline' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(
      screen.getByRole('button', { name: 'Take offline' }),
    ).toBeInTheDocument();
    expect(bodies).toHaveLength(0);
  });

  it('groups approve and reject for pending instructors without an offline action', async () => {
    serveRecord({ approvalStatus: 'pending', isActive: true });
    renderDetail();

    expect(
      await screen.findByRole('button', { name: 'Approve' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reject' })).toBeInTheDocument();
    expect(screen.getByText('Pending')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Take offline' }),
    ).not.toBeInTheDocument();
  });

  it('shows the rejected status right after rejecting', async () => {
    const { approvalBodies } = serveRecord({ approvalStatus: 'pending' });
    renderDetail();

    await userEvent.type(
      await screen.findByLabelText('Reason (optional)'),
      'Missing certs',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Reject' }));

    expect(await screen.findByText('Rejected')).toBeInTheDocument();
    expect(screen.queryByText('Pending')).not.toBeInTheDocument();
    expect(approvalBodies).toEqual([
      { approvalStatus: 'rejected', reason: 'Missing certs' },
    ]);
    expect(
      screen.queryByRole('button', { name: 'Reject' }),
    ).not.toBeInTheDocument();
  });

  it('refetches the status when the approval request fails after saving', async () => {
    serveRecord({ approvalStatus: 'pending' });
    let record: AdminInstructorRecord = {
      ...(fakeAdminList[0] as AdminInstructorRecord),
      approvalStatus: 'pending',
    };
    server.use(
      http.get(`${API}/admin/instructors/:id`, () => HttpResponse.json(record)),
      http.patch(`${API}/admin/instructors/:id/approval`, () => {
        record = { ...record, approvalStatus: 'rejected' };
        return HttpResponse.json({}, { status: 500 });
      }),
    );
    renderDetail();

    await userEvent.click(
      await screen.findByRole('button', { name: 'Reject' }),
    );

    expect(await screen.findByText('Rejected')).toBeInTheDocument();
  });

  it('re-approves a rejected instructor only after confirming', async () => {
    const { approvalBodies } = serveRecord({ approvalStatus: 'rejected' });
    renderDetail();

    expect(await screen.findByText('Rejected')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Approve' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Reject' }),
    ).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Re-approve' }));
    expect(screen.getByText(/notified by email/)).toBeInTheDocument();
    expect(approvalBodies).toHaveLength(0);

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(approvalBodies).toHaveLength(0);

    await userEvent.click(screen.getByRole('button', { name: 'Re-approve' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() =>
      expect(approvalBodies).toEqual([{ approvalStatus: 'approved' }]),
    );
    expect(
      await screen.findByText('Approved', {
        selector: '.text-status-approved',
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Re-approve' }),
    ).not.toBeInTheDocument();
  });

  it('shows an error when re-approval fails', async () => {
    serveRecord({ approvalStatus: 'rejected' });
    server.use(
      http.patch(`${API}/admin/instructors/:id/approval`, () =>
        HttpResponse.json({}, { status: 400 }),
      ),
    );
    renderDetail();

    await userEvent.click(
      await screen.findByRole('button', { name: 'Re-approve' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(
      await screen.findByText('Something went wrong.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Rejected')).toBeInTheDocument();
  });

  it('shows an error when the approval request fails', async () => {
    serveRecord({ approvalStatus: 'pending', isActive: true });
    const approvalBodies: unknown[] = [];
    server.use(
      http.patch(
        `${API}/admin/instructors/:id/approval`,
        async ({ request }) => {
          approvalBodies.push(await request.json());
          return HttpResponse.json({}, { status: 500 });
        },
      ),
    );
    renderDetail();

    expect(screen.queryByText('Something went wrong.')).not.toBeInTheDocument();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Approve' }),
    );

    expect(
      await screen.findByText('Something went wrong.'),
    ).toBeInTheDocument();
    expect(approvalBodies).toEqual([{ approvalStatus: 'approved' }]);
    expect(screen.getByText('Pending')).toBeInTheDocument();
  });
});

describe('AdminDetailPage role', () => {
  it('shows the instructor role and only allows promoting', async () => {
    const { roleBodies } = serveRecord({}, 'instructor');
    renderDetail();

    expect(await screen.findByText('Instructor')).toBeInTheDocument();
    const promote = screen.getByRole('button', { name: 'Promote to admin' });
    const demote = screen.getByRole('button', { name: 'Demote to instructor' });
    expect(promote).toBeEnabled();
    expect(demote).toBeDisabled();
    expect(demote).toHaveAccessibleDescription('Already an instructor.');

    await userEvent.click(promote);
    await waitFor(() =>
      expect(roleBodies).toEqual([{ userId: 'auth-1', role: 'admin' }]),
    );
    expect(await screen.findByText('Admin')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Promote to admin' }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Demote to instructor' }),
    ).toBeEnabled();
  });

  it('shows the admin role and only allows demoting', async () => {
    serveRecord({}, 'admin');
    renderDetail();

    expect(await screen.findByText('Admin')).toBeInTheDocument();
    const promote = screen.getByRole('button', { name: 'Promote to admin' });
    expect(promote).toBeDisabled();
    expect(promote).toHaveAccessibleDescription('Already an admin.');
    expect(
      screen.getByRole('button', { name: 'Demote to instructor' }),
    ).toBeEnabled();
  });

  it('keeps the self-edit guard', async () => {
    session.userId = 'auth-1';
    serveRecord({}, 'admin');
    renderDetail();

    expect(await screen.findByText('Admin')).toBeInTheDocument();
    expect(
      screen.getByText('You can’t change your own role.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Promote to admin' }),
    ).not.toBeInTheDocument();
  });
});

describe('AdminDetailPage profile editor', () => {
  const richProfile: Partial<InstructorProfile> = {
    preferredLanguage: 'zh-CN',
    minStudentAge: 9,
    trainerStatus: [
      {
        discipline: 'snowboard',
        rookieSessionCompleted: true,
        trainerExamPassed: false,
        trainerLevel: 2,
        display: null,
      },
    ],
  };

  it('prefills every field and submits only the changed ones', async () => {
    const { profileBodies, calls } = serveRecord({}, 'instructor', richProfile);
    renderDetail();

    const name = await screen.findByDisplayValue('Jane Snow');
    expect(screen.getByDisplayValue('简雪')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Veteran instructor.')).toBeInTheDocument();
    expect(screen.getByLabelText(/Minimum student age/)).toHaveValue(9);
    expect(screen.getByLabelText('Preferred language')).toHaveValue('zh-CN');
    expect(screen.getByDisplayValue('CSIA')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Snowboard')).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: 'Whistler', pressed: true }),
    ).toBeInTheDocument();

    await userEvent.clear(name);
    await userEvent.type(name, 'Jane Powder');
    const age = screen.getByLabelText(/Minimum student age/);
    await userEvent.clear(age);
    await userEvent.type(age, '12');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(profileBodies).toHaveLength(1));
    expect(calls).toEqual(['PATCH /admin/instructors/inst-1']);
    expect(profileBodies[0]).toEqual({
      displayNameEn: 'Jane Powder',
      minStudentAge: 12,
    });
    expect(await screen.findByText('Saved')).toBeInTheDocument();
  });

  it('defaults the minimum student age to 5 when the profile lacks it', async () => {
    const { profileBodies } = serveRecord({}, 'instructor', {
      minStudentAge: undefined,
    });
    renderDetail();

    const age = await screen.findByLabelText(/Minimum student age/);
    expect(age).toHaveValue(5);
    await userEvent.clear(age);
    await userEvent.type(age, '6');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(profileBodies).toHaveLength(1));
    expect(profileBodies[0]).toEqual({ minStudentAge: 6 });
  });

  it('sends a whole list when one item in it changes', async () => {
    const { profileBodies } = serveRecord({}, 'instructor', richProfile);
    renderDetail();

    await userEvent.click(
      await screen.findByRole('button', { name: 'Whistler', pressed: true }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(profileBodies).toHaveLength(1));
    expect(profileBodies[0]).toEqual({ teachingLocationIds: [] });
  });

  it('shows newer data for fields the admin has not touched', async () => {
    const { editElsewhere } = serveRecord({}, 'instructor', richProfile);
    renderDetail();
    await screen.findByDisplayValue('Jane Snow');

    editElsewhere({
      displayNameEn: 'Jane Elsewhere',
      dateOfBirth: '1990-05-01',
      bioEn: 'Edited by Jane.',
    });
    await refetchOnFocus();

    expect(
      await screen.findByDisplayValue('Jane Elsewhere'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Date of birth/)).toHaveValue('1990-05-01');
    expect(screen.getByDisplayValue('Edited by Jane.')).toBeInTheDocument();
  });

  it('loads newer data when the page is opened again with a warm cache', async () => {
    const { editElsewhere } = serveRecord({}, 'instructor', richProfile);
    function Reopen() {
      const [open, setOpen] = useState(true);
      return (
        <>
          <button onClick={() => setOpen((o) => !o)}>Toggle</button>
          {open && <AdminDetailPage />}
        </>
      );
    }
    renderWithProviders(
      <Routes>
        <Route path="/admin/instructors/:id" element={<Reopen />} />
      </Routes>,
      { route: '/admin/instructors/inst-1', staleTime: 30_000 },
    );
    await screen.findByDisplayValue('Jane Snow');

    await userEvent.click(screen.getByRole('button', { name: 'Toggle' }));
    editElsewhere({ displayNameEn: 'Jane Elsewhere' });
    await userEvent.click(screen.getByRole('button', { name: 'Toggle' }));

    expect(
      await screen.findByDisplayValue('Jane Elsewhere'),
    ).toBeInTheDocument();
  });

  it('keeps what the admin typed when newer data arrives', async () => {
    const { editElsewhere, profileBodies } = serveRecord(
      {},
      'instructor',
      richProfile,
    );
    renderDetail();
    const name = await screen.findByDisplayValue('Jane Snow');
    await userEvent.clear(name);
    await userEvent.type(name, 'Jane Admin');

    editElsewhere({
      displayNameEn: 'Jane Elsewhere',
      dateOfBirth: '1990-05-01',
    });
    await refetchOnFocus();

    await waitFor(() =>
      expect(screen.getByLabelText(/Date of birth/)).toHaveValue('1990-05-01'),
    );
    expect(name).toHaveValue('Jane Admin');

    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(profileBodies).toHaveLength(1));
    expect(profileBodies[0]).toEqual({ displayNameEn: 'Jane Admin' });
  });

  it('never writes an older value over a field it did not change', async () => {
    const { editElsewhere, profileBodies } = serveRecord(
      {},
      'instructor',
      richProfile,
    );
    renderDetail();
    const bio = await screen.findByDisplayValue('Veteran instructor.');

    editElsewhere({ dateOfBirth: '1990-05-01' });
    await userEvent.clear(bio);
    await userEvent.type(bio, 'Admin bio.');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(profileBodies).toHaveLength(1));
    expect(profileBodies[0]).toEqual({ bioEn: 'Admin bio.' });
    await waitFor(() =>
      expect(screen.getByLabelText(/Date of birth/)).toHaveValue('1990-05-01'),
    );
  });

  it('sends each change once over two saves in a row', async () => {
    const { profileBodies } = serveRecord({}, 'instructor', richProfile);
    renderDetail();
    const name = await screen.findByDisplayValue('Jane Snow');
    await userEvent.clear(name);
    await userEvent.type(name, 'Jane Powder');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(profileBodies).toHaveLength(1));
    expect(await screen.findByText('Saved')).toBeInTheDocument();

    const age = screen.getByLabelText(/Minimum student age/);
    await userEvent.clear(age);
    await userEvent.type(age, '12');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(profileBodies).toHaveLength(2));
    expect(profileBodies).toEqual([
      { displayNameEn: 'Jane Powder' },
      { minStudentAge: 12 },
    ]);
    expect(name).toHaveValue('Jane Powder');
    expect(age).toHaveValue(12);
  });

  it('saves nothing when nothing changed', async () => {
    const { profileBodies } = serveRecord({}, 'instructor', richProfile);
    renderDetail();
    await screen.findByDisplayValue('Jane Snow');

    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(profileBodies).toEqual([]);
  });

  it.each(['19', '-1', '2.5', ''])(
    'rejects a minimum student age of %j without saving',
    async (value) => {
      const { profileBodies } = serveRecord({}, 'instructor', richProfile);
      renderDetail();

      const age = await screen.findByLabelText(/Minimum student age/);
      await userEvent.clear(age);
      if (value) await userEvent.type(age, value);
      fireEvent.submit(age.closest('form') as HTMLFormElement);

      expect(
        await screen.findByText(
          value
            ? 'Enter a whole number from 0 to 18.'
            : 'This field is required.',
        ),
      ).toBeInTheDocument();
      expect(profileBodies).toHaveLength(0);
    },
  );
});

describe('AdminDetailPage legal name', () => {
  it('prefills the names and sends only the changed one', async () => {
    const { profileBodies } = serveRecord({}, 'instructor', {
      firstName: 'Jane',
      lastName: 'Snow',
    });
    renderDetail();

    const first = await screen.findByRole('textbox', { name: /First name/ });
    expect(first).toHaveValue('Jane');
    expect(screen.getByRole('textbox', { name: /Last name/ })).toHaveValue(
      'Snow',
    );
    await userEvent.clear(first);
    await userEvent.type(first, 'Janet');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(profileBodies).toHaveLength(1));
    expect(profileBodies[0]).toMatchObject({ firstName: 'Janet' });
    expect(profileBodies[0]).not.toHaveProperty('lastName');
  });

  it('shows a newer last name while the first name is being edited', async () => {
    const { profileBodies, editElsewhere } = serveRecord({}, 'instructor', {
      firstName: 'Jane',
      lastName: 'Snow',
    });
    renderDetail();

    const first = await screen.findByRole('textbox', { name: /First name/ });
    const last = screen.getByRole('textbox', { name: /Last name/ });
    await userEvent.clear(first);
    await userEvent.type(first, 'Janet');
    editElsewhere({ firstName: 'Jo', lastName: 'Frost' });
    await refetchOnFocus();

    await waitFor(() => expect(last).toHaveValue('Frost'));
    expect(first).toHaveValue('Janet');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(profileBodies).toHaveLength(1));
    expect(profileBodies[0]).toEqual({ firstName: 'Janet' });
  });

  it('blocks clearing a name that was set', async () => {
    const { profileBodies } = serveRecord({}, 'instructor', {
      firstName: 'Jane',
      lastName: 'Snow',
    });
    renderDetail();

    const last = await screen.findByRole('textbox', { name: /Last name/ });
    await userEvent.clear(last);
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(
      await screen.findByText('This field is required.'),
    ).toBeInTheDocument();
    expect(last).toHaveAttribute('aria-invalid', 'true');
    expect(profileBodies).toHaveLength(0);
  });

  it('leaves empty names optional until one is entered', async () => {
    const { profileBodies } = serveRecord({});
    renderDetail();

    const first = await screen.findByRole('textbox', { name: /First name/ });
    expect(first).toHaveValue('');
    await userEvent.type(first, 'Jane');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(
      await screen.findByText('This field is required.'),
    ).toBeInTheDocument();
    expect(profileBodies).toHaveLength(0);

    await userEvent.type(
      screen.getByRole('textbox', { name: /Last name/ }),
      'Snow',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(profileBodies).toHaveLength(1));
    expect(profileBodies[0]).toMatchObject({
      firstName: 'Jane',
      lastName: 'Snow',
    });
  });
});

describe('AdminDetailPage photo', () => {
  it('uploads through the admin photo routes', async () => {
    const { calls, uploads } = serveRecord({});
    const { container } = renderDetail();

    await screen.findByDisplayValue('Jane Snow');
    expect(
      screen.queryByRole('button', { name: 'Remove photo' }),
    ).not.toBeInTheDocument();
    const input = container.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement;
    await userEvent.upload(
      input,
      new File(['abcd'], 'me.png', { type: 'image/png' }),
    );

    expect(
      await screen.findByRole('img', { name: 'Jane Snow' }),
    ).toHaveAttribute('src', 'http://storage.test/photo.png');
    expect(calls).toEqual([
      'POST /admin/instructors/inst-1/photo/signed-upload-url',
      'PUT storage',
      'POST /admin/instructors/inst-1/photo/confirm',
    ]);
    expect(uploads).toEqual(['abcd']);
  });

  it('removes the photo with a null profilePhotoUrl', async () => {
    const { profileBodies } = serveRecord({}, 'instructor', {
      profilePhotoUrl: 'http://storage.test/old.png',
    });
    renderDetail();

    expect(
      await screen.findByRole('img', { name: 'Jane Snow' }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remove photo' }));

    await waitFor(() =>
      expect(profileBodies).toEqual([{ profilePhotoUrl: null }]),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('img', { name: 'Jane Snow' }),
      ).not.toBeInTheDocument(),
    );
  });
});

describe('AdminDetailPage machine-translation badge', () => {
  it('marks the machine-translated bio with the model name', async () => {
    serveRecord({}, 'instructor', {
      bioEn: 'Veteran instructor.',
      bioZh: '资深教练。',
      bioZhMachineTranslated: true,
      bioZhTranslatedBy: 'gemini-2.5-flash',
    });
    renderDetail();

    expect(await screen.findByDisplayValue('资深教练。')).toBeInTheDocument();
    expect(screen.getAllByText('Translated by gemini-2.5-flash')).toHaveLength(
      1,
    );
    expect(
      screen.getByText(/Editing this text replaces the machine translation/),
    ).toBeInTheDocument();
  });

  it('shows no badge for human-written bios', async () => {
    serveRecord({}, 'instructor', {
      bioEnTranslatedBy: null,
      bioZhTranslatedBy: null,
    });
    renderDetail();

    expect(
      await screen.findByDisplayValue('Veteran instructor.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Translated by/)).not.toBeInTheDocument();
  });
});

describe('AdminDetailPage Shopify panel', () => {
  it('shows the instructor Shopify sync state', async () => {
    serveRecord({ approvalStatus: 'approved', isActive: true });
    renderDetail();

    expect(
      await screen.findByRole('heading', { name: 'Shopify' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('jane-snow')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Sync this instructor now' }),
    ).toBeInTheDocument();
  });
});

describe('AdminDetailPage more photos', () => {
  function serveSlots(initial: Partial<InstructorProfile> = {}) {
    const calls: { route: string; body?: unknown }[] = [];
    let profile: InstructorProfile = { ...fakeProfile, ...initial };
    server.use(
      http.get(`${API}/admin/instructors/:id/profile`, () =>
        HttpResponse.json(profile),
      ),
      http.post(
        `${API}/admin/instructors/:id/photo/signed-upload-url`,
        async ({ request, params }) => {
          calls.push({
            route: `POST /admin/instructors/${params.id}/photo/signed-upload-url`,
            body: await request.json(),
          });
          return HttpResponse.json({
            uploadUrl: 'http://storage.test/upload',
            token: 'tok',
            publicUrl: 'http://storage.test/p2.png',
            path: 'inst-1/photo-2.png',
          });
        },
      ),
      http.post(
        `${API}/admin/instructors/:id/photo/confirm`,
        async ({ request, params }) => {
          calls.push({
            route: `POST /admin/instructors/${params.id}/photo/confirm`,
            body: await request.json(),
          });
          profile = { ...profile, photo2Url: 'http://storage.test/p2.png' };
          return HttpResponse.json(profile);
        },
      ),
      http.delete(`${API}/admin/instructors/:id/photo/:slot`, ({ params }) => {
        calls.push({
          route: `DELETE /admin/instructors/${params.id}/photo/${params.slot}`,
        });
        profile = { ...profile, photo3Url: null };
        return HttpResponse.json(profile);
      }),
    );
    return calls;
  }

  it('uploads slot 2 through the admin photo routes with its slot', async () => {
    const { uploads } = serveRecord({});
    const calls = serveSlots();
    renderDetail();

    const photo2 = await screen.findByRole('group', { name: 'Photo 2' });
    await userEvent.upload(
      photo2.querySelector('input[type="file"]') as HTMLInputElement,
      new File(['abcd'], 'p2.png', { type: 'image/png' }),
    );

    expect(await within(photo2).findByRole('img')).toHaveAttribute(
      'src',
      'http://storage.test/p2.png',
    );
    expect(calls).toEqual([
      {
        route: 'POST /admin/instructors/inst-1/photo/signed-upload-url',
        body: { contentType: 'image/png', contentLength: 4, slot: 2 },
      },
      {
        route: 'POST /admin/instructors/inst-1/photo/confirm',
        body: { contentType: 'image/png', slot: 2 },
      },
    ]);
    expect(uploads).toEqual(['abcd']);
  });

  it('removes slot 3 through the admin delete route', async () => {
    serveRecord({});
    const calls = serveSlots({ photo3Url: 'http://storage.test/p3.png' });
    renderDetail();

    const photo3 = await screen.findByRole('group', { name: 'Photo 3' });
    expect(within(photo3).getByRole('img')).toBeInTheDocument();
    await userEvent.click(
      within(photo3).getByRole('button', { name: 'Remove photo' }),
    );

    await waitFor(() =>
      expect(within(photo3).queryByRole('img')).not.toBeInTheDocument(),
    );
    expect(calls).toEqual([
      { route: 'DELETE /admin/instructors/inst-1/photo/3' },
    ]);
  });

  it('refetches the profile when the delete returns no body', async () => {
    let photo2Url: string | null = 'http://storage.test/p2.png';
    serveRecord({});
    server.use(
      http.get(`${API}/admin/instructors/:id/profile`, () =>
        HttpResponse.json({ ...fakeProfile, photo2Url }),
      ),
      http.delete(`${API}/admin/instructors/:id/photo/2`, () => {
        photo2Url = null;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderDetail();

    const photo2 = await screen.findByRole('group', { name: 'Photo 2' });
    await userEvent.click(
      within(photo2).getByRole('button', { name: 'Remove photo' }),
    );
    await waitFor(() =>
      expect(within(photo2).queryByRole('img')).not.toBeInTheDocument(),
    );
  });
});

describe('AdminDetailPage display order', () => {
  function serveDisplayOrder() {
    const bodies: unknown[] = [];
    server.use(
      http.patch(
        `${API}/admin/instructors/:id/display-order`,
        async ({ request }) => {
          const body = (await request.json()) as {
            displayOrder: number | null;
          };
          bodies.push(body);
          return HttpResponse.json({
            ...fakeAdminList[0],
            displayOrder: body.displayOrder,
          });
        },
      ),
    );
    return bodies;
  }

  const label = 'Display order (lower shows first)';

  it('prefills the current order and saves a new one', async () => {
    serveRecord({ displayOrder: 4 });
    const bodies = serveDisplayOrder();
    renderDetail();

    const input = await screen.findByRole('spinbutton', { name: label });
    expect(input).toHaveValue(4);
    await userEvent.clear(input);
    await userEvent.type(input, '2');
    const card = input.closest('form') as HTMLFormElement;
    await userEvent.click(within(card).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(bodies).toEqual([{ displayOrder: 2 }]));
    expect(await within(card).findByText('Saved')).toBeInTheDocument();
  });

  it('sends null when the field is cleared', async () => {
    serveRecord({ displayOrder: 7 });
    const bodies = serveDisplayOrder();
    renderDetail();

    const input = await screen.findByRole('spinbutton', { name: label });
    await userEvent.clear(input);
    fireEvent.submit(input.closest('form') as HTMLFormElement);

    await waitFor(() => expect(bodies).toEqual([{ displayOrder: null }]));
  });

  it('starts empty when no order is set', async () => {
    serveRecord({ displayOrder: null });
    renderDetail();
    expect(await screen.findByRole('spinbutton', { name: label })).toHaveValue(
      null,
    );
  });

  it.each(['-1', '2.5', '2147483648'])(
    'rejects %j without saving',
    async (value) => {
      serveRecord({});
      const bodies = serveDisplayOrder();
      renderDetail();

      const input = await screen.findByRole('spinbutton', { name: label });
      await userEvent.type(input, value);
      fireEvent.submit(input.closest('form') as HTMLFormElement);

      expect(
        await screen.findByText(
          'Enter a whole number, 0 or more, or leave it empty.',
        ),
      ).toBeInTheDocument();
      expect(bodies).toHaveLength(0);
    },
  );

  it('shows an error when saving fails', async () => {
    serveRecord({});
    server.use(
      http.patch(
        `${API}/admin/instructors/:id/display-order`,
        () => new HttpResponse(null, { status: 500 }),
      ),
    );
    renderDetail();

    const input = await screen.findByRole('spinbutton', { name: label });
    await userEvent.type(input, '1');
    const card = input.closest('form') as HTMLFormElement;
    await userEvent.click(within(card).getByRole('button', { name: 'Save' }));
    expect(
      await within(card).findByText('Something went wrong.'),
    ).toBeInTheDocument();
  });

  it('labels the field in Chinese', async () => {
    localStorage.setItem('ssms.locale', 'zh-CN');
    serveRecord({});
    renderDetail();
    expect(
      await screen.findByRole('spinbutton', {
        name: '显示顺序（数字越小越靠前）',
      }),
    ).toBeInTheDocument();
  });
});

describe('AdminDetailPage instructor type', () => {
  function serveType(
    overrides: Partial<AdminInstructorRecord>,
    respond?: () => Response,
  ) {
    const served = serveRecord(
      { approvalStatus: 'approved', isActive: true, ...overrides },
      'instructor',
      { firstName: 'Nia', lastName: 'Basin', dateOfBirth: '1990-04-12' },
    );
    const typeBodies: unknown[] = [];
    let type = overrides.instructorType;
    server.use(
      http.get(`${API}/admin/instructors/:id`, () =>
        HttpResponse.json({
          ...(fakeAdminList[0] as AdminInstructorRecord),
          approvalStatus: 'approved',
          isActive: true,
          ...overrides,
          instructorType: type,
        }),
      ),
      http.patch(`${API}/admin/instructors/:id/type`, async ({ request }) => {
        const body = (await request.json()) as {
          instructorType: AdminInstructorRecord['instructorType'];
        };
        typeBodies.push(body);
        if (respond) return respond();
        type = body.instructorType;
        return HttpResponse.json({
          ...(fakeAdminList[0] as AdminInstructorRecord),
          approvalStatus: 'approved',
          isActive: true,
          ...overrides,
          instructorType: type,
          stage: null,
        });
      }),
    );
    return { ...served, typeBodies };
  }

  function typeCard() {
    return within(
      screen.getByRole('heading', { name: 'Instructor type' }).closest('div')!
        .parentElement!,
    );
  }

  it('treats a record without a type as ours and changes it after confirming', async () => {
    const { typeBodies } = serveType({});
    renderDetail();
    await screen.findByRole('heading', { name: 'Instructor type' });
    expect(typeCard().getByText('Our instructor')).toBeInTheDocument();

    await userEvent.click(
      typeCard().getByRole('button', { name: 'Change to non-affiliated' }),
    );
    expect(
      typeCard().getByText(/They come off the website and Shopify/),
    ).toHaveTextContent(
      'Nothing is deleted: their photo, bio, lessons, pay and signed documents are only hidden, and past lessons not yet paid stay in payroll. Changing them back shows everything again.',
    );
    expect(typeBodies).toHaveLength(0);
    await userEvent.click(typeCard().getByRole('button', { name: 'Confirm' }));

    await waitFor(() =>
      expect(typeBodies).toEqual([{ instructorType: 'non_affiliated' }]),
    );
    expect(await typeCard().findByText('Done.')).toBeInTheDocument();
    expect(
      typeCard().getByRole('button', { name: 'Change to our instructor' }),
    ).toBeInTheDocument();
  });

  it('says that changing back restores what they had, in Chinese too', async () => {
    localStorage.setItem('ssms.locale', 'zh-CN');
    serveType({ instructorType: 'non_affiliated', stage: null });
    renderDetail();
    await userEvent.click(
      await screen.findByRole('button', { name: '改为本校教练' }),
    );
    expect(screen.getByText(/之前的数据都会恢复/)).toBeInTheDocument();
  });

  it('cancelling the confirmation sends nothing', async () => {
    const { typeBodies } = serveType({});
    renderDetail();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Change to non-affiliated' }),
    );
    await userEvent.click(typeCard().getByRole('button', { name: 'Cancel' }));
    expect(typeBodies).toHaveLength(0);
    expect(
      typeCard().queryByText(/They come off the website/),
    ).not.toBeInTheDocument();
  });

  it('says how many upcoming classes block the change', async () => {
    serveType({}, () =>
      HttpResponse.json(
        {
          message: 'Instructor has upcoming classes',
          reason: 'upcoming_classes',
          count: 3,
        },
        { status: 409 },
      ),
    );
    renderDetail();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Change to non-affiliated' }),
    );
    await userEvent.click(typeCard().getByRole('button', { name: 'Confirm' }));
    expect(
      await typeCard().findByText(
        'They still have 3 upcoming classes. Cancel them or give them to other instructors, then try again.',
      ),
    ).toBeInTheDocument();
  });

  it('says one upcoming class in Chinese', async () => {
    localStorage.setItem('ssms.locale', 'zh-CN');
    serveType({}, () =>
      HttpResponse.json(
        { reason: 'upcoming_classes', count: 1 },
        { status: 409 },
      ),
    );
    renderDetail();
    await userEvent.click(
      await screen.findByRole('button', { name: '改为非本校教练' }),
    );
    await userEvent.click(screen.getByRole('button', { name: '确认' }));
    expect(
      await screen.findByText(
        '该教练还有 1 节即将开始的课程。请先取消该课程或改派给其他教练，然后再试。',
      ),
    ).toBeInTheDocument();
  });

  it('hides the website, Shopify, calendar and public profile parts for a non-affiliated person', async () => {
    serveType({ instructorType: 'non_affiliated', stage: null });
    renderDetail();
    expect(
      await screen.findByRole('button', { name: 'Change to our instructor' }),
    ).toBeInTheDocument();
    expect(screen.getAllByText('Non-affiliated').length).toBeGreaterThan(0);
    expect(screen.getByDisplayValue('Nia')).toBeInTheDocument();
    expect(screen.getByLabelText(/Date of birth/)).toHaveValue('1990-04-12');
    expect(screen.getByLabelText('Preferred language')).toBeInTheDocument();
    expect(screen.getByDisplayValue('CSIA')).toBeInTheDocument();
    for (const hidden of [
      /Display name/,
      /Bio \(English\)/,
      /Minimum student age/,
      /Display order/,
    ])
      expect(screen.queryByLabelText(hidden)).not.toBeInTheDocument();
    for (const name of ['Shopify', 'Google Calendar', 'Teaching', 'Bio'])
      expect(screen.queryByRole('heading', { name })).not.toBeInTheDocument();
    expect(screen.queryByText('Trainer status')).not.toBeInTheDocument();
  });

  it('saves only the changed basic fields of a non-affiliated person', async () => {
    const { profileBodies } = serveType({
      instructorType: 'non_affiliated',
      stage: null,
    });
    renderDetail();
    const dob = await screen.findByLabelText(/Date of birth/);
    fireEvent.change(dob, { target: { value: '1991-05-06' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(profileBodies).toHaveLength(1));
    expect(profileBodies[0]).toEqual({ dateOfBirth: '1991-05-06' });
  });

  it('describes taking a non-affiliated person offline without the directory', async () => {
    serveType({ instructorType: 'non_affiliated', stage: null });
    renderDetail();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Take offline' }),
    );
    expect(
      screen.getByText(
        'Take this person offline? They lose onboarding and lesson insurance until you put them back online, and they are notified by email.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/public directory/)).not.toBeInTheDocument();
  });
});
