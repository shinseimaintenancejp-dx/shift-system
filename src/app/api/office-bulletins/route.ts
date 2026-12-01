import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  canEditAllPortal,
  canManagePortal,
  requireOfficeAccess,
} from '@/lib/office/auth-guard';
import { BULLETIN_CATEGORIES } from '@/lib/office/constants';
import { fetchSerializedBulletinsForUser } from '@/lib/office/bulletins';
import {
  richDocToPlainText,
  sanitizeAndValidateRichDoc,
} from '@/lib/office/rich-text';

const VALID_CATEGORIES = new Set<string>(BULLETIN_CATEGORIES.map((c) => c.key));

function resolveBulletinContentPayload(body: {
  content?: string;
  contentFormat?: string;
  richDoc?: unknown;
}): {
  content: string;
  contentFormat: 'RICH' | 'PLAIN';
  richContentJson: string;
  error?: string;
} {
  const format = body.contentFormat === 'RICH' ? 'RICH' : 'PLAIN';

  if (format === 'RICH') {
    const validDoc = sanitizeAndValidateRichDoc(body.richDoc);
    if (!validDoc) {
      return {
        content: '',
        contentFormat: 'RICH',
        richContentJson: '',
        error: '書式データの形式が正しくありません。',
      };
    }
    const plain = richDocToPlainText(validDoc);
    const hasMeaningfulBlock =
      plain.length > 0 || validDoc.blocks.some((b) => b.type === 'hr');
    if (!hasMeaningfulBlock) {
      return {
        content: '',
        contentFormat: 'RICH',
        richContentJson: '',
        error: '本文を入力してください。',
      };
    }
    if (plain.length > 5000) {
      return {
        content: '',
        contentFormat: 'RICH',
        richContentJson: '',
        error: '本文は5000文字以内で入力してください。',
      };
    }
    return {
      content: plain || '（書式コンテンツ）',
      contentFormat: 'RICH',
      richContentJson: JSON.stringify(validDoc),
    };
  }

  const content = (body.content || '').trim();
  if (!content) {
    return {
      content: '',
      contentFormat: 'PLAIN',
      richContentJson: '',
      error: '本文を入力してください。',
    };
  }
  if (content.length > 5000) {
    return {
      content: '',
      contentFormat: 'PLAIN',
      richContentJson: '',
      error: '本文は5000文字以内で入力してください。',
    };
  }
  return {
    content,
    contentFormat: 'PLAIN',
    richContentJson: '',
  };
}

export async function GET() {
  const { user, errorResponse } = await requireOfficeAccess();
  if (errorResponse) return errorResponse;

  const bulletins = await fetchSerializedBulletinsForUser(user.id);
  return NextResponse.json({ bulletins });
}

