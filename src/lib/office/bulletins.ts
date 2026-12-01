import { prisma } from '@/lib/prisma';

export async function fetchSerializedBulletinsForUser(userId: string) {
  const rows = await prisma.officeBulletin.findMany({
    include: {
      reads: {
        where: { userId },
        select: { readAt: true },
      },
    },
    orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }],
    take: 100,
  });

  return rows.map((b) => {
    const readEntry = b.reads[0];
    const isUnread =
      !readEntry || readEntry.readAt.getTime() < b.updatedAt.getTime();
    return {
      id: b.id,
      title: b.title,
      content: b.content,
      contentFormat: b.contentFormat,
      richContentJson: b.richContentJson,
      category: b.category,
      isPinned: b.isPinned,
      isUnread,
      authorId: b.authorId,
      authorName: b.authorName,
      updatedByName: b.updatedByName,
      createdAt: b.createdAt,
      updatedAt: b.updatedAt,
    };
  });
}
