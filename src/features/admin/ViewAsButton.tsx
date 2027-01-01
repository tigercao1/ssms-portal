import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import { useT } from '@/i18n/core/I18nProvider';
import { useViewAs, type ViewAsEndedNotice } from '@/auth/ViewAsProvider';
import { api } from '@/lib/api';
import { Banner, Button } from '@/components';

export function useViewAsAllowed(instructorId: string) {
  return useQuery({
    queryKey: ['admin', 'view-as', 'allowed', instructorId] as const,
    queryFn: () =>
      api<{ allowed: boolean }>(
        `/admin/view-as?${new URLSearchParams({ instructorId })}`,
      ),
  });
}

export function ViewAsButton({ instructorId }: { instructorId: string }) {
  const t = useT().viewAs;
  const { enter } = useViewAs();
  const allowed = useViewAsAllowed(instructorId);
  const [starting, setStarting] = useState(false);
  const [failed, setFailed] = useState(false);
  if (allowed.data?.allowed !== true) return null;
  const start = async () => {
    setStarting(true);
    setFailed(false);
    try {
      await enter(instructorId);
    } catch {
      setFailed(true);
      setStarting(false);
    }
  };
  return (
    <div className="flex flex-col items-end gap-2">
      <Button
        variant="secondary"
        size="sm"
        loading={starting}
        onClick={() => void start()}
      >
        {t.button}
      </Button>
      {failed && <Banner tone="error">{t.startFailed}</Banner>}
    </div>
  );
}

export function ViewAsEndedBanner() {
  const t = useT().viewAs;
  const location = useLocation();
  const notice = (location.state as { viewAsEnded?: ViewAsEndedNotice } | null)
    ?.viewAsEnded;
  if (!notice) return null;
  const message =
    notice.reason === 'expired'
      ? t.expired
      : notice.reason === 'ended'
        ? t.ended
        : t.exited;
  return <Banner>{message.replace('{name}', notice.name)}</Banner>;
}
