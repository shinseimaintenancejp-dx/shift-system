export type OfficeScheduleLevel = 'NONE' | 'SELF' | 'ALL' | 'MANAGE';

export const VALID_OFFICE_SCHEDULE_LEVELS = new Set<string>([
  'NONE',
  'SELF',
  'ALL',
  'MANAGE',
]);

export function normalizeOfficeScheduleLevel(
  level: string | null | undefined,
  role?: string
): OfficeScheduleLevel {
  if (role === 'SUPER_ADMIN') {
    return 'MANAGE';
  }
  if (level && VALID_OFFICE_SCHEDULE_LEVELS.has(level)) {
    return level as OfficeScheduleLevel;
  }
  return 'NONE';
}

export const OFFICE_SCHEDULE_LEVEL_META: Record<
  OfficeScheduleLevel,
  {
    label: string;
    shortLabel: string;
    desc: string;
    badgeClass: string;
  }
> = {
  NONE: {
    label: '利用不可（非表示）',
    shortLabel: '利用不可',
    desc: '社内ポータルを非表示にし、スケジュール表にも表示しません',
    badgeClass: 'border-slate-200 bg-slate-100 text-slate-600',
  },
  SELF: {
    label: '閲覧＋自分の予定のみ編集',
    shortLabel: '自分のみ編集',
    desc: '掲示板と全員の公開予定を閲覧でき、自分自身の予定のみ登録・編集・削除できます',
    badgeClass: 'border-teal-200 bg-teal-50 text-teal-800',
  },
  ALL: {
    label: '全員の予定を編集可（標準）',
    shortLabel: '全員編集可',
    desc: '事務・フロント標準権限：自分および他メンバーの予定登録・編集・削除と掲示板投稿が可能です',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  },
  MANAGE: {
    label: 'ポータル管理者（全権限）',
    shortLabel: 'ポータル管理',
    desc: '部門長向け：全掲示の固定・編集・削除および「ラベル設定」「施設設定」の管理が可能です',
    badgeClass: 'border-violet-200 bg-violet-50 text-violet-800',
  },
};

export interface OfficeLabelPaletteItem {
  key: string;
  labelJa: string;
  badgeClass: string;
  dotClass: string;
  cardBorderClass: string;
  cardBgClass: string;
}

/**
 * 12-color SmartHR / Cybozu Pastel Semantic Palette.
 * Stored in DB by `key` (not hardcoded hex) so themes stay maintainable and WCAG AA compliant.
 */
