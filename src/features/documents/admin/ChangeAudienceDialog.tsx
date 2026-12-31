import { useState } from 'react';
import { useLocale, useT } from '@/i18n/core/I18nProvider';
import { Banner, Button, Modal, Spinner } from '@/components';
import type { PublishResult, TemplateSummary } from '../api';
import { useChangeAudience, usePublishPreview } from './hooks';
import { errorText, templateTitle } from './format';
import { withBold } from './withBold';
import {
  audienceLabel,
  audienceOf,
  audienceRequest,
  groupChangeRemovesCopies,
  GROUP_CHOICES,
  type AudienceChoice,
} from './audience';
import { AudienceOptions } from './AudienceOptions';

export function ChangeAudienceDialog({
  template,
  onClose,
  onChanged,
}: {
  template: TemplateSummary;
  onClose: () => void;
  onChanged: (result: PublishResult) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const current = audienceOf(template);
  const [target, setTarget] = useState<AudienceChoice | null>(null);
  const group = target === null || target === 'selected' ? undefined : target;
  const preview = usePublishPreview(template.id, template.season, {
    fresh: true,
    group,
    enabled: group !== undefined,
  });
  const change = useChangeAudience();
  const counts =
    group &&
    preview.isFetchedAfterMount &&
    !preview.isFetching &&
    !preview.isError
      ? preview.data
      : undefined;
  const newCount = counts
    ? Math.max(0, counts.approvedCount - counts.alreadyAssignedCount)
    : 0;
  const unchanged = target === null || target === current;
  const blocked = unchanged || (group !== undefined && !counts);

  function submit() {
    if (change.isPending || blocked || target === null) return;
    change.mutate(
      { id: template.id, ...audienceRequest(target) },
      { onSuccess: onChanged },
    );
  }

  return (
    <Modal
      title={t.documents.changeAudienceTitle.replace(
        '{title}',
        templateTitle(template, locale),
      )}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={change.isPending}>
            {t.common.cancel}
          </Button>
          <Button
            loading={change.isPending}
            disabled={blocked}
            onClick={submit}
          >
            {group && newCount > 0
              ? t.documents.changeAudienceAndEmail.replace(
                  '{n}',
                  String(newCount),
                )
              : t.documents.changeAudience}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <AudienceOptions
          name="change-audience"
          legend={t.documents.publishWho}
          choices={[...GROUP_CHOICES, 'selected']}
          value={target ?? current}
          current={current}
          onChange={setTarget}
        />
        {!unchanged && current && (
          <p className="text-sm">
            {t.documents.changeAudienceFromTo
              .replace('{from}', audienceLabel(current, t))
              .replace('{to}', audienceLabel(target, t))}
          </p>
        )}
        {unchanged ? null : target === 'selected' ? (
          <div
            data-testid="change-audience-summary"
            className="rounded-md bg-sunken px-4 py-3 text-sm"
          >
            {t.documents.changeAudienceSelectedEffect}
          </div>
        ) : preview.isError ? (
          <Banner tone="error">
            {errorText(preview.error, t.errors.generic)}
          </Banner>
        ) : !counts ? (
          <Spinner />
        ) : (
          <div
            data-testid="change-audience-summary"
            className="flex flex-col gap-1 rounded-md bg-sunken px-4 py-3 text-sm"
          >
            <p>
              {withBold(
                t.documents.publishAssignsNow,
                t.documents.publishApprovedCount.replace(
                  '{n}',
                  String(newCount),
                ),
              )}
            </p>
            {counts.alreadyAssignedCount > 0 && (
              <p className="text-slate">
                {t.documents.publishAlreadyAssigned.replace(
                  '{n}',
                  String(counts.alreadyAssignedCount),
                )}
              </p>
            )}
            {groupChangeRemovesCopies(current, target) && (
              <p>{t.documents.changeAudienceGroupRemoves}</p>
            )}
            <p>{t.documents.changeAudienceAllLater}</p>
          </div>
        )}
        {change.isError && (
          <Banner tone="error">
            {errorText(change.error, t.errors.generic)}
          </Banner>
        )}
      </div>
    </Modal>
  );
}
