import type { MyChecklist } from '@/features/documents/api';
import type { Messages } from '@/i18n/core/types';
import type { NavItem } from './SidebarLink';

export const MY_INSTRUCTOR_PAGES_GROUP_ID = 'my-instructor-pages';

function lockedUntilOnboarded(
  checklist: MyChecklist | undefined,
  t: Messages,
): Pick<NavItem, 'locked' | 'lockedLabel'> {
  const onboardingIncomplete =
    checklist?.locked === false && checklist.complete === false;
  return {
    locked:
      checklist?.lockReason === 'pending_approval' || onboardingIncomplete,
    lockedLabel: onboardingIncomplete
      ? t.nav.onboardingIncompleteLocked
      : undefined,
  };
}

export function instructorNavItems(
  checklist: MyChecklist | undefined,
  t: Messages,
  { showLessons }: { showLessons: boolean },
): NavItem[] {
  const onboardingLock = lockedUntilOnboarded(checklist, t);
  return [
    { to: '/profile', label: t.nav.profile },
    {
      to: '/onboarding',
      label: t.nav.onboarding,
      locked: checklist?.locked ?? false,
    },
    {
      to: '/insurance',
      label: t.nav.insurance,
      ...onboardingLock,
      locked: onboardingLock.locked || (checklist?.locked ?? false),
    },
    ...(showLessons
      ? [{ to: '/lessons', label: t.nav.lessonsPay, ...onboardingLock }]
      : []),
    {
      to: '/students',
      label: t.nav.myStudents,
      ...onboardingLock,
      locked: onboardingLock.locked || (checklist?.locked ?? false),
    },
    { to: '/settings', label: t.nav.settings },
  ];
}
