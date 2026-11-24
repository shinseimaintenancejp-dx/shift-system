import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/jwt';

const redirectTo = (req: NextRequest, pathname: string): NextResponse => {
  const url = req.nextUrl.clone();
  url.pathname = pathname;
  url.search = '';
  return NextResponse.redirect(url);
};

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
      return redirectTo(req, '/');
    }
    return NextResponse.next();
  }

  if (!sessionUser) {
    return redirectTo(req, '/login');
  }

  if (sessionUser.mustChangePassword && pathname !== '/change-password') {
    return redirectTo(req, '/change-password');
  }

  // Actor 1 (VIEWER: 一般スタッフ) cannot access master/history/admin routes
  if (
    sessionUser.role === 'VIEWER' &&
    (pathname.startsWith('/genbas') ||
      pathname.startsWith('/employees') ||
      pathname.startsWith('/users') ||
      pathname.startsWith('/settings'))
  ) {
    return redirectTo(req, '/');
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
