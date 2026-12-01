'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Eraser,
  ExternalLink,
  Highlighter,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Palette,
  Quote,
  Strikethrough,
  Underline,
  Unlink,
} from 'lucide-react';
import {
  BulletinRichDoc,
  normalizeSafeHttpUrl,
  parseStoredRichDoc,
  RICH_BG_COLOR_META,
  RICH_FONT_SIZE_META,
  RICH_TEXT_COLOR_META,
  RichAlign,
  RichBgColor,
  RichBlock,
  RichFontSize,
  RichSpan,
  RichTextColor,
  sanitizeAndValidateRichDoc,
} from '@/lib/office/rich-text';

// ============================================================================
// Color & Font Matching Helpers for DOM -> BulletinRichDoc Serialization
// ============================================================================
function parseCssColorToRgb(raw: string): [number, number, number] | null {
  const s = raw.trim().toLowerCase();
  if (!s || s === 'transparent' || s === 'inherit' || s === 'initial') {
    return null;
  }
  const hexMatch = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hexMatch) {
    const h = hexMatch[1];
    if (h.length === 3) {
      return [
        parseInt(h[0] + h[0], 16),
        parseInt(h[1] + h[1], 16),
        parseInt(h[2] + h[2], 16),
      ];
    }
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16),
    ];
  }
  const rgbMatch = s.match(
    /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/
  );
  if (rgbMatch) {
    if (rgbMatch[4] !== undefined && parseFloat(rgbMatch[4]) < 0.15) {
      return null;
    }
    return [
      Number(rgbMatch[1]),
      Number(rgbMatch[2]),
      Number(rgbMatch[3]),
    ];
  }
  return null;
}

function matchNearestTextColor(raw: string): RichTextColor | undefined {
  const rgb = parseCssColorToRgb(raw);
  if (!rgb) return undefined;
  let bestKey: RichTextColor = 'default';
  let bestDist = Infinity;
  for (const item of RICH_TEXT_COLOR_META) {
    const [r, g, b] = item.rgbMatch;
    const dist =
      (rgb[0] - r) * (rgb[0] - r) +
      (rgb[1] - g) * (rgb[1] - g) +
      (rgb[2] - b) * (rgb[2] - b);
    if (dist < bestDist) {
      bestDist = dist;
      bestKey = item.key;
    }
  }
  return bestKey === 'default' ? undefined : bestKey;
}

function matchNearestBgColor(
  raw: string
): Exclude<RichBgColor, 'none'> | undefined {
  const rgb = parseCssColorToRgb(raw);
  if (!rgb) return undefined;
  // Ignore near-white backgrounds
  if (rgb[0] > 248 && rgb[1] > 248 && rgb[2] > 248) return undefined;

  let bestKey: Exclude<RichBgColor, 'none'> | undefined;
  let bestDist = Infinity;
  for (const item of RICH_BG_COLOR_META) {
    if (item.key === 'none' || !item.rgbMatch) continue;
    const [r, g, b] = item.rgbMatch;
    const dist =
      (rgb[0] - r) * (rgb[0] - r) +
      (rgb[1] - g) * (rgb[1] - g) +
      (rgb[2] - b) * (rgb[2] - b);
    if (dist < bestDist) {
      bestDist = dist;
      bestKey = item.key;
    }
  }
  return bestKey;
}

function matchFontSizeFromNode(el: HTMLElement): RichFontSize | undefined {
  const ds = el.dataset?.size;
  if (ds === 'sm' || ds === 'md' || ds === 'lg' || ds === 'xl') {
    return ds === 'md' ? undefined : ds;
  }
  const fontAttr = el.getAttribute('size');
  if (fontAttr) {
    const n = parseInt(fontAttr, 10);
    if (n <= 2) return 'sm';
    if (n === 5) return 'lg';
    if (n >= 6) return 'xl';
    return undefined;
  }
  const fs = el.style?.fontSize;
  if (fs) {
    const px = parseFloat(fs);
    if (!isNaN(px)) {
      if (px <= 12.5) return 'sm';
      if (px >= 20) return 'xl';
      if (px >= 16.5) return 'lg';
    }
  }
  return undefined;
}

