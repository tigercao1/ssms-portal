import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { signOut, refreshSession, getAccessToken } = vi.hoisted(() => ({
  signOut: vi.fn(),
  refreshSession: vi.fn(),
  getAccessToken: vi.fn(),
}));
vi.mock('@/lib/supabase', () => ({
  supabase: { auth: { signOut, refreshSession } },
  getAccessToken,
}));

import { api, ApiError, apiWithHeaders } from './api';
import { onViewAsEnded, setViewAs } from './viewAs';

function mockFetch(status: number, body: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      new Response(body === undefined ? '' : JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  );
}

describe('api client', () => {
  beforeEach(() => {
    getAccessToken.mockResolvedValue('tok-123');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    signOut.mockClear();
    refreshSession.mockReset();
  });

  it('returns parsed JSON on 200 and attaches the bearer token', async () => {
    mockFetch(200, { ok: true });
    const result = await api<{ ok: boolean }>('/thing');
    expect(result).toEqual({ ok: true });
    const call = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    const headers = (call[1] as RequestInit).headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer tok-123');
  });

  it('can also return the response headers', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify([1, 2]), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'X-Total-Count': '7' },
        }),
      ),
    );
    const { data, headers } = await apiWithHeaders<number[]>('/things');
    expect(data).toEqual([1, 2]);
    expect(headers.get('X-Total-Count')).toBe('7');
  });

  it('signs out and throws on 401', async () => {
    mockFetch(401, { message: 'nope' });
    await expect(api('/secure')).rejects.toBeInstanceOf(ApiError);
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('normalizes a 4xx error message', async () => {
    mockFetch(409, { message: 'duplicate key' });
    await expect(api('/ref')).rejects.toMatchObject({
      status: 409,
      message: 'duplicate key',
    });
  });

  it('sends a raw body with the given content type', async () => {
    mockFetch(200, { id: 'p1' });
    await api('/admin/pages/p1/content', {
      method: 'PUT',
      body: '<h1>Hi</h1>',
      contentType: 'text/html',
    });
    const call = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    const init = call[1] as RequestInit;
    expect(init.method).toBe('PUT');
    expect(init.body).toBe('<h1>Hi</h1>');
    expect((init.headers as Record<string, string>)['Content-Type']).toBe(
      'text/html',
    );
  });

  it('returns text responses unparsed', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('<h1>{"not": json}</h1>', {
          status: 200,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        }),
      ),
    );
    await expect(api('/page', { responseType: 'text' })).resolves.toBe(
      '<h1>{"not": json}</h1>',
    );
  });

  it('normalizes errors on text requests, JSON or not', async () => {
    mockFetch(404, { message: 'No content' });
    await expect(api('/page', { responseType: 'text' })).rejects.toMatchObject({
      status: 404,
      message: 'No content',
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('Bad gateway', { status: 502 })),
    );
    await expect(api('/page', { responseType: 'text' })).rejects.toMatchObject({
      status: 502,
      message: 'Request failed (502)',
    });
  });

  it('returns the body as a Blob on blob requests and still parses errors', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { 'Content-Type': 'application/pdf' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const blob = await api<Blob>('/file.pdf', { responseType: 'blob' });
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(
      new Uint8Array([1, 2, 3]),
    );
    expect(
      (fetchMock.mock.calls[0] as [string, RequestInit])[1].headers,
    ).toMatchObject({ Accept: '*/*' });

    mockFetch(409, { message: 'Add your legal name' });
    await expect(
      api('/file.pdf', { responseType: 'blob' }),
    ).rejects.toMatchObject({ status: 409, message: 'Add your legal name' });
  });

  it('refreshes the session once on 403 and still throws', async () => {
    refreshSession.mockResolvedValue({ data: {}, error: null });
    mockFetch(403, { message: 'Admin role required' });
    await expect(api('/admin/thing')).rejects.toMatchObject({
      status: 403,
      message: 'Admin role required',
    });
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(signOut).not.toHaveBeenCalled();
  });

  it('refreshes on 403 from apiWithHeaders too', async () => {
    refreshSession.mockResolvedValue({ data: {}, error: null });
    mockFetch(403, { message: 'Admin role required' });
    await expect(apiWithHeaders('/admin/things')).rejects.toBeInstanceOf(
      ApiError,
    );
    expect(refreshSession).toHaveBeenCalledTimes(1);
  });

  it('still throws the 403 when the refresh fails', async () => {
    refreshSession.mockRejectedValue(new Error('network down'));
    mockFetch(403, { message: 'Admin role required' });
    await expect(api('/admin/thing')).rejects.toMatchObject({
      status: 403,
      message: 'Admin role required',
    });
    expect(refreshSession).toHaveBeenCalledTimes(1);
  });

  it('still throws the 403 when the refresh returns an error', async () => {
    refreshSession.mockResolvedValue({
      data: { session: null },
      error: new Error('refresh token revoked'),
    });
    mockFetch(403, { message: 'Admin role required' });
    await expect(api('/admin/thing')).rejects.toMatchObject({ status: 403 });
    expect(refreshSession).toHaveBeenCalledTimes(1);
  });

  it('does not refresh the session on 200, 401 or 500', async () => {
    mockFetch(200, { ok: true });
    await api('/thing');
    mockFetch(500, { message: 'boom' });
    await expect(api('/thing')).rejects.toMatchObject({ status: 500 });
    mockFetch(401, { message: 'nope' });
    await expect(api('/thing')).rejects.toMatchObject({ status: 401 });
    expect(refreshSession).not.toHaveBeenCalled();
  });
});

