import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getJapaneseHolidaysMap } from '@/lib/japanese-holidays';
import {
  canEditAllPortal,
  canLookupGenbaInPortal,
  isSuperAdmin,
  requireOfficeAccess,
} from '@/lib/office/auth-guard';
import {
  resolveModularStateFromDbUser,
  resolveUserSummaryBadge,
} from '@/lib/permissions/registry';
import { withOfficeWriteLock } from '@/lib/office/mutex';
import { fetchSerializedBulletinsForUser } from '@/lib/office/bulletins';

const PORTAL_MEMBER_WHERE: Prisma.UserWhereInput = {
  isActive: true,
  OR: [
    { systemRole: 'SUPER_ADMIN' },
    { role: 'SUPER_ADMIN' },
    {
      modulePermissions: {
        some: {
          moduleKey: 'portal',
          level: { in: ['SELF', 'ALL', 'MANAGE'] },
        },
      },
    },
    {
      modulePermissions: { none: { moduleKey: 'portal' } },
      officeScheduleLevel: { in: ['SELF', 'ALL', 'MANAGE'] },
    },
  ],
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function isValidDateStr(s: unknown): s is string {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() + 1 === m &&
    dt.getUTCDate() === d
  );
}

function normalizeTimeStr(s: unknown): string | null {
  if (s === null || s === undefined || s === '') return null;
  if (typeof s !== 'string') return null;
  const trimmed = s.trim();
  if (!trimmed) return null;
  return TIME_RE.test(trimmed) ? trimmed : '__INVALID__';
}