interface InheritedMarks {
  b?: boolean;
  i?: boolean;
  u?: boolean;
  s?: boolean;
  size?: RichFontSize;
  color?: RichTextColor;
  bg?: Exclude<RichBgColor, 'none'>;
  href?: string;
}

function collectInlineSpans(node: Node, marks: InheritedMarks, out: RichSpan[]) {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.nodeValue || '';
    if (!text) return;
    out.push({
      t: text,
      ...(marks.b ? { b: true } : {}),
      ...(marks.i ? { i: true } : {}),
      ...(marks.u ? { u: true } : {}),
      ...(marks.s ? { s: true } : {}),
      ...(marks.size ? { size: marks.size } : {}),
      ...(marks.color ? { color: marks.color } : {}),
      ...(marks.bg ? { bg: marks.bg } : {}),
      ...(marks.href ? { href: marks.href } : {}),
    });
    return;
  }

  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const el = node as HTMLElement;
  const tag = el.tagName.toUpperCase();

  if (tag === 'BR') {
    out.push({ t: '\n' });
    return;
  }

  const nextMarks: InheritedMarks = { ...marks };
  if (tag === 'B' || tag === 'STRONG') nextMarks.b = true;
  if (tag === 'I' || tag === 'EM') nextMarks.i = true;
  if (tag === 'U') nextMarks.u = true;
  if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') nextMarks.s = true;

  const fw = el.style?.fontWeight;
  if (fw === 'bold' || Number(fw) >= 600) nextMarks.b = true;
  if (el.style?.fontStyle === 'italic') nextMarks.i = true;

  const td = `${el.style?.textDecoration || ''} ${
    el.style?.textDecorationLine || ''
  }`;
  if (td.includes('underline')) nextMarks.u = true;
  if (td.includes('line-through')) nextMarks.s = true;

  const sz = matchFontSizeFromNode(el);
  if (sz) nextMarks.size = sz;

  const colorAttr = el.getAttribute('color') || el.style?.color || '';
  if (el.dataset?.color) {
    const dc = el.dataset.color as RichTextColor;
    nextMarks.color = dc === 'default' ? undefined : dc;
  } else if (colorAttr) {
    nextMarks.color = matchNearestTextColor(colorAttr);
  }

  const bgStyle = el.style?.backgroundColor || '';
  if (el.dataset?.bg) {
    const db = el.dataset.bg as RichBgColor;
    nextMarks.bg = db === 'none' ? undefined : db;
  } else if (bgStyle) {
    nextMarks.bg = matchNearestBgColor(bgStyle);
  }

  if (tag === 'A') {
    const safeHref = normalizeSafeHttpUrl(el.getAttribute('href'));
    if (safeHref) nextMarks.href = safeHref;
  }

  const isNestedBlock =
    tag === 'DIV' || tag === 'P' || tag === 'BLOCKQUOTE';
  if (isNestedBlock && out.length > 0 && out[out.length - 1].t !== '\n') {
    out.push({ t: '\n' });
  }

  el.childNodes.forEach((child) => collectInlineSpans(child, nextMarks, out));
}

function trimTrailingSingleNewline(spans: RichSpan[]): RichSpan[] {
  if (spans.length === 0) return spans;
  const copy = spans.map((s) => ({ ...s }));
  const last = copy[copy.length - 1];
  if (last.t === '\n') {
    copy.pop();
  } else if (last.t.endsWith('\n')) {
    last.t = last.t.slice(0, -1);
    if (!last.t) copy.pop();
  }
  return copy;
}

function readBlockAlign(el: HTMLElement): RichAlign | undefined {
  const raw = (el.style?.textAlign || el.getAttribute('align') || '').toLowerCase();
  if (raw === 'center' || raw === 'right') return raw;
  return undefined;
}

