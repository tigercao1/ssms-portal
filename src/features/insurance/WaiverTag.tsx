import { useLocale, useT } from '@/i18n/core/I18nProvider';
import { cn } from '@/lib/cn';
import { formatSignedDate } from '@/features/documents/lookups/format';
import { fill } from './money';
import type { LessonWaiverStatus, StudentMatch } from './types';

type Tone = 'ok' | 'warn' | 'none';

const TONE_CLASS: Record<Tone, string> = {
  ok: 'bg-status-approved/10 text-status-approved',
  warn: 'bg-status-pending/15 text-ink',
  none: 'bg-navy-tint text-slate',
};

const TONE: Record<LessonWaiverStatus, Tone> = {
  signed: 'ok',
  confirmed_by_instructor: 'ok',
  signed_after_lesson: 'warn',
  needs_resign: 'warn',
  waiting: 'none',
};

export function coversLesson(status: LessonWaiverStatus | undefined) {
  return status === 'signed' || status === 'confirmed_by_instructor';
}

export function useWaiverLabel() {
  const s = useT().insurance;
  const { locale } = useLocale();
  return (
    status: LessonWaiverStatus,
    signedAt: string | null | undefined,
    match?: StudentMatch,
  ) => {
    if (status === 'signed')
      return signedAt
        ? fill(s.waiverStatusSigned, {
            date: formatSignedDate(signedAt, locale),
          })
        : s.waiverStatusSignedNoDate;
    if (status === 'signed_after_lesson') return s.waiverStatusSignedAfter;
    if (status === 'needs_resign') return s.waiverStatusNeedsResign;
    if (status === 'confirmed_by_instructor') return s.waiverStatusConfirmed;
    return match === 'ambiguous' ? s.waiverStatusPick : s.waiverStatusWaiting;
  };
}

export function WaiverTag({
  status,
  signedAt,
  match,
  className,
}: {
  status: LessonWaiverStatus;
  signedAt?: string | null;
  match?: StudentMatch;
  className?: string;
}) {
  const label = useWaiverLabel();
  const tone =
    status === 'waiting' && match === 'ambiguous' ? 'warn' : TONE[status];
  return (
    <span
      data-testid="waiver-tag"
      data-status={status}
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-md px-2 py-1 text-[12.5px] font-semibold',
        TONE_CLASS[tone],
        className,
      )}
    >
      {tone === 'ok' && <span aria-hidden>✓&nbsp;</span>}
      {label(status, signedAt, match)}
    </span>
  );
}

export function NotCoveredNote({ className }: { className?: string }) {
  const s = useT().insurance;
  return (
    <p
      data-testid="not-covered"
      className={cn(
        'rounded-sm border-l-[3px] border-status-pending bg-status-pending/10 px-2.5 py-1.5 text-[12.5px] font-semibold text-ink',
        className,
      )}
    >
      {s.notCovered}
    </p>
  );
}
