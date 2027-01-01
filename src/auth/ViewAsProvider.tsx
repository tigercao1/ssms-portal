import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import {
  getViewAs,
  onViewAsEnded,
  setViewAs,
  subscribeViewAs,
  type ViewAsEndReason,
  type ViewAsState,
  type ViewAsTarget,
} from '@/lib/viewAs';

export interface ViewAsEndedNotice {
  reason: ViewAsEndReason;
  name: string;
}

export interface ViewAsNavigate {
  (to: string, state?: { viewAsEnded?: ViewAsEndedNotice }): void;
}

interface StartedViewAs {
  sessionId: string;
  expiresAt: string;
  instructor: ViewAsTarget;
}

interface ViewAsValue {
  viewing: ViewAsState | null;
  enter: (instructorId: string) => Promise<void>;
  end: (reason: ViewAsEndReason) => Promise<void>;
}

const MAX_TIMEOUT_MS = 2 ** 31 - 1;

const ViewAsContext = createContext<ViewAsValue | null>(null);

export function targetName(target: ViewAsTarget): string {
  return target.name?.trim() || target.email;
}

export function ViewAsProvider({
  children,
  navigate,
}: {
  children: ReactNode;
  navigate: ViewAsNavigate;
}) {
  const queryClient = useQueryClient();
  const viewing = useSyncExternalStore(subscribeViewAs, getViewAs);

  const switchIdentity = useCallback(
    (next: ViewAsState | null) => {
      setViewAs(next);
      void queryClient.cancelQueries();
      queryClient.clear();
    },
    [queryClient],
  );

  const end = useCallback(
    async (reason: ViewAsEndReason) => {
      const current = getViewAs();
      if (!current) return;
      switchIdentity(null);
      const query =
        reason === 'signed_out' || reason === 'expired'
          ? `?reason=${reason}`
          : '';
      const closed = api(`/admin/view-as/${current.sessionId}${query}`, {
        method: 'DELETE',
      }).catch(() => undefined);
      if (reason === 'signed_out') {
        await closed;
        return;
      }
      navigate(`/admin/instructors/${current.instructor.id}`, {
        viewAsEnded: { reason, name: targetName(current.instructor) },
      });
    },
    [navigate, switchIdentity],
  );

  const enter = useCallback(
    async (instructorId: string) => {
      if (getViewAs()) await end('exit');
      const { data } = await supabase.auth.getSession();
      const actorUserId = data.session?.user?.id;
      if (!actorUserId) return;
      const started = await api<StartedViewAs>('/admin/view-as', {
        method: 'POST',
        body: { instructorId },
      });
      switchIdentity({ ...started, actorUserId });
      navigate('/profile');
    },
    [end, navigate, switchIdentity],
  );

  useEffect(() => onViewAsEnded(() => void end('ended')), [end]);

  useEffect(() => {
    if (!viewing) return;
    const left = Date.parse(viewing.expiresAt) - Date.now();
    const timer = setTimeout(
      () => void end('expired'),
      Math.min(Math.max(left, 0), MAX_TIMEOUT_MS),
    );
    return () => clearTimeout(timer);
  }, [viewing, end]);

  useEffect(() => {
    if (!viewing) return;
    let active = true;
    const stopUnlessActor = (userId: string | undefined) => {
      if (active && getViewAs() && userId !== viewing.actorUserId)
        switchIdentity(null);
    };
    void supabase.auth
      .getSession()
      .then(({ data }) => stopUnlessActor(data.session?.user?.id));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) =>
      stopUnlessActor(next?.user?.id),
    );
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [viewing, switchIdentity]);

  const value = useMemo(() => ({ viewing, enter, end }), [viewing, enter, end]);
  return (
    <ViewAsContext.Provider value={value}>{children}</ViewAsContext.Provider>
  );
}

export function useViewAs(): ViewAsValue {
  const ctx = useContext(ViewAsContext);
  if (!ctx) throw new Error('useViewAs must be used within <ViewAsProvider>');
  return ctx;
}

const keepViewing = () => Promise.resolve();

export function useViewAsForSession(): Pick<ViewAsValue, 'viewing' | 'end'> {
  const viewing = useSyncExternalStore(subscribeViewAs, getViewAs);
  return { viewing, end: useContext(ViewAsContext)?.end ?? keepViewing };
}

export function useIsViewingAs(): boolean {
  return useSyncExternalStore(subscribeViewAs, getViewAs) !== null;
}
