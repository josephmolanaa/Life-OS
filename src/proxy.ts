import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '@/lib/supabase/constants';

const PROTECTED_PREFIXES = [
  '/dashboard',
  '/account',
  '/settings',
  '/ideas',
  '/todoist',
  '/habits',
  '/discipline',
  '/diary',
  '/finance',
  '/study',
  '/activitywatch',
  '/career',
  '/physique',
  '/social',
  '/ai',
];

const PROJECT_REF = (() => {
  try {
    return new URL(SUPABASE_URL).hostname.split('.')[0];
  } catch {
    return '';
  }
})();
const AUTH_COOKIE_PREFIX = PROJECT_REF ? `sb-${PROJECT_REF}-auth-token` : '';
const VERIFIED_CACHE_TTL_MS = 60_000;
const verifiedTokenCache = new Map<string, { expiresAt: number; expMs: number }>();

function decodeJwtExpMs(token: string): number {
  try {
    const payload = token.split('.')[1];
    if (!payload) return 0;
    const json = Buffer.from(payload, 'base64url').toString('utf8');
    const parsed = JSON.parse(json) as { exp?: number };
    return typeof parsed.exp === 'number' ? parsed.exp * 1000 : 0;
  } catch {
    return 0;
  }
}

function extractAccessToken(request: NextRequest): { accessToken: string; expMs: number } | null {
  if (!AUTH_COOKIE_PREFIX) return null;
  const cookies = request.cookies.getAll()
    .filter((c) => c.name === AUTH_COOKIE_PREFIX || c.name.startsWith(`${AUTH_COOKIE_PREFIX}.`))
    .sort((a, b) => a.name.localeCompare(b.name));
  if (!cookies.length) return null;

  try {
    let raw = cookies.map((c) => c.value).join('');
    if (raw.startsWith('base64-')) raw = Buffer.from(raw.slice(7), 'base64url').toString('utf8');
    const parsed = JSON.parse(raw) as { access_token?: string };
    if (!parsed?.access_token) return null;
    return { accessToken: parsed.access_token, expMs: decodeJwtExpMs(parsed.access_token) };
  } catch {
    return null;
  }
}

function pruneVerifiedCache() {
  if (verifiedTokenCache.size <= 500) return;
  const now = Date.now();
  for (const [k, v] of verifiedTokenCache) {
    if (v.expiresAt <= now) verifiedTokenCache.delete(k);
  }
  while (verifiedTokenCache.size > 500) {
    const oldestKey = verifiedTokenCache.keys().next().value;
    if (!oldestKey) break;
    verifiedTokenCache.delete(oldestKey);
  }
}

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  if (pathname === '/duckies' || pathname.startsWith('/duckies/')) {
    return NextResponse.next({ request });
  }

  let response = NextResponse.next({ request });

  const isProtected =
    pathname === '/' ||
    PROTECTED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));

  const tokenInfo = extractAccessToken(request);
  const now = Date.now();

  if (isProtected && tokenInfo?.accessToken) {
    const cached = verifiedTokenCache.get(tokenInfo.accessToken);
    const tokenNearExpiry = tokenInfo.expMs > 0 && now >= tokenInfo.expMs - 15_000;
    if (cached && cached.expiresAt > now && !tokenNearExpiry) {
      response.headers.set('Cache-Control', 'private, no-store');
      return response;
    }
    if (cached) verifiedTokenCache.delete(tokenInfo.accessToken);
  } else if (isProtected && !tokenInfo && AUTH_COOKIE_PREFIX) {
    const hasAnySbCookie = request.cookies.getAll().some((c) => c.name.startsWith('sb-'));
    if (!hasAnySbCookie) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = '/login';
      loginUrl.search = '';
      return NextResponse.redirect(loginUrl);
    }
  }

  const supabase = createServerClient(
    SUPABASE_URL,
    SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  const { data } = await supabase.auth.getUser();

  // Handle all protected routes before React renders. A server-component
  // redirect is streamed as a one-second meta refresh in Next, which can look
  // like an endless reload when the session is stale. Redirect at the proxy
  // boundary instead.
  if (isProtected && !data.user) {
    if (tokenInfo?.accessToken) verifiedTokenCache.delete(tokenInfo.accessToken);
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    loginUrl.search = '';
    return NextResponse.redirect(loginUrl);
  }

  if (data.user && tokenInfo?.accessToken) {
    const expCap = tokenInfo.expMs > now ? tokenInfo.expMs - 15_000 : now + VERIFIED_CACHE_TTL_MS;
    const expiresAt = Math.min(now + VERIFIED_CACHE_TTL_MS, expCap);
    if (expiresAt > now) {
      verifiedTokenCache.set(tokenInfo.accessToken, { expiresAt, expMs: tokenInfo.expMs });
      pruneVerifiedCache();
    }
  }

  if (data.user?.user_metadata?.avatar_url?.startsWith('data:')) {
    await supabase.auth.updateUser({ data: { avatar_url: undefined } }).catch(() => {});
  }

  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

export const config = {
  matcher: ['/((?!api/|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'],
};
