'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Wifi, WifiOff } from 'lucide-react';
import { useUserSession } from './user-session-provider';

export function NetworkStatusBanner() {
  const pathname = usePathname();
  const { lang } = useUserSession();
  const [status, setStatus] = useState<'online' | 'offline' | 'recovered'>('online');
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setStatus('offline');
    }

    const onOffline = () => {
      window.clearTimeout(timerRef.current);
      setStatus('offline');
    };

    const onOnline = () => {
      setStatus(prev => (prev === 'offline' ? 'recovered' : 'online'));
      window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        setStatus('online');
      }, 2800);
    };

    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.clearTimeout(timerRef.current);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  if (status === 'online' || pathname?.startsWith('/duckies')) {
    return null;
  }

  const id = lang === 'id';
  const isOffline = status === 'offline';

  return (
    <div
      className={`networkBanner ${isOffline ? 'offline' : 'recovered'}`}
      role="status"
      aria-live="polite"
    >
      {isOffline ? <WifiOff size={14} aria-hidden="true" /> : <Wifi size={14} aria-hidden="true" />}
      <span>
        {isOffline
          ? (id ? 'Koneksi terputus — perubahan tertunda hingga online kembali.' : 'You’re offline — syncing paused until reconnected.')
          : (id ? 'Koneksi pulih — kembali online.' : 'Connection restored — back online.')}
      </span>
    </div>
  );
}