function timeToMinutes(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

/**
 * Checks whether two events overlap in date AND time.
 * - If an event has no startTime, treat it as covering the whole day (00:00..24:00) for facility reservation safety,
 *   and for attendee check treat untimed events as non-blocking unless both have times or facility is checked.
 */
function eventsTimeOverlap(
  aStart: string | null,
  aEnd: string | null,
  bStart: string | null,
  bEnd: string | null,
  strictUntimed: boolean
): boolean {
  if (!aStart || !bStart) {
    return strictUntimed;
  }
  const aS = timeToMinutes(aStart);
  const aE = aEnd ? timeToMinutes(aEnd) : aS + 60;
  const bS = timeToMinutes(bStart);
  const bE = bEnd ? timeToMinutes(bEnd) : bS + 60;
  return aS < bE && bS < aE;
}

function formatTimeRangeLabel(startTime: string | null, endTime: string | null): string {
  if (!startTime) return '終日・時刻指定なし';
  if (!endTime) return `${startTime}〜`;
  return `${startTime}〜${endTime}`;
}

interface TargetInterval {
  date: string;
  endDate: string;
}

async function detectConflicts(
  db: Prisma.TransactionClient | typeof prisma,
  params: {
    intervals: TargetInterval[];
    startTime: string | null;
    endTime: string | null;
    attendeeUserIds: string[];
    facilityIds: string[];
    excludeEventIds?: string[];
    viewerUserId: string;
    viewerIsSuperAdmin: boolean;
  }
) {
  const {
    intervals,
    startTime,
    endTime,
    attendeeUserIds,
    facilityIds,
    excludeEventIds = [],
    viewerUserId,
    viewerIsSuperAdmin,
  } = params;

  if (
    intervals.length === 0 ||
    (attendeeUserIds.length === 0 && facilityIds.length === 0)
  ) {
    return { facilityConflicts: [], attendeeConflicts: [] };
  }

  const minDate = intervals.reduce(
    (min, cur) => (cur.date < min ? cur.date : min),
    intervals[0].date
  );
  const maxDate = intervals.reduce(
    (max, cur) => (cur.endDate > max ? cur.endDate : max),
    intervals[0].endDate
  );

  const candidates = await db.officeEvent.findMany({
    where: {
      date: { lte: maxDate },
      endDate: { gte: minDate },
      attendees: { some: {} }, // P0-4 safeguard: never let 0-attendee orphan events block rooms
      ...(excludeEventIds.length > 0
        ? { id: { notIn: excludeEventIds } }
        : {}),
    },
    include: {
      attendees: {
        include: {
          user: { select: { id: true, name: true } },
        },
      },
      facilities: {
        include: {
          facility: { select: { id: true, name: true } },
        },
      },
    },
  });

  const facilityIdSet = new Set(facilityIds);
  const attendeeIdSet = new Set(attendeeUserIds);

  const facilityConflicts: Array<{
    facilityId: string;
    facilityName: string;
    dateSummary: string;
    timeRange: string;
    eventTitle: string;
  }> = [];

  const attendeeConflicts: Array<{
    userId: string;
    userName: string;
    dateSummary: string;
    timeRange: string;
    eventTitle: string;
  }> = [];

  for (const ev of candidates) {
    const matchingInterval = intervals.find(
      (iv) => ev.date <= iv.endDate && ev.endDate >= iv.date
    );
    if (!matchingInterval) continue;

    const canSeePrivate =
      ev.isPublic ||
      viewerIsSuperAdmin ||
      ev.createdById === viewerUserId ||
      ev.attendees.some((a) => a.userId === viewerUserId);

    const safeTitle = canSeePrivate
      ? ev.title || ev.labelSnapshotName || '予定あり'
      : '予定あり（非公開）';
    const dateSummary =
      ev.date === ev.endDate ? ev.date : `${ev.date}〜${ev.endDate}`;
    const timeLabel = formatTimeRangeLabel(ev.startTime, ev.endTime);

    // 1. Facility overlap (strict even when untimed)
    if (
      facilityIdSet.size > 0 &&
      eventsTimeOverlap(startTime, endTime, ev.startTime, ev.endTime, true)
    ) {
      for (const ef of ev.facilities) {
        if (facilityIdSet.has(ef.facilityId)) {
          facilityConflicts.push({
            facilityId: ef.facilityId,
            facilityName: ef.facility.name,
            dateSummary,
            timeRange: timeLabel,
            eventTitle: safeTitle,
          });
        }
      }
    }

    // 2. Attendee overlap (advisory when both events have specific times)
    if (
      attendeeIdSet.size > 0 &&
      eventsTimeOverlap(startTime, endTime, ev.startTime, ev.endTime, false)
    ) {
      for (const att of ev.attendees) {
        if (attendeeIdSet.has(att.userId)) {
          attendeeConflicts.push({
            userId: att.userId,
            userName: att.user.name,
            dateSummary,
            timeRange: timeLabel,
            eventTitle: safeTitle,
          });
        }
      }
    }
  }

  return { facilityConflicts, attendeeConflicts };
}

class FacilityConflictError extends Error {
  conflicts: Array<{
    facilityName: string;
    dateSummary: string;
    timeRange: string;
    eventTitle: string;
  }>;
  constructor(
    message: string,
    conflicts: Array<{
      facilityName: string;
      dateSummary: string;
      timeRange: string;
      eventTitle: string;
    }>
  ) {
    super(message);
    this.conflicts = conflicts;
  }
}

class ConflictVersionError extends Error {
  constructor(message: string) {
    super(message);
  }
}

export async function GET(req: Request) {
  const { user, errorResponse } = await requireOfficeAccess();
  if (errorResponse) return errorResponse;

  const { searchParams } = new URL(req.url);
  const mode = searchParams.get('mode') || 'schedule';

  if (mode === 'logs') {
    const canEditAll = canEditAllPortal(user);
    const logs = await prisma.officeEventChangeLog.findMany({
      where: canEditAll ? undefined : { changedByUserId: user.id },
      orderBy: { createdAt: 'desc' },
      take: 60,
    });
    return NextResponse.json({ logs });
  }

  if (mode === 'genba_lookup') {
    // Strictly allow office/management staff (even shift=NONE) and shift>=VIEW_ALL, while blocking trainees
    if (!canLookupGenbaInPortal(user)) {
      return NextResponse.json(
        { error: '現場マスタを参照する権限がありません。' },
        { status: 403 }
      );
    }
    const q = (searchParams.get('q') || '').trim();
    const genbas = await prisma.genba.findMany({
      where: {
        isActive: true,
        ...(q
          ? {
              OR: [
                { name: { contains: q } },
                { genbaCode: { contains: q } },
                { address: { contains: q } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        genbaCode: true,
        name: true,
        address: true,
      },
      orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
      take: 80,
    });
    return NextResponse.json({ genbas });
  }

  const startDate = searchParams.get('startDate') || '';
  const endDate = searchParams.get('endDate') || '';
  const includeBulletins = searchParams.get('includeBulletins') === 'true';

  if (!isValidDateStr(startDate) || !isValidDateStr(endDate) || endDate < startDate) {
    return NextResponse.json(
      { error: '表示期間の指定が正しくありません。' },
      { status: 400 }
    );
  }

  const [rawMembers, labels, facilities, rawEvents, holidays, bulletins] =
    await Promise.all([
      prisma.user.findMany({
        where: PORTAL_MEMBER_WHERE,
        include: {
          modulePermissions: true,
          employee: {
            select: {
              category: true,
            },
          },
        },
      }),
      prisma.officeEventLabel.findMany({
        where: { isActive: true },
        orderBy: [{ displayOrder: 'asc' }, { createdAt: 'asc' }],
      }),
      prisma.officeFacility.findMany({
        where: { isActive: true },
        orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
      }),
      prisma.officeEvent.findMany({
        where: {
          date: { lte: endDate },
          endDate: { gte: startDate },
        },
        include: {
          label: true,
          attendees: {
            include: {
              user: {
                select: {
                  id: true,
                  loginId: true,
                  name: true,
                },
              },
            },
            orderBy: { displayOrder: 'asc' },
          },
          facilities: {
            include: {
              facility: {
                select: {
                  id: true,
                  name: true,
                  category: true,
                },
              },
            },
          },
        },
        orderBy: [{ date: 'asc' }, { startTime: 'asc' }, { createdAt: 'asc' }],
      }),
      getJapaneseHolidaysMap(startDate, endDate),
      includeBulletins
        ? fetchSerializedBulletinsForUser(user.id)
        : Promise.resolve(undefined),
    ]);

  // Sort: Logged-in user ALWAYS on Row 1, followed by others ascending by loginId
  const formattedUsers = rawMembers.map((m) => {
    const modular = resolveModularStateFromDbUser(m);
    const summaryBadge = resolveUserSummaryBadge({
      systemRole: modular.systemRole,
      shift: modular.permissions.shift,
      portal: modular.permissions.portal,
      isShiftManager: modular.isShiftManager,
    });
    return {
      id: m.id,
      loginId: m.loginId,
      name: m.name,
      role: m.role,
      systemRole: modular.systemRole,
      isShiftManager: modular.isShiftManager,
      officeScheduleLevel: modular.permissions.portal,
      showInOfficeSchedule: modular.showInOfficeSchedule,
      employeeCategory: m.employee?.category || null,
      summaryBadge,
    };
  });

  formattedUsers.sort((a, b) => {
    if (a.id === user.id) return -1;
    if (b.id === user.id) return 1;
    return a.loginId.localeCompare(b.loginId, 'en');
  });

  const scheduleRows = formattedUsers.filter((m) => m.showInOfficeSchedule);

  const isSuper = isSuperAdmin(user);
  const canEditAll = canEditAllPortal(user);

  // Server-side redaction of private events (Review P0-4)
  const sanitizedEvents = rawEvents.map((ev) => {
    const isParticipant = ev.attendees.some((a) => a.userId === user.id);
    const isCreator = ev.createdById === user.id;
    const canViewDetails = ev.isPublic || isSuper || isCreator || isParticipant;

    const isOwnSolo =
      isCreator || (ev.attendees.length === 1 && isParticipant);
    const canEdit = canViewDetails && (canEditAll || isOwnSolo);
    const canLeave =
      canViewDetails && isParticipant && ev.attendees.length > 1;

    if (!canViewDetails) {
      return {
        id: ev.id,
        date: ev.date,
        endDate: ev.endDate,
        startTime: ev.startTime,
        endTime: ev.endTime,
        labelId: null,
        labelName: '非公開',
        labelColorKey: 'slate',
        title: '予定あり',
        companyInfo: '',
        genbaRefId: '',
        memo: '',
        isPublic: false,
        isRedacted: true,
        seriesGroupId: null,
        createdById: null,
        createdByName: '',
        updatedByName: '',
        updatedAt: ev.updatedAt.toISOString(),
        attendees: ev.attendees.map((a) => ({
          userId: a.userId,
          loginId: a.user.loginId,
          name: a.user.name,
        })),
        facilities: [],
        canEdit: false,
        canLeave: false,
      };
    }

    return {
      id: ev.id,
      date: ev.date,
      endDate: ev.endDate,
      startTime: ev.startTime,
      endTime: ev.endTime,
      labelId: ev.labelId,
      labelName: ev.label?.name || ev.labelSnapshotName || '',
      labelColorKey: ev.label?.colorKey || ev.labelSnapshotColor || 'slate',
      title: ev.title,
      companyInfo: ev.companyInfo,
      genbaRefId: ev.genbaRefId,
      memo: ev.memo,
      isPublic: ev.isPublic,
      isRedacted: false,
      seriesGroupId: ev.seriesGroupId,
      createdById: ev.createdById,
      createdByName: ev.createdByName,
      updatedByName: ev.updatedByName,
      updatedAt: ev.updatedAt.toISOString(),
      attendees: ev.attendees.map((a) => ({
        userId: a.userId,
        loginId: a.user.loginId,
        name: a.user.name,
      })),
      facilities: ev.facilities.map((f) => ({
        facilityId: f.facilityId,
        name: f.facility.name,
        category: f.facility.category,
      })),
      canEdit,
      canLeave,
    };
  });

  return NextResponse.json({
    members: scheduleRows,
    allCandidateUsers: formattedUsers,
    labels: labels.map((l) => ({
      id: l.id,
      name: l.name,
      colorKey: l.colorKey,
      displayOrder: l.displayOrder,
    })),
    facilities: facilities.map((f) => ({
      id: f.id,
      name: f.name,
      category: f.category,
      description: f.description,
    })),
    events: sanitizedEvents,
    holidays,
    ...(bulletins !== undefined ? { bulletins } : {}),
  });
}

function buildTargetIntervals(body: {
  dateMode?: string;
  date?: string;
  endDate?: string;
  dates?: string[];
}): { intervals: TargetInterval[]; error?: string } {
  const mode = body.dateMode || 'SINGLE';

  if (mode === 'MULTIPLE') {
    const rawDates = Array.isArray(body.dates) ? body.dates : [];
    const uniqueSorted = Array.from(new Set(rawDates)).sort();
    if (uniqueSorted.length === 0) {
      return { intervals: [], error: '登録する日付を1日以上選択してください。' };
    }
    if (uniqueSorted.length > 62) {
      return {
        intervals: [],
        error: '一括登録できる日数は最大62日分までです。',
      };
    }
    for (const d of uniqueSorted) {
      if (!isValidDateStr(d)) {
        return { intervals: [], error: '不正な日付形式が含まれています。' };
      }
    }
    return {
      intervals: uniqueSorted.map((d) => ({ date: d, endDate: d })),
    };
  }

  if (mode === 'SPAN') {
    const s = body.date || '';
    const e = body.endDate || s;
    if (!isValidDateStr(s) || !isValidDateStr(e)) {
      return { intervals: [], error: '開始日・終了日を正しく入力してください。' };
    }
    if (e < s) {
      return {
        intervals: [],
        error: '終了日は開始日以降の日付を指定してください。',
      };
    }
    const [sy, sm, sd] = s.split('-').map(Number);
    const [ey, em, ed] = e.split('-').map(Number);
    const diffDays =
      (Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) /
      (24 * 60 * 60 * 1000);
    if (diffDays > 62) {
      return {
        intervals: [],
        error: '期間予定は最大62日間以内で指定してください。',
      };
    }
    return { intervals: [{ date: s, endDate: e }] };
  }

  // SINGLE
  const d = body.date || '';
  if (!isValidDateStr(d)) {
    return { intervals: [], error: '日付を正しく指定してください。' };
  }
  return { intervals: [{ date: d, endDate: d }] };
}

export async function POST(req: Request) {
  try {
    const { user, errorResponse } = await requireOfficeAccess();
    if (errorResponse) return errorResponse;

    const body = (await req.json()) as {
      action?: string;
      dateMode?: 'SINGLE' | 'SPAN' | 'MULTIPLE';
      date?: string;
      endDate?: string;
      dates?: string[];
      startTime?: string | null;
      endTime?: string | null;
      labelId?: string | null;
      title?: string;
      companyInfo?: string;
      genbaRefId?: string;
      memo?: string;
      isPublic?: boolean;
      attendeeUserIds?: string[];
      facilityIds?: string[];
      excludeEventId?: string;
    };

    const startTime = normalizeTimeStr(body.startTime);
    const endTime = normalizeTimeStr(body.endTime);
    if (startTime === '__INVALID__' || endTime === '__INVALID__') {
      return NextResponse.json(
        { error: '時刻の形式が正しくありません。' },
        { status: 400 }
      );
    }
    if (!startTime && endTime) {
      return NextResponse.json(
        { error: '終了時刻を指定する場合は開始時刻も選択してください。' },
        { status: 400 }
      );
    }

    const { intervals, error: intervalErr } = buildTargetIntervals(body);
    if (intervalErr) {
      return NextResponse.json({ error: intervalErr }, { status: 400 });
    }

    // P0-3 + Q3: Enforce endTime >= startTime on ALL events (single-day, multi-date, and daily-repeating span)
    if (
      startTime &&
      endTime &&
      timeToMinutes(endTime) < timeToMinutes(startTime)
    ) {
      return NextResponse.json(
        {
          error: '終了時刻は開始時刻以降を指定してください。',
        },
        { status: 400 }
      );
    }

    const attendeeUserIds = Array.from(
      new Set(
        Array.isArray(body.attendeeUserIds)
          ? body.attendeeUserIds.filter((x): x is string => typeof x === 'string' && x.length > 0)
          : []
      )
    );
    const facilityIds = Array.from(
      new Set(
        Array.isArray(body.facilityIds)
          ? body.facilityIds.filter((x): x is string => typeof x === 'string' && x.length > 0)
          : []
      )
    );

    // Availability check action ("空き時間を確認する")
    if (body.action === 'check_availability') {
      const conflicts = await detectConflicts(prisma, {
        intervals,
        startTime,
        endTime,
        attendeeUserIds,
        facilityIds,
        excludeEventIds: body.excludeEventId ? [body.excludeEventId] : [],
        viewerUserId: user.id,
        viewerIsSuperAdmin: isSuperAdmin(user),
      });
      return NextResponse.json(conflicts);
    }

    if (attendeeUserIds.length === 0) {
      return NextResponse.json(
        { error: '参加者を1名以上選択してください。' },
        { status: 400 }
      );
    }

    const canEditAll = canEditAllPortal(user);
    if (!canEditAll) {
      if (attendeeUserIds.length !== 1 || attendeeUserIds[0] !== user.id) {
        return NextResponse.json(
          {
            error:
              '自分のみ編集権限のため、他のメンバーの予定を登録することはできません。',
          },
          { status: 403 }
        );
      }
    }

    const title = (body.title || '').trim().slice(0, 120);
    const labelId = body.labelId ? String(body.labelId) : null;
    if (!title && !labelId) {
      return NextResponse.json(
        { error: '予定ラベルを選択するか、予定タイトルを入力してください。' },
        { status: 400 }
      );
    }

    const companyInfo = (body.companyInfo || '').trim().slice(0, 200);
    const genbaRefId = (body.genbaRefId || '').trim().slice(0, 64);
    const memo = (body.memo || '').trim().slice(0, 2000);
    const isPublic = body.isPublic !== false;

    const [labelRow, validUsers, activeFacilityCount] = await Promise.all([
      labelId
        ? prisma.officeEventLabel.findUnique({ where: { id: labelId } })
        : Promise.resolve(null),
      prisma.user.findMany({
        where: {
          ...PORTAL_MEMBER_WHERE,
          id: { in: attendeeUserIds },
        },
        select: { id: true, name: true },
      }),
      facilityIds.length > 0
        ? prisma.officeFacility.count({
            where: { id: { in: facilityIds }, isActive: true },
          })
        : Promise.resolve(0),
    ]);

    // P1-2: Reject invalid/inactive labelId or facilityIds with clean 400
    if (labelId && (!labelRow || !labelRow.isActive)) {
      return NextResponse.json(
        { error: '指定された予定ラベルが存在しないか無効です。' },
        { status: 400 }
      );
    }
    if (facilityIds.length > 0 && activeFacilityCount !== facilityIds.length) {
      return NextResponse.json(
        { error: '指定された施設が存在しないか無効です。' },
        { status: 400 }
      );
    }

    // P1-1: Ensure every requested attendee is an active permitted office schedule member
    if (validUsers.length !== attendeeUserIds.length) {
      return NextResponse.json(
        { error: '社内予定の利用権限がない、または無効なユーザーが含まれています。' },
        { status: 400 }
      );
    }
    const validUserMap = new Map(validUsers.map((u) => [u.id, u.name]));
    const orderedAttendeeIds = attendeeUserIds.filter((uid) =>
      validUserMap.has(uid)
    );

    const seriesGroupId =
      intervals.length > 1
        ? `series_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
        : null;

    // P0-2: Serialize facility conflict check + write via in-process mutex
    const createdEvents = await withOfficeWriteLock(() =>
      prisma.$transaction(async (tx) => {
        if (facilityIds.length > 0) {
          const { facilityConflicts } = await detectConflicts(tx, {
            intervals,
            startTime,
            endTime,
            attendeeUserIds: [],
            facilityIds,
            viewerUserId: user.id,
            viewerIsSuperAdmin: isSuperAdmin(user),
          });
          if (facilityConflicts.length > 0) {
            const first = facilityConflicts[0];
            throw new FacilityConflictError(
              `施設「${first.facilityName}」は ${first.dateSummary}（${first.timeRange}）に別の予定と重複しています。`,
              facilityConflicts
            );
          }
        }

        const inserted = [];
        for (const iv of intervals) {
          const ev = await tx.officeEvent.create({
            data: {
              date: iv.date,
              endDate: iv.endDate,
              startTime,
              endTime,
              labelId: labelRow ? labelRow.id : null,
              labelSnapshotName: labelRow ? labelRow.name : '',
              labelSnapshotColor: labelRow ? labelRow.colorKey : 'slate',
              title,
              companyInfo,
              genbaRefId,
              memo,
              isPublic,
              seriesGroupId,
              createdById: user.id,
              createdByName: user.name,
              updatedByName: user.name,
              attendees: {
                create: orderedAttendeeIds.map((uid, idx) => ({
                  userId: uid,
                  displayOrder: idx,
                })),
              },
              ...(facilityIds.length > 0
                ? {
                    facilities: {
                      create: facilityIds.map((fid) => ({
                        facilityId: fid,
                      })),
                    },
                  }
                : {}),
            },
          });
          inserted.push(ev);
        }

        const dateSummary =
          intervals.length === 1
            ? intervals[0].date === intervals[0].endDate
              ? intervals[0].date
              : `${intervals[0].date}〜${intervals[0].endDate}`
            : `${intervals[0].date} ほか計${intervals.length}日`;

        await tx.officeEventChangeLog.create({
          data: {
            eventId: inserted[0]?.id || null,
            actionType: 'CREATE',
            eventDateSummary: dateSummary,
            eventTitle: isPublic
              ? `${labelRow ? `[${labelRow.name}] ` : ''}${title || '（タイトルなし）'}`
              : '[非公開予定]',
            attendeeNames: isPublic
              ? orderedAttendeeIds
                  .map((uid) => validUserMap.get(uid) || '')
                  .filter(Boolean)
                  .join('、')
              : '（非公開）',
            changedByUserId: user.id,
            changedByName: user.name,
            detailNote:
              intervals.length > 1 ? `${intervals.length}日分を一括登録` : '',
          },
        });

        return inserted;
      })
    );

    return NextResponse.json({
      createdCount: createdEvents.length,
      events: createdEvents,
    });
  } catch (err) {
    if (err instanceof FacilityConflictError) {
      return NextResponse.json(
        { error: err.message, facilityConflicts: err.conflicts },
        { status: 409 }
      );
    }
    console.error('Create office event error:', err);
    return NextResponse.json(
      { error: '予定の登録中にエラーが発生しました。' },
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
      scope?: 'SINGLE' | 'SERIES';
      expectedUpdatedAt?: string;
      dateMode?: 'SINGLE' | 'SPAN';
      date?: string;
      endDate?: string;
      startTime?: string | null;
      endTime?: string | null;
      labelId?: string | null;
      title?: string;
      companyInfo?: string;
      genbaRefId?: string;
      memo?: string;
      isPublic?: boolean;
      attendeeUserIds?: string[];
      facilityIds?: string[];
    };

    if (!body.id) {
      return NextResponse.json(
        { error: '対象の予定IDが指定されていません。' },
        { status: 400 }
      );
    }

    const existing = await prisma.officeEvent.findUnique({
      where: { id: body.id },
      include: { attendees: true, facilities: true },
    });
    if (!existing) {
      return NextResponse.json(
        { error: '対象の予定が見つかりません。' },
        { status: 404 }
      );
    }

    const isSuper = isSuperAdmin(user);
    const canEditAll = canEditAllPortal(user);
    const isParticipant = existing.attendees.some((a) => a.userId === user.id);
    const isCreator = existing.createdById === user.id;
    const canViewDetails =
      existing.isPublic || isSuper || isCreator || isParticipant;
    const isOwnSolo =
      isCreator || (existing.attendees.length === 1 && isParticipant);

    if (!canViewDetails || (!canEditAll && !isOwnSolo)) {
      return NextResponse.json(
        { error: 'この予定を編集する権限がありません。' },
        { status: 403 }
      );
    }

    const startTime = normalizeTimeStr(body.startTime);
    const endTime = normalizeTimeStr(body.endTime);
    if (startTime === '__INVALID__' || endTime === '__INVALID__') {
      return NextResponse.json(
        { error: '時刻の形式が正しくありません。' },
        { status: 400 }
      );
    }
    if (!startTime && endTime) {
      return NextResponse.json(
        { error: '終了時刻を指定する場合は開始時刻も選択してください。' },
        { status: 400 }
      );
    }

    const updateSeries =
      body.scope === 'SERIES' && Boolean(existing.seriesGroupId);

    let nextDate = existing.date;
    let nextEndDate = existing.endDate;
    if (!updateSeries) {
      const s = body.date || existing.date;
      const e =
        body.dateMode === 'SPAN' ? body.endDate || s : s;
      if (!isValidDateStr(s) || !isValidDateStr(e) || e < s) {
        return NextResponse.json(
          { error: '日付または期間の指定が正しくありません。' },
          { status: 400 }
        );
      }
      nextDate = s;
      nextEndDate = e;
    }

    // P0-3 + Q3: Enforce endTime >= startTime on ALL events (single-day & span)
    if (
      startTime &&
      endTime &&
      timeToMinutes(endTime) < timeToMinutes(startTime)
    ) {
      return NextResponse.json(
        { error: '終了時刻は開始時刻以降を指定してください。' },
        { status: 400 }
      );
    }

    const attendeeUserIds = Array.from(
      new Set(
        Array.isArray(body.attendeeUserIds)
          ? body.attendeeUserIds.filter((x): x is string => typeof x === 'string' && x.length > 0)
          : existing.attendees.map((a) => a.userId)
      )
    );
    if (attendeeUserIds.length === 0) {
      return NextResponse.json(
        { error: '参加者を1名以上選択してください。' },
        { status: 400 }
      );
    }
    if (!canEditAll) {
      if (attendeeUserIds.length !== 1 || attendeeUserIds[0] !== user.id) {
        return NextResponse.json(
          { error: '自分のみ編集権限のため、他のメンバーを参加者に設定できません。' },
          { status: 403 }
        );
      }
    }

    // P1-3: Preserve existing facilities when `facilityIds` is omitted in PATCH
    const facilityIds = Array.from(
      new Set(
        Array.isArray(body.facilityIds)
          ? body.facilityIds.filter((x): x is string => typeof x === 'string' && x.length > 0)
          : existing.facilities.map((f) => f.facilityId)
      )
    );

    const title =
      typeof body.title === 'string'
        ? body.title.trim().slice(0, 120)
        : existing.title;
    const labelId =
      body.labelId === undefined
        ? existing.labelId
        : body.labelId
          ? String(body.labelId)
          : null;

    if (!title && !labelId) {
      return NextResponse.json(
        { error: '予定ラベルを選択するか、予定タイトルを入力してください。' },
        { status: 400 }
      );
    }

    const companyInfo =
      typeof body.companyInfo === 'string'
        ? body.companyInfo.trim().slice(0, 200)
        : existing.companyInfo;
    const genbaRefId =
      typeof body.genbaRefId === 'string'
        ? body.genbaRefId.trim().slice(0, 64)
        : existing.genbaRefId;
    const memo =
      typeof body.memo === 'string'
        ? body.memo.trim().slice(0, 2000)
        : existing.memo;
    const isPublic =
      typeof body.isPublic === 'boolean' ? body.isPublic : existing.isPublic;

    const [labelRow, validUsers, activeFacilityCount] = await Promise.all([
      labelId
        ? prisma.officeEventLabel.findUnique({ where: { id: labelId } })
        : Promise.resolve(null),
      prisma.user.findMany({
        where: {
          ...PORTAL_MEMBER_WHERE,
          id: { in: attendeeUserIds },
        },
        select: { id: true, name: true },
      }),
      facilityIds.length > 0
        ? prisma.officeFacility.count({
            where: { id: { in: facilityIds }, isActive: true },
          })
        : Promise.resolve(0),
    ]);

    if (labelId && (!labelRow || (!labelRow.isActive && labelId !== existing.labelId))) {
      return NextResponse.json(
        { error: '指定された予定ラベルが存在しないか無効です。' },
        { status: 400 }
      );
    }
    if (
      Array.isArray(body.facilityIds) &&
      facilityIds.length > 0 &&
      activeFacilityCount !== facilityIds.length
    ) {
      return NextResponse.json(
        { error: '指定された施設が存在しないか無効です。' },
        { status: 400 }
      );
    }

    if (validUsers.length !== attendeeUserIds.length) {
      return NextResponse.json(
        { error: '社内予定の利用権限がない、または無効なユーザーが含まれています。' },
        { status: 400 }
      );
    }

    const validUserMap = new Map(validUsers.map((u) => [u.id, u.name]));
    const orderedAttendeeIds = attendeeUserIds.filter((uid) =>
      validUserMap.has(uid)
    );

    // P0-2 + P1-9: Check optimistic lock & facility conflicts strictly inside mutex + transaction
    await withOfficeWriteLock(() =>
      prisma.$transaction(async (tx) => {
        const freshExisting = await tx.officeEvent.findUnique({
          where: { id: existing.id },
        });
        if (!freshExisting) {
          throw new ConflictVersionError(
            '対象の予定は他のユーザーによって削除されました。再読み込みしてください。'
          );
        }
        if (
          body.expectedUpdatedAt &&
          freshExisting.updatedAt.toISOString() !== body.expectedUpdatedAt
        ) {
          throw new ConflictVersionError(
            '他のユーザーが先に更新しました。再読み込みしてください。'
          );
        }

        const targetEvents = updateSeries
          ? await tx.officeEvent.findMany({
              where: { seriesGroupId: freshExisting.seriesGroupId! },
              orderBy: { date: 'asc' },
            })
          : [freshExisting];

        const targetIds = targetEvents.map((e) => e.id);
        const checkIntervals: TargetInterval[] = updateSeries
          ? targetEvents.map((e) => ({ date: e.date, endDate: e.endDate }))
          : [{ date: nextDate, endDate: nextEndDate }];

        if (facilityIds.length > 0) {
          const { facilityConflicts } = await detectConflicts(tx, {
            intervals: checkIntervals,
            startTime,
            endTime,
            attendeeUserIds: [],
            facilityIds,
            excludeEventIds: targetIds,
            viewerUserId: user.id,
            viewerIsSuperAdmin: isSuper,
          });
          if (facilityConflicts.length > 0) {
            const first = facilityConflicts[0];
            throw new FacilityConflictError(
              `施設「${first.facilityName}」は ${first.dateSummary}（${first.timeRange}）に別の予定と重複しています。`,
              facilityConflicts
            );
          }
        }

        for (const ev of targetEvents) {
          await tx.officeEventAttendee.deleteMany({ where: { eventId: ev.id } });
          await tx.officeEventFacility.deleteMany({ where: { eventId: ev.id } });

          await tx.officeEvent.update({
            where: { id: ev.id },
            data: {
              ...(updateSeries
                ? {}
                : {
                    date: nextDate,
                    endDate: nextEndDate,
                    // P1-8: Detach from series when individually customized
                    ...(freshExisting.seriesGroupId ? { seriesGroupId: null } : {}),
                  }),
              startTime,
              endTime,
              labelId: labelRow ? labelRow.id : null,
              labelSnapshotName: labelRow ? labelRow.name : '',
              labelSnapshotColor: labelRow ? labelRow.colorKey : 'slate',
              title,
              companyInfo,
              genbaRefId,
              memo,
              isPublic,
              updatedByName: user.name,
              attendees: {
                create: orderedAttendeeIds.map((uid, idx) => ({
                  userId: uid,
                  displayOrder: idx,
                })),
              },
              ...(facilityIds.length > 0
                ? {
                    facilities: {
                      create: facilityIds.map((fid) => ({
                        facilityId: fid,
                      })),
                    },
                  }
                : {}),
            },
          });
        }

        const dateSummary = updateSeries
          ? `${targetEvents[0].date} ほか計${targetEvents.length}件`
          : nextDate === nextEndDate
            ? nextDate
            : `${nextDate}〜${nextEndDate}`;

        await tx.officeEventChangeLog.create({
          data: {
            eventId: existing.id,
            actionType: 'UPDATE',
            eventDateSummary: dateSummary,
            eventTitle: isPublic
              ? `${labelRow ? `[${labelRow.name}] ` : ''}${title || '（タイトルなし）'}`
              : '[非公開予定]',
            attendeeNames: isPublic
              ? orderedAttendeeIds
                  .map((uid) => validUserMap.get(uid) || '')
                  .filter(Boolean)
                  .join('、')
              : '（非公開）',
            changedByUserId: user.id,
            changedByName: user.name,
            detailNote: updateSeries ? '一括登録グループすべてを更新' : '',
          },
        });
      })
    );

    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof FacilityConflictError) {
      return NextResponse.json(
        { error: err.message, facilityConflicts: err.conflicts },
        { status: 409 }
      );
    }
    if (err instanceof ConflictVersionError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    console.error('Update office event error:', err);
    return NextResponse.json(
      { error: '予定の更新中にエラーが発生しました。' },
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
    const scope = (searchParams.get('scope') || 'SINGLE') as
      | 'SINGLE'
      | 'SERIES'
      | 'LEAVE';

    if (!id) {
      return NextResponse.json(
        { error: '対象の予定IDが指定されていません。' },
        { status: 400 }
      );
    }

    const existing = await prisma.officeEvent.findUnique({
      where: { id },
      include: {
        label: true,
        attendees: {
          include: {
            user: { select: { id: true, name: true } },
          },
        },
      },
    });
    if (!existing) {
      return NextResponse.json(
        { error: '対象の予定が見つかりません。' },
        { status: 404 }
      );
    }

    const isSuper = isSuperAdmin(user);
    const canEditAll = canEditAllPortal(user);
    const isParticipant = existing.attendees.some((a) => a.userId === user.id);
    const isCreator = existing.createdById === user.id;
    const canViewDetails =
      existing.isPublic || isSuper || isCreator || isParticipant;

    if (!canViewDetails) {
      return NextResponse.json(
        { error: '非公開予定を操作する権限がありません。' },
        { status: 403 }
      );
    }

    // "この予定から抜ける" (Cybozu-style leave shared event without deleting for others)
    if (scope === 'LEAVE') {
      if (!isParticipant || existing.attendees.length <= 1) {
        return NextResponse.json(
          { error: '参加者が1名のみの予定からは抜けられません（削除してください）。' },
          { status: 400 }
        );
      }

      await prisma.$transaction(async (tx) => {
        await tx.officeEventAttendee.delete({
          where: {
            eventId_userId: {
              eventId: existing.id,
              userId: user.id,
            },
          },
        });

        await tx.officeEventChangeLog.create({
          data: {
            eventId: existing.id,
            actionType: 'LEAVE',
            eventDateSummary:
              existing.date === existing.endDate
                ? existing.date
                : `${existing.date}〜${existing.endDate}`,
            eventTitle: existing.isPublic
              ? `${existing.label ? `[${existing.label.name}] ` : ''}${existing.title || '（タイトルなし）'}`
              : '[非公開予定]',
            attendeeNames: user.name,
            changedByUserId: user.id,
            changedByName: user.name,
            detailNote: '共有予定から自分の参加を解除',
          },
        });
      });

      return NextResponse.json({ ok: true });
    }

    const isOwnSolo =
      isCreator || (existing.attendees.length === 1 && isParticipant);
    if (!canEditAll && !isOwnSolo) {
      return NextResponse.json(
        { error: 'この予定を削除する権限がありません。' },
        { status: 403 }
      );
    }

    const deleteSeries = scope === 'SERIES' && Boolean(existing.seriesGroupId);

    await prisma.$transaction(async (tx) => {
      let deletedCount = 1;
      if (deleteSeries) {
        const res = await tx.officeEvent.deleteMany({
          where: { seriesGroupId: existing.seriesGroupId! },
        });
        deletedCount = res.count;
      } else {
        await tx.officeEvent.delete({ where: { id: existing.id } });
      }

      await tx.officeEventChangeLog.create({
        data: {
          eventId: null,
          actionType: 'DELETE',
          eventDateSummary: deleteSeries
            ? `${existing.date} ほか計${deletedCount}件`
            : existing.date === existing.endDate
              ? existing.date
              : `${existing.date}〜${existing.endDate}`,
          eventTitle: existing.isPublic
            ? `${existing.label ? `[${existing.label.name}] ` : ''}${existing.title || '（タイトルなし）'}`
            : '[非公開予定]',
          attendeeNames: existing.isPublic
            ? existing.attendees.map((a) => a.user.name).join('、')
            : '（非公開）',
          changedByUserId: user.id,
          changedByName: user.name,
          detailNote: deleteSeries ? '一括登録グループすべてを削除' : '',
        },
      });
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Delete office event error:', err);
    return NextResponse.json(
      { error: '予定の削除中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}