export function domToRichDoc(root: HTMLElement): BulletinRichDoc {
  const blocks: RichBlock[] = [];
  let inlineBuffer: RichSpan[] = [];

  const flushInlineBuffer = () => {
    if (inlineBuffer.length === 0) return;
    const cleaned = trimTrailingSingleNewline(inlineBuffer);
    blocks.push({ type: 'p', children: cleaned });
    inlineBuffer = [];
  };

  root.childNodes.forEach((node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const val = node.nodeValue || '';
      if (val) {
        inlineBuffer.push({ t: val });
      }
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;

    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();

    if (tag === 'HR') {
      flushInlineBuffer();
      blocks.push({ type: 'hr' });
      return;
    }

    if (tag === 'UL' || tag === 'OL') {
      flushInlineBuffer();
      const items: Array<{ children: RichSpan[] }> = [];
      el.childNodes.forEach((li) => {
        if (
          li.nodeType === Node.ELEMENT_NODE &&
          (li as HTMLElement).tagName.toUpperCase() === 'LI'
        ) {
          const spans: RichSpan[] = [];
          li.childNodes.forEach((c) => collectInlineSpans(c, {}, spans));
          items.push({ children: trimTrailingSingleNewline(spans) });
        }
      });
      if (items.length > 0) {
        blocks.push({
          type: tag === 'UL' ? 'ul' : 'ol',
          items,
        });
      }
      return;
    }

    if (
      tag === 'P' ||
      tag === 'DIV' ||
      tag === 'BLOCKQUOTE' ||
      /^H[1-6]$/.test(tag)
    ) {
      flushInlineBuffer();
      const spans: RichSpan[] = [];
      const initialMarks: InheritedMarks = /^H[1-3]$/.test(tag)
        ? { b: true, size: 'lg' }
        : {};
      el.childNodes.forEach((c) => collectInlineSpans(c, initialMarks, spans));
      const align = readBlockAlign(el);
      blocks.push({
        type: tag === 'BLOCKQUOTE' ? 'quote' : 'p',
        ...(align ? { align } : {}),
        children: trimTrailingSingleNewline(spans),
      });
      return;
    }

    // Inline element directly under root
    collectInlineSpans(el, {}, inlineBuffer);
  });

  flushInlineBuffer();

  const validated = sanitizeAndValidateRichDoc({
    v: 1,
    blocks: blocks.length > 0 ? blocks : [{ type: 'p', children: [] }],
  });
  return validated || { v: 1, blocks: [{ type: 'p', children: [] }] };
}

// ============================================================================
// Safe DOM Hydrator for WYSIWYG Editor (Zero innerHTML!)
// ============================================================================
function createDomNodesForSpan(span: RichSpan): Node[] {
  const lines = span.t.split('\n');
  const nodes: Node[] = [];

  lines.forEach((lineText, idx) => {
    if (idx > 0) {
      nodes.push(document.createElement('br'));
    }
    if (!lineText) return;

    let current: Node = document.createTextNode(lineText);

    if (span.b) {
      const b = document.createElement('strong');
      b.appendChild(current);
      current = b;
    }
    if (span.i) {
      const i = document.createElement('em');
      i.appendChild(current);
      current = i;
    }
    if (span.u) {
      const u = document.createElement('u');
      u.appendChild(current);
      current = u;
    }
    if (span.s) {
      const s = document.createElement('s');
      s.appendChild(current);
      current = s;
    }

    if (span.size || span.color || span.bg) {
      const wrapper = document.createElement('span');
      if (span.size) {
        wrapper.dataset.size = span.size;
        const meta = RICH_FONT_SIZE_META.find((m) => m.key === span.size);
        if (meta) wrapper.style.fontSize = meta.cssPx;
      }
      if (span.color) {
        wrapper.dataset.color = span.color;
        const meta = RICH_TEXT_COLOR_META.find((m) => m.key === span.color);
        if (meta) wrapper.style.color = meta.hex;
      }
      if (span.bg) {
        wrapper.dataset.bg = span.bg;
        const meta = RICH_BG_COLOR_META.find((m) => m.key === span.bg);
        if (meta) wrapper.style.backgroundColor = meta.hex;
      }
      wrapper.appendChild(current);
      current = wrapper;
    }

    const safeHref = normalizeSafeHttpUrl(span.href);
    if (safeHref) {
      const a = document.createElement('a');
      a.setAttribute('href', safeHref);
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
      a.className = 'text-indigo-600 underline';
      a.appendChild(current);
      current = a;
    }

    nodes.push(current);
  });

  return nodes;
}

