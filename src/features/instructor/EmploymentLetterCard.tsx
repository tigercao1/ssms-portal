import { Link } from 'react-router-dom';
import { Banner, Button, Card } from '@/components';
import { buttonClasses } from '@/components/Button';
import { useT } from '@/i18n/core/I18nProvider';
import { ApiError } from '@/lib/api';
import { useDownloadEmploymentLetter, useMyEmploymentLetter } from './api';
import { saveBlob } from './saveBlob';

export const EMPLOYMENT_LETTER_FILENAME = 'ssnow-letter-of-engagement.pdf';

export function EmploymentLetterCard() {
  const t = useT();
  const { data } = useMyEmploymentLetter();
  const download = useDownloadEmploymentLetter();

  if (!data || data.state === 'disabled') return null;

  const limitError =
    download.error instanceof ApiError && download.error.status === 429
      ? download.error.message
      : null;

  return (
    <Card className="flex flex-col gap-3">
      <h2 className="text-lg">{t.employmentLetter.title}</h2>
      <p className="text-sm text-slate">{t.employmentLetter.body}</p>
      {data.state === 'not_eligible' && (
        <Banner tone="info">{t.employmentLetter.notEligible}</Banner>
      )}
      {data.state === 'onboarding_incomplete' && (
        <>
          <Banner tone="pending">
            {t.employmentLetter.onboardingIncomplete}
          </Banner>
          <Link
            to="/onboarding"
            className={buttonClasses({
              variant: 'secondary',
              className: 'self-start',
            })}
          >
            {t.employmentLetter.goToOnboarding}
          </Link>
        </>
      )}
      {data.state === 'legal_name_missing' && (
        <>
          <Banner tone="pending">{t.employmentLetter.legalNameMissing}</Banner>
          <Link
            to="/profile/edit"
            className={buttonClasses({
              variant: 'secondary',
              className: 'self-start',
            })}
          >
            {t.employmentLetter.addLegalName}
          </Link>
        </>
      )}
      {data.state === 'limit_reached' && (
        <Banner tone="info">{t.employmentLetter.limitReached}</Banner>
      )}
      {data.state === 'ready' && (
        <>
          <p data-private className="text-sm text-ink">
            {t.employmentLetter.issuedTo.replace(
              '{name}',
              data.legalName ?? '',
            )}
          </p>
          {data.certifications.length > 0 ? (
            <div className="text-sm text-ink">
              <p>{t.employmentLetter.certificationsListed}</p>
              <ul className="list-disc pl-5">
                {data.certifications.map((certification) => (
                  <li key={certification}>{certification}</li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-sm text-slate">
              {t.employmentLetter.noCertifications}{' '}
              <Link
                to="/onboarding"
                className="font-medium text-navy underline underline-offset-4 hover:text-red"
              >
                {t.employmentLetter.uploadCertificate}
              </Link>
            </p>
          )}
          <p className="text-sm text-ink">
            {t.employmentLetter.lettersLeft
              .replace('{n}', String(data.lettersRemaining))
              .replace('{total}', String(data.lettersPerSeason))}
            {data.issuedToday && ` ${t.employmentLetter.issuedToday}`}
          </p>
          {download.isError && (
            <Banner tone="error">
              {limitError ?? t.employmentLetter.downloadFailed}
            </Banner>
          )}
          <Button
            className="self-start"
            loading={download.isPending}
            onClick={() =>
              download.mutate(undefined, {
                onSuccess: (blob) => saveBlob(EMPLOYMENT_LETTER_FILENAME, blob),
              })
            }
          >
            {t.employmentLetter.download}
          </Button>
        </>
      )}
    </Card>
  );
}
