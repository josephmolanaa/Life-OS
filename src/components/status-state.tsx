'use client';

import Link from 'next/link';
import { AlertTriangle, Compass, Home, RefreshCw, Settings } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Lang } from '@/lib/i18n';

type StatusStateCardProps = {
  kind: 'error' | 'not-found';
  lang?: Lang;
  badge?: string;
  title?: string;
  description?: string;
  detail?: string;
  onRetry?: () => void;
  showSettingsLink?: boolean;
};

function detectLangCookie(): Lang {
  if (typeof document === 'undefined') return 'en';
  return /(^| )finance-lang=id/.test(document.cookie) ? 'id' : 'en';
}

export function StatusStateCard({
  kind,
  lang: propLang,
  badge,
  title,
  description,
  detail,
  onRetry,
  showSettingsLink = false,
}: StatusStateCardProps) {
  const [detectedLang, setDetectedLang] = useState<Lang>(propLang ?? 'en');
  useEffect(() => {
    if (!propLang) setDetectedLang(detectLangCookie());
  }, [propLang]);

  const lang = propLang ?? detectedLang;
  const id = lang === 'id';
  const isNotFound = kind === 'not-found';

  const resolvedTitle = title ?? (
    isNotFound
      ? (id ? 'Halaman tidak ditemukan' : 'Page not found')
      : (id ? 'Terjadi kendala saat memuat halaman' : 'Unable to load this page')
  );
  const resolvedDesc = description ?? (
    isNotFound
      ? (id
        ? 'Halaman yang Anda buka tidak tersedia atau alamatnya sudah berubah.'
        : "The page you're looking for doesn't exist or may have moved.")
      : (id
        ? 'Periksa koneksi Anda lalu coba muat ulang. Data yang sudah tersimpan tetap aman.'
        : 'Check your connection and try again. Any saved data remains safe.')
  );
  const resolvedBadge = badge ?? (isNotFound ? '404' : 'ERROR');

  return (
    <div className="statusStateWrap">
      <section className="card statusStateCard" role={isNotFound ? 'region' : 'alert'} aria-labelledby="status-state-title">
        <div className="statusStateTop">
          <span className={`statusIconBadge ${isNotFound ? 'neutral' : 'danger'}`} aria-hidden="true">
            {isNotFound ? <Compass size={22} /> : <AlertTriangle size={22} />}
          </span>
          <span className="statusBadge mono">{resolvedBadge}</span>
        </div>

        <div className="statusStateCopy">
          <h1 id="status-state-title">{resolvedTitle}</h1>
          <p className="muted">{resolvedDesc}</p>
        </div>

        <div className="statusActions">
          {onRetry && (
            <button className="btn" type="button" onClick={onRetry}>
              <RefreshCw size={15} aria-hidden="true" />
              {id ? 'Coba lagi' : 'Try again'}
            </button>
          )}
          <Link className={onRetry ? 'btn ghost' : 'btn'} href="/">
            <Home size={15} aria-hidden="true" />
            {id ? 'Kembali ke Dasbor' : 'Back to Dashboard'}
          </Link>
          {showSettingsLink && (
            <Link className="btn ghost" href="/settings">
              <Settings size={15} aria-hidden="true" />
              {id ? 'Pengaturan' : 'Settings'}
            </Link>
          )}
        </div>

        {detail && (
          <details className="statusTechDetails">
            <summary>{id ? 'Detail teknis' : 'Technical details'}</summary>
            <code className="statusTechCode">{detail}</code>
          </details>
        )}
      </section>
    </div>
  );
}
