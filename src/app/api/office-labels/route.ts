import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { canManagePortal, requireOfficeAccess } from '@/lib/office/auth-guard';
import {
  OFFICE_LABEL_PALETTE,
  pickNextAutoLabelColorKey,
} from '@/lib/office/constants';

const VALID_COLOR_KEYS = new Set<string>(OFFICE_LABEL_PALETTE.map((p) => p.key));

export async function GET() {
  const { errorResponse } = await requireOfficeAccess();
  if (errorResponse) return errorResponse;

  const labels = await prisma.officeEventLabel.findMany({
    where: { isActive: true },
    include: {
      _count: { select: { events: true } },
    },
    orderBy: [{ displayOrder: 'asc' }, { createdAt: 'asc' }],
  });

  const suggestedNextColorKey = pickNextAutoLabelColorKey(
    labels.map((l) => l.colorKey)
  );

  return NextResponse.json({
    labels: labels.map((l) => ({
      id: l.id,
      name: l.name,
      colorKey: l.colorKey,
      displayOrder: l.displayOrder,
      eventCount: l._count.events,
    })),
    suggestedNextColorKey,
  });
}

export async function POST(req: Request) {
  try {
    const { user, errorResponse } = await requireOfficeAccess();
    if (errorResponse) return errorResponse;

    if (!canManagePortal(user)) {
      return NextResponse.json(
        { error: 'ラベル設定の変更はポータル管理者または最高管理者のみ実行可能です。' },
        { status: 403 }
      );
    }

    const body = (await req.json()) as {
      name?: string;
      colorKey?: string;
    };

    const name = (body.name || '').trim();
    if (!name || name.length > 20) {
      return NextResponse.json(
        { error: 'ラベル名は1〜20文字で入力してください。' },
        { status: 400 }
      );
    }

    const allExisting = await prisma.officeEventLabel.findMany({
      orderBy: [{ displayOrder: 'asc' }, { createdAt: 'asc' }],
    });

    const activeLabels = allExisting.filter((l) => l.isActive);
    const chosenColorKey =
      body.colorKey && VALID_COLOR_KEYS.has(body.colorKey)
        ? body.colorKey
        : pickNextAutoLabelColorKey(activeLabels.map((l) => l.colorKey));

    const duplicate = allExisting.find((l) => l.name === name);
    if (duplicate) {
      if (duplicate.isActive) {
        return NextResponse.json(
          { error: `ラベル「${name}」は既に登録されています。` },
          { status: 400 }
        );
      }
      const reactivated = await prisma.officeEventLabel.update({
        where: { id: duplicate.id },
        data: {
          isActive: true,
          colorKey: chosenColorKey,
          displayOrder: activeLabels.length + 1,
        },
      });
      return NextResponse.json({ label: reactivated });
    }

    const maxOrder = activeLabels.reduce(
      (acc, cur) => Math.max(acc, cur.displayOrder),
      0
    );

    const created = await prisma.officeEventLabel.create({
      data: {
        name,
        colorKey: chosenColorKey,
        displayOrder: maxOrder + 1,
        isActive: true,
      },
    });

    return NextResponse.json({ label: created });
  } catch (err) {
    console.error('Create office label error:', err);
    return NextResponse.json(
      { error: '予定ラベルの追加中にエラーが発生しました。' },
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
        { error: 'ラベル設定の変更はポータル管理者または最高管理者のみ実行可能です。' },
        { status: 403 }
      );
    }

    const body = (await req.json()) as {
      id?: string;
      name?: string;
      colorKey?: string;
      displayOrder?: number;
    };

    if (!body.id) {
      return NextResponse.json(
        { error: '対象ラベルIDが指定されていません。' },
        { status: 400 }
      );
    }

    const existing = await prisma.officeEventLabel.findUnique({
      where: { id: body.id },
    });
    if (!existing) {
      return NextResponse.json(
        { error: '対象のラベルが見つかりません。' },
        { status: 404 }
      );
    }

    const nextName =
      typeof body.name === 'string' ? body.name.trim() : existing.name;
    if (!nextName || nextName.length > 20) {
      return NextResponse.json(
        { error: 'ラベル名は1〜20文字で入力してください。' },
        { status: 400 }
      );
    }

    if (nextName !== existing.name) {
      const collision = await prisma.officeEventLabel.findUnique({
        where: { name: nextName },
      });
      if (collision && collision.id !== existing.id) {
        return NextResponse.json(
          { error: `ラベル「${nextName}」は既に存在します。` },
          { status: 400 }
        );
      }
    }

    const nextColor =
      body.colorKey && VALID_COLOR_KEYS.has(body.colorKey)
        ? body.colorKey
        : existing.colorKey;

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.officeEventLabel.update({
        where: { id: existing.id },
        data: {
          name: nextName,
          colorKey: nextColor,
          ...(typeof body.displayOrder === 'number'
            ? { displayOrder: body.displayOrder }
            : {}),
        },
      });

      await tx.officeEvent.updateMany({
        where: { labelId: existing.id },
        data: {
          labelSnapshotName: nextName,
          labelSnapshotColor: nextColor,
        },
      });

      return row;
    });

    return NextResponse.json({ label: updated });
  } catch (err) {
    console.error('Update office label error:', err);
    return NextResponse.json(
      { error: '予定ラベルの更新中にエラーが発生しました。' },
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
        { error: 'ラベル設定の削除はポータル管理者または最高管理者のみ実行可能です。' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    const confirmInUse = searchParams.get('confirmInUse') === 'true';
    if (!id) {
      return NextResponse.json(
        { error: '対象ラベルIDが指定されていません。' },
        { status: 400 }
      );
    }

    const existing = await prisma.officeEventLabel.findUnique({
      where: { id },
      include: { _count: { select: { events: true } } },
    });
    if (!existing) {
      return NextResponse.json(
        { error: '対象のラベルが見つかりません。' },
        { status: 404 }
      );
    }

    if (existing._count.events > 0 && !confirmInUse) {
      return NextResponse.json({
        warning: true,
        eventCount: existing._count.events,
        message: `ラベル「${existing.name}」は現在 ${existing._count.events} 件の予定で使用されています。削除しても予定自体は残りますが、削除してよろしいですか？`,
      });
    }

    if (existing._count.events > 0) {
      // P1-5: Soft-archive in-use labels so historical events retain their relation & reactivation works cleanly
      await prisma.officeEventLabel.update({
        where: { id },
        data: { isActive: false },
      });
    } else {
      await prisma.officeEventLabel.delete({ where: { id } });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Delete office label error:', err);
    return NextResponse.json(
      { error: '予定ラベルの削除中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}
