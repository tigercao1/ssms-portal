import { useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useT } from '@/i18n/core/I18nProvider';
import {
  Banner,
  Button,
  Card,
  Field,
  Input,
  Spinner,
} from '@/components';
import {
  useCourseLevels,
  useLanguages,
  useTeachingLocations,
} from '@/features/reference/api';
import { useMyProfile, useUpdateProfile } from './api';
import { MorePhotosUploader, PhotoUploader } from './PhotoUploader';
import { BioSection, type BioSectionHandle } from './BioSection';
import { MultiSelectChips } from './MultiSelectChips';
import { CertEditor, TrainerEditor } from './CertEditor';
import {
  changedLegalName,
  LegalNameFields,
  toLegalNameDraft,
  validateLegalName,
  type LegalNameErrors,
} from './LegalNameFields';
import { isNonAffiliated } from '@/lib/instructorType';
import type {
  InstructorProfile,
  RefItem,
  UpdateProfileBody,
} from '@/lib/types';
import { changedFields, useSyncedDraft } from '@/lib/useSyncedDraft';

const MAX_NAME = 100;
const MIN_STUDENT_AGE = 0;
const MAX_STUDENT_AGE = 18;
const DEFAULT_MIN_STUDENT_AGE = 5;

interface ProfileDraft {
  displayNameEn: string;
  displayNameZh: string;
  dateOfBirth: string;
  minStudentAge: string;
  teachingLocationIds: string[];
  languageIds: string[];
  courseLevelOfferedIds: string[];
  certifications: NonNullable<UpdateProfileBody['certifications']>;
  trainerStatus: NonNullable<UpdateProfileBody['trainerStatus']>;
}

function toDraft(p: InstructorProfile): ProfileDraft {
  return {
    displayNameEn: p.displayNameEn,
    displayNameZh: p.displayNameZh ?? '',
    dateOfBirth: p.dateOfBirth ?? '',
    minStudentAge: String(p.minStudentAge ?? DEFAULT_MIN_STUDENT_AGE),
    teachingLocationIds: p.teachingLocations.map((r) => r.id),
    languageIds: p.languages.map((r) => r.id),
    courseLevelOfferedIds: p.courseLevelsOffered.map((r) => r.id),
    certifications: p.certifications.map((c) => ({
      org: c.org,
      track: c.track,
      level: c.level,
      isPartial: c.isPartial,
      partialComponents: c.partialComponents,
      achievedOn: c.achievedOn,
    })),
    trainerStatus: p.trainerStatus.map((tr) => ({
      discipline: tr.discipline,
      rookieSessionCompleted: tr.rookieSessionCompleted,
      trainerExamPassed: tr.trainerExamPassed,
      trainerLevel: tr.trainerLevel,
    })),
  };
}

function toBody({
  displayNameZh,
  dateOfBirth,
  minStudentAge,
  ...rest
}: Partial<ProfileDraft>): UpdateProfileBody {
  return {
    ...rest,
    ...(displayNameZh !== undefined && {
      displayNameZh: displayNameZh || null,
    }),
    ...(dateOfBirth !== undefined && { dateOfBirth: dateOfBirth || null }),
    ...(minStudentAge !== undefined && {
      minStudentAge: Number(minStudentAge),
    }),
  };
}

type BasicDraft = Pick<ProfileDraft, 'dateOfBirth' | 'certifications'>;

function toBasicDraft(p: InstructorProfile): BasicDraft {
  const { dateOfBirth, certifications } = toDraft(p);
  return { dateOfBirth, certifications };
}

function validateMinStudentAge(
  value: string,
  t: ReturnType<typeof useT>,
): string | null {
  if (!value.trim()) return t.validation.required;
  const age = Number(value);
  if (!/^\d+$/.test(value.trim()) || age < MIN_STUDENT_AGE || age > MAX_STUDENT_AGE)
    return t.profile.minStudentAgeRange;
  return null;
}

/** W2.2 — instructor self profile edit form. */
export function EditProfilePage() {
  const t = useT();
  const navigate = useNavigate();
  const { data: profile, isLoading } = useMyProfile();
  const update = useUpdateProfile();
  const locations = useTeachingLocations();
  const langs = useLanguages();
  const levels = useCourseLevels();

  if (isLoading || !profile)
    return (
      <div className="flex justify-center py-20">
        <Spinner className="h-7 w-7" />
      </div>
    );

  if (isNonAffiliated(profile))
    return <BasicForm profile={profile} navigate={navigate} update={update} />;

  return <Form profile={profile} navigate={navigate} update={update}
    t={t} locations={locations.data ?? []} langs={langs.data ?? []}
    levels={levels.data ?? []} />;
}

