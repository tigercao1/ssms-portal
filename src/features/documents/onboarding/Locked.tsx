import { Link } from 'react-router-dom';
import { useLocale, useT } from '@/i18n/core/I18nProvider';
import { localizeField } from '@/i18n/core/localize';
import type { Locale, Messages } from '@/i18n/core/types';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { Banner } from '@/components';
import { certificationLabel } from '@/features/instructor/certLabels';
import type { ChecklistItem, ChecklistLockReason, MissingBasic } from '../api';
import { useMyChecklist } from './queries';
import { useIsNonAffiliated } from '@/features/instructor/api';

/** Padlock glyph used wherever onboarding is locked. */
export function LockIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.4}
      strokeLinecap="round"
      className={cn('h-3.5 w-3.5', className)}
    >
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

const LOCK_STYLES: Record<
  ChecklistLockReason,
  { border: string; icon: string }
> = {
  pending_approval: {
    border: 'border-l-status-pending',
    icon: 'text-status-pending',
  },
  rejected: {
    border: 'border-l-status-rejected',
    icon: 'text-status-rejected',
  },
  deactivated: {
    border: 'border-l-status-inactive',
    icon: 'text-status-inactive',
  },
};

/** The lock reason when the API refused because the instructor is not approved or is deactivated. */
export function lockReasonOf(error: unknown): ChecklistLockReason | null {
  if (!(error instanceof ApiError) || error.status !== 403) return null;
  const reason = (error.body as { reason?: unknown } | undefined)?.reason;
  return typeof reason === 'string' && Object.hasOwn(LOCK_STYLES, reason)
    ? (reason as ChecklistLockReason)
    : null;
}

/** Banner for locked onboarding pages: under review, not approved, or deactivated. */
export function LockedBanner({ reason }: { reason: ChecklistLockReason }) {
  const t = useT();
  const { nonAffiliated } = useIsNonAffiliated();
  const style = LOCK_STYLES[reason];
  const [title, body] = lockText(reason, t, nonAffiliated);
  return (
    <div
      role="status"
      className={cn(
        'flex items-start gap-3 rounded-md border-l-[3px] bg-surface px-4 py-3 text-sm shadow-card',
        style.border,
      )}
    >
      <span
        className={cn(
          'grid h-7 w-7 flex-none place-items-center rounded-full bg-sunken',
          style.icon,
        )}
      >
        <LockIcon />
      </span>
      <div>
        <p className="font-semibold text-navy">{title}</p>
        <p className="text-ink">{body}</p>
      </div>
    </div>
  );
}

export function lockText(
  reason: ChecklistLockReason,
  t: ReturnType<typeof useT>,
  nonAffiliated = false,
): [title: string, body: string] {
  switch (reason) {
    case 'rejected':
      return [t.onboarding.rejectedTitle, t.onboarding.rejectedBody];
    case 'deactivated':
      return [
        t.onboarding.deactivatedTitle,
        nonAffiliated
          ? t.onboarding.deactivatedBodyBasic
          : t.onboarding.deactivatedBody,
      ];
    default:
      return [t.onboarding.lockedTitle, t.onboarding.lockedBody];
  }
}

export function OnboardingIncompleteLocked({
  title,
  body,
  linkLabel,
}: {
  title: string;
  body: string;
  linkLabel: string;
}) {
  const { data: checklist } = useMyChecklist();
  return (
    <>
      <MissingBasicsBanner
        missing={checklist?.missingBasics}
        documentsShowElsewhere
      />
      <div
        role="status"
        className="flex items-start gap-3 rounded-md border-l-[3px] border-l-status-pending bg-surface px-4 py-3 text-sm shadow-card"
      >
        <span className="grid h-7 w-7 flex-none place-items-center rounded-full bg-sunken text-status-pending">
          <LockIcon />
        </span>
        <div>
          <p className="font-semibold text-navy">{title}</p>
          <p className="text-ink">{body}</p>
        </div>
      </div>
      <div className="flex flex-col items-center gap-3 rounded-lg bg-surface px-5 py-8 text-center shadow-card">
        <span className="grid h-12 w-12 place-items-center rounded-full bg-sunken text-status-pending">
          <LockIcon className="h-6 w-6" />
        </span>
        <Link
          to="/onboarding"
          className="text-sm font-medium text-navy underline underline-offset-4 hover:text-red"
        >
          {linkLabel}
        </Link>
      </div>
    </>
  );
}

