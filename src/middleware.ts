import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/jwt';

const redirectTo = (req: NextRequest, pathname: string): NextResponse => {
  const url = req.nextUrl.clone();
  url.pathname = pathname;
  url.search = '';
  return NextResponse.redirect(url);
};

/**
 * Zero-Drift Authentication Middleware:
 * - Only verifies session presence and `mustChangePassword`.
 * - Fine-grained module permissions (`shift`, `portal`, `systemRole`) are evaluated live
 *   against SQLite via `getCurrentUser()` in API routes and pages, eliminating 7-day JWT drift.
 */
export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api') ||
    pathname === '/favicon.ico'
  ) {
    return NextResponse.next();
  }

  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const sessionUser = token ? await verifySessionToken(token) : null;

  if (pathname === '/login') {
    if (sessionUser) {
      if (sessionUser.mustChangePassword) {
        return redirectTo(req, '/change-password');
      }
      return redirectTo(req, sessionUser.defaultLandingPath || '/');
    }
    return NextResponse.next();
  }

  if (!sessionUser) {
    return redirectTo(req, '/login');
  }

  if (sessionUser.mustChangePassword && pathname !== '/change-password') {
    return redirectTo(req, '/change-password');
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
