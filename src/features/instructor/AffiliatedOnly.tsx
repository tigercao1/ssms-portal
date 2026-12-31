import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { Spinner } from '@/components';
import { useIsNonAffiliated } from './api';

export function AffiliatedOnly({ children }: { children: ReactNode }) {
  const { known, nonAffiliated } = useIsNonAffiliated();
  if (!known)
    return (
      <div className="flex justify-center py-20">
        <Spinner className="h-7 w-7" />
      </div>
    );
  if (nonAffiliated) return <Navigate to="/profile" replace />;
  return <>{children}</>;
}