export async function POST(req: Request) {
  try {
    const { user, errorResponse } = await requireOfficeAccess();
    if (errorResponse) return errorResponse;

    const body = (await req.json()) as {
      action?: 'mark_read' | 'mark_all_read';
      id?: string;
      title?: string;
      content?: string;
      contentFormat?: string;
      richDoc?: unknown;
      category?: string;
      isPinned?: boolean;
    };

    // Lightweight per-user read tracking (allowed for ANY portal user including SELF)
    if (body.action === 'mark_read') {
      const targetId = (body.id || '').trim();
      if (!targetId) {
        return NextResponse.json(
          { error: '掲示IDが指定されていません。' },
          { status: 400 }
        );
      }
      const exists = await prisma.officeBulletin.findUnique({
        where: { id: targetId },
        select: { id: true, updatedAt: true },
      });
      if (!exists) {
        return NextResponse.json({ ok: true });
      }
      const readTime = new Date(
        Math.max(Date.now(), exists.updatedAt.getTime() + 500)
      );
      await prisma.officeBulletinRead.upsert({
        where: {
          bulletinId_userId: { bulletinId: targetId, userId: user.id },
        },
        update: { readAt: readTime },
        create: {
          bulletinId: targetId,
          userId: user.id,
          readAt: readTime,
        },
      });
      return NextResponse.json({ ok: true });
    }

    if (body.action === 'mark_all_read') {
      const allBulletins = await prisma.officeBulletin.findMany({
        select: { id: true, updatedAt: true },
        take: 200,
      });
      if (allBulletins.length > 0) {
        await prisma.$transaction(
          allBulletins.map((b) => {
            const readTime = new Date(
              Math.max(Date.now(), b.updatedAt.getTime() + 500)
            );
            return prisma.officeBulletinRead.upsert({
              where: {
                bulletinId_userId: { bulletinId: b.id, userId: user.id },
              },
              update: { readAt: readTime },
              create: {
                bulletinId: b.id,
                userId: user.id,
                readAt: readTime,
              },
            });
          })
        );
      }
      return NextResponse.json({ ok: true });
    }

    if (!canEditAllPortal(user)) {
      return NextResponse.json(
        { error: '掲示板への新規投稿権限がありません。' },
        { status: 403 }
      );
    }

    const title = (body.title || '').trim();
    const category =
      body.category && VALID_CATEGORIES.has(body.category)
        ? body.category
        : '社内連絡';
    const isPinned = Boolean(body.isPinned);

    if (!title) {
      return NextResponse.json(
        { error: '件名を入力してください。' },
        { status: 400 }
      );
    }
    if (title.length > 120) {
      return NextResponse.json(
        { error: '件名は120文字以内で入力してください。' },
        { status: 400 }
      );
    }

    const resolved = resolveBulletinContentPayload(body);
    if (resolved.error) {
      return NextResponse.json({ error: resolved.error }, { status: 400 });
    }

    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.officeBulletin.create({
        data: {
          title,
          content: resolved.content,
          contentFormat: resolved.contentFormat,
          richContentJson: resolved.richContentJson,
          category,
          isPinned,
          authorId: user.id,
          authorName: user.name,
          updatedByName: user.name,
        },
      });
      await tx.officeBulletinRead.upsert({
        where: {
          bulletinId_userId: { bulletinId: row.id, userId: user.id },
        },
        update: { readAt: new Date(row.updatedAt.getTime() + 500) },
        create: {
          bulletinId: row.id,
          userId: user.id,
          readAt: new Date(row.updatedAt.getTime() + 500),
        },
      });
      return row;
    });

    return NextResponse.json({
      bulletin: { ...created, isUnread: false },
    });
  } catch (err) {
    console.error('Create bulletin error:', err);
    return NextResponse.json(
      { error: '掲示の投稿中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const { user, errorResponse } = await requireOfficeAccess();
    if (errorResponse) return errorResponse;

    const body = (await req.json()) as {
      id?: string;
      title?: string;
      content?: string;
      contentFormat?: string;
      richDoc?: unknown;
      category?: string;
      isPinned?: boolean;
      expectedUpdatedAt?: string;
    };

    if (!body.id) {
      return NextResponse.json(
        { error: '対象の掲示IDが指定されていません。' },
        { status: 400 }
      );
    }

    const existing = await prisma.officeBulletin.findUnique({
      where: { id: body.id },
    });
    if (!existing) {
      return NextResponse.json(
        { error: '対象の掲示が見つかりません。' },
        { status: 404 }
      );
    }

    const isAuthor = existing.authorId === user.id;
    if (
      !canManagePortal(user) &&
      !(canEditAllPortal(user) && isAuthor)
    ) {
      return NextResponse.json(
        {
          error:
            'この掲示を編集する権限がありません（投稿者本人またはポータル管理者のみ編集可）。',
        },
        { status: 403 }
      );
    }

    if (
      body.expectedUpdatedAt &&
      existing.updatedAt.toISOString() !== body.expectedUpdatedAt
    ) {
      return NextResponse.json(
        {
          error: '他のユーザーが先に更新しました。再読み込みしてください。',
        },
        { status: 409 }
      );
    }

    const updateData: {
      title?: string;
      content?: string;
      contentFormat?: string;
      richContentJson?: string;
      category?: string;
      isPinned?: boolean;
      updatedByName: string;
    } = {
      updatedByName: user.name,
    };

    if (typeof body.title === 'string') {
      const t = body.title.trim();
      if (!t || t.length > 120) {
        return NextResponse.json(
          { error: '件名は1〜120文字で入力してください。' },
          { status: 400 }
        );
      }
      updateData.title = t;
    }

    if (
      body.content !== undefined ||
      body.contentFormat !== undefined ||
      body.richDoc !== undefined
    ) {
      const resolved = resolveBulletinContentPayload(body);
      if (resolved.error) {
        return NextResponse.json({ error: resolved.error }, { status: 400 });
      }
      updateData.content = resolved.content;
      updateData.contentFormat = resolved.contentFormat;
      updateData.richContentJson = resolved.richContentJson;
    }

    if (
      typeof body.category === 'string' &&
      VALID_CATEGORIES.has(body.category)
    ) {
      updateData.category = body.category;
    }
    if (typeof body.isPinned === 'boolean') {
      updateData.isPinned = body.isPinned;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.officeBulletin.update({
        where: { id: body.id },
        data: updateData,
      });
      await tx.officeBulletinRead.upsert({
        where: {
          bulletinId_userId: { bulletinId: row.id, userId: user.id },
        },
        update: { readAt: new Date(row.updatedAt.getTime() + 500) },
        create: {
          bulletinId: row.id,
          userId: user.id,
          readAt: new Date(row.updatedAt.getTime() + 500),
        },
      });
      return row;
    });

    return NextResponse.json({
      bulletin: { ...updated, isUnread: false },
    });
  } catch (err) {
    console.error('Update bulletin error:', err);
    return NextResponse.json(
      { error: '掲示の更新中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const { user, errorResponse } = await requireOfficeAccess();
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    if (!id) {
      return NextResponse.json(
        { error: '対象の掲示IDが指定されていません。' },
        { status: 400 }
      );
    }

    const existing = await prisma.officeBulletin.findUnique({
      where: { id },
    });
    if (!existing) {
      return NextResponse.json(
        { error: '対象の掲示が見つかりません。' },
        { status: 404 }
      );
    }

    const isAuthor = existing.authorId === user.id;
    if (
      !canManagePortal(user) &&
      !(canEditAllPortal(user) && isAuthor)
    ) {
      return NextResponse.json(
        { error: 'この掲示を削除する権限がありません。' },
        { status: 403 }
      );
    }

    await prisma.officeBulletin.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Delete bulletin error:', err);
    return NextResponse.json(
      { error: '掲示の削除中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}
