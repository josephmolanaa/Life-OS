'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import type { Lang } from '@/lib/i18n';

type UserProfile = {
  email: string;
  displayName: string;
  avatarUrl: string;
};

type UserSessionContextValue = {
  lang: Lang;
  email: string;
  displayName: string;
  avatarUrl: string;
  pendingHref: string | null;
  startNavigation: (href: string) => void;
};

const emptyProfile: UserProfile = { email: '', displayName: '', avatarUrl: '' };

const UserSessionContext = createContext<UserSessionContextValue>({
  lang: 'en',
  ...emptyProfile,
  pendingHref: null,
  startNavigation: () => {},
});

export function useUserSession() {
  return useContext(UserSessionContext);
}

function readLangCookie(fallback: Lang): Lang {
  if (typeof document === 'undefined') return fallback;
  const match = document.cookie.match(/(^| )finance-lang=([^;]+)/);
  return match?.[2] === 'id' ? 'id' : match?.[2] === 'en' ? 'en' : fallback;
}

function extractProfile(user: { email?: string; user_metadata?: Record<string, unknown> } | null | undefined): UserProfile {
  if (!user) return emptyProfile;
  const meta = user.user_metadata ?? {};
  const displayName = String(meta.display_name ?? meta.full_name ?? meta.name ?? '').trim();
  const avatarUrl = String(meta.avatar_url ?? '');
  return { email: user.email ?? '', displayName, avatarUrl };
}

export function UserSessionProvider({
  initialLang,
  children,
}: {
  initialLang: Lang;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [lang, setLang] = useState<Lang>(initialLang);
  const [profile, setProfile] = useState<UserProfile>(emptyProfile);
  const [navPending, setNavPending] = useState<{ href: string; from: string } | null>(null);
  const navTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    setLang(readLangCookie(initialLang));
    const supabase = createClient();
    let active = true;

    const syncUser = () => {
      supabase.auth.getUser().then(({ data }) => {
        if (active) setProfile(extractProfile(data.user));
      }).catch(() => {});
    };

    syncUser();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) setProfile(extractProfile(session?.user));
    });
    window.addEventListener('lifeos-profile-updated', syncUser);

    return () => {
      active = false;
      subscription.unsubscribe();
      window.removeEventListener('lifeos-profile-updated', syncUser);
    };
  }, [initialLang]);

  const pendingHref = navPending && navPending.from === pathname && navPending.href !== pathname
    ? navPending.href
    : null;

  useEffect(() => {
    if (!pendingHref && navTimerRef.current) {
      window.clearTimeout(navTimerRef.current);
      navTimerRef.current = undefined;
    }
  }, [pendingHref]);

  const startNavigation = useCallback((href: string) => {
    const targetPath = href.split('?')[0].split('#')[0] || '/';
    if (targetPath === pathname) return;
    window.clearTimeout(navTimerRef.current);
    setNavPending({ href: targetPath, from: pathname });
    navTimerRef.current = window.setTimeout(() => {
      setNavPending(null);
    }, 6000);
  }, [pathname]);

  return (
    <UserSessionContext.Provider
      value={{
        lang,
        email: profile.email,
        displayName: profile.displayName,
        avatarUrl: profile.avatarUrl,
        pendingHref,
        startNavigation,
      }}
    >
      {pendingHref && <div className="topNavProgress" role="progressbar" aria-label={lang === 'id' ? 'Memuat halaman' : 'Loading page'} />}
      {children}
    </UserSessionContext.Provider>
  );
}
