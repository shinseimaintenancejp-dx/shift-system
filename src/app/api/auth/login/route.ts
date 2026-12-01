import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import {
  normalizeEmployeeCode,
  normalizeLoginNameKey,
  normalizeSystemAccountLoginId,
} from '@/lib/employee-code';
import { ensureDatabaseSeeded } from '@/lib/seed-init';
import {
  buildSessionUserFromDbUser,
  createSessionToken,
  SESSION_COOKIE_NAME,
} from '@/lib/auth';

export async function POST(req: Request) {
  try {
    await ensureDatabaseSeeded();

    const body = (await req.json()) as {
      loginId?: string;
      identifier?: string;
      password?: string;
    };
    const rawLoginId = (body.identifier || body.loginId || '').trim();
    const password = body.password || '';

    if (!rawLoginId || !password) {
      return NextResponse.json(
        { error: 'ログイン名・IDとパスワードを入力してください。' },
        { status: 400 }
      );
    }

    const nameKey = normalizeLoginNameKey(rawLoginId);
    const normalizedCode =
      normalizeEmployeeCode(rawLoginId) ??
      normalizeSystemAccountLoginId(rawLoginId);
    const user =
      (nameKey
        ? await prisma.user.findFirst({
            where: { loginNameKey: nameKey },
            include: { modulePermissions: true },
          })
        : null) ??
      (normalizedCode
        ? await prisma.user.findUnique({
            where: { loginId: normalizedCode },
            include: { modulePermissions: true },
          })
        : null) ??
      (await prisma.user.findUnique({
        where: { loginId: rawLoginId },
        include: { modulePermissions: true },
      }));

    if (!user || !user.isActive) {
      return NextResponse.json(
        { error: 'ログイン名（ID）またはパスワードが正しくありません。' },
        { status: 401 }
      );
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      return NextResponse.json(
        { error: 'ログイン名（ID）またはパスワードが正しくありません。' },
        { status: 401 }
      );
    }

    const sessionUser = buildSessionUserFromDbUser(user);
    const token = await createSessionToken(sessionUser);

    const res = NextResponse.json({
      user: sessionUser,
      mustChangePassword: user.mustChangePassword,
      defaultLandingPath: sessionUser.defaultLandingPath || '/',
    });

    const forwardedProto = req.headers.get('x-forwarded-proto');
    const isSecureCookie =
      forwardedProto === 'https' || process.env.COOKIE_SECURE === 'true';

    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      path: '/',
      sameSite: 'lax',
      secure: isSecureCookie,
      maxAge: 60 * 60 * 24 * 7,
    });

    return res;
  } catch (err) {
    console.error('Login error:', err);
    return NextResponse.json(
      { error: 'ログイン処理中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}