function Form({
  profile,
  navigate,
  update,
  t,
  locations,
  langs,
  levels,
}: {
  profile: InstructorProfile;
  navigate: ReturnType<typeof useNavigate>;
  update: ReturnType<typeof useUpdateProfile>;
  t: ReturnType<typeof useT>;
  locations: RefItem[];
  langs: RefItem[];
  levels: RefItem[];
}) {
  const saved = useMemo(() => toDraft(profile), [profile]);
  const savedLegalName = useMemo(() => toLegalNameDraft(profile), [profile]);
  const form = useSyncedDraft(saved);
  const legal = useSyncedDraft(savedLegalName);
  const draft = form.value;
  const legalName = legal.value;
  const [legalNameErrors, setLegalNameErrors] = useState<LegalNameErrors>({
    firstName: null,
    lastName: null,
  });
  const [nameError, setNameError] = useState<string | null>(null);
  const [ageError, setAgeError] = useState<string | null>(null);
  const bio = useRef<BioSectionHandle>(null);

  function set<K extends keyof typeof draft>(key: K, val: (typeof draft)[K]) {
    form.edit({ [key]: val } as Partial<typeof draft>);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const bioUnsaved = bio.current?.warnIfUnsaved() ?? false;
    const nextNameError = draft.displayNameEn.trim() ? null : t.validation.required;
    const nextAgeError = validateMinStudentAge(draft.minStudentAge, t);
    const nextLegalNameErrors = validateLegalName(
      legalName,
      profile,
      t.validation.required,
    );
    setNameError(nextNameError);
    setAgeError(nextAgeError);
    setLegalNameErrors(nextLegalNameErrors);
    if (
      bioUnsaved ||
      nextNameError ||
      nextAgeError ||
      nextLegalNameErrors.firstName ||
      nextLegalNameErrors.lastName
    )
      return;
    const body: UpdateProfileBody = {
      ...changedLegalName(legalName, profile),
      ...toBody(changedFields(draft, saved)),
    };
    if (Object.keys(body).length > 0) await update.mutateAsync(body);
    navigate('/profile');
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6 pb-24">
      <h1 className="text-3xl">{t.profile.editTitle}</h1>
      {update.isError && <Banner tone="error">{t.errors.generic}</Banner>}

      <Card className="flex flex-col gap-4">
        <h2 className="text-lg">{t.profile.identitySection}</h2>
        <PhotoUploader profile={profile} />
        <MorePhotosUploader profile={profile} />
        <LegalNameFields
          value={legalName}
          saved={profile}
          errors={legalNameErrors}
          onChange={legal.edit}
        />
        <Field label={t.profile.displayNameEn} required error={nameError ?? undefined}>
          {(p) => (
            <Input
              {...p}
              maxLength={MAX_NAME}
              value={draft.displayNameEn}
              onChange={(e) => set('displayNameEn', e.target.value)}
            />
          )}
        </Field>
        <Field label={t.profile.displayNameZh}>
          {(p) => (
            <Input
              {...p}
              maxLength={MAX_NAME}
              value={draft.displayNameZh}
              onChange={(e) => set('displayNameZh', e.target.value)}
            />
          )}
        </Field>
        <p className="text-xs text-slate">{t.profile.emailReadonly}</p>
      </Card>

      <Card className="flex flex-col gap-4">
        <h2 className="text-lg">{t.profile.bioSection}</h2>
        <BioSection ref={bio} profile={profile} />
      </Card>

      <Card className="grid gap-4 sm:grid-cols-2">
        <h2 className="text-lg sm:col-span-2">{t.profile.detailsSection}</h2>
        <Field label={t.profile.dateOfBirth} hint={t.profile.dobHint}>
          {(p) => (
            <Input
              {...p}
              type="date"
              max={new Date().toISOString().slice(0, 10)}
              value={draft.dateOfBirth}
              onChange={(e) => set('dateOfBirth', e.target.value)}
            />
          )}
        </Field>
      </Card>

      <Card className="flex flex-col gap-5">
        <h2 className="text-lg">{t.profile.teachingSection}</h2>
        <div className="sm:max-w-xs">
          <Field
            label={t.profile.minStudentAge}
            required
            error={ageError ?? undefined}
          >
            {(p) => (
              <Input
                {...p}
                type="number"
                inputMode="numeric"
                required
                min={MIN_STUDENT_AGE}
                max={MAX_STUDENT_AGE}
                step={1}
                value={draft.minStudentAge}
                onChange={(e) => set('minStudentAge', e.target.value)}
              />
            )}
          </Field>
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium text-navy">{t.profile.locations}</span>
          <MultiSelectChips
            options={locations}
            selected={draft.teachingLocationIds}
            onChange={(ids) => set('teachingLocationIds', ids)}
          />
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium text-navy">{t.profile.languages}</span>
          <MultiSelectChips
            options={langs}
            selected={draft.languageIds}
            onChange={(ids) => set('languageIds', ids)}
          />
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium text-navy">{t.profile.courseLevels}</span>
          <MultiSelectChips
            options={levels}
            selected={draft.courseLevelOfferedIds}
            onChange={(ids) => set('courseLevelOfferedIds', ids)}
          />
        </div>
      </Card>

      <Card className="flex flex-col gap-5">
        <h2 className="text-lg">{t.profile.certsSection}</h2>
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium text-navy">{t.profile.certifications}</span>
          <CertEditor
            value={draft.certifications}
            onChange={(v) => set('certifications', v)}
          />
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium text-navy">{t.profile.trainerStatus}</span>
          <TrainerEditor
            value={draft.trainerStatus}
            onChange={(v) => set('trainerStatus', v)}
          />
        </div>
      </Card>

      <SaveBar navigate={navigate} pending={update.isPending} />
    </form>
  );
}

