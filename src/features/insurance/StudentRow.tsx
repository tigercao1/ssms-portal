import { useId, useState, type FormEvent } from 'react';
import { Button, Input } from '@/components';
import { ApiError } from '@/lib/api';
import { useWaiverUrls } from '@/features/documents/lookups/waiverLink';
import {
  SUGGEST_MIN_LENGTH,
  useStudentSuggestions,
  useWaiverCheck,
} from './api';
import type { DraftIssue, DraftStudent } from './draft';
import { useInsuranceText } from './LessonTree';
import { fill } from './money';
import {
  SuggestionList,
  useDebounced,
  useSuggestionKeys,
} from './StudentPicker';
import type { DraftStudentStatus, StudentOption } from './types';
import { coversLesson, WaiverTag } from './WaiverTag';

export function StudentRow({
  student,
  lessonNo,
  studentNo,
  lessonDate,
  status,
  issues,
  onChange,
  onRemove,
  onToast,
}: {
  student: DraftStudent;
  lessonNo: number;
  studentNo: number;
  lessonDate: string;
  status: DraftStudentStatus | undefined;
  issues: DraftIssue[];
  onChange: (change: Partial<DraftStudent>) => void;
  onRemove: () => void;
  onToast: (message: string) => void;
}) {
  const f = useInsuranceText();
  const s = f.s;
  const listId = useId();
  const [open, setOpen] = useState(false);
  const debounced = useDebounced(open ? student.name : '');
  const suggestions = useStudentSuggestions(debounced, lessonDate);
  const options = suggestions.data ?? [];
  const showList =
    open &&
    student.name.trim().length >= SUGGEST_MIN_LENGTH &&
    suggestions.data !== undefined;
  const bad = issues.length > 0;
  const label = fill(s.studentName, { lesson: lessonNo, n: studentNo });

  function choose(option: StudentOption) {
    onChange({ name: option.name, ref: option.ref });
    setOpen(false);
  }
  const keys = useSuggestionKeys(options, showList, choose, () =>
    setOpen(false),
  );
  const check = useWaiverCheck();
  const shown =
    !showList && status && status.name === student.name.trim() ? status : null;
  const needsHelp =
    shown !== null &&
    student.name.trim() !== '' &&
    !coversLesson(shown.waiver) &&
    shown.match !== 'ambiguous';

  return (
    <li
      data-student-row={student.id}
      data-testid="student"
      className="flex min-w-0 scroll-mt-24 flex-wrap items-center gap-x-2 gap-y-1.5 border-t border-grey/40 py-2.5"
    >
      <Input
        data-field="name"
        data-student={student.id}
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={
          keys.active >= 0 ? `${listId}-${keys.active}` : undefined
        }
        aria-label={label}
        aria-invalid={issues.some((x) => x.field === 'name')}
        placeholder={s.studentNamePlaceholder}
        autoComplete="off"
        maxLength={200}
        value={student.name}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={keys.onKeyDown}
        onChange={(e) => {
          setOpen(true);
          onChange({ name: e.target.value, ref: null });
        }}
        className="min-w-0 flex-[1_1_11rem]"
      />
      {shown && student.name.trim() !== '' && (
        <WaiverTag
          status={shown.waiver}
          signedAt={shown.signedAt}
          match={shown.match}
        />
      )}
      <button
        type="button"
        aria-label={fill(s.removeStudent, { lesson: lessonNo, n: studentNo })}
        title={fill(s.removeStudent, { lesson: lessonNo, n: studentNo })}
        onClick={onRemove}
        className="ml-auto grid h-10 w-10 flex-none place-items-center rounded-md border border-grey/60 text-xl leading-none text-slate hover:border-red hover:text-red"
      >
        ×
      </button>
      {showList && (
        <SuggestionList
          id={listId}
          label={fill(s.suggestionsFor, { lesson: lessonNo, n: studentNo })}
          options={options}
          active={keys.active}
          empty={options.length === 0}
          onPick={choose}
        />
      )}
      {needsHelp && (
        <WaiverHelp
          check={check}
          name={student.name.trim()}
          lessonDate={lessonDate}
          showEmailCheck={shown.waiver === 'waiting'}
          onFound={(option) => {
            onChange({ name: option.name, ref: option.ref });
            onToast(fill(s.checkFound, { name: option.name }));
          }}
          onToast={onToast}
        />
      )}
      {bad && (
        <div className="basis-full" data-testid="student-error">
          {issues.map((x, k) => (
            <p key={k} className="text-[13px] font-semibold text-red">
              {x.message}
            </p>
          ))}
        </div>
      )}
    </li>
  );
}

function WaiverHelp({
  check,
  name,
  lessonDate,
  showEmailCheck,
  onFound,
  onToast,
}: {
  check: ReturnType<typeof useWaiverCheck>;
  name: string;
  lessonDate: string;
  showEmailCheck: boolean;
  onFound: (option: StudentOption) => void;
  onToast: (message: string) => void;
}) {
  const s = useInsuranceText().s;
  const urls = useWaiverUrls();
  const [email, setEmail] = useState('');
  const [notFound, setNotFound] = useState(false);
  const emailId = useId();

  async function copy(url: string, done: string) {
    try {
      await navigator.clipboard.writeText(url);
      onToast(`${done}: ${url}`);
    } catch {
      onToast(s.copyFailed);
    }
  }

  function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!email.trim() || check.isPending) return;
    setNotFound(false);
    check.mutate(
      { email: email.trim(), name, ...(lessonDate && { date: lessonDate }) },
      {
        onSuccess: (result) => {
          if (result.matched && result.student) onFound(result.student);
          else setNotFound(true);
        },
      },
    );
  }

  const mini =
    'h-10 rounded-md border border-grey/60 bg-surface px-2.5 text-[12.5px] font-semibold text-navy hover:border-navy disabled:opacity-50';
  const limited = check.error instanceof ApiError && check.error.status === 429;
  return (
    <div
      data-testid="waiver-help"
      className="basis-full rounded-md bg-canvas px-3 py-2.5 text-[13.5px]"
    >
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 basis-48 text-ink">{s.notSignedHelp}</p>
        <span className="flex gap-1.5">
          <button
            type="button"
            className={mini}
            aria-label={s.copyZh}
            title={s.copyZh}
            disabled={!urls}
            onClick={() => urls && void copy(urls.zh, s.copiedZh)}
          >
            ⧉ 中文
          </button>
          <button
            type="button"
            className={mini}
            aria-label={s.copyEn}
            title={s.copyEn}
            disabled={!urls}
            onClick={() => urls && void copy(urls.en, s.copiedEn)}
          >
            ⧉ EN
          </button>
        </span>
      </div>
      {showEmailCheck && (
        <form
          onSubmit={submit}
          className="mt-2 flex flex-wrap items-center gap-2"
        >
          <label htmlFor={emailId} className="basis-full text-slate">
            {s.checkEmailPrompt}
          </label>
          <Input
            id={emailId}
            type="email"
            inputMode="email"
            autoComplete="off"
            maxLength={320}
            aria-label={fill(s.checkEmailLabel, { name })}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setNotFound(false);
            }}
            className="min-w-0 flex-[1_1_12rem]"
          />
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            loading={check.isPending}
            disabled={!email.trim()}
          >
            {s.checkEmail}
          </Button>
          {(notFound || check.isError) && (
            <p
              role="status"
              data-testid="waiver-check-result"
              className="basis-full text-[13px] font-semibold text-slate"
            >
              {notFound
                ? s.checkNotFound
                : limited
                  ? s.checkLimited
                  : s.checkFailed}
            </p>
          )}
        </form>
      )}
    </div>
  );
}
