import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Banner, Button, Card } from '@/components';
import { buttonClasses } from '@/components/Button';
import { useLocale, useT } from '@/i18n/core/I18nProvider';
import { formatDay, formatMoney } from '@/features/admin/payroll/payrollFormat';
import { periodDates } from '@/features/lessons/format';
import type { EarningsStatementPeriod } from '@/lib/types';
import { MAX_STATEMENT_PERIODS } from '@/lib/types';
import { useDownloadEarningsStatements, useMyEarningsStatements } from './api';
import { saveBlob } from './saveBlob';

export function statementFilename(periods: EarningsStatementPeriod[]) {
  const sorted = [...periods].sort((a, b) =>
    a.startsOn.localeCompare(b.startsOn),
  );
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  return `earnings-statement-${first?.startsOn}_${last?.endsOn}.pdf`;
}

export function EarningsStatementsCard() {
  const t = useT();
  const { locale } = useLocale();
  const { data } = useMyEarningsStatements();
  const download = useDownloadEarningsStatements();
  const [selected, setSelected] = useState<string[]>([]);

  if (!data || data.state === 'disabled') return null;

  const copy = t.earningsStatements;
  const periods = data.periods;
  const atMax = selected.length >= MAX_STATEMENT_PERIODS;

  function toggle(id: string, checked: boolean) {
    download.reset();
    setSelected((current) =>
      checked ? [...current, id] : current.filter((x) => x !== id),
    );
  }

  function selectMostRecent() {
    download.reset();
    setSelected(periods[0] ? [periods[0].id] : []);
  }

  function start() {
    const chosen = periods.filter((p) => selected.includes(p.id));
    download.mutate(
      chosen.map((p) => p.id),
      { onSuccess: (blob) => saveBlob(statementFilename(chosen), blob) },
    );
  }

  return (
    <Card className="flex flex-col gap-3">
      <h2 className="text-lg">{copy.title}</h2>
      <p className="text-sm text-slate">{copy.body}</p>
      <p className="text-sm text-slate">{copy.recentHint}</p>
      {data.state === 'not_eligible' && (
        <Banner tone="info">{copy.notEligible}</Banner>
      )}
      {data.state === 'onboarding_incomplete' && (
        <>
          <Banner tone="pending">{copy.onboardingIncomplete}</Banner>
          <Link
            to="/onboarding"
            className={buttonClasses({
              variant: 'secondary',
              className: 'self-start',
            })}
          >
            {copy.goToOnboarding}
          </Link>
        </>
      )}
      {data.state === 'legal_name_missing' && (
        <>
          <Banner tone="pending">{copy.legalNameMissing}</Banner>
          <Link
            to="/profile/edit"
            className={buttonClasses({
              variant: 'secondary',
              className: 'self-start',
            })}
          >
            {copy.addLegalName}
          </Link>
        </>
      )}
      {data.state === 'ready' && periods.length === 0 && (
        <p className="text-sm text-ink">{copy.empty}</p>
      )}
      {data.state === 'ready' && periods.length > 0 && (
        <>
          <fieldset className="flex flex-col gap-2">
            <legend className="sr-only">{copy.choose}</legend>
            {periods.map((period) => {
              const checked = selected.includes(period.id);
              return (
                <label
                  key={period.id}
                  className="flex items-start gap-3 rounded-md border border-grey px-3 py-2 text-sm"
                >
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={checked}
                    disabled={!checked && atMax}
                    onChange={(e) => toggle(period.id, e.target.checked)}
                  />
                  <span className="flex flex-1 flex-col">
                    <span className="font-medium text-ink">
                      {periodDates(period.startsOn, period.endsOn, locale)}
                    </span>
                    <span className="text-slate">
                      {copy.paidOn.replace(
                        '{date}',
                        formatDay(period.paidOn, locale),
                      )}
                    </span>
                    {period.issuedOn && (
                      <span className="text-slate">
                        {copy.issuedOn.replace(
                          '{date}',
                          formatDay(period.issuedOn, locale),
                        )}
                      </span>
                    )}
                  </span>
                  <span className="font-medium text-ink">
                    {formatMoney(period.gross, period.currency, locale)}
                  </span>
                </label>
              );
            })}
          </fieldset>
          {atMax && (
            <p className="text-sm text-slate">
              {copy.maxReached.replace('{n}', String(MAX_STATEMENT_PERIODS))}
            </p>
          )}
          {download.isError && (
            <Banner tone="error">{copy.downloadFailed}</Banner>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={selectMostRecent}>
              {copy.mostRecent}
            </Button>
            <Button
              loading={download.isPending}
              disabled={selected.length === 0}
              onClick={start}
            >
              {copy.download}
            </Button>
          </div>
        </>
      )}
    </Card>
  );
}
