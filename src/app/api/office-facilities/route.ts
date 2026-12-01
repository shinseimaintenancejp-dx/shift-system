import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { canManagePortal, requireOfficeAccess } from '@/lib/office/auth-guard';
import { FACILITY_CATEGORIES } from '@/lib/office/constants';

const VALID_FAC_CATEGORIES = new Set<string>(FACILITY_CATEGORIES);

export async function GET() {
  const { errorResponse } = await requireOfficeAccess();
  if (errorResponse) return errorResponse;

  const facilities = await prisma.officeFacility.findMany({
    where: { isActive: true },
    orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
  });

  return NextResponse.json({ facilities });
}

export async function POST(req: Request) {
  try {
    const { user, errorResponse } = await requireOfficeAccess();
    if (errorResponse) return errorResponse;

    if (!canManagePortal(user)) {
      return NextResponse.json(
        { error: '施設設定の変更はポータル管理者または最高管理者のみ実行可能です。' },
        { status: 403 }
      );
    }

    const body = (await req.json()) as {
      name?: string;
      category?: string;
      description?: string;
    };

    const name = (body.name || '').trim();
    const category =
      body.category && VALID_FAC_CATEGORIES.has(body.category)
        ? body.category
        : '会議室';
    const description = (body.description || '').trim().slice(0, 200);

    if (!name || name.length > 40) {
      return NextResponse.json(
        { error: '施設名は1〜40文字で入力してください。' },
        { status: 400 }
      );
    }

    const existing = await prisma.officeFacility.findUnique({
      where: { name },
    });
    if (existing) {
      if (existing.isActive) {
        return NextResponse.json(
          { error: `施設「${name}」は既に登録されています。` },
          { status: 400 }
        );
      }
      const reactivated = await prisma.officeFacility.update({
        where: { id: existing.id },
        data: { isActive: true, category, description },
      });
      return NextResponse.json({ facility: reactivated });
    }

    const count = await prisma.officeFacility.count();
    const created = await prisma.officeFacility.create({
      data: {
        name,
        category,
        description,
        displayOrder: count + 1,
        isActive: true,
      },
    });

    return NextResponse.json({ facility: created });
  } catch (err) {
    console.error('Create facility error:', err);
    return NextResponse.json(
      { error: '施設の追加中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const { user, errorResponse } = await requireOfficeAccess();
    if (errorResponse) return errorResponse;

    if (!canManagePortal(user)) {
      return NextResponse.json(
        { error: '施設設定の変更はポータル管理者または最高管理者のみ実行可能です。' },
        { status: 403 }
      );
    }

    const body = (await req.json()) as {
      id?: string;
      name?: string;
      category?: string;
      description?: string;
    };

    if (!body.id) {
      return NextResponse.json(
        { error: '対象の施設IDが指定されていません。' },
        { status: 400 }
      );
    }

    const existing = await prisma.officeFacility.findUnique({
      where: { id: body.id },
    });
    if (!existing) {
      return NextResponse.json(
        { error: '対象の施設が見つかりません。' },
        { status: 404 }
      );
    }

    const nextName =
      typeof body.name === 'string' ? body.name.trim() : existing.name;
    if (!nextName || nextName.length > 40) {
      return NextResponse.json(
        { error: '施設名は1〜40文字で入力してください。' },
        { status: 400 }
      );
    }
    if (nextName !== existing.name) {
      const collision = await prisma.officeFacility.findUnique({
        where: { name: nextName },
      });
      if (collision && collision.id !== existing.id) {
        return NextResponse.json(
          { error: `施設「${nextName}」は既に登録されています。` },
          { status: 400 }
        );
      }
    }

    const updated = await prisma.officeFacility.update({
      where: { id: existing.id },
      data: {
        name: nextName,
        category:
          body.category && VALID_FAC_CATEGORIES.has(body.category)
            ? body.category
            : existing.category,
        description:
          typeof body.description === 'string'
            ? body.description.trim().slice(0, 200)
            : existing.description,
      },
    });

    return NextResponse.json({ facility: updated });
  } catch (err) {
    console.error('Update facility error:', err);
    return NextResponse.json(
      { error: '施設の更新中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const { user, errorResponse } = await requireOfficeAccess();
    if (errorResponse) return errorResponse;

    if (!canManagePortal(user)) {
      return NextResponse.json(
        { error: '施設設定の削除はポータル管理者または最高管理者のみ実行可能です。' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    if (!id) {
      return NextResponse.json(
        { error: '対象の施設IDが指定されていません。' },
        { status: 400 }
      );
    }

    const existing = await prisma.officeFacility.findUnique({
      where: { id },
      include: { _count: { select: { eventLinks: true } } },
    });
    if (!existing) {
      return NextResponse.json(
        { error: '対象の施設が見つかりません。' },
        { status: 404 }
      );
    }

    if (existing._count.eventLinks > 0) {
      // P1-5: Soft-archive facilities that are referenced by existing events so historical room info is preserved
      await prisma.officeFacility.update({
        where: { id },
        data: { isActive: false },
      });
    } else {
      await prisma.officeFacility.delete({ where: { id } });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Delete facility error:', err);
    return NextResponse.json(
      { error: '施設の削除中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}
