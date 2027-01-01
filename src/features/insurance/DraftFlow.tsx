import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Banner, Button, Card, Drawer, Modal } from '@/components';
import { useT } from '@/i18n/core/I18nProvider';
import type { Messages } from '@/i18n/core/types';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { errorText } from '@/features/admin/payroll/payrollFormat';
import { useSeasons } from '@/features/reference/api';
import {
  errorCodeOf,
  errorIndexesOf,
  isOldApiError,
  useDraftWaiverStatus,
  useSeasonInsurance,
  useSubmitRequest,
} from './api';
import {
  draftBody,
  MAX_LESSONS,
  newDraft,
  requestSeason,
  validateDraft,
  type InsuranceDraft,
} from './draft';
import { DraftEditor, jumpToIssue, useLocationName } from './DraftEditor';
import { LessonTree, useInsuranceText } from './LessonTree';
import { dollars, fill, priceLessons } from './money';
import { ProgressCard } from './ProgressCard';
import type { InsuranceSeason, MyInsurance } from './types';

export type DraftMode = 'edit' | 'review';

export interface DraftState {
  draft: InsuranceDraft | null;
  update: (recipe: (draft: InsuranceDraft) => InsuranceDraft) => void;
  discard: () => void;
}

export const LIST_PATH = '/insurance';
export const EDIT_PATH = '/insurance/new';
export const REVIEW_PATH = '/insurance/new/review';

export function useDraftQuote(draft: InsuranceDraft | null, data: MyInsurance) {
  const t = useT();
  const seasons = useSeasons();
  const known = useMemo<InsuranceSeason[]>(
    () => seasons.data ?? (data.season ? [data.season] : []),
    [seasons.data, data.season],
  );
  const lessons = useMemo(() => draft?.lessons ?? [], [draft]);
  const season = requestSeason(lessons, known);
  const otherSeason = Boolean(season && season.key !== data.season?.key);
  const seasonInsurance = useSeasonInsurance(season?.key ?? null, otherSeason);
  const totals = otherSeason ? (seasonInsurance.data ?? null) : data;
  const pending = seasons.isPending || totals === null;
  return useMemo(() => {
    const base = totals ?? data;
    const priced = priceLessons(
      lessons.map((l) => ({
        durationHours: l.durationHours,
        studentCount: l.students.length,
      })),
      {
        owedCents: base.owedCents,
        capCents: base.capCents,
        seasonPass: base.coverage === 'season_pass',
      },
    );
    return {
      season,
      totals: base,
      pending,
      priced,
      total: priced.reduce((sum, p) => sum + p.amountCents, 0),
      issues: validateDraft({ lessons }, known, t),
    };
  }, [lessons, known, season, totals, data, pending, t]);
}

function submitErrorText(error: unknown, t: Messages): string[] {
  const s = t.insurance;
  const code = errorCodeOf(error);
  const indexes = errorIndexesOf(error);
  if (isOldApiError(error)) return [s.apiUpdating];
  if (code === 'no_season')
    return indexes.length > 0
      ? indexes.map(({ lessonIndex }) =>
          fill(s.errNoSeason, { n: lessonIndex + 1 }),
        )
      : [s.noSeason];
  if (code === 'mixed_seasons') {
    const key = ((error as ApiError).body as { seasonKey?: unknown }).seasonKey;
    return indexes.length > 0 && typeof key === 'string'
      ? indexes.map(({ lessonIndex }) =>
          fill(s.errOtherSeason, { n: lessonIndex + 1, key }),
        )
      : [s.errMixedSeasons];
  }
  if (code === 'location_conflict' && indexes.length > 0)
    return indexes.map(({ lessonIndex }) =>
      fill(s.errLocationConflict, { n: lessonIndex + 1 }),
    );
  if (code === 'too_many_lessons')
    return [fill(s.maxLessons, { max: MAX_LESSONS })];
  if (error instanceof ApiError && error.status === 403)
    return [
      (error.body as { reason?: unknown } | undefined)?.reason ===
      'onboarding_incomplete'
        ? s.lockedSubmitOnboarding
        : s.lockedSubmit,
    ];
  return [errorText(error, t.errors.generic)];
}

