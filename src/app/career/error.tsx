'use client';

import { useEffect } from 'react';
import { StatusStateCard } from '@/components/status-state';

export default function CareerError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const id = typeof document !== 'undefined' && /(^| )finance-lang=id/.test(document.cookie);
  const detail = [error?.message, error?.digest ? `Digest: ${error.digest}` : ''].filter(Boolean).join(' · ');

  return (
    <StatusStateCard
      kind="error"
      badge="CAREER"
      title={id ? 'Modul karier belum dapat dimuat' : 'Career module unavailable'}
      description={id ? 'Terjadi kendala saat mengambil data karier dan keahlian Anda. Coba muat ulang sebentar lagi.' : 'We ran into an issue loading your career and skill logs. Retry to reconnect.'}
      onRetry={reset}
      detail={detail || undefined}
    />
  );
}
