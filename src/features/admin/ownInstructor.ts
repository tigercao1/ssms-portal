import { useQuery, type QueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useSession } from '@/auth/SessionProvider';
import { documentsKeys } from '@/features/documents/api';
import type { AdminInstructorRecord } from '@/lib/types';

const OWN_INSTRUCTOR_KEY = ['admin', 'instructors', 'own'] as const;

export function useOwnInstructorRecord() {
  const { isAdmin, user } = useSession();
  const authUserId = user?.id ?? null;
  const email = user?.email ?? '';
  return useQuery({
    queryKey: [...OWN_INSTRUCTOR_KEY, authUserId, email] as const,
    enabled: isAdmin && authUserId !== null,
    queryFn: async () => {
      if (!email) return null;
      const rows = await api<AdminInstructorRecord[]>(
        `/admin/instructors?${new URLSearchParams({ q: email })}`,
      );
      return rows.find((row) => row.authUserId === authUserId) ?? null;
    },
  });
}

export function refreshAdminViewsOfInstructors(qc: QueryClient) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: ['admin', 'instructors'] }),
    qc.invalidateQueries({ queryKey: ['admin', 'instructor'] }),
    qc.invalidateQueries({ queryKey: documentsKeys.documentReviews }),
  ]);
}

export function refreshOwnPagesIfSelf(qc: QueryClient, instructorId: string) {
  const isSelf = qc
    .getQueriesData<AdminInstructorRecord | null>({
      queryKey: OWN_INSTRUCTOR_KEY,
    })
    .some(([, record]) => record?.id === instructorId);
  return isSelf
    ? qc.invalidateQueries({ queryKey: ['me'] })
    : Promise.resolve();
}
