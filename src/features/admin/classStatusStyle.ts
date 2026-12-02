import type { ClassStatus } from '@/lib/types';

export interface ClassStatusStyle {
  badge: string;
  border: string;
  fill: string;
  dot: string;
}

export const CLASS_STATUS_STYLE: Record<ClassStatus, ClassStatusStyle> = {
  scheduled: {
    badge: 'bg-status-live/10 text-status-live-ink',
    border: 'border-l-status-live',
    fill: 'bg-status-live/10',
    dot: 'bg-status-live',
  },
  completed: {
    badge: 'bg-navy-tint text-navy',
    border: 'border-l-navy',
    fill: 'bg-navy-tint',
    dot: 'bg-navy',
  },
  no_show: {
    badge: 'bg-status-pending/15 text-ink',
    border: 'border-l-status-pending',
    fill: 'bg-status-pending/15',
    dot: 'bg-status-pending',
  },
  cancelled: {
    badge: 'bg-red-tint text-red-press',
    border: 'border-l-status-rejected',
    fill: 'bg-red-tint',
    dot: 'bg-status-rejected opacity-50',
  },
};
