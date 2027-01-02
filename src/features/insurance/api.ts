import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';
import type { DraftLesson } from './draft';
import { statusBody } from './draft';
import type {
  DraftLessonStatus,
  InsuranceRecord,
  InsuranceRequest,
  MyInsurance,
  StudentOption,
  SubmitRequestBody,
  WaiverCheckResult,
} from './types';
import { track } from '@/lib/analytics';

export const MY_INSURANCE_KEY = ['me', 'insurance'] as const;

export const WAIVER_REFRESH_MS = 20_000;
export const SUGGEST_MIN_LENGTH = 2;

export function useMyInsurance(season: string | null = null) {
  return useQuery({
    refetchOnWindowFocus: 'always',
    queryKey: season ? [...MY_INSURANCE_KEY, { season }] : MY_INSURANCE_KEY,
    queryFn: () =>
      api<MyInsurance>(
        season
          ? `/me/insurance?season=${encodeURIComponent(season)}`
          : '/me/insurance',
      ),
  });
}

export function useSeasonInsurance(season: string | null, enabled: boolean) {
  return useQuery({
    queryKey: [...MY_INSURANCE_KEY, { season }],
    queryFn: () =>
      api<MyInsurance>(
        `/me/insurance?season=${encodeURIComponent(season ?? '')}`,
      ),
    enabled: enabled && Boolean(season),
  });
}

export function useSubmitRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SubmitRequestBody) =>
      api<InsuranceRequest>('/me/insurance/requests', {
        method: 'POST',
        body,
      }),
    onSuccess: (request) => {
      track('insurance_request_submitted', {
        lessons: request.lessonCount,
      });
      return qc.invalidateQueries({ queryKey: MY_INSURANCE_KEY });
    },
  });
}

export function errorCodeOf(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  const code = (error.body as { code?: unknown } | undefined)?.code;
  return typeof code === 'string' ? code : null;
}

export interface LessonStudentIndex {
  lessonIndex: number;
  studentIndex?: number;
}

export function errorIndexesOf(error: unknown): LessonStudentIndex[] {
  if (!(error instanceof ApiError) || !error.body) return [];
  const body = error.body as Record<string, unknown>;
  if (typeof body.lessonIndex === 'number')
    return [{ lessonIndex: body.lessonIndex }];
  for (const value of Object.values(body))
    if (
      Array.isArray(value) &&
      value.length > 0 &&
      value.every(
        (v) => v && typeof (v as LessonStudentIndex).lessonIndex === 'number',
      )
    )
      return value as LessonStudentIndex[];
  return [];
}

export function useStudentSuggestions(query: string, lessonDate: string) {
  const q = query.trim().replace(/\s+/g, ' ');
  return useQuery({
    queryKey: [...MY_INSURANCE_KEY, 'students', { q, lessonDate }] as const,
    enabled: q.length >= SUGGEST_MIN_LENGTH,
    placeholderData: keepPreviousData,
    staleTime: 10_000,
    queryFn: () =>
      api<StudentOption[]>(
        `/me/insurance/students?${new URLSearchParams({
          q,
          ...(lessonDate && { date: lessonDate }),
        })}`,
      ),
  });
}

export function useDraftWaiverStatus(
  lessons: readonly DraftLesson[],
  enabled: boolean,
) {
  const body = statusBody(lessons);
  return useQuery({
    queryKey: [...MY_INSURANCE_KEY, 'waiver-status', body] as const,
    enabled: enabled && lessons.some((l) => l.students.length > 0),
    placeholderData: keepPreviousData,
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: true,
    refetchInterval: WAIVER_REFRESH_MS,
    queryFn: () =>
      api<DraftLessonStatus[]>('/me/insurance/waiver-status', {
        method: 'POST',
        body,
      }),
  });
}

export function useWaiverCheck() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { email: string; name: string; date?: string }) =>
      api<WaiverCheckResult>('/me/insurance/waiver-check', {
        method: 'POST',
        body,
      }),
    onSuccess: (result) => {
      if (result.matched)
        return qc.invalidateQueries({ queryKey: MY_INSURANCE_KEY });
    },
  });
}

export function usePickStudent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { recordId: string; studentId: string; ref: string }) =>
      api<InsuranceRecord>(
        `/me/insurance/records/${encodeURIComponent(input.recordId)}/students/${encodeURIComponent(input.studentId)}/pick`,
        { method: 'POST', body: { ref: input.ref } },
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: MY_INSURANCE_KEY }),
  });
}

export function isOldApiError(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status !== 400) return false;
  const message = (error.body as { message?: unknown } | undefined)?.message;
  const lines = Array.isArray(message) ? message : [message];
  return lines.some(
    (line) =>
      typeof line === 'string' && /waiverConfirmed|property ref /.test(line),
  );
}
