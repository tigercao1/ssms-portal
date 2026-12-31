import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SignUpPage } from './SignUpPage';
import { renderWithProviders } from '@/test/render';
import { auth, resetAuth } from '@/test/supabaseAuth';

vi.mock('@/lib/supabase', () => import('@/test/supabaseAuth'));

async function fillAndSubmit({
  firstName = '',
  lastName = '',
  nickname = '',
}: {
  firstName?: string;
  lastName?: string;
  nickname?: string;
}) {
  if (firstName)
    await userEvent.type(screen.getByLabelText(/First name/), firstName);
  if (lastName)
    await userEvent.type(screen.getByLabelText(/Last name/), lastName);
  if (nickname)
    await userEvent.type(screen.getByLabelText(/Nickname/), nickname);
  await userEvent.type(screen.getByLabelText(/Email/), 'jane@example.com');
  await userEvent.type(screen.getByLabelText(/Password/), 'secret123');
  await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
}

describe('SignUpPage', () => {
  beforeEach(() => {
    resetAuth();
    auth.signUp.mockResolvedValue({
      data: { user: { identities: [{ id: 'i-1' }] } },
      error: null,
    });
  });

  it('renders name fields before email and password', () => {
    renderWithProviders(<SignUpPage />, { route: '/signup' });
    expect(
      screen.getByRole('heading', { name: 'Apply as an instructor' }),
    ).toBeInTheDocument();
    const inputs = [
      screen.getByLabelText(/First name/),
      screen.getByLabelText(/Last name/),
      screen.getByLabelText(/Nickname/),
      screen.getByLabelText(/Email/),
      screen.getByLabelText(/Password/),
    ];
    const domOrder = Array.from(
      document.querySelectorAll('input:not([type="radio"])'),
    );
    expect(domOrder).toEqual(inputs);
    expect(
      screen.getByRole('button', { name: 'Create account' }),
    ).toBeInTheDocument();
  });

  it('requires first and last name and leaves nickname optional', () => {
    renderWithProviders(<SignUpPage />, { route: '/signup' });
    expect(screen.getByLabelText(/First name/)).toBeRequired();
    expect(screen.getByLabelText(/Last name/)).toBeRequired();
    expect(screen.getByLabelText(/Nickname/)).not.toBeRequired();
    expect(
      screen.getByText(
        'The name shown on your profile. Leave blank to use your first and last name.',
      ),
    ).toBeInTheDocument();
  });

  it('sends trimmed names and nickname as sign-up metadata', async () => {
    renderWithProviders(<SignUpPage />, { route: '/signup' });
    await fillAndSubmit({
      firstName: '  Jane ',
      lastName: ' Doe  ',
      nickname: ' JJ ',
    });

    expect(
      await screen.findByRole('heading', { name: 'Check your email' }),
    ).toBeInTheDocument();
    expect(auth.signUp).toHaveBeenCalledWith({
      email: 'jane@example.com',
      password: 'secret123',
      options: {
        emailRedirectTo: `${window.location.origin}/login`,
        data: { first_name: 'Jane', last_name: 'Doe', nickname: 'JJ' },
      },
    });
  });

  it('sends a null nickname when it is left blank or whitespace', async () => {
    renderWithProviders(<SignUpPage />, { route: '/signup' });
    await fillAndSubmit({ firstName: 'Jane', lastName: 'Doe', nickname: '   ' });

    await screen.findByRole('heading', { name: 'Check your email' });
    expect(auth.signUp).toHaveBeenCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({
          data: { first_name: 'Jane', last_name: 'Doe', nickname: null },
        }),
      }),
    );
  });

  it.each([
    ['first name is blank', { lastName: 'Doe' }],
    ['last name is blank', { firstName: 'Jane' }],
    ['names are whitespace', { firstName: '   ', lastName: '  ' }],
  ])('blocks submission when the %s', async (_label, names) => {
    renderWithProviders(<SignUpPage />, { route: '/signup' });
    await fillAndSubmit(names);

    expect(
      screen.getByText('Enter your first and last name.'),
    ).toBeInTheDocument();
    expect(auth.signUp).not.toHaveBeenCalled();
  });

  it('asks how they work with us, defaulting to teaching for the school', () => {
    renderWithProviders(<SignUpPage />, { route: '/signup' });
    const group = screen.getByRole('group', {
      name: 'How do you work with us?',
    });
    expect(
      within(group).getByRole('radio', { name: /I teach for the school/ }),
    ).toBeChecked();
    expect(
      within(group).getByRole('radio', {
        name: /I only use the lesson insurance/,
      }),
    ).not.toBeChecked();
    expect(
      within(group).getByText(
        "You don't teach for SSnow. You teach your own private lessons and insure them with our lesson insurance.",
      ),
    ).toBeInTheDocument();
  });

  it('sends instructor_type only for the non-affiliated choice', async () => {
    renderWithProviders(<SignUpPage />, { route: '/signup' });
    await userEvent.click(
      screen.getByRole('radio', { name: /I only use the lesson insurance/ }),
    );
    await fillAndSubmit({ firstName: 'Jane', lastName: 'Doe' });

    await screen.findByRole('heading', { name: 'Check your email' });
    expect(auth.signUp).toHaveBeenCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({
          data: {
            first_name: 'Jane',
            last_name: 'Doe',
            nickname: null,
            instructor_type: 'non_affiliated',
          },
        }),
      }),
    );
  });

  it('sends no instructor_type after switching back to teaching for the school', async () => {
    renderWithProviders(<SignUpPage />, { route: '/signup' });
    await userEvent.click(
      screen.getByRole('radio', { name: /I only use the lesson insurance/ }),
    );
    await userEvent.click(
      screen.getByRole('radio', { name: /I teach for the school/ }),
    );
    await fillAndSubmit({ firstName: 'Jane', lastName: 'Doe' });

    await screen.findByRole('heading', { name: 'Check your email' });
    expect(auth.signUp).toHaveBeenCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({
          data: { first_name: 'Jane', last_name: 'Doe', nickname: null },
        }),
      }),
    );
  });

  it('shows the type choice in Chinese', () => {
    localStorage.setItem('ssms.locale', 'zh-CN');
    renderWithProviders(<SignUpPage />, { route: '/signup' });
    expect(
      screen.getByRole('group', { name: '您与我们的合作方式' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /我为本校授课/ })).toBeChecked();
    expect(
      screen.getByRole('radio', { name: /我只使用私课投保/ }),
    ).not.toBeChecked();
  });

  it('renders the name labels in Chinese', () => {
    localStorage.setItem('ssms.locale', 'zh-CN');
    renderWithProviders(<SignUpPage />, { route: '/signup' });
    expect(screen.getByLabelText(/^名/)).toBeRequired();
    expect(screen.getByLabelText(/^姓/)).toBeRequired();
    expect(screen.getByLabelText(/^昵称/)).not.toBeRequired();
    expect(
      screen.getByText('显示在您资料上的名字。留空则使用您的名和姓。'),
    ).toBeInTheDocument();
  });
});
