import { useQuery } from '@tanstack/react-query';
import { useSession } from '@/auth/SessionProvider';
import { api } from '@/lib/api';
import { env } from '@/lib/env';

export const GENERIC_WAIVER_URL_ZH = 'https://ssnow.club/pages/waiver';
export const GENERIC_WAIVER_URL_EN = 'https://ssnow.club/en/pages/waiver';

export type WaiverLinkLang = 'zh' | 'en';

export interface WaiverLink {
  code: string;
}

export function personalWaiverUrl(code: string, lang: WaiverLinkLang): string {
  const params = new URLSearchParams({ lang, i: code });
  return `${env.signSiteUrl.replace(/\/+$/, '')}/w/waiver?${params}`;
}

export function useMyWaiverLink() {
  const userId = useSession().user?.id ?? null;
  return useQuery({
    queryKey: ['me', userId, 'students', 'waiver-link'] as const,
    enabled: userId !== null,
    staleTime: Infinity,
    queryFn: () => api<WaiverLink>('/me/students/waiver-link'),
  });
}

export function useWaiverUrls(): Record<WaiverLinkLang, string> | null {
  const link = useMyWaiverLink();
  if (link.data)
    return {
      zh: personalWaiverUrl(link.data.code, 'zh'),
      en: personalWaiverUrl(link.data.code, 'en'),
    };
  return link.isError
    ? { zh: GENERIC_WAIVER_URL_ZH, en: GENERIC_WAIVER_URL_EN }
    : null;
}
