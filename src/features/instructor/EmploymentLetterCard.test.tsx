import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { SettingsPage } from './SettingsPage';
import { ProfileViewPage } from './ProfileViewPage';
import {
  EMPLOYMENT_LETTER_FILENAME,
  EmploymentLetterCard,
} from './EmploymentLetterCard';
import { renderWithProviders } from '@/test/render';
import { server } from '@/test/msw';
import type { EmploymentLetterStatus } from '@/lib/types';

const API = 'http://localhost:3000';

vi.mock('@/auth/SessionProvider', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useSession: () => ({ user: { email: 'jane@example.com' } }),
}));

function letterStatus(status: EmploymentLetterStatus) {
  server.use(
    http.get(`${API}/me/employment-letter`, () => HttpResponse.json(status)),
  );
}

describe('EmploymentLetterCard', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is hidden while the feature is disabled', async () => {
    let asked = false;
    server.use(
      http.get(`${API}/me/employment-letter`, () => {
        asked = true;
        return HttpResponse.json({
          state: 'disabled',
          legalName: null,
          certifications: [],
        });
      }),
    );
    renderWithProviders(<EmploymentLetterCard />);
    await waitFor(() => expect(asked).toBe(true));
    expect(screen.queryByText('Letter of engagement')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Download letter (PDF)' }),
    ).not.toBeInTheDocument();
  });

  it('is hidden when the status cannot be loaded', async () => {
    let asked = false;
    server.use(
      http.get(`${API}/me/employment-letter`, () => {
        asked = true;
        return HttpResponse.json({ message: 'Not found' }, { status: 404 });
      }),
    );
    renderWithProviders(<EmploymentLetterCard />);
    await waitFor(() => expect(asked).toBe(true));
    expect(screen.queryByText('Letter of engagement')).not.toBeInTheDocument();
  });

  it('downloads the letter when enabled', async () => {
    letterStatus({
      state: 'ready',
      legalName: 'Jane Elizabeth Snow',
      certifications: [],
    });
    let downloads = 0;
    server.use(
      http.get(`${API}/me/employment-letter/letter.pdf`, () => {
        downloads += 1;
        return new HttpResponse(new Uint8Array([0x25, 0x50, 0x44, 0x46]), {
          headers: { 'Content-Type': 'application/pdf' },
        });
      }),
    );
    const createObjectURL = vi.fn(() => 'blob:letter');
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        expect(this.download).toBe(EMPLOYMENT_LETTER_FILENAME);
        expect(this.href).toBe('blob:letter');
      });

    renderWithProviders(<EmploymentLetterCard />);
    expect(await screen.findByText('Letter of engagement')).toBeInTheDocument();
    expect(
      screen.getByText('Issued to Jane Elizabeth Snow'),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Download letter (PDF)' }),
    );

    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(downloads).toBe(1);
    const blob = (createObjectURL.mock.calls[0] as unknown[])[0] as Blob;
    expect(blob.size).toBe(4);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:letter');
  });

  it('shows an error when the letter cannot be generated', async () => {
    letterStatus({
      state: 'ready',
      legalName: 'Jane Snow',
      certifications: [],
    });
    server.use(
      http.get(`${API}/me/employment-letter/letter.pdf`, () =>
        HttpResponse.json({ message: 'boom' }, { status: 500 }),
      ),
    );
    renderWithProviders(<EmploymentLetterCard />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Download letter (PDF)' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'We couldn’t create your letter. Please try again.',
    );
  });

  it('lists the verified certifications that will print on the letter', async () => {
    letterStatus({
      state: 'ready',
      legalName: 'Jane Snow',
      certifications: [
        'CASI Level 2 (snowboard instructor), valid until November 30, 2027',
        'CSIA Level 1 (ski instructor), valid until November 30, 2027',
      ],
    });
    renderWithProviders(<EmploymentLetterCard />);
    expect(
      await screen.findByText('Verified certifications on your letter:'),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole('listitem').map((item) => item.textContent),
    ).toEqual([
      'CASI Level 2 (snowboard instructor), valid until November 30, 2027',
      'CSIA Level 1 (ski instructor), valid until November 30, 2027',
    ]);
    expect(
      screen.queryByRole('link', { name: 'Upload a certificate' }),
    ).not.toBeInTheDocument();
  });

  it('points to the certificate upload when none will print', async () => {
    letterStatus({
      state: 'ready',
      legalName: 'Jane Snow',
      certifications: [],
    });
    renderWithProviders(<EmploymentLetterCard />);
    expect(
      await screen.findByText(
        /No verified certification will appear on your letter\. Programs like Arc'teryx PRO ask for Level 2 or higher\./,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Upload a certificate' }),
    ).toHaveAttribute('href', '/onboarding');
    expect(
      screen.queryByText('Verified certifications on your letter:'),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Download letter (PDF)' }),
    ).toBeInTheDocument();
  });

  it('asks for the legal name instead of offering a download', async () => {
    letterStatus({
      state: 'legal_name_missing',
      legalName: null,
      certifications: [],
    });
    renderWithProviders(<EmploymentLetterCard />);
    expect(
      await screen.findByText(
        'Add your legal first and last name to your profile before you request a letter of engagement.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Add legal name' }),
    ).toHaveAttribute('href', '/profile/edit');
    expect(
      screen.queryByRole('button', { name: 'Download letter (PDF)' }),
    ).not.toBeInTheDocument();
  });

  it('explains when the instructor is not eligible yet', async () => {
    letterStatus({
      state: 'not_eligible',
      legalName: null,
      certifications: [],
    });
    renderWithProviders(<EmploymentLetterCard />);
    expect(
      await screen.findByText(
        'Letters of engagement are available once your profile is approved and your account is active.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Download letter (PDF)' }),
    ).not.toBeInTheDocument();
  });

  it('sends the instructor to onboarding until it is complete', async () => {
    letterStatus({
      state: 'onboarding_incomplete',
      legalName: null,
      certifications: [],
    });
    renderWithProviders(<EmploymentLetterCard />);
    expect(
      await screen.findByText(
        'Finish your onboarding (documents and certificates) to request this.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Go to onboarding' }),
    ).toHaveAttribute('href', '/onboarding');
    expect(
      screen.queryByRole('button', { name: 'Download letter (PDF)' }),
    ).not.toBeInTheDocument();
  });

  it('sends the instructor to onboarding in Chinese', async () => {
    localStorage.setItem('ssms.locale', 'zh-CN');
    letterStatus({
      state: 'onboarding_incomplete',
      legalName: null,
      certifications: [],
    });
    renderWithProviders(<EmploymentLetterCard />);
    expect(
      await screen.findByText('完成入职资料（文件和证书）后即可申请。'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: '前往入职资料' }),
    ).toHaveAttribute('href', '/onboarding');
  });

  it('is translated into Chinese', async () => {
    localStorage.setItem('ssms.locale', 'zh-CN');
    letterStatus({
      state: 'legal_name_missing',
      legalName: null,
      certifications: [],
    });
    renderWithProviders(<EmploymentLetterCard />);
    expect(await screen.findByText('合作证明')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: '填写法定姓名' }),
    ).toBeInTheDocument();
  });

  it('shows the certification guidance in Chinese', async () => {
    localStorage.setItem('ssms.locale', 'zh-CN');
    letterStatus({
      state: 'ready',
      legalName: 'Jane Snow',
      certifications: [],
    });
    renderWithProviders(<EmploymentLetterCard />);
    expect(
      await screen.findByRole('link', { name: '上传证书' }),
    ).toHaveAttribute('href', '/onboarding');
  });

  it('appears on the profile page', async () => {
    letterStatus({
      state: 'ready',
      legalName: 'Jane Snow',
      certifications: [],
    });
    renderWithProviders(<ProfileViewPage />);
    expect(
      await screen.findByRole('heading', { name: 'Letter of engagement' }),
    ).toBeInTheDocument();
  });

  it('is no longer on the settings page', () => {
    letterStatus({
      state: 'ready',
      legalName: 'Jane Snow',
      certifications: [],
    });
    renderWithProviders(<SettingsPage />);
    expect(screen.getByText('jane@example.com')).toBeInTheDocument();
    expect(screen.queryByText('Letter of engagement')).not.toBeInTheDocument();
  });
});