/** Greyed, non-interactive rows previewing what unlocks on approval. */
export function LockedPreviewList({ items }: { items: ChecklistItem[] }) {
  const t = useT();
  const { locale } = useLocale();
  return (
    <ul aria-label={t.onboarding.title} className="flex flex-col gap-2">
      {items.map((item) => {
        const [key, title, tag] =
          item.type === 'document'
            ? [
                item.templateId,
                localizeField(item.titleEn, item.titleZh, locale),
                item.kind === 'read'
                  ? t.onboarding.kindRead
                  : t.onboarding.kindSign,
              ]
            : [
                `${item.org}:${item.track}`,
                certificationLabel({ ...item, isPartial: false }, t),
                t.onboarding.tagUpload,
              ];
        return (
          <li
            key={key}
            aria-disabled="true"
            className="flex items-center justify-between gap-3 rounded-md border border-dashed border-grey bg-sunken px-4 py-3 text-sm text-slate"
          >
            <span>{title}</span>
            <span className="flex-none rounded-sm bg-surface px-2 py-0.5 text-xs">
              {tag}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Pending instructor with nothing published yet. */
export function LockedEmpty() {
  const t = useT();
  return (
    <div className="flex flex-col items-center gap-2 rounded-lg bg-surface px-5 py-8 text-center shadow-card">
      <span
        aria-hidden
        className="grid h-12 w-12 place-items-center rounded-full bg-sunken text-2xl"
      >
        ⏳
      </span>
      <h2 className="text-xl">{t.onboarding.lockedEmptyTitle}</h2>
      <p className="text-sm text-slate">{t.onboarding.lockedEmptyBody}</p>
    </div>
  );
}

type ProfileBasic = Exclude<MissingBasic, 'documents'>;

const BASIC_ORDER: readonly ProfileBasic[] = [
  'legalName',
  'dateOfBirth',
  'membershipCard',
];

function basicLabel(basic: ProfileBasic, t: Messages): string {
  switch (basic) {
    case 'legalName':
      return t.onboarding.basicLegalName;
    case 'dateOfBirth':
      return t.onboarding.basicDateOfBirth;
    case 'membershipCard':
      return t.onboarding.basicMembershipCard;
  }
}

export function missingBasicsFields(
  missing: readonly MissingBasic[] | undefined,
  t: Messages,
  locale: Locale,
): string | null {
  const labels = BASIC_ORDER.filter((b) => missing?.includes(b)).map((b) =>
    basicLabel(b, t),
  );
  if (labels.length === 0) return null;
  return new Intl.ListFormat(locale, { type: 'conjunction' }).format(labels);
}

export function MissingBasicsBanner({
  missing,
  documentsShowElsewhere = false,
}: {
  missing: readonly MissingBasic[] | undefined;
  documentsShowElsewhere?: boolean;
}) {
  const t = useT();
  const { locale } = useLocale();
  const fields = missingBasicsFields(missing, t, locale);
  const awaitingDocuments = missing?.includes('documents') ?? false;
  return (
    <>
      {fields && <MissingFieldsBanner fields={fields} />}
      {awaitingDocuments && (
        <Banner tone="info" title={t.onboarding.documentsComingTitle}>
          {documentsShowElsewhere
            ? t.onboarding.documentsComingBodyElsewhere
            : t.onboarding.documentsComingBody}
        </Banner>
      )}
    </>
  );
}

function MissingFieldsBanner({ fields }: { fields: string }) {
  const t = useT();
  return (
    <div
      role="status"
      className="flex items-start gap-3 rounded-md border-l-[3px] border-l-status-pending bg-surface px-4 py-3 text-sm shadow-card"
    >
      <span className="grid h-7 w-7 flex-none place-items-center rounded-full bg-sunken text-status-pending">
        <LockIcon />
      </span>
      <div className="flex flex-col gap-1">
        <p className="font-semibold text-navy">
          {t.onboarding.missingBasicsTitle}
        </p>
        <p className="text-ink">
          {t.onboarding.missingBasicsBody.replace('{fields}', fields)}
        </p>
        <Link
          to="/profile/edit"
          className="self-start font-medium text-navy underline underline-offset-4 hover:text-red"
        >
          {t.profile.editProfile}
        </Link>
      </div>
    </div>
  );
}
