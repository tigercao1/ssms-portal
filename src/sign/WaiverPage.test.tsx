import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw';
import { SignApp } from './SignApp';
import type { SignCompletion, SignField, SignLang } from './api';
import { mockSignForm } from './mock/fixtures';

const API = 'http://localhost:3000';
const PNG = 'data:image/png;base64,iVBORw0KGgo=';

const encoder = vi.hoisted(() => ({ png: '' }));

const pads = vi.hoisted(() => [] as Array<{ draw: () => void }>);

vi.mock('signature_pad', () => ({
  default: class {
    private data: unknown[] = [];
    private listeners = new Map<string, () => void>();
    constructor() {
      pads.push({
        draw: () => {
          this.listeners.get('beginStroke')?.();
          this.data.push({ points: [] });
          this.listeners.get('endStroke')?.();
        },
      });
    }
    addEventListener(name: string, cb: () => void) {
      this.listeners.set(name, cb);
    }
    removeEventListener() {}
    isEmpty() {
      return this.data.length === 0;
    }
    clear() {
      this.data = [];
    }
    toData() {
      return [...this.data];
    }
    fromData(data: unknown[]) {
      this.data = [...data];
    }
    toDataURL() {
      return PNG;
    }
    off() {}
  },
}));

function serveForm(lang: SignLang, version = 3) {
  server.use(
    http.get(`${API}/sign/forms/waiver`, ({ request }) =>
      new URL(request.url).searchParams.get('lang') === lang
        ? HttpResponse.json(mockSignForm(lang, version))
        : HttpResponse.json({ message: 'wrong lang' }, { status: 400 }),
    ),
  );
}

function captureSubmit(
  status = 201,
  body: unknown = { status: 'signed', emailed: true },
) {
  const sent: SignCompletion[] = [];
  server.use(
    http.post(`${API}/sign/forms/waiver/complete`, async ({ request }) => {
      sent.push((await request.json()) as SignCompletion);
      return HttpResponse.json(body as object, { status });
    }),
  );
  return sent;
}

function renderSign(search = '', pathname = '/w/waiver') {
  return render(<SignApp location={{ pathname, search }} />);
}

async function fillRequired(
  user: ReturnType<typeof userEvent.setup>,
  lang: SignLang,
) {
  const labels =
    lang === 'en'
      ? {
          name: 'Participant name *',
          email: 'Email *',
          consent: /I have read and agree/,
        }
      : {
          name: '参与者姓名 *',
          email: '电子邮箱 *',
          consent: /我已阅读并同意/,
        };
  await user.type(await screen.findByLabelText(labels.name), 'Ada Snow');
  await user.type(screen.getByLabelText(labels.email), 'ada@example.com');
  act(() => pads[0]!.draw());
  await user.click(screen.getByRole('checkbox', { name: labels.consent }));
}

function visibleLabel(control: HTMLElement) {
  const labelledBy = control.getAttribute('aria-labelledby');
  const label = labelledBy
    ? document.getElementById(labelledBy)
    : (control as HTMLInputElement).labels?.[0];
  if (!label) throw new Error('control has no label');
  return label;
}

function starsIn(label: HTMLElement) {
  return Array.from(label.querySelectorAll('span[aria-hidden]')).filter(
    (span) => span.textContent?.trim() === '*',
  );
}

function pngOfBytes(bytes: number) {
  return `data:image/png;base64,${'A'.repeat(Math.ceil(bytes / 3) * 4)}`;
}

