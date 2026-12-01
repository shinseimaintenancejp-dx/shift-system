import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import {
  createSessionToken,
  getCurrentUser,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from '@/lib/auth';
import { ensureDatabaseSeeded } from '@/lib/seed-init';

export async function GET(req: Request) {
  await ensureDatabaseSeeded();
  const user = await getCurrentUser();
  if (!user) {
    const res = NextResponse.json({ user: null }, { status: 401 });
    // Clear stale/orphaned session cookie so middleware never deadlocks when DB user no longer exists
    res.cookies.delete(SESSION_COOKIE_NAME);
    return res;
  }

  const res = NextResponse.json({ user });

  // Refresh JWT cookie if defaultLandingPath or mustChangePassword changed in DB
  try {
    const cookieStore = await cookies();
    const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    const tokenPayload = rawToken ? await verifySessionToken(rawToken) : null;
    if (
      tokenPayload &&
      (tokenPayload.mustChangePassword !== user.mustChangePassword ||
        tokenPayload.defaultLandingPath !== user.defaultLandingPath)
    ) {
      const refreshed = await createSessionToken(user);
      const forwardedProto = req.headers.get('x-forwarded-proto');
      const isSecureCookie =
        forwardedProto === 'https' || process.env.COOKIE_SECURE === 'true';
      res.cookies.set(SESSION_COOKIE_NAME, refreshed, {
        httpOnly: true,
        path: '/',
        sameSite: 'lax',
        secure: isSecureCookie,
        maxAge: 60 * 60 * 24 * 7,
      });
    }
  } catch {
    // Non-fatal cookie refresh
  }

  return res;
}
