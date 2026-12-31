import { useState, type FormEvent } from 'react';
import { useLocale, useT } from '@/i18n/core/I18nProvider';
import { Banner, Button, Field, Modal, Spinner } from '@/components';
import { currentSeasonKey, useSeasons } from '@/features/reference/api';
import { SeasonSelect } from '@/features/reference/SeasonSelect';
import type { PublishResult, TemplateSummary } from '../api';
import { usePublishPreview, usePublishTemplate } from './hooks';
import { errorText, templateTitle } from './format';
import { InstructorPicker, useToggleSet } from './InstructorPicker';
import { withBold } from './withBold';
import {
  audienceRequest,
  GROUP_CHOICES,
  type AudienceChoice,
} from './audience';
import { AudienceOptions } from './AudienceOptions';

/**
 * Publishes (or re-publishes) a template for an audience and season, showing
 * from `publish-preview` who is assigned and emailed now and who gets it on
 * approval.
 */
export function PublishDialog({
  template,
  onClose,
  onPublished,
}: {
  template: TemplateSummary;
  onClose: () => void;
  onPublished: (result: PublishResult) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const canAssignAll = template.audience === 'instructor';
  const [choice, setChoice] = useState<AudienceChoice>(
    canAssignAll ? 'affiliated' : 'selected',
  );
  const group = choice === 'selected' ? undefined : choice;
  const [picked, toggle] = useToggleSet();
  const [touched, setTouched] = useState(false);
  const picksInstructors = canAssignAll && choice === 'selected';
  const nothingPicked = picksInstructors && picked.size === 0;
  const seasons = useSeasons();
  const [pickedSeason, setPickedSeason] = useState<string | null>(null);
  const preview = usePublishPreview(template.id, pickedSeason, { group });
  const publish = usePublishTemplate();
  const season = pickedSeason ?? currentSeasonKey(seasons.data);
  const ready = Boolean(preview.data) && season !== '';

  const counts = preview.data;
  const newCount = counts
    ? Math.max(0, counts.approvedCount - counts.alreadyAssignedCount)
    : 0;
  const emails = group ? newCount : picksInstructors ? picked.size : 0;

  function submit(e?: FormEvent) {
    e?.preventDefault();
    setTouched(true);
    if (!ready || nothingPicked || publish.isPending) return;
    publish.mutate(
      {
        id: template.id,
        ...audienceRequest(choice),
        season,
        ...(picksInstructors && { instructorIds: [...picked] }),
      },
      { onSuccess: onPublished },
    );
  }

  return (
    <Modal
      title={t.documents.publishTitle.replace(
        '{title}',
        templateTitle(template, locale),
      )}
      onClose={onClose}
      footer={
        <>
          <Button
            variant="ghost"
            onClick={onClose}
            disabled={publish.isPending}
          >
            {t.common.cancel}
          </Button>
          <Button
            loading={publish.isPending}
            disabled={!ready || (touched && nothingPicked)}
            onClick={() => submit()}
          >
            {emails > 0
              ? t.documents.publishAndEmail.replace('{n}', String(emails))
              : t.documents.publish}
          </Button>
        </>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
        <p className="text-sm text-slate">{t.documents.publishIntro}</p>
        <AudienceOptions
          name="publish-audience"
          legend={t.documents.publishWho}
          choices={canAssignAll ? [...GROUP_CHOICES, 'selected'] : ['selected']}
          value={choice}
          onChange={setChoice}
        />
        {picksInstructors && (
          <InstructorPicker
            picked={picked}
            onToggle={toggle}
            showError={touched && nothingPicked}
          />
        )}
        <Field label={t.documents.seasonLabel} required>
          {(p) => (
            <SeasonSelect
              {...p}
              className="max-w-[14rem]"
              value={season}
              onChange={setPickedSeason}
            />
          )}
        </Field>
        {preview.isError ? (
          <Banner tone="error">
            {errorText(preview.error, t.errors.generic)}
          </Banner>
        ) : !counts ? (
          <Spinner />
        ) : (
          group && (
            <div
              data-testid="publish-summary"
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
              <p>
                {withBold(
                  t.documents.publishPendingLater,
                  t.documents.publishPendingCount.replace(
                    '{n}',
                    String(counts.pendingCount),
                  ),
                )}
              </p>
            </div>
          )
        )}
        {publish.isError && (
          <Banner tone="error">
            {errorText(publish.error, t.errors.generic)}
          </Banner>
        )}
      </form>
    </Modal>
  );
}
