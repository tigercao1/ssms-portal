import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { identifyUser, resetUser, track } from '@/lib/analytics';
import { useViewAsForSession } from './ViewAsProvider';

interface SessionValue {
  session: Session | null;
  user: User | null;
  /** Server-set role from the verified JWT app_metadata (ADMIN_ROLE_PLAN.md); `instructor` while viewing as someone. */
  role: 'admin' | 'instructor' | null;
  isAdmin: boolean;
  emailVerified: boolean;
  loading: boolean;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

function readRole(user: User | null): 'admin' | 'instructor' | null {
  const role = user?.app_metadata?.role;
  if (role === 'admin') return 'admin';
  return user ? 'instructor' : null;
}

/**
 * Owns the Supabase auth session (W1.4). Subscribes to auth-state changes so
 * sign-in / sign-out / token-refresh propagate to the whole tree. Role +
 * email-verified are derived here for the route guards.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const queryClient = useQueryClient();

  useEffect(() => {
    let active = true;
    let cachedUserId: string | null = null;
    const adopt = (next: Session | null) => {
      const nextUserId = next?.user?.id ?? null;
      if (cachedUserId && cachedUserId !== nextUserId) queryClient.clear();
      cachedUserId = nextUserId;
      setSession(next);
      setLoading(false);
    };
    supabase.auth.getSession().then(({ data }) => {
      if (active) adopt(data.session);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) =>
      adopt(next),
    );
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [queryClient]);

  const userId = session?.user?.id ?? null;
  const role = readRole(session?.user ?? null);
  const identifiedUserId = useRef<string | null>(null);
  const { viewing, end: endViewAs } = useViewAsForSession();

  useEffect(() => {
    if (loading) return;
    if (userId && role) identifyUser(userId, role);
    else if (identifiedUserId.current) resetUser();
    identifiedUserId.current = userId;
  }, [userId, role, loading]);

  const signOut = useCallback(async () => {
    track('signed_out');
    await endViewAs('signed_out');
    await supabase.auth.signOut();
  }, [endViewAs]);

  const value = useMemo<SessionValue>(() => {
    const user = session?.user ?? null;
    const effectiveRole = viewing && user ? 'instructor' : readRole(user);
    return {
      session,
      user,
      role: effectiveRole,
      isAdmin: effectiveRole === 'admin',
      emailVerified: Boolean(user?.email_confirmed_at),
      loading,
      signOut,
    };
  }, [session, viewing, loading, signOut]);

  return (
    <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
  );
}

export function useSession(): SessionValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used within <SessionProvider>');
  return ctx;
}
