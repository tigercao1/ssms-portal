import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { ButtonSpinner, buttonClasses } from '@/components/Button';
import { Input } from '@/components/Input';
import {
  SignApiError,
  completeSignForm,
  fetchSignForm,
  isDrawnField,
  type SignErrorKind,
  type SignField,
  type SignCompletion,
  type SignForm,
  type SignLang,
} from './api';
import { Markdown } from './Markdown';
import { SIGN_MESSAGES, type SignMessages } from './messages';
import { OriginalDocument } from './OriginalDocument';
import { useOriginalPdf } from './pdf/useOriginalPdf';
import { ReviewStep } from './ReviewStep';
import { SignaturePadField } from './SignaturePadField';
import { torontoToday } from './torontoDate';

interface WaiverPageProps {
  slug: string;
  lang: SignLang;
  returnUrl: string | null;
  prefill?: Prefill;
  instructorCode?: string | null;
  onLangChange: (lang: SignLang) => void;
}

export interface Prefill {
  email: string | null;
  name: string | null;
}

interface Notice {
  message: string;
  reasons: string[];
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; kind: SignErrorKind }
  | { status: 'ready'; form: SignForm }
  | { status: 'signed'; emailed: boolean };

type Step = 'edit' | 'review';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_ANSWER_LENGTH = 500;
const MAX_BODY_BYTES = 4 * 1024 * 1024;
const LANGUAGES: { lang: SignLang; label: string }[] = [
  { lang: 'en', label: 'English' },
  { lang: 'zh', label: '中文' },
];

const SUBMIT_NOTICE: Partial<
  Record<SignErrorKind, 'stale' | 'invalid' | 'throttled'>
> = {
  stale: 'stale',
  invalid: 'invalid',
  throttled: 'throttled',
};

function errorKind(error: unknown): SignErrorKind {
  return error instanceof SignApiError ? error.kind : 'failed';
}

function errorReasons(error: unknown): string[] {
  return error instanceof SignApiError ? error.reasons : [];
}

function hasReviewStep(form: SignForm) {
  return form.hasOriginalPdf === true && Boolean(form.originalPdf);
}

const NO_PREFILL: Prefill = { email: null, name: null };

function prefillValue(field: SignField, prefill: Prefill): string | null {
  if (field.type === 'email') {
    const email = prefill.email?.toLowerCase() ?? null;
    return email && EMAIL.test(email) && email.length <= MAX_ANSWER_LENGTH
      ? email
      : null;
  }
  const name = prefill.name;
  return name && [...name].length <= MAX_ANSWER_LENGTH ? name : null;
}

function prefilledAnswers(fields: SignField[], prefill: Prefill) {
  const filled: Record<string, string> = {};
  for (const type of ['full_name', 'email'] as const) {
    const field =
      fields.find((f) => f.type === type && f.required) ??
      fields.find((f) => f.type === type);
    const value = field ? prefillValue(field, prefill) : null;
    if (field && value !== null) filled[field.key] = value;
  }
  return filled;
}

function fieldId(key: string) {
  return `field-${key}`;
}

type Answers = Record<string, string | boolean>;

const INPUT_TYPE: Partial<Record<SignField['type'], string>> = {
  email: 'email',
  date: 'date',
};

const AUTOCOMPLETE: Partial<Record<SignField['type'], string>> = {
  email: 'email',
  full_name: 'name',
};

function textOf(answers: Answers, key: string): string {
  const value = answers[key];
  return typeof value === 'string' ? value : '';
}

function validate(
  fields: SignField[],
  answers: Answers,
  signatures: Record<string, string | null>,
  oversized: Record<string, boolean>,
  text: SignMessages,
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const field of fields) {
    if (isDrawnField(field)) {
      if (oversized[field.key]) errors[field.key] = text.signatureTooLarge;
      else if (field.required && !signatures[field.key])
        errors[field.key] = text.signatureRequired(field.label);
      continue;
    }
    if (field.type === 'checkbox') {
      if (field.required && answers[field.key] !== true)
        errors[field.key] = text.checkRequired(field.label);
      continue;
    }
    const value = textOf(answers, field.key).trim();
    if (field.required && !value)
      errors[field.key] = text.required(field.label);
    else if ([...value].length > MAX_ANSWER_LENGTH)
      errors[field.key] = text.tooLong(field.label, MAX_ANSWER_LENGTH);
    else if (field.type === 'email' && value && !EMAIL.test(value))
      errors[field.key] = text.invalidEmail;
  }
  return errors;
}