export const OFFICE_LABEL_PALETTE: OfficeLabelPaletteItem[] = [
  {
    key: 'sky',
    labelJa: 'スカイブルー',
    badgeClass: 'border-sky-200 bg-sky-50 text-sky-800',
    dotClass: 'bg-sky-500',
    cardBorderClass: 'border-l-sky-400',
    cardBgClass: 'bg-sky-50/40',
  },
  {
    key: 'emerald',
    labelJa: 'エメラルド',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    dotClass: 'bg-emerald-500',
    cardBorderClass: 'border-l-emerald-400',
    cardBgClass: 'bg-emerald-50/40',
  },
  {
    key: 'amber',
    labelJa: 'アンバー',
    badgeClass: 'border-amber-200 bg-amber-50 text-amber-800',
    dotClass: 'bg-amber-500',
    cardBorderClass: 'border-l-amber-400',
    cardBgClass: 'bg-amber-50/40',
  },
  {
    key: 'violet',
    labelJa: 'バイオレット',
    badgeClass: 'border-violet-200 bg-violet-50 text-violet-800',
    dotClass: 'bg-violet-500',
    cardBorderClass: 'border-l-violet-400',
    cardBgClass: 'bg-violet-50/40',
  },
  {
    key: 'rose',
    labelJa: 'ローズ',
    badgeClass: 'border-rose-200 bg-rose-50 text-rose-800',
    dotClass: 'bg-rose-500',
    cardBorderClass: 'border-l-rose-400',
    cardBgClass: 'bg-rose-50/40',
  },
  {
    key: 'teal',
    labelJa: 'ティール',
    badgeClass: 'border-teal-200 bg-teal-50 text-teal-800',
    dotClass: 'bg-teal-500',
    cardBorderClass: 'border-l-teal-400',
    cardBgClass: 'bg-teal-50/40',
  },
  {
    key: 'indigo',
    labelJa: 'インディゴ',
    badgeClass: 'border-indigo-200 bg-indigo-50 text-indigo-800',
    dotClass: 'bg-indigo-500',
    cardBorderClass: 'border-l-indigo-400',
    cardBgClass: 'bg-indigo-50/40',
  },
  {
    key: 'orange',
    labelJa: 'オレンジ',
    badgeClass: 'border-orange-200 bg-orange-50 text-orange-800',
    dotClass: 'bg-orange-500',
    cardBorderClass: 'border-l-orange-400',
    cardBgClass: 'bg-orange-50/40',
  },
  {
    key: 'cyan',
    labelJa: 'シアン',
    badgeClass: 'border-cyan-200 bg-cyan-50 text-cyan-800',
    dotClass: 'bg-cyan-500',
    cardBorderClass: 'border-l-cyan-400',
    cardBgClass: 'bg-cyan-50/40',
  },
  {
    key: 'pink',
    labelJa: 'ピンク',
    badgeClass: 'border-pink-200 bg-pink-50 text-pink-800',
    dotClass: 'bg-pink-500',
    cardBorderClass: 'border-l-pink-400',
    cardBgClass: 'bg-pink-50/40',
  },
  {
    key: 'lime',
    labelJa: 'ライム',
    badgeClass: 'border-lime-300 bg-lime-50 text-lime-800',
    dotClass: 'bg-lime-500',
    cardBorderClass: 'border-l-lime-400',
    cardBgClass: 'bg-lime-50/40',
  },
  {
    key: 'slate',
    labelJa: 'スレートグレー',
    badgeClass: 'border-slate-300 bg-slate-100 text-slate-700',
    dotClass: 'bg-slate-500',
    cardBorderClass: 'border-l-slate-400',
    cardBgClass: 'bg-slate-50/60',
  },
];

export function getOfficePaletteByKey(colorKey?: string | null): OfficeLabelPaletteItem {
  const found = OFFICE_LABEL_PALETTE.find((p) => p.key === colorKey);
  return found || OFFICE_LABEL_PALETTE[0];
}

/**
 * Picks the next unused colorKey in the 12-color palette; if all 12 are used,
 * wraps around deterministically by `existingColorKeys.length % 12`.
 */
export function pickNextAutoLabelColorKey(existingColorKeys: string[]): string {
  const used = new Set(existingColorKeys);
  for (const item of OFFICE_LABEL_PALETTE) {
    if (!used.has(item.key)) {
      return item.key;
    }
  }
  return OFFICE_LABEL_PALETTE[existingColorKeys.length % OFFICE_LABEL_PALETTE.length].key;
}

export const DEFAULT_OFFICE_LABELS: Array<{
  name: string;
  colorKey: string;
  displayOrder: number;
}> = [
  { name: '社内', colorKey: 'sky', displayOrder: 1 },
  { name: '現場', colorKey: 'emerald', displayOrder: 2 },
  { name: '外出', colorKey: 'amber', displayOrder: 3 },
  { name: '会議', colorKey: 'violet', displayOrder: 4 },
  { name: '来客', colorKey: 'rose', displayOrder: 5 },
  { name: '休み', colorKey: 'slate', displayOrder: 6 },
];

export const DEFAULT_OFFICE_FACILITIES: Array<{
  name: string;
  category: string;
  displayOrder: number;
}> = [
  { name: 'シンセイ応接室', category: '会議室', displayOrder: 1 },
  { name: '会議室', category: '会議室', displayOrder: 2 },
  { name: '社用車', category: '車両', displayOrder: 3 },
];

export const BULLETIN_CATEGORIES = [
  { key: '重要', badgeClass: 'border-rose-200 bg-rose-50 text-rose-700' },
  { key: '社内連絡', badgeClass: 'border-sky-200 bg-sky-50 text-sky-700' },
  { key: '総務・事務', badgeClass: 'border-indigo-200 bg-indigo-50 text-indigo-700' },
  { key: '現場共有', badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
  { key: 'その他', badgeClass: 'border-slate-200 bg-slate-100 text-slate-700' },
] as const;

export const FACILITY_CATEGORIES = ['会議室', '車両', '備品', 'その他'] as const;
