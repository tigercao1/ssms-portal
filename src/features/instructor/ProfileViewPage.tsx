import { Link } from 'react-router-dom';
import { useT } from '@/i18n/core/I18nProvider';
import { useIsViewingAs } from '@/auth/ViewAsProvider';
import { Banner, Button, Card, Spinner, StatusPill } from '@/components';
import { useMyGoLive, useMyProfile } from './api';
import { GoLiveBanner, LivePill } from './goLive';
import { BasicProfileSummary, ProfileSummary } from './ProfileSummary';
import { PreferredLanguageCard } from './PreferredLanguageCard';
import { CalendarStatusCard } from './CalendarStatusCard';
import { EmploymentLetterCard } from './EmploymentLetterCard';
import { EarningsStatementsCard } from './EarningsStatementsCard';
import { OnboardingCard } from '@/features/documents/onboarding/OnboardingCard';
import { isNonAffiliated } from '@/lib/instructorType';
import type { InstructorProfile } from '@/lib/types';

function statusBanner(profile: InstructorProfile, t: ReturnType<typeof useT>) {
  const basic = isNonAffiliated(profile);
  if (profile.approvalStatus === 'approved' && !profile.isActive)
    return (
      <Banner tone="info">
        {basic ? t.profile.inactiveBannerBasic : t.profile.inactiveBanner}
      </Banner>
    );
  switch (profile.approvalStatus) {
    case 'rejected':
      return <Banner tone="rejected">{t.profile.rejectedBanner}</Banner>;
    case 'approved':
      if (basic) return null;
      return <Banner tone="pending">{t.profile.pendingBanner}</Banner>;
    default:
      return (
        <Banner tone="pending">
          {basic ? t.profile.pendingBannerBasic : t.profile.pendingBanner}
        </Banner>
      );
  }
}

/** W2.1 — instructor self profile view + status banner. */
export function ProfileViewPage() {
  const t = useT();
  const viewingAs = useIsViewingAs();
  const { data: profile, isLoading, isError } = useMyProfile();
  const basic = isNonAffiliated(profile);
  const goLiveEnabled = Boolean(
    profile &&
    !basic &&
    profile.approvalStatus === 'approved' &&
    profile.isActive,
  );
  const goLive = useMyGoLive(Boolean(profile) && !basic);
  const readiness = goLiveEnabled ? goLive.data : undefined;

  if (isLoading)
    return (
      <div className="flex justify-center py-20">
        <Spinner className="h-7 w-7" />
      </div>
    );
  if (isError || !profile)
    return (
      <Card>
        <Banner tone="error">{t.errors.generic}</Banner>
      </Card>
    );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="whitespace-nowrap text-3xl">{t.profile.title}</h1>
          <div className="flex flex-col items-start gap-1.5 sm:flex-row sm:items-center sm:gap-3">
            <StatusPill
              status={profile.approvalStatus}
              isActive={profile.isActive}
            />
            {readiness && <LivePill live={readiness.live} />}
          </div>
        </div>
        {!viewingAs && (
          <Link to="/profile/edit">
            <Button>{t.profile.editProfile}</Button>
          </Link>
        )}
      </div>

      {goLiveEnabled
        ? readiness && <GoLiveBanner readiness={readiness} />
        : statusBanner(profile, t)}
      <OnboardingCard readiness={readiness} nonAffiliated={basic} />
      {basic ? (
        <>
          <PreferredLanguageCard profile={profile} />
          <BasicProfileSummary profile={profile} />
        </>
      ) : (
        <>
          <EmploymentLetterCard />
          <EarningsStatementsCard />
          <PreferredLanguageCard profile={profile} />
          <CalendarStatusCard enabled={profile.approvalStatus === 'approved'} />
          <ProfileSummary
            profile={profile}
            certStatuses={goLive.data?.certifications}
          />
        </>
      )}
    </div>
  );
}
