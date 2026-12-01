import { OfficeScheduleLevel } from '@/lib/office/constants';

export interface OfficeMember {
  id: string;
  loginId: string;
  name: string;
  role: string;
  systemRole?: string;
  isShiftManager?: boolean;
  officeScheduleLevel: OfficeScheduleLevel;
  showInOfficeSchedule: boolean;
  employeeCategory: string | null;
  summaryBadge?: {
    label: string;
    shortLabel: string;
    badgeClass: string;
  };
}

export interface OfficeLabelItem {
  id: string;
  name: string;
  colorKey: string;
  displayOrder: number;
  eventCount?: number;
}

export interface OfficeFacilityItem {
  id: string;
  name: string;
  category: string;
  description: string;
}

export interface OfficeEventAttendeeItem {
  userId: string;
  loginId: string;
  name: string;
}

export interface OfficeEventFacilityRef {
  facilityId: string;
  name: string;
  category: string;
}

export interface OfficeEventItem {
  id: string;
  date: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  labelId: string | null;
  labelName: string;
  labelColorKey: string;
  title: string;
  companyInfo: string;
  genbaRefId: string;
  memo: string;
  isPublic: boolean;
  isRedacted: boolean;
  seriesGroupId: string | null;
  createdById: string | null;
  createdByName: string;
  updatedByName: string;
  updatedAt: string;
  attendees: OfficeEventAttendeeItem[];
  facilities: OfficeEventFacilityRef[];
  canEdit: boolean;
  canLeave: boolean;
}

export interface OfficeBulletinItem {
  id: string;
  title: string;
  content: string;
  contentFormat?: 'PLAIN' | 'RICH' | string;
  richContentJson?: string;
  category: string;
  isPinned: boolean;
  isUnread?: boolean;
  authorId: string | null;
  authorName: string;
  updatedByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface OfficeChangeLogItem {
  id: string;
  eventId: string | null;
  actionType: string;
  eventDateSummary: string;
  eventTitle: string;
  attendeeNames: string;
  changedByUserId: string | null;
  changedByName: string;
  detailNote: string;
  createdAt: string;
}

export interface EventFormDraft {
  id?: string;
  expectedUpdatedAt?: string;
  seriesGroupId?: string | null;
  date: string;
  endDate: string;
  dateMode: 'SINGLE' | 'SPAN' | 'MULTIPLE';
  selectedDates: string[];
  startHour: string;
  startMinute: string;
  endHour: string;
  endMinute: string;
  labelId: string;
  title: string;
  companyInfo: string;
  genbaRefId: string;
  memo: string;
  isPublic: boolean;
  attendeeUserIds: string[];
  facilityIds: string[];
}