export function populateEditorFromRichDoc(
  container: HTMLElement,
  doc: BulletinRichDoc
): void {
  const domBlocks: Node[] = [];

  for (const block of doc.blocks) {
    if (block.type === 'hr') {
      const hr = document.createElement('hr');
      hr.className = 'my-2.5 border-slate-300';
      domBlocks.push(hr);
      continue;
    }

    if (block.type === 'p' || block.type === 'quote') {
      const el = document.createElement(
        block.type === 'quote' ? 'blockquote' : 'p'
      );
      if (block.type === 'quote') {
        el.className =
          'my-1.5 border-l-4 border-indigo-300 bg-indigo-50/40 py-1 pl-3 text-slate-700';
      }
      if (block.align) {
        el.style.textAlign = block.align;
      }
      if (block.children.length === 0) {
        el.appendChild(document.createElement('br'));
      } else {
        for (const sp of block.children) {
          for (const n of createDomNodesForSpan(sp)) {
            el.appendChild(n);
          }
        }
      }
      domBlocks.push(el);
      continue;
    }

    if (block.type === 'ul' || block.type === 'ol') {
      const listEl = document.createElement(block.type);
      listEl.className =
        block.type === 'ul'
          ? 'my-1.5 list-disc pl-6'
          : 'my-1.5 list-decimal pl-6';
      for (const it of block.items) {
        const li = document.createElement('li');
        if (it.children.length === 0) {
          li.appendChild(document.createElement('br'));
        } else {
          for (const sp of it.children) {
            for (const n of createDomNodesForSpan(sp)) {
              li.appendChild(n);
            }
          }
        }
        listEl.appendChild(li);
      }
      domBlocks.push(listEl);
    }
  }

  if (domBlocks.length === 0) {
    const p = document.createElement('p');
    p.appendChild(document.createElement('br'));
    domBlocks.push(p);
  }

  container.replaceChildren(...domBlocks);
}

// ============================================================================
// WYSIWYG 書式編集 Editor Component
// ============================================================================
interface BulletinRichEditorProps {
  editorRef: React.RefObject<HTMLDivElement | null>;
  initialDoc: BulletinRichDoc;
  docSeedKey: string;
}

