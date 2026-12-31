import { useEffect, useRef, useState } from 'react';
import type { SignLang } from './api';
import { SIGN_MESSAGES } from './messages';
import { useParentHeight } from './parentHeight';
import { allowedReturnUrl } from './returnUrl';
import { WaiverPage } from './WaiverPage';

const WAIVER_PATH = /^\/w\/([A-Za-z0-9_-]+)\/?$/;
const PREFILL_PARAMS = ['email', 'name'];
const INSTRUCTOR_CODE_MAX = 64;

function removePrefillFromAddressBar() {
  const url = new URL(window.location.href);
  if (!PREFILL_PARAMS.some((key) => url.searchParams.has(key))) return;
  for (const key of PREFILL_PARAMS) url.searchParams.delete(key);
  window.history.replaceState(window.history.state, '', url);
}

function instructorCodeOf(raw: string | null): string | null {
  const code = raw?.trim() ?? '';
  return code && code.length <= INSTRUCTOR_CODE_MAX ? code : null;
}

export function parseSignLocation(
  location: Pick<Location, 'pathname' | 'search'>,
) {
  const params = new URLSearchParams(location.search);
  const lang: SignLang = params.get('lang') === 'en' ? 'en' : 'zh';
  return {
    slug: WAIVER_PATH.exec(location.pathname)?.[1] ?? null,
    lang,
    returnUrl: allowedReturnUrl(params.get('return')),
    prefill: {
      email: params.get('email')?.trim() || null,
      name: params.get('name')?.trim() || null,
    },
    instructorCode: instructorCodeOf(params.get('i')),
  };
}

export function SignApp({
  location = window.location,
}: {
  location?: Pick<Location, 'pathname' | 'search'>;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  useParentHeight(rootRef);
  const [initial] = useState(() => parseSignLocation(location));
  const { slug, returnUrl, prefill, instructorCode } = initial;
  const [lang, setLang] = useState(initial.lang);
  useEffect(removePrefillFromAddressBar, []);
  const changeLang = (next: SignLang) => {
    const url = new URL(window.location.href);
    url.searchParams.set('lang', next);
    window.history.replaceState(window.history.state, '', url);
    setLang(next);
  };
  return (
    <div ref={rootRef} lang={SIGN_MESSAGES[lang].htmlLang}>
      <main className="mx-auto w-full max-w-xl px-4 py-6 sm:px-6">
        {slug ? (
          <WaiverPage
            slug={slug}
            lang={lang}
            returnUrl={returnUrl}
            prefill={prefill}
            instructorCode={instructorCode}
            onLangChange={changeLang}
          />
        ) : (
          <p role="alert" className="py-10 text-center">
            {SIGN_MESSAGES[lang].notFound}
          </p>
        )}
      </main>
    </div>
  );
}
