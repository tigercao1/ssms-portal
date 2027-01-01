import { useEffect, useId, useState } from 'react';
import { Button, Input } from '@/components';
import { useT } from '@/i18n/core/I18nProvider';
import { cn } from '@/lib/cn';
import {
  SUGGEST_MIN_LENGTH,
  usePickStudent,
  useStudentSuggestions,
} from './api';
import { fill } from './money';
import type { StudentOption } from './types';
import { WaiverTag } from './WaiverTag';

export function useDebounced<T>(value: T, ms = 250): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

export function SuggestionList({
  id,
  label,
  options,
  active,
  empty,
  onPick,
}: {
  id: string;
  label: string;
  options: StudentOption[];
  active: number;
  empty: boolean;
  onPick: (option: StudentOption) => void;
}) {
  const s = useT().insurance;
  return (
    <div
      data-testid="student-suggestions"
      className="mt-1.5 basis-full overflow-hidden rounded-md border border-grey bg-surface shadow-[0_12px_30px_-10px_rgba(28,34,51,0.3)]"
    >
      <p className="bg-canvas px-3 py-1.5 text-[12.5px] font-semibold text-slate">
        {s.myStudents}
      </p>
      {empty ? (
        <p className="border-t border-grey/40 px-3 py-2 text-sm text-slate">
          {s.noSuggestions}
        </p>
      ) : (
        <ul id={id} role="listbox" aria-label={label}>
          {options.map((option, i) => (
            <li
              key={option.ref}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              data-testid="student-suggestion"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onPick(option)}
              className={cn(
                'flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-x-2.5 gap-y-1 border-t border-grey/40 px-3 py-2 text-[15px]',
                i === active ? 'bg-navy-tint' : 'hover:bg-sunken',
              )}
            >
              <span data-private className="min-w-0 break-words">
                {option.name}
              </span>
              <WaiverTag status={option.waiver} signedAt={option.signedAt} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function useSuggestionKeys(
  options: StudentOption[],
  open: boolean,
  onPick: (option: StudentOption) => void,
  onClose: () => void,
) {
  const [active, setActive] = useState(-1);
  useEffect(() => setActive(-1), [options]);
  function onKeyDown(e: React.KeyboardEvent) {
    if (!open || options.length === 0) {
      if (e.key === 'Escape') onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => (a + 1) % options.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (a <= 0 ? options.length - 1 : a - 1));
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault();
      onPick(options[active]!);
    } else if (e.key === 'Escape') {
      onClose();
    }
  }
  return { active, onKeyDown };
}

export function PickStudent({
  recordId,
  studentId,
  name,
  lessonDate,
  onDone,
}: {
  recordId: string;
  studentId: string;
  name: string;
  lessonDate: string;
  onDone?: (message: string) => void;
}) {
  const s = useT().insurance;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(name);
  const debounced = useDebounced(query);
  const suggestions = useStudentSuggestions(open ? debounced : '', lessonDate);
  const pick = usePickStudent();
  const listId = useId();
  const options = suggestions.data ?? [];
  const showList =
    open &&
    query.trim().length >= SUGGEST_MIN_LENGTH &&
    suggestions.data !== undefined;
  function choose(option: StudentOption) {
    pick.mutate(
      { recordId, studentId, ref: option.ref },
      {
        onSuccess: () => {
          setOpen(false);
          onDone?.(fill(s.picked, { name }));
        },
      },
    );
  }
  const keys = useSuggestionKeys(options, showList, choose, () =>
    setOpen(false),
  );
  if (!open)
    return (
      <Button
        type="button"
        size="sm"
        variant="secondary"
        data-testid="pick-student"
        onClick={() => setOpen(true)}
        aria-label={fill(s.pickFor, { name })}
      >
        {s.pickStudent}
      </Button>
    );
  return (
    <div className="basis-full py-1" data-testid="pick-panel">
      <Input
        autoFocus
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-activedescendant={
          keys.active >= 0 ? `${listId}-${keys.active}` : undefined
        }
        aria-label={fill(s.pickFor, { name })}
        placeholder={s.pickSearch}
        autoComplete="off"
        maxLength={200}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={keys.onKeyDown}
      />
      {showList && (
        <SuggestionList
          id={listId}
          label={fill(s.pickFor, { name })}
          options={options}
          active={keys.active}
          empty={options.length === 0}
          onPick={choose}
        />
      )}
      {pick.isError && (
        <p role="alert" className="mt-1 text-[13px] font-semibold text-red">
          {s.pickFailed}
        </p>
      )}
    </div>
  );
}