describe('api client while viewing as someone', () => {
  const viewing = {
    sessionId: 'sess-1',
    expiresAt: '2999-01-01T00:00:00Z',
    actorUserId: 'auth-admin',
    instructor: { id: 'inst-1', name: 'Vera', email: 'viewed@example.com' },
  };
  const sentHeaders = (i = 0) =>
    (
      (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[
        i
      ]![1] as RequestInit
    ).headers as Record<string, string>;

  beforeEach(() => {
    getAccessToken.mockResolvedValue('tok-123');
    setViewAs(viewing);
  });
  afterEach(() => {
    setViewAs(null);
    vi.unstubAllGlobals();
    refreshSession.mockReset();
  });

  it('adds X-View-As next to the bearer token, and never on anonymous calls', async () => {
    mockFetch(200, { ok: true });
    await api('/me/instructor');
    expect(sentHeaders()).toMatchObject({
      Authorization: 'Bearer tok-123',
      'X-View-As': 'sess-1',
    });
    mockFetch(200, []);
    await api('/reference/languages', { anonymous: true });
    expect(sentHeaders()).not.toHaveProperty('X-View-As');
    expect(sentHeaders()).not.toHaveProperty('Authorization');
    setViewAs(null);
    mockFetch(200, { ok: true });
    await api('/me/instructor');
    expect(sentHeaders()).not.toHaveProperty('X-View-As');
  });

  it('drops a response that arrives after the identity changed', async () => {
    let respond: (r: Response) => void = () => undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            respond = resolve;
          }),
      ),
    );
    const pending = api('/me/instructor');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    setViewAs(null);
    respond(
      new Response(JSON.stringify({ name: 'Viewed' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    await expect(pending).rejects.toMatchObject({
      status: 0,
      body: { code: 'view_as_changed' },
    });
  });

  it('reports view_as_ended once and leaves read-only refusals alone', async () => {
    const ended = vi.fn();
    const stop = onViewAsEnded(ended);
    mockFetch(403, { code: 'view_as_read_only' });
    await expect(
      api('/me/instructor', { method: 'PATCH', body: {} }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(ended).not.toHaveBeenCalled();
    mockFetch(403, { code: 'view_as_ended' });
    await expect(api('/me/instructor')).rejects.toMatchObject({ status: 403 });
    expect(ended).toHaveBeenCalledTimes(1);
    stop();
  });
});
