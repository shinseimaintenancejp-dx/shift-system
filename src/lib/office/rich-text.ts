/**
 * Structured, XSS-immune Rich Text Document AST (`書式編集`) for OfficeBulletin.
 * - Validated identically on server and client with zero HTML string injection (`innerHTML` / `dangerouslySetInnerHTML`).
 * - Supports font sizes, bold/italic/underline/strikethrough, text colors, highlight markers,
 *   text alignment, bullet/numbered lists, quote blocks, horizontal dividers, and http(s) links.
 */

export type RichFontSize = 'sm' | 'md' | 'lg' | 'xl';
export type RichTextColor =
  | 'default'
  | 'red'
  | 'blue'
  | 'green'
  | 'orange'
  | 'purple';
export type RichBgColor = 'none' | 'yellow' | 'pink' | 'blue' | 'green';
export type RichAlign = 'left' | 'center' | 'right';

export interface RichSpan {
  t: string;
  b?: boolean;
  i?: boolean;
  u?: boolean;
  s?: boolean;
  size?: RichFontSize;
  color?: RichTextColor;
  bg?: Exclude<RichBgColor, 'none'>;
  href?: string;
}

export type RichBlock =
  | {
      type: 'p' | 'quote';
      align?: RichAlign;
      children: RichSpan[];
    }
  | {
      type: 'ul' | 'ol';
      items: Array<{ children: RichSpan[] }>;
    }
  | {
      type: 'hr';
    };

export interface BulletinRichDoc {
  v: 1;
  blocks: RichBlock[];
}

export const RICH_FONT_SIZE_META: Array<{
  key: RichFontSize;
  label: string;
  execSize: string;
  cssPx: string;
  viewerClass: string;
}> = [
  {
    key: 'sm',
    label: '小',
    execSize: '2',
    cssPx: '13px',
    viewerClass: 'text-[13px]',
  },
  {
    key: 'md',
    label: '標準',
    execSize: '3',
    cssPx: '16px',
    viewerClass: 'text-base',
  },
  {
    key: 'lg',
    label: '大',
    execSize: '5',
    cssPx: '19px',
    viewerClass: 'text-[19px]',
  },
  {
    key: 'xl',
    label: '特大',
    execSize: '6',
    cssPx: '23px',
    viewerClass: 'text-[23px]',
  },
];

export const RICH_TEXT_COLOR_META: Array<{
  key: RichTextColor;
  label: string;
  hex: string;
  rgbMatch: [number, number, number];
  viewerClass: string;
  swatchClass: string;
}> = [
  {
    key: 'default',
    label: '標準',
    hex: '#334155',
    rgbMatch: [51, 65, 85],
    viewerClass: 'text-slate-700',
    swatchClass: 'bg-slate-700',
  },
  {
    key: 'red',
    label: '赤',
    hex: '#dc2626',
    rgbMatch: [220, 38, 38],
    viewerClass: 'text-rose-600',
    swatchClass: 'bg-rose-600',
  },
  {
    key: 'blue',
    label: '青',
    hex: '#0284c7',
    rgbMatch: [2, 132, 199],
    viewerClass: 'text-sky-600',
    swatchClass: 'bg-sky-600',
  },
  {
    key: 'green',
    label: '緑',
    hex: '#059669',
    rgbMatch: [5, 150, 105],
    viewerClass: 'text-emerald-600',
    swatchClass: 'bg-emerald-600',
  },
  {
    key: 'orange',
    label: 'オレンジ',
    hex: '#d97706',
    rgbMatch: [217, 119, 6],
    viewerClass: 'text-amber-600',
    swatchClass: 'bg-amber-600',
  },
  {
    key: 'purple',
    label: '紫',
    hex: '#7c3aed',
    rgbMatch: [124, 58, 237],
    viewerClass: 'text-violet-600',
    swatchClass: 'bg-violet-600',
  },
];

export const RICH_BG_COLOR_META: Array<{
  key: RichBgColor;
  label: string;
  hex: string;
  rgbMatch: [number, number, number] | null;
  viewerClass: string;
  swatchClass: string;
}> = [
  {
    key: 'none',
    label: 'なし',
    hex: 'transparent',
    rgbMatch: null,
    viewerClass: '',
    swatchClass: 'bg-white border border-slate-300',
  },
  {
    key: 'yellow',
    label: '黄マーカー',
    hex: '#fef08a',
    rgbMatch: [254, 240, 138],
    viewerClass: 'bg-yellow-200/80 px-0.5 rounded-xs',
    swatchClass: 'bg-yellow-200 border border-yellow-400',
  },
  {
    key: 'pink',
    label: '赤マーカー',
    hex: '#fecdd3',
    rgbMatch: [254, 205, 211],
    viewerClass: 'bg-rose-200/75 px-0.5 rounded-xs',
    swatchClass: 'bg-rose-200 border border-rose-400',
  },
  {
    key: 'blue',
    label: '青マーカー',
    hex: '#bae6fd',
    rgbMatch: [186, 230, 253],
    viewerClass: 'bg-sky-200/75 px-0.5 rounded-xs',
    swatchClass: 'bg-sky-200 border border-sky-400',
  },
  {
    key: 'green',
    label: '緑マーカー',
    hex: '#bbf7d0',
    rgbMatch: [187, 247, 208],
    viewerClass: 'bg-emerald-200/75 px-0.5 rounded-xs',
    swatchClass: 'bg-emerald-200 border border-emerald-400',
  },
];

