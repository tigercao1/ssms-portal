import { useT } from '@/i18n/core/I18nProvider';
import type { Messages } from '@/i18n/core/types';
import { isNonAffiliated } from '@/lib/instructorType';
import type { InstructorType } from '@/lib/types';

export function instructorTypeLabel(type: InstructorType, t: Messages): string {
  return type === 'non_affiliated'
    ? t.admin.typeNonAffiliated
    : t.admin.typeAffiliated;
}

export function InstructorTypeBadge({
  instructorType,
}: {
  instructorType?: InstructorType;
}) {
  const t = useT();
  const nonAffiliated = isNonAffiliated({ instructorType });
  return (
    <span
      className={
        nonAffiliated
          ? 'whitespace-nowrap rounded-sm border border-navy bg-surface px-2 py-0.5 text-xs font-medium text-navy'
          : 'whitespace-nowrap rounded-sm bg-navy-tint px-2 py-0.5 text-xs font-medium text-navy'
      }
    >
      {instructorTypeLabel(nonAffiliated ? 'non_affiliated' : 'affiliated', t)}
    </span>
  );
}
