import { NextResponse } from 'next/server';
import { prisma, ensureWalMode } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await ensureWalMode();
    await prisma.$queryRawUnsafe('SELECT 1;');
    return NextResponse.json({ status: 'ok', db: 'connected' }, { status: 200 });
  } catch (error) {
    console.error('Healthcheck failed:', error);
    return NextResponse.json({ status: 'error', db: 'disconnected' }, { status: 503 });
  }
}
