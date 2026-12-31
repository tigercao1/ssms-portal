import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { fakeAdminList, fakeProfile, server } from '@/test/msw';
import {
  createDocumentsState,
  documentsHandlers,
} from '@/features/documents/api/handlers';
import { fakeCertUpload } from '@/features/documents/api/fixtures';
import {
  useMyChecklist,
  useUploadCertification,
} from '@/features/documents/onboarding/queries';
import { useReviewCertUpload } from '@/features/documents/admin/hooks';
import { useMyProfile, useUpdateProfile } from '@/features/instructor/api';
import {
  useAdminInstructor,
  useAdminInstructors,
  useAdminUpdateProfile,
} from './api';
import { useOwnInstructorRecord } from './ownInstructor';

const API = 'http://localhost:3000';

const session = vi.hoisted(() => ({
  isAdmin: true,
  user: { id: 'auth-coach', email: 'coach@example.com' },
}));

vi.mock('@/auth/SessionProvider', () => ({
  useSession: () => ({ isAdmin: session.isAdmin, user: session.user }),
}));

const OWN = {
  ...fakeAdminList[0]!,
  id: 'inst-coach',
  authUserId: 'auth-coach',
  email: 'coach@example.com',
};

let requests: string[];

function trackRequests({ request }: { request: Request }) {
  requests.push(`${request.method} ${new URL(request.url).pathname}`);
}

beforeEach(() => {
  requests = [];
  server.events.on('request:start', trackRequests);
  server.use(
    http.get(`${API}/admin/instructors`, () => HttpResponse.json([OWN])),
    http.get(`${API}/admin/instructors/:id`, ({ params }) =>
      HttpResponse.json({ ...OWN, id: params.id }),
    ),
    http.patch(`${API}/admin/instructors/:id`, () =>
      HttpResponse.json(fakeProfile),
    ),
  );
});

afterEach(() => {
  server.events.removeListener('request:start', trackRequests);
});

function count(request: string) {
  return requests.filter((r) => r === request).length;
}

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

describe('own instructor caches', () => {
  it('refreshes the admin list and detail after saving the own profile', async () => {
    server.use(
      http.patch(`${API}/me/instructor`, () => HttpResponse.json(fakeProfile)),
    );
    const { result } = renderHook(
      () => ({
        list: useAdminInstructors({}),
        detail: useAdminInstructor('inst-coach'),
        save: useUpdateProfile(),
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.detail.isSuccess).toBe(true));
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true));

    await act(() => result.current.save.mutateAsync({ minStudentAge: 9 }));

    await waitFor(() => {
      expect(count('GET /admin/instructors')).toBe(2);
      expect(count('GET /admin/instructors/inst-coach')).toBe(2);
    });
  });

  it('refreshes the admin detail after uploading a card', async () => {
    server.use(
      ...documentsHandlers(
        createDocumentsState({ meApprovalStatus: 'approved' }),
      ),
    );
    const { result } = renderHook(
      () => ({
        detail: useAdminInstructor('inst-coach'),
        upload: useUploadCertification(),
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.detail.isSuccess).toBe(true));

    await act(() =>
      result.current.upload.mutateAsync({
        org: 'csia',
        track: 'regular',
        validUntil: '2099-12-31',
        file: new File(['%PDF-1.4'], 'card.pdf', { type: 'application/pdf' }),
      }),
    );

    await waitFor(() =>
      expect(count('GET /admin/instructors/inst-coach')).toBe(2),
    );
  });

  it('refreshes the own pages after an admin edit of the own record', async () => {
    const { result } = renderHook(
      () => ({
        own: useOwnInstructorRecord(),
        profile: useMyProfile(),
        save: useAdminUpdateProfile('inst-coach'),
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.own.data?.id).toBe('inst-coach'));
    await waitFor(() => expect(result.current.profile.isSuccess).toBe(true));

    await act(() => result.current.save.mutateAsync({ minStudentAge: 9 }));

    await waitFor(() => expect(count('GET /me/instructor')).toBe(2));
  });

  it('leaves the own pages alone after an admin edit of someone else', async () => {
    const { result } = renderHook(
      () => ({
        own: useOwnInstructorRecord(),
        profile: useMyProfile(),
        save: useAdminUpdateProfile('inst-other'),
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.own.data?.id).toBe('inst-coach'));
    await waitFor(() => expect(result.current.profile.isSuccess).toBe(true));

    await act(() => result.current.save.mutateAsync({ minStudentAge: 9 }));

    await waitFor(() =>
      expect(count('GET /admin/instructors/inst-other')).toBe(0),
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(count('GET /me/instructor')).toBe(1);
  });

  it('refreshes the own checklist after reviewing the own card upload', async () => {
    const state = createDocumentsState({ meApprovalStatus: 'approved' });
    state.certUploads.push(
      fakeCertUpload({ id: 'cu-own', instructorId: 'inst-coach' }),
    );
    server.use(...documentsHandlers(state));
    const { result } = renderHook(
      () => ({
        own: useOwnInstructorRecord(),
        checklist: useMyChecklist(),
        review: useReviewCertUpload('inst-coach'),
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.own.data?.id).toBe('inst-coach'));
    await waitFor(() => expect(result.current.checklist.isSuccess).toBe(true));

    await act(() =>
      result.current.review.mutateAsync({
        id: 'cu-own',
        reviewStatus: 'approved',
      }),
    );

    await waitFor(() => expect(count('GET /me/documents')).toBe(2));
  });

  it('looks nothing up for a plain instructor', async () => {
    session.isAdmin = false;
    const { result } = renderHook(() => useOwnInstructorRecord(), { wrapper });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(result.current.fetchStatus).toBe('idle');
    expect(requests).toEqual([]);
    session.isAdmin = true;
  });
});
