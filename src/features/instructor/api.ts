import { useEffect, useRef } from 'react';
import {
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';
import type {
  AllowedAvatarMime,
  AvatarUploadTicket,
  BioAiUsage,
  BioDraft,
  BioDraftMode,
  EarningsStatements,
  EmploymentLetterStatus,
  ExtraPhotoSlot,
  GoLiveReadiness,
  InstructorProfile,
  MyCalendarStatus,
  PhotoSlot,
  UpdateProfileBody,
} from '@/lib/types';
import { MAX_AVATAR_BYTES } from '@/lib/types';
import { resizeImage } from '@/lib/resizeImage';
import { track } from '@/lib/analytics';
import { refreshAdminViewsOfInstructors } from '@/features/admin/ownInstructor';
import { isNonAffiliated } from '@/lib/instructorType';

const PROFILE_KEY = ['me', 'instructor'] as const;
export const MY_GO_LIVE_KEY = ['me', 'go-live'] as const;

/** W2.1 — fetch (auto-creating) the caller's profile. */
export function useMyProfile({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: PROFILE_KEY,
    queryFn: () => api<InstructorProfile>('/me/instructor'),
    enabled,
    refetchOnWindowFocus: 'always',
  });
}

export function isTypeRefusal(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status !== 403) return false;
  const body = error.body as { reason?: unknown; code?: unknown } | undefined;
  return body?.reason === 'non_affiliated' || body?.code === 'non_affiliated';
}

function refetchProfile(qc: QueryClient) {
  void qc.refetchQueries(
    { queryKey: PROFILE_KEY, exact: true },
    { cancelRefetch: false },
  );
}

export function useProfileFollowsType({
  enabled,
  pathname,
}: {
  enabled: boolean;
  pathname: string;
}) {
  const qc = useQueryClient();
  const lastPathname = useRef(pathname);

  useEffect(() => {
    if (!enabled) return;
    const onError = (error: unknown) => {
      if (
        isTypeRefusal(error) &&
        !isNonAffiliated(qc.getQueryData<InstructorProfile>(PROFILE_KEY))
      )
        refetchProfile(qc);
    };
    const stopQueries = qc.getQueryCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'error')
        onError(event.action.error);
    });
    const stopMutations = qc.getMutationCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'error')
        onError(event.action.error);
    });
    return () => {
      stopQueries();
      stopMutations();
    };
  }, [enabled, qc]);

  useEffect(() => {
    if (lastPathname.current === pathname) return;
    lastPathname.current = pathname;
    if (enabled) refetchProfile(qc);
  }, [enabled, pathname, qc]);
}

export function useMyCalendarStatus(enabled: boolean) {
  return useQuery({
    queryKey: ['me', 'instructor', 'calendar'] as const,
    queryFn: () => api<MyCalendarStatus>('/me/instructor/calendar'),
    enabled,
  });
}

export function useMyEmploymentLetter() {
  return useQuery({
    queryKey: ['me', 'employment-letter'] as const,
    queryFn: () => api<EmploymentLetterStatus>('/me/employment-letter'),
  });
}

export function useIsNonAffiliated({
  enabled = true,
}: { enabled?: boolean } = {}) {
  const profile = useMyProfile({ enabled });
  return {
    known: profile.isSuccess || profile.isError,
    nonAffiliated: isNonAffiliated(profile.data),
  };
}

export function useDownloadEmploymentLetter() {
  return useMutation({
    mutationFn: () =>
      api<Blob>('/me/employment-letter/letter.pdf', { responseType: 'blob' }),
  });
}

export function useMyEarningsStatements() {
  return useQuery({
    queryKey: ['me', 'earnings-statements'] as const,
    queryFn: () => api<EarningsStatements>('/me/earnings-statements'),
  });
}

export function useDownloadEarningsStatements() {
  return useMutation({
    mutationFn: (periodIds: string[]) =>
      api<Blob>(
        `/me/earnings-statements/statement.pdf?periods=${periodIds.map(encodeURIComponent).join(',')}`,
        { responseType: 'blob' },
      ),
  });
}

export const GO_LIVE_POLL_MS = 10_000;

export function useMyGoLive(enabled: boolean) {
  return useQuery({
    queryKey: MY_GO_LIVE_KEY,
    queryFn: () => api<GoLiveReadiness>('/me/go-live'),
    enabled,
    refetchOnWindowFocus: 'always',
    refetchInterval: (query) => {
      const data = query.state.data;
      return data?.ready && !data.live ? GO_LIVE_POLL_MS : false;
    },
  });
}

/** W2.2 — patch the caller's profile. */
export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateProfileBody) =>
      api<InstructorProfile>('/me/instructor', { method: 'PATCH', body }),
    onSuccess: (profile) => {
      qc.setQueryData(PROFILE_KEY, profile);
      void qc.invalidateQueries({ queryKey: MY_GO_LIVE_KEY });
      void refreshAdminViewsOfInstructors(qc);
      track('profile_saved');
    },
  });
}

const BIO_USAGE_KEY = ['me', 'instructor', 'bio', 'ai-usage'] as const;

