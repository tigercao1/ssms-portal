import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useT } from '@/i18n/core/I18nProvider';
import { Banner, Button, Field, Input, RadioOption } from '@/components';
import type { InstructorType } from '@/lib/types';
import { AuthLayout } from './AuthLayout';
import { track } from '@/lib/analytics';

/**
 * W1.x — open instructor self sign-up (Supabase). Creates the auth user and
 * triggers Supabase's verification email. After verifying + first sign-in, the
 * backend auto-creates the `pending` instructor row (the application), which an
 * admin then approves or dismisses. See INSTRUCTOR_LOGIN.md.
 */
export function SignUpPage() {
  const t = useT();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [nickname, setNickname] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [instructorType, setInstructorType] =
    useState<InstructorType>('affiliated');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!firstName.trim() || !lastName.trim()) {
      setError(t.auth.nameRequired);
      return;
    }
    setError(null);
    setBusy(true);
    const { data, error: err } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        emailRedirectTo: `${window.location.origin}/login`,
        data: {
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          nickname: nickname.trim() || null,
          ...(instructorType === 'non_affiliated' && {
            instructor_type: 'non_affiliated',
          }),
        },
      },
    });
    setBusy(false);
    if (err) {
      setError(
        err.message.toLowerCase().includes('registered') ||
          err.message.toLowerCase().includes('already')
          ? t.auth.emailInUse
          : t.auth.genericError,
      );
      return;
    }
    // Supabase returns a user with an empty identities array when the email is
    // already registered (anti-enumeration). Treat that as "in use".
    if (data.user && data.user.identities && data.user.identities.length === 0) {
      setError(t.auth.emailInUse);
      return;
    }
    track('signup_completed');
    setDone(true);
  }

  if (done) {
    return (
      <AuthLayout>
        <h2 className="text-3xl">{t.auth.signUpDone}</h2>
        <p className="mt-2 text-slate">{t.auth.signUpDoneBody}</p>
        <p data-private className="mt-1 font-mono text-sm text-ink">
          {email}
        </p>
        <Link
          to="/login"
          className="mt-8 inline-block text-sm text-navy hover:underline"
        >
          {t.auth.backToSignIn}
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <h2 className="text-3xl">{t.auth.signUpTitle}</h2>
      <p className="mt-2 text-slate">{t.auth.signUpSubtitle}</p>

      <form onSubmit={onSubmit} className="mt-8 flex flex-col gap-4" noValidate>
        {error && <Banner tone="error">{error}</Banner>}
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium text-navy">
            {t.auth.instructorTypeLegend}
          </legend>
          <RadioOption
            name="instructor-type"
            checked={instructorType === 'affiliated'}
            label={t.auth.typeAffiliated}
            hint={t.auth.typeAffiliatedHint}
            onSelect={() => setInstructorType('affiliated')}
          />
          <RadioOption
            name="instructor-type"
            checked={instructorType === 'non_affiliated'}
            label={t.auth.typeNonAffiliated}
            hint={t.auth.typeNonAffiliatedHint}
            onSelect={() => setInstructorType('non_affiliated')}
          />
        </fieldset>
        <Field label={t.auth.firstName} required>
          {(p) => (
            <Input
              {...p}
              type="text"
              autoComplete="given-name"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              required
            />
          )}
        </Field>
        <Field label={t.auth.lastName} required>
          {(p) => (
            <Input
              {...p}
              type="text"
              autoComplete="family-name"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              required
            />
          )}
        </Field>
        <Field label={t.auth.nickname} hint={t.auth.nicknameHint}>
          {(p) => (
            <Input
              {...p}
              type="text"
              autoComplete="nickname"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
            />
          )}
        </Field>
        <Field label={t.auth.email} required>
          {(p) => (
            <Input
              {...p}
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          )}
        </Field>
        <Field label={t.auth.password} hint={t.auth.passwordHint} required>
          {(p) => (
            <Input
              {...p}
              type="password"
              autoComplete="new-password"
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          )}
        </Field>
        <Button type="submit" loading={busy} className="mt-2 w-full">
          {busy ? t.auth.signingUp : t.auth.signUpButton}
        </Button>
        <p className="text-center text-sm text-slate">
          {t.auth.haveAccount}{' '}
          <Link to="/login" className="text-navy hover:underline">
            {t.auth.signInButton}
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}
