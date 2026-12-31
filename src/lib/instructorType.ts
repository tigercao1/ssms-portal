import type { InstructorType } from './types';

export function isNonAffiliated(
  record: { instructorType?: InstructorType } | null | undefined,
): boolean {
  return record?.instructorType === 'non_affiliated';
}

export function isAffiliated(
  record: { instructorType?: InstructorType } | null | undefined,
): boolean {
  return !isNonAffiliated(record);
}
