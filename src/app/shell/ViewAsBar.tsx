import { useEffect, useState } from 'react';
import { useT } from '@/i18n/core/I18nProvider';
import { targetName, useViewAs } from '@/auth/ViewAsProvider';
import type { ViewAsState } from '@/lib/viewAs';

function minutesLeft(expiresAt: string, now: number): number {
  return Math.max(0, Math.ceil((Date.parse(expiresAt) - now) / 60_000));
}

function useMinutesLeft(viewing: ViewAsState): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  return minutesLeft(viewing.expiresAt, now);
}

export function ViewAsBar({ viewing }: { viewing: ViewAsState }) {
  const t = useT().viewAs;
  const { end } = useViewAs();
  const minutes = useMinutesLeft(viewing);
  return (
    <div
      role="region"
      aria-label={t.bar.replace('{name}', targetName(viewing.instructor))}
      className="fixed inset-x-0 top-0 z-50 flex h-12 items-center gap-3 bg-red px-4 text-sm text-white shadow-card lg:px-8"
    >
      <p
        data-private
        className="line-clamp-2 min-w-0 flex-1 break-words font-medium leading-tight"
      >
        {t.bar.replace('{name}', targetName(viewing.instructor))}
      </p>
      <span className="shrink-0 tabular-nums text-white/85">
        {t.minutesLeft.replace('{minutes}', String(minutes))}
      </span>
      <button
        type="button"
        onClick={() => void end('exit')}
        className="shrink-0 rounded-md border border-white/70 px-3 py-1 font-medium hover:bg-white/10"
      >
        {t.exit}
      </button>
    </div>
  );
}
