import { useEffect, useState } from 'react';
import { Button, Card } from '@/components';
import { useT } from '@/i18n/core/I18nProvider';
import { ApiError } from '@/lib/api';
import {
  personalWaiverUrl,
  useMyWaiverLink,
  type WaiverLinkLang,
} from './waiverLink';

type CopyState = { lang: WaiverLinkLang; ok: boolean } | null;

export function WaiverLinkCard() {
  const t = useT();
  const s = t.myStudents;
  const link = useMyWaiverLink();
  const [copied, setCopied] = useState<CopyState>(null);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  if (link.error instanceof ApiError && link.error.status === 403) return null;
  const notCreated =
    link.error instanceof ApiError &&
    link.error.status === 404 &&
    (link.error.body as { reason?: unknown } | undefined)?.reason ===
      'not_created';

  async function copy(lang: WaiverLinkLang) {
    if (!link.data) return;
    try {
      await navigator.clipboard.writeText(
        personalWaiverUrl(link.data.code, lang),
      );
      setCopied({ lang, ok: true });
    } catch {
      setCopied({ lang, ok: false });
    }
  }

  const buttons: { lang: WaiverLinkLang; label: string; aria: string }[] = [
    { lang: 'zh', label: '⧉ 中文', aria: s.copyZh },
    { lang: 'en', label: '⧉ EN', aria: s.copyEn },
  ];

  return (
    <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:p-6">
      <p className="min-w-0 flex-1 text-sm text-ink">{s.waiverLinkHint}</p>
      {notCreated ? (
        <p role="status" className="text-sm text-slate">
          {t.viewAs.waiverLinkNotCreated}
        </p>
      ) : link.isError ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-status-rejected">
            {s.waiverLinkFailed}
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void link.refetch()}
          >
            {t.common.retry}
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {buttons.map((b) => (
            <Button
              key={b.lang}
              variant="secondary"
              size="sm"
              aria-label={b.aria}
              title={b.aria}
              disabled={!link.data}
              onClick={() => void copy(b.lang)}
            >
              {b.label}
            </Button>
          ))}
          <span aria-live="polite" className="text-xs text-slate">
            {copied &&
              (copied.ok
                ? copied.lang === 'zh'
                  ? s.copiedZh
                  : s.copiedEn
                : s.copyFailed)}
          </span>
        </div>
      )}
    </Card>
  );
}
