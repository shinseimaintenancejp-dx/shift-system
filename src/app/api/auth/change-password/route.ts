import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import {
  buildSessionUserFromDbUser,
  createSessionToken,
  getCurrentUser,
  SESSION_COOKIE_NAME,
} from '@/lib/auth';

export async function POST(req: Request) {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return NextResponse.json(
        { error: 'ログインセッションが無効です。再度ログインしてください。' },
        { status: 401 }
      );
    }

    const body = (await req.json()) as {
      currentPassword?: string;
      newPassword?: string;
    };
    const currentPassword = body.currentPassword || '';
    const newPassword = (body.newPassword || '').trim();

    if (!newPassword || newPassword.length < 6) {
      return NextResponse.json(
        { error: '新しいパスワードは6文字以上で入力してください。' },
        { status: 400 }
      );
    }

    const dbUser = await prisma.user.findUnique({
      where: { id: currentUser.id },
    });

    if (!dbUser) {
      return NextResponse.json(
        { error: 'ユーザーが見つかりません。' },
        { status: 404 }
      );
    }

    if (currentPassword) {
      const isMatch = await bcrypt.compare(currentPassword, dbUser.passwordHash);
      if (!isMatch) {
        return NextResponse.json(
          { error: '現在のパスワードが正しくありません。' },
          { status: 400 }
        );
      }
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    const updated = await prisma.user.update({
      where: { id: dbUser.id },
      data: {
        passwordHash: newHash,
        initialPassword: null,
        mustChangePassword: false,
      },
      include: { modulePermissions: true },
    });

    const newSessionUser = buildSessionUserFromDbUser(updated);
    const token = await createSessionToken(newSessionUser);

    const res = NextResponse.json({
      ok: true,
      user: newSessionUser,
      defaultLandingPath: newSessionUser.defaultLandingPath || '/',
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
    console.error('Change password error:', err);
    return NextResponse.json(
      { error: 'パスワード変更中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}
