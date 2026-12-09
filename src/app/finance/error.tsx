'use client';

import { useEffect } from 'react';
import { StatusStateCard } from '@/components/status-state';

export default function FinanceError({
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
    <main className="shell">
      <StatusStateCard
        kind="error"
        badge="FINANCE"
        title={id ? 'Data keuangan belum dapat dimuat' : 'Unable to load finance data'}
        description={
          id
            ? 'Periksa koneksi lalu coba lagi. Saldo sengaja tidak ditampilkan agar data yang gagal dimuat tidak terbaca sebagai nol.'
            : 'Check your connection and retry. Balances stay hidden until data loads cleanly so numbers are never misread as zero.'
        }
        onRetry={reset}
        detail={detail || undefined}
      />
    </main>
  );
}
