import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import {
  normalizeEmployeeCode,
  normalizeSystemAccountLoginId,
} from '@/lib/employee-code';
import { ensureDatabaseSeeded } from '@/lib/seed-init';
import {
  computeEffectiveCanEditSchedule,
  createSessionToken,
  SESSION_COOKIE_NAME,
  UserRole,
} from '@/lib/auth';

export async function POST(req: Request) {
  try {
    await ensureDatabaseSeeded();

    const body = (await req.json()) as {
      loginId?: string;
      password?: string;
    };
    const rawLoginId = (body.loginId || '').trim();
    const password = body.password || '';

    if (!rawLoginId || !password) {
      return NextResponse.json(
        { error: 'ログインIDとパスワードを入力してください。' },
        { status: 400 }
      );
    }

    const normalizedCode =
      normalizeEmployeeCode(rawLoginId) ??
      normalizeSystemAccountLoginId(rawLoginId);
    const user =
      (normalizedCode
        ? await prisma.user.findUnique({ where: { loginId: normalizedCode } })
        : null) ??
      (await prisma.user.findUnique({
        where: { loginId: rawLoginId },
      }));

    if (!user || !user.isActive) {
      return NextResponse.json(
        { error: 'ログインIDまたはパスワードが正しくありません。' },
        { status: 401 }
      );
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      return NextResponse.json(
        { error: 'ログインIDまたはパスワードが正しくありません。' },
        { status: 401 }
      );
    }

    const normalizedRole: UserRole =
      user.role === 'VIEWER' && user.canEditSchedule
        ? 'LEADER'
        : (user.role as UserRole);

    const sessionUser = {
      id: user.id,
      loginId: user.loginId,
      name: user.name,
      role: normalizedRole,
      canEditSchedule: computeEffectiveCanEditSchedule(
        normalizedRole,
        user.canEditSchedule
      ),
      mustChangePassword: user.mustChangePassword,
      employeeId: user.employeeId,
    };

    const token = await createSessionToken(sessionUser);
    const res = NextResponse.json({
      user: sessionUser,
      mustChangePassword: user.mustChangePassword,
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