export function WaiverPage({
  slug,
  lang,
  returnUrl,
  prefill = NO_PREFILL,
  instructorCode = null,
  onLangChange,
}: WaiverPageProps) {
  const text = SIGN_MESSAGES[lang];
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [answers, setAnswers] = useState<Answers>({});
  const [signatures, setSignatures] = useState<Record<string, string | null>>(
    {},
  );
  const [oversized, setOversized] = useState<Record<string, boolean>>({});
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [consentError, setConsentError] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [step, setStep] = useState<Step>('edit');
  const [pending, setPending] = useState<SignCompletion | null>(null);
  const [prefilled, setPrefilled] = useState<Record<string, string>>({});
  const sendingRef = useRef(false);
  const stepChangedRef = useRef(false);
  const signedRef = useRef<HTMLHeadingElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const reviewRef = useRef<HTMLHeadingElement>(null);
  const servedForm = state.status === 'ready' ? state.form : null;
  const originalPdf = useOriginalPdf(
    slug,
    servedForm?.lang ?? lang,
    servedForm?.version ?? null,
    servedForm?.hasOriginalPdf === true,
  );

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const form = await fetchSignForm(slug, lang, signal);
        if (signal?.aborted) return;
        const filled = prefilledAnswers(form.fields, prefill);
        setPrefilled(filled);
        setAnswers((current) => {
          const next = { ...current };
          for (const field of form.fields)
            if (field.type === 'date' && next[field.key] === undefined)
              next[field.key] = torontoToday();
          for (const [key, value] of Object.entries(filled))
            if (next[key] === undefined) next[key] = value;
          return next;
        });
        setState({ status: 'ready', form });
      } catch (error) {
        if (!signal?.aborted)
          setState({ status: 'error', kind: errorKind(error) });
      }
    },
    [slug, lang, prefill],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    document.documentElement.lang = text.htmlLang;
    if (state.status === 'ready') document.title = state.form.title;
  }, [state, text.htmlLang]);

  useEffect(() => {
    if (state.status !== 'signed') return;
    window.scrollTo(0, 0);
    signedRef.current?.focus();
  }, [state.status]);

  useEffect(() => {
    if (!stepChangedRef.current) return;
    window.scrollTo(0, 0);
    (step === 'review' ? reviewRef : titleRef).current?.focus();
  }, [step]);

  const changeStep = (next: Step) => {
    stepChangedRef.current = true;
    setStep(next);
  };

  const setAnswer = (key: string, value: string | boolean) => {
    setAnswers((current) => ({ ...current, [key]: value }));
    setErrors(({ [key]: _cleared, ...rest }) => rest);
  };

  const setSignature = (key: string, png: string | null, tooLarge: boolean) => {
    setSignatures((current) => ({ ...current, [key]: png }));
    setOversized((current) => ({ ...current, [key]: tooLarge }));
    if (tooLarge)
      setErrors((current) => ({ ...current, [key]: text.signatureTooLarge }));
    else if (png) setErrors(({ [key]: _cleared, ...rest }) => rest);
  };

  const switchLang = (next: SignLang) => {
    if (next === lang) return;
    setErrors({});
    setConsentError(false);
    setNotice(null);
    onLangChange(next);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (state.status !== 'ready' || sendingRef.current) return;
    const { form } = state;
    const nextErrors = validate(
      form.fields,
      answers,
      signatures,
      oversized,
      text,
    );
    setErrors(nextErrors);
    setConsentError(!consent);
    const firstInvalid = form.fields.find((field) => nextErrors[field.key]);
    if (firstInvalid || !consent) {
      setNotice({ message: text.fixErrors, reasons: [] });
      document
        .getElementById(firstInvalid ? fieldId(firstInvalid.key) : 'consent')
        ?.focus();
      return;
    }
    const answerValues: Answers = {};
    const signatureValues: Record<string, string> = {};
    for (const field of form.fields) {
      if (isDrawnField(field)) {
        const png = signatures[field.key];
        if (png) signatureValues[field.key] = png;
      } else if (field.type === 'checkbox') {
        if (answers[field.key] === true) answerValues[field.key] = true;
      } else {
        const value = textOf(answers, field.key).trim();
        if (value) answerValues[field.key] = value;
      }
    }
    const body: SignCompletion = {
      lang: form.lang,
      version: form.version,
      answers: answerValues,
      signatures: signatureValues,
      consent: true,
      ...(instructorCode && { instructorCode }),
    };
    if (
      new TextEncoder().encode(JSON.stringify(body)).length > MAX_BODY_BYTES
    ) {
      setNotice({ message: text.payloadTooLarge, reasons: [] });
      return;
    }
    setNotice(null);
    if (!hasReviewStep(form)) return void send(form, body);
    setPending(body);
    originalPdf.open();
    changeStep('review');
  };

  const send = async (form: SignForm, body: SignCompletion) => {
    if (sendingRef.current) return;
    sendingRef.current = true;
    setNotice(null);
    setSubmitting(true);
    try {
      const result = await completeSignForm(slug, body);
      setState({ status: 'signed', emailed: result.emailed });
    } catch (error) {
      const kind = errorKind(error);
      const key = SUBMIT_NOTICE[kind];
      const reasons = kind === 'invalid' ? errorReasons(error) : [];
      setNotice({ message: key ? text[key] : text.submitFailed, reasons });
      if (reasons.length) {
        const rejected: Record<string, string> = {};
        for (const field of form.fields)
          if (reasons.some((reason) => reason.includes(`(${field.key})`)))
            rejected[field.key] = text.notAccepted(field.label);
        setErrors(rejected);
      }
      if (kind === 'stale' || reasons.length) changeStep('edit');
      if (kind === 'stale') await load();
    } finally {
      sendingRef.current = false;
      setSubmitting(false);
    }
  };

  if (state.status === 'loading')
    return (
      <p role="status" className="py-10 text-center text-slate">
        {text.loading}
      </p>
    );

  if (state.status === 'error')
    return (
      <div
        role="alert"
        className="flex flex-col items-center gap-4 py-10 text-center"
      >
        <p>{state.kind === 'not_found' ? text.notFound : text.loadFailed}</p>
        {state.kind !== 'not_found' && (
          <button
            type="button"
            className={buttonClasses({ variant: 'secondary' })}
            onClick={() => {
              setState({ status: 'loading' });
              void load();
            }}
          >
            {text.retry}
          </button>
        )}
      </div>
    );

  if (state.status === 'signed')
    return (
      <div className="flex flex-col items-center gap-5 py-10 text-center">
        <h1
          ref={signedRef}
          tabIndex={-1}
          className="text-xl font-semibold focus:outline-none"
        >
          {state.emailed ? text.signed : text.signedNotEmailed}
        </h1>
        {returnUrl && (
          <a
            href={returnUrl}
            target="_top"
            className={buttonClasses({ variant: 'secondary' })}
          >
            {text.back}
          </a>
        )}
      </div>
    );

  const { form } = state;
  const noticeBox = notice && (
    <p
      role="alert"
      className="rounded-md bg-red-tint px-3 py-2 text-sm text-ink"
    >
      {notice.message}
      {notice.reasons.map((reason) => (
        <span key={reason} className="mt-1 block text-slate">
          {reason}
        </span>
      ))}
    </p>
  );
  const reviewInfo = step === 'review' && pending ? form.originalPdf : null;
  const editStep = (
    <form
      noValidate
      hidden={Boolean(reviewInfo)}
      onSubmit={submit}
      className={reviewInfo ? 'hidden' : 'flex flex-col gap-6'}
    >
      <div
        role="group"
        aria-label={text.language}
        className="flex justify-end gap-1"
      >
        {LANGUAGES.map((option) => (
          <button
            key={option.lang}
            type="button"
            lang={option.lang}
            aria-pressed={option.lang === lang}
            onClick={() => switchLang(option.lang)}
            className={`min-h-11 rounded-md px-3 text-sm font-medium ${option.lang === lang ? 'bg-navy text-white' : 'text-navy hover:bg-navy-tint'}`}
          >
            {option.label}
          </button>
        ))}
      </div>
      {form.hasOriginalPdf && (
        <OriginalDocument
          pdf={originalPdf}
          info={form.originalPdf ?? null}
          text={text}
        />
      )}
      <h1
        ref={titleRef}
        tabIndex={-1}
        className="text-2xl leading-tight focus:outline-none"
      >
        {form.title}
      </h1>
      <Markdown source={form.bodyMarkdown} />
      <div className="flex flex-col gap-5 border-t border-grey pt-5">
        {form.fields.map((field) => {
          const error = errors[field.key];
          const errorId = `${fieldId(field.key)}-error`;
          const labelId = `${fieldId(field.key)}-label`;
          const noteId = `${fieldId(field.key)}-prefilled`;
          const showPrefillNote =
            prefilled[field.key] !== undefined &&
            answers[field.key] === prefilled[field.key];
          const describedBy =
            [error && errorId, showPrefillNote && noteId]
              .filter(Boolean)
              .join(' ') || undefined;
          const label = (
            <span className="text-sm font-medium text-navy">
              {field.label}
              {field.required ? (
                <span aria-hidden className="text-status-rejected">
                  {' '}
                  *
                </span>
              ) : (
                <span className="font-normal text-slate">
                  {' '}
                  ({text.optional})
                </span>
              )}
            </span>
          );
          return (
            <div key={field.key} className="flex flex-col gap-1.5">
              {isDrawnField(field) ? (
                <div
                  id={fieldId(field.key)}
                  role="group"
                  tabIndex={-1}
                  aria-labelledby={labelId}
                  aria-describedby={error ? errorId : undefined}
                  aria-invalid={error ? true : undefined}
                  className="flex flex-col gap-1.5"
                >
                  <span id={labelId}>{label}</span>
                  <SignaturePadField
                    label={field.label}
                    text={text}
                    invalid={Boolean(error)}
                    onChange={(png, tooLarge) =>
                      setSignature(field.key, png, tooLarge)
                    }
                  />
                </div>
              ) : field.type === 'checkbox' ? (
                <label className="flex items-start gap-3 text-base">
                  <input
                    id={fieldId(field.key)}
                    name={field.key}
                    type="checkbox"
                    checked={answers[field.key] === true}
                    aria-required={field.required}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? errorId : undefined}
                    onChange={(event) =>
                      setAnswer(field.key, event.target.checked)
                    }
                    className="mt-1 h-5 w-5 shrink-0 accent-navy"
                  />
                  {label}
                </label>
              ) : (
                <>
                  <label htmlFor={fieldId(field.key)}>{label}</label>
                  <Input
                    id={fieldId(field.key)}
                    name={field.key}
                    type={INPUT_TYPE[field.type] ?? 'text'}
                    className="text-base"
                    autoComplete={AUTOCOMPLETE[field.type]}
                    value={textOf(answers, field.key)}
                    required={field.required}
                    aria-required={field.required}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={describedBy}
                    onChange={(event) =>
                      setAnswer(field.key, event.target.value)
                    }
                  />
                  {showPrefillNote && (
                    <p id={noteId} className="text-sm text-slate">
                      {field.type === 'email'
                        ? text.prefilledEmail
                        : text.prefilledName}
                    </p>
                  )}
                </>
              )}
              {error && (
                <p id={errorId} className="text-sm text-status-rejected">
                  {error}
                </p>
              )}
            </div>
          );
        })}
      </div>
      <div className="flex flex-col gap-1.5">
        <label className="flex items-start gap-3 text-base">
          <input
            id="consent"
            type="checkbox"
            checked={consent}
            aria-invalid={consentError ? true : undefined}
            aria-describedby={consentError ? 'consent-error' : undefined}
            onChange={(event) => {
              setConsent(event.target.checked);
              if (event.target.checked) setConsentError(false);
            }}
            className="mt-1 h-5 w-5 shrink-0 accent-navy"
          />
          <span>{text.consent}</span>
        </label>
        {consentError && (
          <p id="consent-error" className="text-sm text-status-rejected">
            {text.consentRequired}
          </p>
        )}
      </div>
      {!reviewInfo && noticeBox}
      <button
        type="submit"
        disabled={submitting}
        className={buttonClasses({ className: 'w-full' })}
      >
        {submitting && <ButtonSpinner />}
        {submitting
          ? text.submitting
          : hasReviewStep(form)
            ? text.review
            : text.submit}
      </button>
    </form>
  );
  return (
    <>
      {reviewInfo && pending && (
        <ReviewStep
          ref={reviewRef}
          form={form}
          info={reviewInfo}
          pdf={originalPdf}
          text={text}
          answers={pending.answers}
          signatures={pending.signatures}
          notice={noticeBox}
          submitting={submitting}
          onBack={() => {
            setNotice(null);
            changeStep('edit');
          }}
          onConfirm={() => void send(form, pending)}
        />
      )}
      {editStep}
    </>
  );
}
