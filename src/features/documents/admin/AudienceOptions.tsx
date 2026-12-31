import { useT } from '@/i18n/core/I18nProvider';
import { cn } from '@/lib/cn';
import { audienceHint, audienceLabel, type AudienceChoice } from './audience';

export function AudienceOptions({
  name,
  legend,
  choices,
  value,
  current,
  onChange,
}: {
  name: string;
  legend: string;
  choices: readonly AudienceChoice[];
  value: AudienceChoice | null;
  current?: AudienceChoice | null;
  onChange: (choice: AudienceChoice) => void;
}) {
  const t = useT();
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium text-navy">{legend}</legend>
      {choices.map((choice) => (
        <label
          key={choice}
          className={cn(
            'flex cursor-pointer gap-3 rounded-md border p-3 text-sm',
            value === choice ? 'border-navy bg-navy-tint' : 'border-grey/60',
          )}
        >
          <input
            type="radio"
            name={name}
            className="mt-1"
            checked={value === choice}
            onChange={() => onChange(choice)}
          />
          <span>
            <span className="block font-semibold text-ink">
              {audienceLabel(choice, t)}
              {current === choice && (
                <>
                  {' '}
                  <span className="ml-1 text-xs font-medium text-slate">
                    {t.documents.audienceCurrent}
                  </span>
                </>
              )}
            </span>
            <span className="block text-slate">{audienceHint(choice, t)}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