function SaveBar({
  navigate,
  pending,
}: {
  navigate: ReturnType<typeof useNavigate>;
  pending: boolean;
}) {
  const t = useT();
  return (
    <div className="fixed inset-x-0 bottom-0 z-10 border-t border-grey/60 bg-surface/95 px-4 py-3 backdrop-blur">
      <div className="mx-auto flex max-w-5xl items-center justify-end gap-3">
        <Button type="button" variant="ghost" onClick={() => navigate('/profile')}>
          {t.common.cancel}
        </Button>
        <Button type="submit" loading={pending}>
          {t.profile.saveChanges}
        </Button>
      </div>
    </div>
  );
}

function BasicForm({
  profile,
  navigate,
  update,
}: {
  profile: InstructorProfile;
  navigate: ReturnType<typeof useNavigate>;
  update: ReturnType<typeof useUpdateProfile>;
}) {
  const t = useT();
  const saved = useMemo(() => toBasicDraft(profile), [profile]);
  const savedLegalName = useMemo(() => toLegalNameDraft(profile), [profile]);
  const form = useSyncedDraft(saved);
  const legal = useSyncedDraft(savedLegalName);
  const draft = form.value;
  const legalName = legal.value;
  const [legalNameErrors, setLegalNameErrors] = useState<LegalNameErrors>({
    firstName: null,
    lastName: null,
  });

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const nextLegalNameErrors = validateLegalName(
      legalName,
      profile,
      t.validation.required,
    );
    setLegalNameErrors(nextLegalNameErrors);
    if (nextLegalNameErrors.firstName || nextLegalNameErrors.lastName) return;
    const body: UpdateProfileBody = {
      ...changedLegalName(legalName, profile),
      ...toBody(changedFields(draft, saved)),
    };
    if (Object.keys(body).length > 0) await update.mutateAsync(body);
    navigate('/profile');
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6 pb-24">
      <h1 className="text-3xl">{t.profile.editTitle}</h1>
      {update.isError && <Banner tone="error">{t.errors.generic}</Banner>}

      <Card className="flex flex-col gap-4">
        <h2 className="text-lg">{t.profile.basicsSection}</h2>
        <LegalNameFields
          value={legalName}
          saved={profile}
          errors={legalNameErrors}
          onChange={legal.edit}
        />
        <div className="sm:max-w-xs">
          <Field label={t.profile.dateOfBirth} hint={t.profile.dobHint}>
            {(p) => (
              <Input
                {...p}
                type="date"
                max={new Date().toISOString().slice(0, 10)}
                value={draft.dateOfBirth}
                onChange={(e) => form.edit({ dateOfBirth: e.target.value })}
              />
            )}
          </Field>
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-sm font-medium text-navy">{t.auth.email}</span>
          <span data-private className="font-mono text-sm text-ink">
            {profile.email}
          </span>
          <p className="text-xs text-slate">{t.profile.emailReadonly}</p>
        </div>
      </Card>

      <Card className="flex flex-col gap-3">
        <h2 className="text-lg">{t.profile.certifications}</h2>
        <p className="text-sm text-slate">{t.profile.certsHintBasic}</p>
        <CertEditor
          value={draft.certifications}
          onChange={(certifications) => form.edit({ certifications })}
        />
      </Card>

      <SaveBar navigate={navigate} pending={update.isPending} />
    </form>
  );
}
