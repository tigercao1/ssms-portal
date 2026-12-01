import { useT } from '@/i18n/core/I18nProvider';
import { cn } from '@/lib/cn';
import type { ClassStatus } from '@/lib/types';
import { STATUS_KEYS } from './ClassFilters';
import { CLASS_STATUS_STYLE } from './classStatusStyle';

export function ClassStatusBadge({ status }: { status: ClassStatus }) {
  const t = useT();
  const style = CLASS_STATUS_STYLE[status];
  return (
    <span
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-sm border-l-[3px] px-2 py-0.5 text-xs font-medium',
        style.border,
        style.badge,
      )}
    >
      {t.lessons[STATUS_KEYS[status]]}
    </span>
  );
}
