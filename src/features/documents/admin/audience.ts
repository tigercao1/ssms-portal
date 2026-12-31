import type { Messages } from '@/i18n/core/types';
import type {
  ChangeAudienceRequest,
  TemplateAssignGroup,
  TemplateSummary,
} from '../api';

export type AudienceChoice = TemplateAssignGroup | 'selected';

export const GROUP_CHOICES: readonly TemplateAssignGroup[] = [
  'everyone',
  'affiliated',
  'non_affiliated',
];

export function audienceOf(
  template: Pick<TemplateSummary, 'assignTo' | 'assignGroup'>,
): AudienceChoice | null {
  if (template.assignTo === 'selected') return 'selected';
  if (template.assignTo === 'all') return template.assignGroup ?? 'affiliated';
  return null;
}

export function audienceRequest(choice: AudienceChoice): ChangeAudienceRequest {
  return choice === 'selected'
    ? { assignTo: 'selected' }
    : { assignTo: 'all', assignGroup: choice };
}

export function audienceLabel(choice: AudienceChoice, t: Messages): string {
  switch (choice) {
    case 'everyone':
      return t.documents.audienceEveryone;
    case 'affiliated':
      return t.documents.audienceAffiliated;
    case 'non_affiliated':
      return t.documents.audienceNonAffiliated;
    case 'selected':
      return t.documents.audienceSelected;
  }
}

export function audienceHint(choice: AudienceChoice, t: Messages): string {
  switch (choice) {
    case 'everyone':
      return t.documents.publishEveryoneHint;
    case 'affiliated':
      return t.documents.publishAffiliatedHint;
    case 'non_affiliated':
      return t.documents.publishNonAffiliatedHint;
    case 'selected':
      return t.documents.publishSelectedHint;
  }
}

export function groupChangeRemovesCopies(
  from: AudienceChoice | null,
  to: AudienceChoice,
): boolean {
  return (
    from !== null &&
    from !== 'selected' &&
    to !== 'selected' &&
    to !== 'everyone' &&
    from !== to
  );
}