const VALID_SIZES = new Set<string>(['sm', 'md', 'lg', 'xl']);
const VALID_COLORS = new Set<string>([
  'default',
  'red',
  'blue',
  'green',
  'orange',
  'purple',
]);
const VALID_BGS = new Set<string>(['yellow', 'pink', 'blue', 'green']);
const VALID_ALIGNS = new Set<string>(['left', 'center', 'right']);

export function normalizeSafeHttpUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1000) return undefined;
  if (/^https?:\/\/[^\s<>"']+$/i.test(trimmed)) {
    return trimmed;
  }
  return undefined;
}

function sanitizeSpans(rawSpans: unknown): RichSpan[] {
  if (!Array.isArray(rawSpans)) return [];
  const out: RichSpan[] = [];
  for (const item of rawSpans.slice(0, 400)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.t !== 'string' || rec.t.length === 0) continue;
    const span: RichSpan = { t: rec.t.slice(0, 5000) };
    if (rec.b === true) span.b = true;
    if (rec.i === true) span.i = true;
    if (rec.u === true) span.u = true;
    if (rec.s === true) span.s = true;
    if (typeof rec.size === 'string' && VALID_SIZES.has(rec.size) && rec.size !== 'md') {
      span.size = rec.size as RichFontSize;
    }
    if (
      typeof rec.color === 'string' &&
      VALID_COLORS.has(rec.color) &&
      rec.color !== 'default'
    ) {
      span.color = rec.color as RichTextColor;
    }
    if (typeof rec.bg === 'string' && VALID_BGS.has(rec.bg)) {
      span.bg = rec.bg as Exclude<RichBgColor, 'none'>;
    }
    const safeHref = normalizeSafeHttpUrl(rec.href);
    if (safeHref) span.href = safeHref;

    // Merge adjacent spans with identical formatting
    const prev = out[out.length - 1];
    if (
      prev &&
      prev.b === span.b &&
      prev.i === span.i &&
      prev.u === span.u &&
      prev.s === span.s &&
      prev.size === span.size &&
      prev.color === span.color &&
      prev.bg === span.bg &&
      prev.href === span.href
    ) {
      prev.t += span.t;
    } else {
      out.push(span);
    }
  }
  return out;
}

export function sanitizeAndValidateRichDoc(
  raw: unknown
): BulletinRichDoc | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.blocks)) return null;

  const blocks: RichBlock[] = [];
  for (const b of obj.blocks.slice(0, 300)) {
    if (!b || typeof b !== 'object') continue;
    const rec = b as Record<string, unknown>;
    const bType = rec.type;

    if (bType === 'hr') {
      blocks.push({ type: 'hr' });
      continue;
    }

    if (bType === 'p' || bType === 'quote') {
      const align =
        typeof rec.align === 'string' &&
        VALID_ALIGNS.has(rec.align) &&
        rec.align !== 'left'
          ? (rec.align as RichAlign)
          : undefined;
      blocks.push({
        type: bType,
        ...(align ? { align } : {}),
        children: sanitizeSpans(rec.children),
      });
      continue;
    }

    if (bType === 'ul' || bType === 'ol') {
      if (!Array.isArray(rec.items)) continue;
      const items = rec.items
        .slice(0, 200)
        .map((it) => {
          if (!it || typeof it !== 'object') return { children: [] };
          return {
            children: sanitizeSpans((it as Record<string, unknown>).children),
          };
        });
      if (items.length > 0) {
        blocks.push({ type: bType, items });
      }
    }
  }

  return { v: 1, blocks };
}

export function richDocToPlainText(doc: BulletinRichDoc): string {
  const lines: string[] = [];
  for (const b of doc.blocks) {
    if (b.type === 'hr') {
      lines.push('──────────');
    } else if (b.type === 'p' || b.type === 'quote') {
      lines.push(b.children.map((s) => s.t).join(''));
    } else if (b.type === 'ul') {
      for (const it of b.items) {
        lines.push(`・${it.children.map((s) => s.t).join('')}`);
      }
    } else if (b.type === 'ol') {
      b.items.forEach((it, idx) => {
        lines.push(`${idx + 1}. ${it.children.map((s) => s.t).join('')}`);
      });
    }
  }
  return lines.join('\n').trim();
}

export function plainTextToRichDoc(text: string): BulletinRichDoc {
  if (!text) {
    return { v: 1, blocks: [{ type: 'p', children: [] }] };
  }
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  return {
    v: 1,
    blocks: lines.map((line) => ({
      type: 'p',
      children: line ? [{ t: line }] : [],
    })),
  };
}

export function parseStoredRichDoc(
  richContentJson?: string | null,
  fallbackPlain?: string
): BulletinRichDoc {
  if (richContentJson) {
    try {
      const parsed = JSON.parse(richContentJson);
      const valid = sanitizeAndValidateRichDoc(parsed);
      if (valid && valid.blocks.length > 0) {
        return valid;
      }
    } catch {
      // fall through to plain text conversion
    }
  }
  return plainTextToRichDoc(fallbackPlain || '');
}
