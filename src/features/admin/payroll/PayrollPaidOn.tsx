import { useState, type FormEvent } from 'react';
import { Banner, Button, Card, Field, Input } from '@/components';
import { useLocale, useT } from '@/i18n/core/I18nProvider';
import { useUpdatePayrollPaidOn } from './payrollApi';
import { errorText, formatDay } from './payrollFormat';
import type { PayrollPeriod } from './types';

export function PayrollPaidOn({ period }: { period: PayrollPeriod }) {
  const t = useT();
  const { locale } = useLocale();
  const update = useUpdatePayrollPaidOn(period.id);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(period.paidOn ?? '');
  const [saved, setSaved] = useState(false);

  function edit() {
    update.reset();
    setSaved(false);
    setValue(period.paidOn ?? '');
    setEditing(true);
  }

  function save(event: FormEvent) {
    event.preventDefault();
    update.mutate(value, {
      onSuccess: () => {
        setEditing(false);
        setSaved(true);
      },
    });
  }

  return (
    <Card className="flex flex-col gap-3 py-4">
      {editing ? (
        <form onSubmit={save} noValidate className="flex flex-col gap-3">
          <Field label={t.payroll.paymentDate} hint={t.payroll.paymentDateHint}>
            {(p) => (
              <Input
                {...p}
                type="date"
                className="sm:w-56"
                min={period.endsOn}
                required
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            )}
          </Field>
          {update.isError && (
            <Banner tone="error">
              {errorText(update.error, t.errors.generic)}
            </Banner>
          )}
          <div className="flex gap-2">
            <Button
              type="submit"
              size="sm"
              loading={update.isPending}
              disabled={!value}
            >
              {t.common.save}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={update.isPending}
              onClick={() => setEditing(false)}
            >
              {t.common.cancel}
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col">
            <span className="text-xs uppercase tracking-wide text-slate">
              {t.payroll.paymentDate}
            </span>
            <span
              className="text-lg font-medium text-ink"
              data-testid="payroll-paid-on"
            >
              {period.paidOn ? formatDay(period.paidOn, locale) : '—'}
            </span>
          </div>
          <Button size="sm" variant="secondary" onClick={edit}>
            {t.payroll.editPaymentDate}
          </Button>
        </div>
      )}
      {saved && <Banner tone="approved">{t.payroll.paymentDateSaved}</Banner>}
    </Card>
  );
}
