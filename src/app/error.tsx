'use client';

import { useEffect } from 'react';
import { StatusStateCard } from '@/components/status-state';

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const detail = [error?.message, error?.digest ? `Digest: ${error.digest}` : ''].filter(Boolean).join(' · ');

  return (
    <main className="shell">
      <StatusStateCard
        kind="error"
        onRetry={reset}
        detail={detail || undefined}
      />
    </main>
  );
}