/** Remaining Refine / Use-as-written requests for today. */
export function useBioAiUsage() {
  return useQuery({
    queryKey: BIO_USAGE_KEY,
    queryFn: () => api<BioAiUsage>('/me/instructor/bio/ai-usage'),
  });
}

export type BioDraftError = 'limit' | 'unavailable' | 'generic';

export function bioDraftError(error: unknown): BioDraftError {
  if (!(error instanceof ApiError)) return 'generic';
  const code = (error.body as { code?: string } | undefined)?.code;
  if (error.status === 429 && code === 'bio_ai_limit') return 'limit';
  if (error.status === 503 && code === 'bio_ai_unavailable')
    return 'unavailable';
  return 'generic';
}

/** Asks the model for both languages; saves nothing. Keeps the usage cache current. */
export function useBioDraft() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { text: string; mode: BioDraftMode }) =>
      api<BioDraft>('/me/instructor/bio/draft', { method: 'POST', body }),
    onSuccess: (draft, { mode }) => {
      qc.setQueryData(BIO_USAGE_KEY, draft.usage);
      track('bio_draft_generated', { mode });
    },
    onError: (error) => {
      const usage =
        error instanceof ApiError
          ? (error.body as { usage?: BioAiUsage } | undefined)?.usage
          : undefined;
      if (usage) qc.setQueryData(BIO_USAGE_KEY, usage);
    },
  });
}

const ALLOWED: AllowedAvatarMime[] = ['image/jpeg', 'image/png', 'image/webp'];

export function validateAvatarType(file: Blob): string | null {
  if (!ALLOWED.includes(file.type as AllowedAvatarMime)) {
    return 'Use a JPEG, PNG or WebP image.';
  }
  return null;
}

export function validateAvatar(file: Blob): string | null {
  const typeError = validateAvatarType(file);
  if (typeError) return typeError;
  if (file.size > MAX_AVATAR_BYTES) {
    return 'Image must be 5 MB or smaller.';
  }
  return null;
}

export async function prepareAvatar(file: Blob): Promise<Blob> {
  const typeError = validateAvatarType(file);
  if (typeError) throw new Error(typeError);
  const resized = await resizeImage(file).catch(() => null);
  const keepOriginal =
    !resized || (resized.size >= file.size && validateAvatar(file) === null);
  const chosen = keepOriginal ? file : resized;
  const error = validateAvatar(chosen);
  if (error) throw new Error(error);
  return chosen;
}

/**
 * W2.3 — resize, then three-step avatar upload: get a signed URL from the API,
 * PUT the bytes to Supabase Storage, then confirm so the API persists the
 * public URL.
 */
export async function uploadAvatar(
  original: File,
  photoPath: string,
  slot?: PhotoSlot,
): Promise<InstructorProfile> {
  const file = await prepareAvatar(original);
  const contentType = file.type as AllowedAvatarMime;
  const slotBody = slot === undefined ? {} : { slot };
  const ticket = await api<AvatarUploadTicket>(
    `${photoPath}/signed-upload-url`,
    {
      method: 'POST',
      body: { contentType, contentLength: file.size, ...slotBody },
    },
  );

  const put = await fetch(ticket.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': contentType, 'x-upsert': 'true' },
    body: file,
  });
  if (!put.ok) {
    const detail = await put.text().catch(() => '');
    throw new Error(
      `Storage upload failed (${put.status}). ${detail.slice(0, 300)}`,
    );
  }

  return api<InstructorProfile>(`${photoPath}/confirm`, {
    method: 'POST',
    body: { contentType, ...slotBody },
  });
}

export function removePhoto(
  photoPath: string,
  slot: PhotoSlot,
): Promise<InstructorProfile | undefined> {
  return api<InstructorProfile | undefined>(`${photoPath}/${slot}`, {
    method: 'DELETE',
  });
}

export function useUploadAvatar() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => uploadAvatar(file, '/me/instructor/photo'),
    onSuccess: (profile) => {
      qc.setQueryData(PROFILE_KEY, profile);
      void qc.invalidateQueries({ queryKey: MY_GO_LIVE_KEY });
      void refreshAdminViewsOfInstructors(qc);
      track('photo_uploaded', { slot: 'avatar' });
    },
  });
}

export function useUploadPhoto(slot: ExtraPhotoSlot) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (file: File) =>
      uploadAvatar(file, '/me/instructor/photo', slot),
    onSuccess: (profile) => {
      qc.setQueryData(PROFILE_KEY, profile);
      void refreshAdminViewsOfInstructors(qc);
      track('photo_uploaded', { slot });
    },
  });
}

export function useRemovePhoto(slot: ExtraPhotoSlot) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => removePhoto('/me/instructor/photo', slot),
    onSuccess: (profile) => {
      track('photo_removed', { slot });
      void refreshAdminViewsOfInstructors(qc);
      if (profile) qc.setQueryData(PROFILE_KEY, profile);
      else void qc.invalidateQueries({ queryKey: PROFILE_KEY });
    },
  });
}