beforeEach(() => {
  pads.length = 0;
  encoder.png = PNG;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    scale: () => {},
    drawImage: () => {},
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(
    () => encoder.png,
  );
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-08T03:30:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

describe('signing site waiver page', () => {
  it('renders the Chinese waiver by default with fields from the API and safe markdown', async () => {
    serveForm('zh');
    server.use(
      http.get(`${API}/sign/forms/waiver`, () =>
        HttpResponse.json({
          ...mockSignForm('zh'),
          bodyMarkdown:
            '## 须知\n\n**重要** <script>alert(1)</script>\n\n- 第一条',
        }),
      ),
    );
    const { container } = renderSign();

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: '免责声明与风险承担协议',
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '须知' })).toBeInTheDocument();
    expect(screen.getByText('重要').tagName).toBe('STRONG');
    expect(
      screen.getByText(/<script>alert\(1\)<\/script>/),
    ).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();
    expect(screen.getByRole('listitem')).toHaveTextContent('第一条');
    expect(screen.getByLabelText('证件号码 (选填)')).not.toBeRequired();
    expect(screen.getByLabelText('参与者姓名 *')).toBeRequired();
    expect(
      visibleLabel(screen.getByLabelText('参与者姓名 *')),
    ).toHaveTextContent('参与者姓名 *');
    expect(
      starsIn(visibleLabel(screen.getByLabelText('证件号码 (选填)'))),
    ).toEqual([]);
    expect(screen.getByLabelText('日期 *')).toHaveValue('2026-11-07');
    expect(screen.getAllByRole('img', { name: /请在此处签名/ })).toHaveLength(
      3,
    );
    expect(
      screen.getByRole('button', { name: '签署并提交' }),
    ).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('zh-CN');
  });

  it('renders English when lang=en', async () => {
    serveForm('en');
    renderSign('?lang=en');

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Release of liability and assumption of risk',
      }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Witness name (optional)')).not.toBeRequired();
    expect(
      screen.getByText(
        'Questions? See our FAQ at https://ssnow.club/pages/faq.',
      ),
    ).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('en');
  });

  it('has no portal bug report button', async () => {
    serveForm('en');
    renderSign('?lang=en');

    await screen.findByRole('heading', { level: 1 });
    expect(
      screen.queryByRole('button', { name: /Report an issue|报告问题/ }),
    ).not.toBeInTheDocument();
  });

  it('shows required-field errors inline in the page language and does not submit', async () => {
    serveForm('en');
    const sent = captureSubmit();
    const user = userEvent.setup();
    renderSign('?lang=en');

    await user.click(
      await screen.findByRole('button', { name: 'Sign and submit' }),
    );

    expect(
      screen.getByLabelText('Participant name *'),
    ).toHaveAccessibleDescription('Participant name is required.');
    expect(screen.getByLabelText('Participant name *')).toHaveFocus();
    expect(
      screen.getByRole('group', { name: 'Participant signature' }),
    ).toHaveAccessibleDescription(
      'Please sign in the Participant signature box.',
    );
    expect(
      screen.getByText('Please tick the box to agree before submitting.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/ID number is required/)).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Please fix the highlighted fields.',
    );

    await user.type(screen.getByLabelText('Email *'), 'not-an-email');
    await user.click(screen.getByRole('button', { name: 'Sign and submit' }));
    expect(
      screen.getByText('Enter a valid email address.'),
    ).toBeInTheDocument();
    expect(sent).toHaveLength(0);
  });

  it('shows Chinese required-field errors', async () => {
    serveForm('zh');
    const user = userEvent.setup();
    renderSign('?lang=zh');

    await user.click(await screen.findByRole('button', { name: '签署并提交' }));

    expect(screen.getByText('请填写参与者姓名。')).toBeInTheDocument();
    expect(screen.getByText('请在“参与者签名”框内签名。')).toBeInTheDocument();
    expect(screen.getByText('提交前请勾选同意。')).toBeInTheDocument();
  });

  it('submits required answers only, leaves optional fields out, then shows the signed message', async () => {
    serveForm('en');
    const sent = captureSubmit();
    const user = userEvent.setup();
    renderSign('?lang=en');

    await fillRequired(user, 'en');
    await user.click(screen.getByRole('button', { name: 'Sign and submit' }));

    expect(
      await screen.findByRole('heading', {
        name: 'Signed, a copy has been emailed to you.',
      }),
    ).toHaveFocus();
    expect(sent).toEqual([
      {
        lang: 'en',
        version: 3,
        answers: {
          participant_name: 'Ada Snow',
          email: 'ada@example.com',
          date: '2026-11-07',
        },
        signatures: { participant_signature: PNG },
        consent: true,
      },
    ]);
    expect(
      screen.queryByRole('button', { name: 'Sign and submit' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Back' }),
    ).not.toBeInTheDocument();
  });

  it('shows the Chinese signed message and a back link to an allowed return URL', async () => {
    serveForm('zh');
    captureSubmit();
    const user = userEvent.setup();
    renderSign(
      `?return=${encodeURIComponent('https://ssnow.club/pages/waiver')}`,
    );

    await fillRequired(user, 'zh');
    await user.click(screen.getByRole('button', { name: '签署并提交' }));

    expect(
      await screen.findByText('已签署，副本已发送至您的邮箱。'),
    ).toBeInTheDocument();
    const back = screen.getByRole('link', { name: '返回' });
    expect(back).toHaveAttribute('href', 'https://ssnow.club/pages/waiver');
    expect(back).toHaveAttribute('target', '_top');
  });

  it('includes optional signatures and answers when given, and supports undo and redo', async () => {
    serveForm('en');
    const sent = captureSubmit();
    const user = userEvent.setup();
    renderSign('?lang=en');

    await fillRequired(user, 'en');
    await user.type(screen.getByLabelText('Witness name (optional)'), 'Bo');
    const witness = within(
      screen.getByRole('group', { name: /^Witness signature/ }),
    );
    act(() => pads[2]!.draw());
    await user.click(witness.getByRole('button', { name: 'Undo' }));
    expect(witness.getByRole('button', { name: 'Undo' })).toBeDisabled();
    await user.click(witness.getByRole('button', { name: 'Redo' }));
    await user.click(screen.getByRole('button', { name: 'Sign and submit' }));

    await screen.findByText('Signed, a copy has been emailed to you.');
    expect(sent[0]!.answers.witness_name).toBe('Bo');
    expect(sent[0]!.signatures).toEqual({
      participant_signature: PNG,
      witness_signature: PNG,
    });
  });

  it('treats a cleared required signature as missing', async () => {
    serveForm('en');
    const sent = captureSubmit();
    const user = userEvent.setup();
    renderSign('?lang=en');

    await fillRequired(user, 'en');
    const participant = within(
      screen.getByRole('group', { name: 'Participant signature' }),
    );
    await user.click(participant.getByRole('button', { name: 'Clear' }));
    await user.click(screen.getByRole('button', { name: 'Sign and submit' }));

    expect(
      screen.getByText('Please sign in the Participant signature box.'),
    ).toBeInTheDocument();
    expect(sent).toHaveLength(0);
  });

  it('reloads the form on a stale version and submits the new version next time', async () => {
    let version = 3;
    server.use(
      http.get(`${API}/sign/forms/waiver`, () =>
        HttpResponse.json(mockSignForm('en', version)),
      ),
    );
    const sent: SignCompletion[] = [];
    server.use(
      http.post(`${API}/sign/forms/waiver/complete`, async ({ request }) => {
        const body = (await request.json()) as SignCompletion;
        sent.push(body);
        if (body.version !== 4) {
          version = 4;
          return HttpResponse.json({ message: 'stale' }, { status: 409 });
        }
        return HttpResponse.json(
          { status: 'signed', emailed: true },
          { status: 201 },
        );
      }),
    );
    const user = userEvent.setup();
    renderSign('?lang=en');

    await fillRequired(user, 'en');
    await user.click(screen.getByRole('button', { name: 'Sign and submit' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This form was just updated. We loaded the latest version',
    );
    expect(screen.getByLabelText('Participant name *')).toHaveValue('Ada Snow');
    await user.click(screen.getByRole('button', { name: 'Sign and submit' }));
    await screen.findByText('Signed, a copy has been emailed to you.');
    expect(sent.map((body) => body.version)).toEqual([3, 4]);
  });

  it('signs in the language the API served when the requested one has no published version', async () => {
    server.use(
      http.get(`${API}/sign/forms/waiver`, () =>
        HttpResponse.json(mockSignForm('en', 7)),
      ),
    );
    const sent = captureSubmit();
    const user = userEvent.setup();
    renderSign('?lang=zh');

    await user.type(
      await screen.findByLabelText('Participant name *'),
      'Ada Snow',
    );
    await user.type(screen.getByLabelText('Email *'), 'ada@example.com');
    act(() => pads[0]!.draw());
    await user.click(screen.getByRole('checkbox', { name: /我已阅读并同意/ }));
    await user.click(screen.getByRole('button', { name: '签署并提交' }));

    await screen.findByText('已签署，副本已发送至您的邮箱。');
    expect(sent.map(({ lang, version }) => ({ lang, version }))).toEqual([
      { lang: 'en', version: 7 },
    ]);
  });

  it.each([
    [400, 'Field Email (email) must be an email'],
    [400, ['Field Email (email) must be an email']],
    [422, 'Field Email (email) must be an email'],
  ])(
    'shows the reason from a %i validation error and marks the rejected field',
    async (status, message) => {
      serveForm('en');
      captureSubmit(status, {
        statusCode: status,
        message,
        error: 'Bad Request',
      });
      const user = userEvent.setup();
      renderSign('?lang=en');

      await fillRequired(user, 'en');
      await user.click(screen.getByRole('button', { name: 'Sign and submit' }));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(
        'Some answers were not accepted. Please check them and try again.',
      );
      expect(alert).toHaveTextContent('Field Email (email) must be an email');
      expect(screen.getByLabelText('Email *')).toHaveAccessibleDescription(
        'Email was not accepted. Please check it.',
      );
      expect(screen.getByLabelText('Participant name *')).toBeValid();
    },
  );

  it('stops an answer longer than 500 characters before submitting', async () => {
    serveForm('en');
    const sent = captureSubmit();
    const user = userEvent.setup();
    renderSign('?lang=en');

    await fillRequired(user, 'en');
    await user.click(screen.getByLabelText('ID number (optional)'));
    await user.paste('雪'.repeat(501));
    await user.click(screen.getByRole('button', { name: 'Sign and submit' }));

    expect(
      screen.getByLabelText('ID number (optional)'),
    ).toHaveAccessibleDescription('ID number must be 500 characters or fewer.');
    expect(screen.getByLabelText('ID number (optional)')).toHaveValue(
      '雪'.repeat(501),
    );
    expect(sent).toHaveLength(0);

    await user.keyboard('{Backspace}');
    await user.click(screen.getByRole('button', { name: 'Sign and submit' }));
    await screen.findByText('Signed, a copy has been emailed to you.');
    expect(sent[0]!.answers.id_number).toBe('雪'.repeat(500));
  });

  it('asks to sign again when a signature cannot be exported under the size limit', async () => {
    serveForm('en');
    const sent = captureSubmit();
    encoder.png = pngOfBytes(160 * 1024);
    const user = userEvent.setup();
    renderSign('?lang=en');

    await fillRequired(user, 'en');

    const participant = screen.getByRole('group', {
      name: 'Participant signature',
    });
    expect(participant).toHaveAccessibleDescription(
      'This signature is too detailed to save. Please clear it and sign again.',
    );
    await user.click(screen.getByRole('button', { name: 'Sign and submit' }));
    expect(sent).toHaveLength(0);

    encoder.png = PNG;
    await user.click(
      within(participant).getByRole('button', { name: 'Clear' }),
    );
    act(() => pads[0]!.draw());
    await user.click(screen.getByRole('button', { name: 'Sign and submit' }));
    await screen.findByText('Signed, a copy has been emailed to you.');
    expect(sent[0]!.signatures.participant_signature).toBe(PNG);
  });

  it('does not send signatures that together exceed the request limit', async () => {
    const form = mockSignForm('en');
    server.use(
      http.get(`${API}/sign/forms/waiver`, () =>
        HttpResponse.json({
          ...form,
          fields: [
            ...form.fields,
            ...Array.from({ length: 25 }, (_, index) => ({
              key: `extra_signature_${index}`,
              type: 'signature',
              label: `Extra signature ${index}`,
              required: false,
            })),
          ],
        }),
      ),
    );
    const sent = captureSubmit();
    encoder.png = pngOfBytes(140 * 1024);
    const user = userEvent.setup();
    renderSign('?lang=en');

    await fillRequired(user, 'en');
    act(() => pads.forEach((pad) => pad.draw()));
    await user.click(screen.getByRole('button', { name: 'Sign and submit' }));

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Your signatures are too large to send together.',
    );
    expect(sent).toHaveLength(0);
  });

  it('switches between English and Chinese and keeps what was entered', async () => {
    server.use(
      http.get(`${API}/sign/forms/waiver`, ({ request }) =>
        HttpResponse.json(
          mockSignForm(
            new URL(request.url).searchParams.get('lang') === 'en'
              ? 'en'
              : 'zh',
          ),
        ),
      ),
    );
    const sent = captureSubmit();
    const user = userEvent.setup();
    renderSign();

    const switcher = within(await screen.findByRole('group', { name: '语言' }));
    expect(switcher.getByRole('button', { name: '中文' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.type(screen.getByLabelText('参与者姓名 *'), 'Ada Snow');
    act(() => pads[0]!.draw());

    await user.click(switcher.getByRole('button', { name: 'English' }));

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Release of liability and assumption of risk',
      }),
    ).toBeInTheDocument();
    expect(new URL(window.location.href).searchParams.get('lang')).toBe('en');
    expect(screen.getByLabelText('Participant name *')).toHaveValue('Ada Snow');
    expect(screen.getByRole('button', { name: 'English' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await user.type(screen.getByLabelText('Email *'), 'ada@example.com');
    await user.click(
      screen.getByRole('checkbox', { name: /I have read and agree/ }),
    );
    await user.click(screen.getByRole('button', { name: 'Sign and submit' }));

    await screen.findByText('Signed, a copy has been emailed to you.');
    expect(sent[0]).toMatchObject({
      lang: 'en',
      signatures: { participant_signature: PNG },
    });
  });

  it.each([
    [422, 'Some answers were not accepted. Please check them and try again.'],
    [429, 'Too many attempts. Please wait a minute and try again.'],
    [500, 'Something went wrong. Please try again.'],
  ])('keeps the form and explains a %i', async (status, message) => {
    serveForm('en');
    captureSubmit(status, { message: 'error' });
    const user = userEvent.setup();
    renderSign('?lang=en');

    await fillRequired(user, 'en');
    await user.click(screen.getByRole('button', { name: 'Sign and submit' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(
      screen.getByRole('button', { name: 'Sign and submit' }),
    ).toBeEnabled();
  });

  it('explains a throttled submit in Chinese', async () => {
    serveForm('zh');
    captureSubmit(429, { message: 'slow down' });
    const user = userEvent.setup();
    renderSign();

    await fillRequired(user, 'zh');
    await user.click(screen.getByRole('button', { name: '签署并提交' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '尝试次数过多，请稍等一分钟后再试。',
    );
  });

  it('does not claim the copy was emailed when the API says it was not', async () => {
    serveForm('en');
    captureSubmit(201, { status: 'signed', emailed: false });
    const user = userEvent.setup();
    renderSign('?lang=en');

    await fillRequired(user, 'en');
    await user.click(screen.getByRole('button', { name: 'Sign and submit' }));

    expect(
      await screen.findByText(/We could not email your copy/),
    ).toBeInTheDocument();
  });

  it('shows not found for an unknown form, and retry for a failed load', async () => {
    server.use(
      http.get(`${API}/sign/forms/nope`, () =>
        HttpResponse.json({ message: 'not found' }, { status: 404 }),
      ),
    );
    renderSign('?lang=en', '/w/nope');
    expect(
      await screen.findByText(
        'This form could not be found. Please check the link.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Try again' }),
    ).not.toBeInTheDocument();
  });

  it('retries a failed load', async () => {
    let fail = true;
    server.use(
      http.get(`${API}/sign/forms/waiver`, () =>
        fail
          ? HttpResponse.json({ message: 'down' }, { status: 503 })
          : HttpResponse.json(mockSignForm('en')),
      ),
    );
    const user = userEvent.setup();
    renderSign('?lang=en');

    const retry = await screen.findByRole('button', { name: 'Try again' });
    fail = false;
    await user.click(retry);
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
        'Release of liability',
      ),
    );
  });

  it('prefills the email and name from the link, explains it, and lets the signer change them', async () => {
    serveForm('en');
    const sent = captureSubmit();
    const user = userEvent.setup();
    renderSign('?lang=en&email=Ada%40Example.com&name=Ada%20Snow');

    const email = await screen.findByLabelText('Email *');
    const name = screen.getByLabelText('Participant name *');
    expect(email).toHaveValue('ada@example.com');
    expect(email).not.toHaveAttribute('readonly');
    expect(email).toBeEnabled();
    expect(email).toHaveAccessibleDescription(
      'We filled in the email from your booking. Change it only if you used a different one.',
    );
    expect(name).toHaveValue('Ada Snow');
    expect(name).toHaveAccessibleDescription(
      'We filled in the name from your booking. Change it if it is not right.',
    );
    expect(
      screen.getByLabelText('Parent or guardian name (optional)'),
    ).toHaveValue('');

    await user.clear(email);
    await user.type(email, 'ada.snow@example.com');
    expect(
      screen.queryByText(/We filled in the email/),
    ).not.toBeInTheDocument();

    act(() => pads[0]!.draw());
    await user.click(
      screen.getByRole('checkbox', { name: /I have read and agree/ }),
    );
    await user.click(screen.getByRole('button', { name: 'Sign and submit' }));
    await screen.findByRole('heading', {
      name: 'Signed, a copy has been emailed to you.',
    });
    expect(sent[0]?.answers).toMatchObject({
      participant_name: 'Ada Snow',
      email: 'ada.snow@example.com',
    });
  });

  it('removes only the email and name from the address bar and keeps the prefill across a language switch', async () => {
    server.use(
      http.get(`${API}/sign/forms/waiver`, ({ request }) =>
        HttpResponse.json(
          mockSignForm(
            new URL(request.url).searchParams.get('lang') === 'en'
              ? 'en'
              : 'zh',
          ),
        ),
      ),
    );
    const user = userEvent.setup();
    window.history.replaceState(
      { from: 'link' },
      '',
      '/w/waiver?lang=en&email=a%2Bb%40x.com&name=Zo%C3%AB&return=https%3A%2F%2Fssnow.club%2Fbook',
    );
    render(<SignApp />);

    expect(await screen.findByLabelText('Email *')).toHaveValue('a+b@x.com');
    expect(window.location.pathname).toBe('/w/waiver');
    expect(window.location.search).toBe(
      '?lang=en&return=https%3A%2F%2Fssnow.club%2Fbook',
    );
    expect(window.history.state).toEqual({ from: 'link' });

    await user.click(screen.getByRole('button', { name: '中文' }));
    expect(await screen.findByLabelText('电子邮箱 *')).toHaveValue('a+b@x.com');
    expect(screen.getByLabelText('参与者姓名 *')).toHaveValue('Zoë');
    const params = new URL(window.location.href).searchParams;
    expect([...params.keys()]).toEqual(['lang', 'return']);
    expect(params.get('lang')).toBe('zh');
  });

  it('explains a prefilled email in Chinese', async () => {
    serveForm('zh');
    renderSign('?email=ada%40example.com');

    const email = await screen.findByLabelText('电子邮箱 *');
    expect(email).toHaveValue('ada@example.com');
    expect(email).toHaveAccessibleDescription(
      '我们已根据您的预订填入邮箱。仅当您使用了其他邮箱时才需修改。',
    );
    expect(screen.getByLabelText('参与者姓名 *')).toHaveValue('');
  });

  it('leaves the email empty when the link carries something that is not an email', async () => {
    serveForm('en');
    renderSign('?lang=en&email=not-an-email');

    const email = await screen.findByLabelText('Email *');
    expect(email).toHaveValue('');
    expect(screen.queryByText(/We filled in/)).not.toBeInTheDocument();
  });

  it('shows not found for a path that is not a waiver link', () => {
    renderSign('?lang=en', '/admin');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'This form could not be found.',
    );
  });

  it('marks every required field with a red star hidden from screen readers and keeps (optional) on the rest', async () => {
    const field = (
      key: string,
      type: SignField['type'],
      label: string,
      required: boolean,
    ) => ({ key, type, label, required });
    server.use(
      http.get(`${API}/sign/forms/kinds`, () =>
        HttpResponse.json({
          slug: 'kinds',
          lang: 'en',
          version: 1,
          title: 'Every field kind',
          bodyMarkdown: '',
          fields: [
            field('name', 'full_name', 'Full name', true),
            field('mail', 'email', 'Email', true),
            field('day', 'date', 'Date', true),
            field('note', 'text', 'Note', true),
            field('agree', 'checkbox', 'Agree', true),
            field('init', 'initials', 'Initials', true),
            field('sig', 'signature', 'Signature', true),
            field('nick', 'text', 'Nickname', false),
            field('photos', 'checkbox', 'Photos OK', false),
            field('witness', 'signature', 'Witness signature', false),
          ],
        }),
      ),
    );
    renderSign('?lang=en', '/w/kinds');

    await screen.findByRole('heading', { level: 1, name: 'Every field kind' });
    for (const name of ['Full name', 'Email', 'Date', 'Note']) {
      const input = screen.getByLabelText(`${name} *`);
      expect(input).toHaveAccessibleName(name);
      expect(input).toBeRequired();
      expect(input).toHaveAttribute('aria-required', 'true');
    }
    expect(screen.getByRole('checkbox', { name: 'Agree' })).toHaveAttribute(
      'aria-required',
      'true',
    );
    const required = [
      ...['Full name', 'Email', 'Date', 'Note'].map((name) =>
        screen.getByLabelText(`${name} *`),
      ),
      screen.getByRole('checkbox', { name: 'Agree' }),
      screen.getByRole('group', { name: 'Initials' }),
      screen.getByRole('group', { name: 'Signature' }),
    ];
    for (const control of required) {
      const label = visibleLabel(control);
      const stars = starsIn(label);
      expect(stars).toHaveLength(1);
      expect(stars[0]).toHaveAttribute('aria-hidden', 'true');
      expect(stars[0]).toHaveClass('text-status-rejected');
      expect(label).not.toHaveTextContent('(optional)');
    }
    const optional = [
      screen.getByLabelText('Nickname (optional)'),
      screen.getByLabelText('Photos OK (optional)'),
      screen.getByRole('group', { name: /^Witness signature/ }),
    ];
    for (const control of optional) {
      const label = visibleLabel(control);
      expect(starsIn(label)).toEqual([]);
      expect(label).toHaveTextContent('(optional)');
    }
    expect(screen.getByLabelText('Nickname (optional)')).not.toBeRequired();
  });

  it('signs a form with its own keys, a checkbox and drawn initials', async () => {
    server.use(
      http.get(`${API}/sign/forms/rental`, () =>
        HttpResponse.json({
          slug: 'rental',
          lang: 'en',
          version: 1,
          title: 'Equipment rental',
          bodyMarkdown: '',
          fields: [
            {
              key: 'renter',
              type: 'full_name',
              label: 'Renter',
              required: true,
            },
            {
              key: 'renter_email',
              type: 'email',
              label: 'Email',
              required: true,
            },
            {
              key: 'helmet_ok',
              type: 'checkbox',
              label: 'Helmet fits',
              required: true,
            },
            {
              key: 'photos_ok',
              type: 'checkbox',
              label: 'Photos OK',
              required: false,
            },
            {
              key: 'renter_initials',
              type: 'initials',
              label: 'Initials',
              required: true,
            },
          ],
        }),
      ),
    );
    const sent: SignCompletion[] = [];
    server.use(
      http.post(`${API}/sign/forms/rental/complete`, async ({ request }) => {
        sent.push((await request.json()) as SignCompletion);
        return HttpResponse.json(
          { status: 'signed', emailed: true },
          { status: 201 },
        );
      }),
    );
    const user = userEvent.setup();
    renderSign('?lang=en', '/w/rental');

    await user.type(await screen.findByLabelText('Renter *'), 'Ana Lima');
    expect(screen.getByLabelText('Renter *')).toHaveAttribute(
      'autocomplete',
      'name',
    );
    await user.type(screen.getByLabelText('Email *'), 'ana@example.com');
    await user.click(
      screen.getByRole('checkbox', { name: /I have read and agree/ }),
    );
    await user.click(screen.getByRole('button', { name: 'Sign and submit' }));

    expect(
      await screen.findByText('Please tick Helmet fits.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Please sign in the Initials box.'),
    ).toBeInTheDocument();
    expect(sent).toEqual([]);

    await user.click(screen.getByRole('checkbox', { name: 'Helmet fits' }));
    act(() => pads[0]!.draw());
    await user.click(screen.getByRole('button', { name: 'Sign and submit' }));

    await screen.findByRole('heading', {
      name: 'Signed, a copy has been emailed to you.',
    });
    expect(sent).toEqual([
      {
        lang: 'en',
        version: 1,
        answers: {
          renter: 'Ana Lima',
          renter_email: 'ana@example.com',
          helmet_ok: true,
        },
        signatures: { renter_initials: PNG },
        consent: true,
      },
    ]);
  });

  describe('personal waiver link', () => {
    const bothLanguages = () =>
      server.use(
        http.get(`${API}/sign/forms/waiver`, ({ request }) =>
          HttpResponse.json(
            mockSignForm(
              new URL(request.url).searchParams.get('lang') === 'en'
                ? 'en'
                : 'zh',
            ),
          ),
        ),
      );

    it('sends the instructor code from the link, after a language switch too, and keeps it in the address bar', async () => {
      bothLanguages();
      const sent = captureSubmit();
      const user = userEvent.setup();
      window.history.replaceState(null, '', '/w/waiver?lang=zh&i=abcdefghjk23');
      render(<SignApp />);

      await user.click(
        within(await screen.findByRole('group', { name: '语言' })).getByRole(
          'button',
          { name: 'English' },
        ),
      );
      expect(new URL(window.location.href).searchParams.get('i')).toBe(
        'abcdefghjk23',
      );
      await fillRequired(user, 'en');
      await user.click(screen.getByRole('button', { name: 'Sign and submit' }));

      await screen.findByText('Signed, a copy has been emailed to you.');
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({
        lang: 'en',
        instructorCode: 'abcdefghjk23',
      });
    });

    it.each([
      ['no code', '?lang=en'],
      ['an empty code', '?lang=en&i=%20'],
      ['an overlong code', `?lang=en&i=${'a'.repeat(65)}`],
    ])('sends no instructor code for %s', async (_case, search) => {
      serveForm('en');
      const sent = captureSubmit();
      const user = userEvent.setup();
      renderSign(search);

      await fillRequired(user, 'en');
      await user.click(screen.getByRole('button', { name: 'Sign and submit' }));

      await screen.findByText('Signed, a copy has been emailed to you.');
      expect(sent[0]).not.toHaveProperty('instructorCode');
    });

    it('signs again without the code when the API does not know the field yet', async () => {
      serveForm('en');
      const sent: SignCompletion[] = [];
      server.use(
        http.post(`${API}/sign/forms/waiver/complete`, async ({ request }) => {
          const body = (await request.json()) as SignCompletion;
          sent.push(body);
          return 'instructorCode' in body
            ? HttpResponse.json(
                {
                  message: ['property instructorCode should not exist'],
                  error: 'Bad Request',
                  statusCode: 400,
                },
                { status: 400 },
              )
            : HttpResponse.json({ status: 'signed', emailed: true });
        }),
      );
      const user = userEvent.setup();
      renderSign('?lang=en&i=abcdefghjk23');

      await fillRequired(user, 'en');
      await user.click(screen.getByRole('button', { name: 'Sign and submit' }));

      await screen.findByText('Signed, a copy has been emailed to you.');
      expect(sent).toHaveLength(2);
      expect(sent[0]).toHaveProperty('instructorCode', 'abcdefghjk23');
      expect(sent[1]).toEqual({
        lang: 'en',
        version: 3,
        answers: {
          participant_name: 'Ada Snow',
          email: 'ada@example.com',
          date: '2026-11-07',
        },
        signatures: { participant_signature: PNG },
        consent: true,
      });
    });

    it('does not retry other rejections', async () => {
      serveForm('en');
      const sent = captureSubmit(400, {
        message: ['Field Email (email) must be an email'],
      });
      const user = userEvent.setup();
      renderSign('?lang=en&i=abcdefghjk23');

      await fillRequired(user, 'en');
      await user.click(screen.getByRole('button', { name: 'Sign and submit' }));

      expect(
        await screen.findByText('Field Email (email) must be an email'),
      ).toBeVisible();
      expect(sent).toHaveLength(1);
    });
  });
});
