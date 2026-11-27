import { NextResponse } from 'next/server';
import { getCurrentUser, SESSION_COOKIE_NAME } from '@/lib/auth';
import { ensureDatabaseSeeded } from '@/lib/seed-init';

export async function GET() {
  await ensureDatabaseSeeded();
  const user = await getCurrentUser();
  if (!user) {
    const res = NextResponse.json({ user: null }, { status: 401 });
    // Clear stale/orphaned session cookie so middleware never deadlocks when DB user no longer exists
    res.cookies.delete(SESSION_COOKIE_NAME);
    return res;
  }
  return NextResponse.json({ user });
}