function savedTime(savedAt: number) {
  const d = new Date(savedAt);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function DraftFlow({
  data,
  mode,
  desktop,
  state,
  onToast,
  children,
}: {
  data: MyInsurance;
  mode: DraftMode;
  desktop: boolean;
  state: DraftState;
  onToast: (message: string) => void;
  children?: ReactNode;
}) {
  const t = useT();
  const f = useInsuranceText();
  const s = f.s;
  const navigate = useNavigate();
  const { search } = useLocation();
  const to = (pathname: string) => ({ pathname, search });
  const empty = useMemo(newDraft, []);
  const draft = state.draft ?? empty;
  const { season, totals, pending, priced, total, issues } = useDraftQuote(
    draft,
    data,
  );
  const submit = useSubmitRequest();
  const waiverStatus = useDraftWaiverStatus(draft.lessons, true);
  const statuses = waiverStatus.isError ? undefined : waiverStatus.data;
  const placeOf = useLocationName();
  const [confirming, setConfirming] = useState(false);
  const [typing, setTyping] = useState(false);
  const typingTimer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(typingTimer.current), []);
  const count = draft.lessons.length;
  const seasonPass = totals.coverage === 'season_pass';
  const seasonKey = season?.key ?? data.season?.key ?? null;

  const sent = useRef(false);

  if (sent.current) return <>{children}</>;
  if (mode === 'review' && (count === 0 || issues.length > 0))
    return <Navigate to={to(EDIT_PATH)} replace />;

  function attemptReview() {
    if (count === 0 || pending) return;
    if (issues.length > 0) {
      state.update((d) => ({ ...d, showErrors: true }));
      jumpToIssue(issues[0]!, draft, state.update);
      return;
    }
    navigate(to(REVIEW_PATH));
  }

  function send() {
    if (submit.isPending || pending) return;
    submit.mutate(draftBody(draft), {
      onSuccess: (request) => {
        sent.current = true;
        navigate(
          {
            pathname: LIST_PATH,
            search: `?${new URLSearchParams({ season: request.seasonKey })}`,
          },
          {
            state: { submitted: { id: request.id, no: request.requestNo } },
          },
        );
        state.discard();
      },
    });
  }

  function requestClose() {
    if (count > 0) setConfirming(true);
    else {
      state.discard();
      navigate(to(LIST_PATH));
    }
  }

  function discardDraft() {
    setConfirming(false);
    state.discard();
    navigate(to(LIST_PATH));
    onToast(s.discarded);
  }

  const dockSummary = fill(s.dockSummary, {
    lessons: f.lessons(count),
    amount: dollars(total),
  });

  const editBody = (
    <>
      <ProgressCard data={totals} draftCents={total} />
      <p className="my-2.5 text-[12.5px] font-semibold text-status-approved">
        ✓ {fill(s.draftSaved, { time: savedTime(draft.savedAt) })}
        <span className="font-normal text-slate">{s.draftSavedNote}</span>
      </p>
      <DraftEditor
        draft={draft}
        update={state.update}
        issues={issues}
        priced={priced}
        seasonPass={seasonPass}
        statuses={statuses}
        onToast={onToast}
      />
    </>
  );

  const reviewBody = (
    <>
      <ProgressCard data={totals} draftCents={total} />
      <Card className="mt-3 p-4 sm:p-5">
        <p className="mb-3.5 text-[13px] text-slate">{s.reviewIntro}</p>
        <div data-testid="review-tree">
          <LessonTree
            withFormula
            lessons={draft.lessons.map((l, i) => ({
              key: l.id,
              lessonDate: l.lessonDate,
              durationHours: l.durationHours,
              place: placeOf(l),
              students: l.students.map((st, j) => {
                const status = statuses?.[i]?.students[j];
                return status && status.name === st.name.trim()
                  ? {
                      name: st.name.trim(),
                      waiver: status.waiver,
                      signedAt: status.signedAt,
                      match: status.match,
                    }
                  : { name: st.name.trim() };
              }),
              listCents: priced[i]!.listCents,
              amountCents: priced[i]!.amountCents,
              seasonPass,
              waiversComplete: statuses?.[i]?.waiversComplete,
            }))}
          />
        </div>
        <div className="mt-1 flex items-baseline justify-between border-t-2 border-grey/40 pt-2.5 font-bold text-navy">
          <span>{s.totalDue}</span>
          <span
            data-testid="review-total"
            className="font-display text-xl tabular-nums"
          >
            {dollars(total)}
          </span>
        </div>
      </Card>
      {submit.isError && (
        <div className="mt-3">
          <Banner tone="error">
            {submitErrorText(submit.error, t).map((line, i) => (
              <p key={i} data-private>
                {line}
              </p>
            ))}
          </Banner>
        </div>
      )}
    </>
  );

  const dock = (
    <>
      <p
        data-testid="dock-summary"
        className="flex min-w-0 flex-col font-bold leading-snug text-navy"
      >
        {dockSummary}
        {count === 0 && (
          <small className="text-[12.5px] font-normal text-slate">
            {s.needLesson}
          </small>
        )}
      </p>
      <div className="ml-auto flex flex-wrap gap-2">
        {mode === 'edit' ? (
          <Button disabled={count === 0 || pending} onClick={attemptReview}>
            {s.review}
          </Button>
        ) : (
          <Button loading={submit.isPending} disabled={pending} onClick={send}>
            {fill(s.submit, { amount: dollars(total) })}
          </Button>
        )}
      </div>
    </>
  );

  const confirm = confirming && (
    <Modal
      title={s.discardTitle}
      onClose={() => setConfirming(false)}
      footer={
        <>
          <Button variant="secondary" onClick={() => setConfirming(false)}>
            {s.keepEditing}
          </Button>
          <Button onClick={discardDraft}>{s.discard}</Button>
        </>
      }
    >
      <p className="text-sm text-slate">
        {fill(s.discardBody, { lessons: f.lessons(count) })}
      </p>
    </Modal>
  );

  if (desktop)
    return (
      <>
        {children}
        <Drawer
          title={
            <>
              {mode === 'edit' ? s.newRequest : s.reviewTitle}
              <SeasonPill season={seasonKey} />
            </>
          }
          onClose={requestClose}
          closeLabel={t.common.close}
          blocked={confirming}
          back={
            mode === 'review' ? (
              <Button
                variant="ghost"
                size="sm"
                className="-ml-2"
                onClick={() => navigate(to(EDIT_PATH))}
              >
                ← {s.backToEdit}
              </Button>
            ) : null
          }
          footer={dock}
        >
          {mode === 'edit' ? editBody : reviewBody}
        </Drawer>
        {confirm}
      </>
    );

  return (
    <div
      className="flex flex-col"
      onFocusCapture={(e) => {
        if (!isTextField(e.target)) return;
        clearTimeout(typingTimer.current);
        setTyping(true);
      }}
      onBlurCapture={() => {
        clearTimeout(typingTimer.current);
        typingTimer.current = setTimeout(() => setTyping(false), 250);
      }}
    >
      <div className="-ml-2 mb-1.5">
        <Button
          variant="ghost"
          onClick={() => navigate(to(mode === 'edit' ? LIST_PATH : EDIT_PATH))}
        >
          ← {mode === 'edit' ? s.backToList : s.backToEdit}
        </Button>
      </div>
      <h1 className="mb-3.5 flex flex-wrap items-center gap-2.5 text-[28px] leading-tight">
        {mode === 'edit' ? s.newRequest : s.reviewTitle}
        <SeasonPill season={seasonKey} />
      </h1>
      {mode === 'edit' ? editBody : reviewBody}
      <div
        data-testid="dock"
        className={cn(
          'sticky bottom-0 z-10 -mx-4 -mb-24 mt-5 flex flex-wrap items-center justify-between gap-2.5 border-t border-grey/60 bg-surface px-4 py-2.5 shadow-[0_-8px_20px_-12px_rgba(28,34,51,0.3)]',
          typing && 'hidden',
        )}
      >
        {dock}
      </div>
    </div>
  );
}

function isTextField(target: EventTarget) {
  return (
    target instanceof HTMLInputElement &&
    target.type !== 'checkbox' &&
    target.type !== 'radio'
  );
}

export function SeasonPill({ season }: { season: string | null }) {
  if (!season) return null;
  return (
    <span
      data-testid="season-badge"
      className="rounded-full bg-navy-tint px-2.5 py-0.5 font-body text-xs font-bold text-navy"
    >
      {season}
    </span>
  );
}