export function BulletinRichEditor({
  editorRef,
  initialDoc,
  docSeedKey,
}: BulletinRichEditorProps) {
  const savedRangeRef = useRef<Range | null>(null);
  const [colorMenuOpen, setColorMenuOpen] = useState(false);
  const [bgMenuOpen, setBgMenuOpen] = useState(false);
  const [linkBarOpen, setLinkBarOpen] = useState(false);
  const [linkUrlInput, setLinkUrlInput] = useState('https://');
  const [linkError, setLinkError] = useState('');

  // Populate editor DOM imperatively ONLY when opened or switched to RICH mode (keeps Japanese IME 100% undisturbed)
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    populateEditorFromRichDoc(el, initialDoc);
    savedRangeRef.current = null;
    setColorMenuOpen(false);
    setBgMenuOpen(false);
    setLinkBarOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docSeedKey]);

  const saveCurrentSelection = useCallback(() => {
    const el = editorRef.current;
    const sel = window.getSelection();
    if (!el || !sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (el.contains(range.commonAncestorContainer)) {
      savedRangeRef.current = range.cloneRange();
    }
  }, [editorRef]);

  const restoreSelectionAndFocus = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (sel && savedRangeRef.current) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
  }, [editorRef]);

  const runExecCommand = (cmd: string, val?: string) => {
    restoreSelectionAndFocus();
    document.execCommand(cmd, false, val);
    saveCurrentSelection();
  };

  const handleToggleQuote = () => {
    restoreSelectionAndFocus();
    const sel = window.getSelection();
    let inQuote = false;
    if (sel && sel.rangeCount > 0) {
      let cur: Node | null = sel.getRangeAt(0).commonAncestorContainer;
      while (cur && cur !== editorRef.current) {
        if (
          cur.nodeType === Node.ELEMENT_NODE &&
          (cur as HTMLElement).tagName.toUpperCase() === 'BLOCKQUOTE'
        ) {
          inQuote = true;
          break;
        }
        cur = cur.parentNode;
      }
    }
    document.execCommand('formatBlock', false, inQuote ? 'p' : 'blockquote');
    // Apply subtle visual classes on any newly created blockquotes inside editor
    editorRef.current?.querySelectorAll('blockquote').forEach((bq) => {
      bq.className =
        'my-1.5 border-l-4 border-indigo-300 bg-indigo-50/40 py-1 pl-3 text-slate-700';
    });
    saveCurrentSelection();
  };

  const handleApplyHighlight = (hex: string) => {
    restoreSelectionAndFocus();
    if (!document.execCommand('hiliteColor', false, hex)) {
      document.execCommand('backColor', false, hex);
    }
    setBgMenuOpen(false);
    saveCurrentSelection();
  };

  const handleApplyLink = () => {
    setLinkError('');
    const safe = normalizeSafeHttpUrl(linkUrlInput);
    if (!safe) {
      setLinkError('「https://」または「http://」から始まる正しいURLを入力してください。');
      return;
    }
    restoreSelectionAndFocus();
    const sel = window.getSelection();
    if (sel && sel.isCollapsed) {
      const a = document.createElement('a');
      a.href = safe;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.className = 'text-indigo-600 underline';
      a.textContent = safe;
      if (sel.rangeCount > 0) {
        const r = sel.getRangeAt(0);
        r.insertNode(a);
        r.setStartAfter(a);
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
      }
    } else {
      document.execCommand('createLink', false, safe);
      editorRef.current?.querySelectorAll('a').forEach((a) => {
        a.className = 'text-indigo-600 underline';
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
      });
    }
    setLinkBarOpen(false);
    setLinkUrlInput('https://');
    saveCurrentSelection();
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    // Strip external unsafe/bloated HTML styles while preserving clean line breaks
    e.preventDefault();
    const plain = e.clipboardData.getData('text/plain');
    document.execCommand('insertText', false, plain);
    saveCurrentSelection();
  };

  const preventFocusLoss = (e: React.MouseEvent) => {
    e.preventDefault();
  };

  return (
    <div className="overflow-hidden rounded-xl border border-slate-300 bg-white focus-within:border-indigo-500">
      {/* 書式編集 Toolbar */}
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-[#F9FBFE] px-2.5 py-1.5">
        {/* 文字サイズ */}
        <select
          aria-label="文字サイズ"
          defaultValue="3"
          onFocus={saveCurrentSelection}
          onChange={(e) => {
            runExecCommand('fontSize', e.target.value);
          }}
          className="h-7 rounded-lg border border-slate-200/90 bg-white px-2 text-xs font-bold text-slate-700 focus:border-indigo-500 focus:outline-none"
        >
          {RICH_FONT_SIZE_META.map((m) => (
            <option key={m.key} value={m.execSize}>
              文字: {m.label}
            </option>
          ))}
        </select>

        <span className="mx-0.5 h-4 w-px bg-slate-200" />

        {/* 太字 / 斜体 / 下線 / 取消線 */}
        <button
          type="button"
          onMouseDown={preventFocusLoss}
          onClick={() => runExecCommand('bold')}
          title="太字"
          aria-label="太字"
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-transparent text-slate-700 hover:border-slate-200 hover:bg-white"
        >
          <Bold className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={preventFocusLoss}
          onClick={() => runExecCommand('italic')}
          title="斜体"
          aria-label="斜体"
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-transparent text-slate-700 hover:border-slate-200 hover:bg-white"
        >
          <Italic className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={preventFocusLoss}
          onClick={() => runExecCommand('underline')}
          title="下線"
          aria-label="下線"
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-transparent text-slate-700 hover:border-slate-200 hover:bg-white"
        >
          <Underline className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={preventFocusLoss}
          onClick={() => runExecCommand('strikeThrough')}
          title="打ち消し線"
          aria-label="打ち消し線"
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-transparent text-slate-700 hover:border-slate-200 hover:bg-white"
        >
          <Strikethrough className="h-3.5 w-3.5" />
        </button>

        <span className="mx-0.5 h-4 w-px bg-slate-200" />

        {/* 文字色 Picker */}
        <div className="relative">
          <button
            type="button"
            onMouseDown={preventFocusLoss}
            onClick={() => {
              saveCurrentSelection();
              setColorMenuOpen((p) => !p);
              setBgMenuOpen(false);
            }}
            title="文字色"
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200/80 bg-white px-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <Palette className="h-3.5 w-3.5 text-rose-500" />
            <span>文字色</span>
          </button>
          {colorMenuOpen && (
            <div className="absolute left-0 top-8 z-30 flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
              {RICH_TEXT_COLOR_META.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  onMouseDown={preventFocusLoss}
                  onClick={() => {
                    runExecCommand('foreColor', c.hex);
                    setColorMenuOpen(false);
                  }}
                  title={`文字色: ${c.label}`}
                  className="flex items-center gap-1 rounded-lg border border-slate-200/80 px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <span className={`h-3 w-3 rounded-full ${c.swatchClass}`} />
                  <span>{c.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* 背景マーカー Picker */}
        <div className="relative">
          <button
            type="button"
            onMouseDown={preventFocusLoss}
            onClick={() => {
              saveCurrentSelection();
              setBgMenuOpen((p) => !p);
              setColorMenuOpen(false);
            }}
            title="背景色・マーカー"
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200/80 bg-white px-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <Highlighter className="h-3.5 w-3.5 text-amber-500" />
            <span>マーカー</span>
          </button>
          {bgMenuOpen && (
            <div className="absolute left-0 top-8 z-30 flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
              {RICH_BG_COLOR_META.map((bg) => (
                <button
                  key={bg.key}
                  type="button"
                  onMouseDown={preventFocusLoss}
                  onClick={() => handleApplyHighlight(bg.hex)}
                  title={bg.label}
                  className="flex items-center gap-1 rounded-lg border border-slate-200/80 px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <span className={`h-3 w-3 rounded-xs ${bg.swatchClass}`} />
                  <span>{bg.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <span className="mx-0.5 h-4 w-px bg-slate-200" />

        {/* リスト・配置・引用 */}
        <button
          type="button"
          onMouseDown={preventFocusLoss}
          onClick={() => {
            runExecCommand('insertUnorderedList');
            editorRef.current?.querySelectorAll('ul').forEach((u) => {
              u.className = 'my-1.5 list-disc pl-6';
            });
          }}
          title="箇条書き"
          aria-label="箇条書き"
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-transparent text-slate-700 hover:border-slate-200 hover:bg-white"
        >
          <List className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={preventFocusLoss}
          onClick={() => {
            runExecCommand('insertOrderedList');
            editorRef.current?.querySelectorAll('ol').forEach((o) => {
              o.className = 'my-1.5 list-decimal pl-6';
            });
          }}
          title="番号付きリスト"
          aria-label="番号付きリスト"
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-transparent text-slate-700 hover:border-slate-200 hover:bg-white"
        >
          <ListOrdered className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onMouseDown={preventFocusLoss}
          onClick={() => runExecCommand('justifyLeft')}
          title="左揃え"
          aria-label="左揃え"
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-transparent text-slate-700 hover:border-slate-200 hover:bg-white"
        >
          <AlignLeft className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={preventFocusLoss}
          onClick={() => runExecCommand('justifyCenter')}
          title="中央揃え"
          aria-label="中央揃え"
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-transparent text-slate-700 hover:border-slate-200 hover:bg-white"
        >
          <AlignCenter className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={preventFocusLoss}
          onClick={() => runExecCommand('justifyRight')}
          title="右揃え"
          aria-label="右揃え"
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-transparent text-slate-700 hover:border-slate-200 hover:bg-white"
        >
          <AlignRight className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onMouseDown={preventFocusLoss}
          onClick={handleToggleQuote}
          title="引用・強調枠"
          aria-label="引用・強調枠"
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-transparent text-slate-700 hover:border-slate-200 hover:bg-white"
        >
          <Quote className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={preventFocusLoss}
          onClick={() => runExecCommand('insertHorizontalRule')}
          title="区切り線を挿入"
          aria-label="区切り線を挿入"
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-transparent text-slate-700 hover:border-slate-200 hover:bg-white"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>

        <span className="mx-0.5 h-4 w-px bg-slate-200" />

        {/* リンク挿入 / 解除 / 書式解除 */}
        <button
          type="button"
          onMouseDown={preventFocusLoss}
          onClick={() => {
            saveCurrentSelection();
            setLinkError('');
            setLinkBarOpen((p) => !p);
          }}
          title="URLリンクを挿入"
          className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200/80 bg-white px-2 text-xs font-bold text-indigo-700 hover:bg-indigo-50/70"
        >
          <Link2 className="h-3.5 w-3.5" />
          <span>リンク</span>
        </button>
        <button
          type="button"
          onMouseDown={preventFocusLoss}
          onClick={() => runExecCommand('unlink')}
          title="リンク解除"
          aria-label="リンク解除"
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-transparent text-slate-600 hover:border-slate-200 hover:bg-white"
        >
          <Unlink className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onMouseDown={preventFocusLoss}
          onClick={() => {
            restoreSelectionAndFocus();
            document.execCommand('removeFormat');
            document.execCommand('formatBlock', false, 'p');
            saveCurrentSelection();
          }}
          title="選択範囲の書式をクリア"
          className="inline-flex h-7 items-center gap-1 rounded-lg border border-transparent px-2 text-xs font-semibold text-slate-500 hover:border-slate-200 hover:bg-white hover:text-slate-700"
        >
          <Eraser className="h-3.5 w-3.5" />
          <span>書式クリア</span>
        </button>
      </div>

      {/* Inline URL Link Insertion Sub-Bar */}
      {linkBarOpen && (
        <div className="border-b border-indigo-100 bg-indigo-50/40 px-3 py-2 text-xs space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-indigo-900">リンク先URL:</span>
            <input
              type="text"
              inputMode="url"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={linkUrlInput}
              onChange={(e) => setLinkUrlInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  handleApplyLink();
                }
              }}
              placeholder="https://example.com"
              className="min-w-[200px] flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700 focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleApplyLink}
              className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1 font-bold text-indigo-700 hover:bg-indigo-100"
            >
              挿入する
            </button>
            <button
              type="button"
              onClick={() => setLinkBarOpen(false)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-600 hover:bg-slate-50"
            >
              閉じる
            </button>
          </div>
          {linkError && (
            <p className="text-[11px] font-semibold text-rose-600">
              {linkError}
            </p>
          )}
        </div>
      )}

      {/* Editable Rich Content Canvas */}
      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label="掲示本文（書式編集）"
        onKeyUp={saveCurrentSelection}
        onMouseUp={() => {
          saveCurrentSelection();
          if (colorMenuOpen) setColorMenuOpen(false);
          if (bgMenuOpen) setBgMenuOpen(false);
        }}
        onPaste={handlePaste}
        className="min-h-[190px] max-h-[380px] overflow-y-auto px-4 py-3 text-base leading-relaxed text-slate-700 focus:outline-none [&_font[size='2']]:text-[13px] [&_font[size='3']]:text-base [&_font[size='5']]:text-[19px] [&_font[size='6']]:text-[23px]"
      />
    </div>
  );
}

// ============================================================================
// Pure React Rich Text Viewer (Zero dangerouslySetInnerHTML!)
// ============================================================================
function renderAutoLinkedString(text: string): React.ReactNode {
  const urlRegex = /(https?:\/\/[^\s<>"']+)/g;
  const parts = text.split(urlRegex);
  return parts.map((part, idx) => {
    if (/^https?:\/\//.test(part)) {
      return (
        <a
          key={idx}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-0.5 font-semibold text-indigo-600 underline decoration-indigo-300 underline-offset-2 hover:text-indigo-800 break-all"
        >
          <span>{part}</span>
          <ExternalLink className="inline h-3 w-3 shrink-0" />
        </a>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function renderRichSpanNode(span: RichSpan, key: number): React.ReactNode {
  const lines = span.t.split('\n');
  const contentWithBreaks = lines.map((line, i) => (
    <React.Fragment key={i}>
      {i > 0 && <br />}
      {span.href ? line : renderAutoLinkedString(line)}
    </React.Fragment>
  ));

  const classes: string[] = [];
  if (span.b) classes.push('font-bold');
  if (span.i) classes.push('italic');
  if (span.u && span.s) {
    classes.push('[text-decoration-line:underline_line-through]');
  } else if (span.u) {
    classes.push('underline underline-offset-2');
  } else if (span.s) {
    classes.push('line-through');
  }

  if (span.size) {
    const sm = RICH_FONT_SIZE_META.find((m) => m.key === span.size);
    if (sm) classes.push(sm.viewerClass);
  }
  if (span.color) {
    const cm = RICH_TEXT_COLOR_META.find((m) => m.key === span.color);
    if (cm) classes.push(cm.viewerClass);
  }
  if (span.bg) {
    const bm = RICH_BG_COLOR_META.find((m) => m.key === span.bg);
    if (bm) classes.push(bm.viewerClass);
  }

  const safeHref = normalizeSafeHttpUrl(span.href);
  if (safeHref) {
    return (
      <a
        key={key}
        href={safeHref}
        target="_blank"
        rel="noopener noreferrer"
        className={`inline-flex items-center gap-0.5 text-indigo-600 underline decoration-indigo-300 underline-offset-2 hover:text-indigo-800 break-all ${classes.join(
          ' '
        )}`}
      >
        <span>{contentWithBreaks}</span>
        <ExternalLink className="inline h-3 w-3 shrink-0" />
      </a>
    );
  }

  if (classes.length === 0) {
    return <React.Fragment key={key}>{contentWithBreaks}</React.Fragment>;
  }

  return (
    <span key={key} className={classes.join(' ')}>
      {contentWithBreaks}
    </span>
  );
}

export function BulletinRichViewer({
  richContentJson,
  fallbackPlain,
}: {
  richContentJson?: string;
  fallbackPlain: string;
}) {
  const doc = parseStoredRichDoc(richContentJson, fallbackPlain);

  return (
    <div className="space-y-2 text-base leading-relaxed text-slate-700 break-words">
      {doc.blocks.map((block, bIdx) => {
        if (block.type === 'hr') {
          return <hr key={bIdx} className="my-3 border-slate-200" />;
        }

        const alignClass =
          block.type === 'p' || block.type === 'quote'
            ? block.align === 'center'
              ? 'text-center'
              : block.align === 'right'
                ? 'text-right'
                : 'text-left'
            : '';

        if (block.type === 'quote') {
          return (
            <blockquote
              key={bIdx}
              className={`my-2 rounded-r-lg border-l-4 border-indigo-300 bg-indigo-50/40 px-3.5 py-2 text-slate-700 ${alignClass}`}
            >
              {block.children.length === 0 ? (
                <br />
              ) : (
                block.children.map((sp, sIdx) => renderRichSpanNode(sp, sIdx))
              )}
            </blockquote>
          );
        }

        if (block.type === 'p') {
          return (
            <p key={bIdx} className={`min-h-[1.35em] ${alignClass}`}>
              {block.children.length === 0 ? (
                <br />
              ) : (
                block.children.map((sp, sIdx) => renderRichSpanNode(sp, sIdx))
              )}
            </p>
          );
        }

        if (block.type === 'ul') {
          return (
            <ul key={bIdx} className="my-1.5 list-disc space-y-0.5 pl-6">
              {block.items.map((it, iIdx) => (
                <li key={iIdx}>
                  {it.children.length === 0 ? (
                    <br />
                  ) : (
                    it.children.map((sp, sIdx) => renderRichSpanNode(sp, sIdx))
                  )}
                </li>
              ))}
            </ul>
          );
        }

        if (block.type === 'ol') {
          return (
            <ol key={bIdx} className="my-1.5 list-decimal space-y-0.5 pl-6">
              {block.items.map((it, iIdx) => (
                <li key={iIdx}>
                  {it.children.length === 0 ? (
                    <br />
                  ) : (
                    it.children.map((sp, sIdx) => renderRichSpanNode(sp, sIdx))
                  )}
                </li>
              ))}
            </ol>
          );
        }

        return null;
      })}
    </div>
  );
}
