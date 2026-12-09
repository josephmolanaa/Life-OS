'use client';

import { useEffect, useState } from 'react';
import { Home, RefreshCw, AlertTriangle } from 'lucide-react';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [dark, setDark] = useState(true);
  const [idLang, setIdLang] = useState(false);

  useEffect(() => {
    console.error(error);
    try {
      const theme = localStorage.getItem('finance-theme');
      setDark(theme ? theme === 'dark' : window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true);
    } catch {}
    if (typeof document !== 'undefined') {
      setIdLang(/(^| )finance-lang=id/.test(document.cookie));
    }
  }, [error]);

  const detail = [error?.message, error?.digest ? `Digest: ${error.digest}` : ''].filter(Boolean).join(' · ');

  return (
    <html lang={idLang ? 'id' : 'en'} className={dark ? 'dark-mode' : ''}>
      <body style={{ margin: 0, minHeight: '100vh', display: 'grid', placeItems: 'center', padding: '24px', background: dark ? '#121212' : '#F7F6F3', color: dark ? '#F0F0F0' : '#1A1917', fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif' }}>
        <section
          role="alert"
          style={{
            width: 'min(100%, 480px)',
            padding: '28px',
            borderRadius: '16px',
            background: dark ? '#1E1E1E' : '#FFFFFF',
            border: `1px solid ${dark ? 'rgba(255,255,255,.10)' : 'rgba(26,25,23,.10)'}`,
            display: 'grid',
            gap: '16px',
            boxShadow: '0 16px 40px rgba(0,0,0,.18)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
            <span style={{ width: 42, height: 42, borderRadius: 12, display: 'grid', placeItems: 'center', background: 'rgba(244,67,54,.12)', color: '#F44336' }}>
              <AlertTriangle size={20} />
            </span>
            <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.06em', padding: '4px 10px', borderRadius: 999, background: dark ? '#2A2A2A' : '#F0EEE9', color: dark ? '#B0B0B0' : '#6B6860' }}>
              SYSTEM RECOVERY
            </span>
          </div>
          <div style={{ display: 'grid', gap: '6px' }}>
            <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 700, letterSpacing: '-.02em' }}>
              {idLang ? 'Aplikasi perlu dimuat ulang' : 'Something interrupted Life OS'}
            </h1>
            <p style={{ margin: 0, fontSize: '13.5px', lineHeight: 1.55, color: dark ? '#B0B0B0' : '#6B6860' }}>
              {idLang
                ? 'Terjadi error tak terduga di tingkat aplikasi. Data Anda tetap aman di server.'
                : 'An unexpected application error occurred. Your saved data remains safe.'}
            </p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
            <button
              type="button"
              onClick={() => reset()}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '10px 16px', borderRadius: 9, border: 0, background: dark ? '#F0F0F0' : '#1A1917', color: dark ? '#1A1917' : '#F7F6F3', fontWeight: 600, fontSize: 13, cursor: 'pointer' }}
            >
              <RefreshCw size={15} />
              {idLang ? 'Coba lagi' : 'Try again'}
            </button>
            <button
              type="button"
              onClick={() => window.location.assign('/')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '10px 16px', borderRadius: 9, border: `1px solid ${dark ? 'rgba(255,255,255,.12)' : 'rgba(26,25,23,.12)'}`, background: dark ? '#2A2A2A' : '#F0EEE9', color: dark ? '#F0F0F0' : '#1A1917', fontWeight: 600, fontSize: 13, cursor: 'pointer' }}
            >
              <Home size={15} />
              {idLang ? 'Muat ulang Dasbor' : 'Reload Dashboard'}
            </button>
          </div>
          {detail && (
            <details style={{ fontSize: 12, color: dark ? '#B0B0B0' : '#6B6860' }}>
              <summary style={{ cursor: 'pointer', fontWeight: 600 }}>{idLang ? 'Detail teknis' : 'Technical details'}</summary>
              <code style={{ display: 'block', marginTop: 8, padding: 10, borderRadius: 8, background: dark ? '#2A2A2A' : '#F0EEE9', wordBreak: 'break-word', fontSize: 11.5 }}>{detail}</code>
            </details>
          )}
        </section>
      </body>
    </html>
  );
}
