/**
 * PDF renderer of the Document Template Engine (pdf-lib, A4 portrait).
 * The same layout JSON drives the editor preview and the issued PDF, so an
 * issued document can always be re-printed exactly from its stored version
 * and frozen data.
 */
import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb, degrees } from 'pdf-lib';
import { Layout, Item } from './doc.fields';

const PT = 72 / 25.4; // points per mm
const A4 = { w: 210, h: 297 };

export interface Asset { id: number; mime_type: string; data: Buffer }
export interface RenderOptions { watermark?: string; labels?: Record<string, string> }

type Fonts = { regular: PDFFont; bold: PDFFont; italic: PDFFont; boldItalic: PDFFont };

const FONT_SETS = {
  TIMES: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold, StandardFonts.TimesRomanItalic, StandardFonts.TimesRomanBoldItalic],
  HELVETICA: [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.HelveticaBoldOblique],
  COURIER: [StandardFonts.Courier, StandardFonts.CourierBold, StandardFonts.CourierOblique, StandardFonts.CourierBoldOblique],
} as const;

function hex(c: string | undefined) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c ?? '#000000');
  return m ? rgb(parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255) : rgb(0, 0, 0);
}

/** Standard PDF fonts cover Latin text only; anything else prints as '?' instead of failing. */
function safe(font: PDFFont, text: string): string {
  let out = '';
  for (const ch of text.replace(/[\r\t]/g, ' ')) {
    try { font.encodeText(ch); out += ch; } catch { out += '?'; }
  }
  return out;
}

function wrap(font: PDFFont, size: number, text: string, width: number): string[] {
  const lines: string[] = [];
  for (const para of text.split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    let line = '';
    for (const w of words) {
      const next = line ? `${line} ${w}` : w;
      if (font.widthOfTextAtSize(next, size) <= width || !line) {
        // A single word longer than the width is cut
        if (!line && font.widthOfTextAtSize(next, size) > width) {
          let part = '';
          for (const ch of next) {
            if (font.widthOfTextAtSize(part + ch, size) > width && part) { lines.push(part); part = ''; }
            part += ch;
          }
          line = part;
        } else line = next;
      } else { lines.push(line); line = w; }
    }
    lines.push(line);
  }
  return lines;
}

export function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/g, (_, k) => values[k] ?? '');
}

/** Draws text inside a box (mm from top-left). Returns the height used in mm. */
function drawText(page: PDFPage, fonts: Fonts, text: string, x: number, y: number, w: number,
  o: { size: number; bold?: boolean; italic?: boolean; underline?: boolean; align?: string; color?: string; lineHeight?: number }) {
  const font = o.bold && o.italic ? fonts.boldItalic : o.bold ? fonts.bold : o.italic ? fonts.italic : fonts.regular;
  const lh = (o.lineHeight ?? 1.25) * o.size / PT;
  const lines = wrap(font, o.size, safe(font, text), w * PT);
  lines.forEach((line, i) => {
    const tw = font.widthOfTextAtSize(line, o.size) / PT;
    const lx = o.align === 'CENTER' ? x + (w - tw) / 2 : o.align === 'RIGHT' ? x + w - tw : x;
    const baseline = y + i * lh + o.size / PT * 0.85;
    page.drawText(line, { x: lx * PT, y: (A4.h - baseline) * PT, size: o.size, font, color: hex(o.color) });
    if (o.underline && line) {
      const uy = (A4.h - baseline - o.size / PT * 0.12) * PT;
      page.drawLine({ start: { x: lx * PT, y: uy }, end: { x: (lx + tw) * PT, y: uy }, thickness: Math.max(0.5, o.size / 18), color: hex(o.color) });
    }
  });
  return lines.length * lh;
}

async function embedAsset(doc: PDFDocument, a: Asset) {
  if (a.mime_type === 'image/png') return { kind: 'img' as const, v: await doc.embedPng(a.data) };
  if (a.mime_type === 'image/jpeg' || a.mime_type === 'image/jpg') return { kind: 'img' as const, v: await doc.embedJpg(a.data) };
  if (a.mime_type === 'application/pdf') {
    const [p] = await doc.embedPdf(a.data, [0]);
    return { kind: 'pdf' as const, v: p };
  }
  return null;
}

export async function renderPdf(layout: Layout, values: Record<string, string>, assets: Map<number, Asset>, opts: RenderOptions = {}): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.setTitle(opts.labels?.title ?? 'Document');
  doc.setProducer('Samagra ERP');
  const page = doc.addPage([A4.w * PT, A4.h * PT]);
  const set = FONT_SETS[layout.font.family];
  const fonts: Fonts = {
    regular: await doc.embedFont(set[0]), bold: await doc.embedFont(set[1]),
    italic: await doc.embedFont(set[2]), boldItalic: await doc.embedFont(set[3]),
  };
  const cache = new Map<number, Awaited<ReturnType<typeof embedAsset>>>();
  const get = async (id: number | null | undefined) => {
    if (!id) return null;
    if (!cache.has(id)) { const a = assets.get(id); cache.set(id, a ? await embedAsset(doc, a) : null); }
    return cache.get(id) ?? null;
  };

  // Letterhead fills the page
  const bg = await get(layout.background.assetId);
  if (bg?.kind === 'img') page.drawImage(bg.v, { x: 0, y: 0, width: A4.w * PT, height: A4.h * PT });
  if (bg?.kind === 'pdf') page.drawPage(bg.v, { x: 0, y: 0, width: A4.w * PT, height: A4.h * PT });

  // Free items
  for (const it of layout.items) await drawItem(page, fonts, it, layout, values, get);

  // Flow rows: [n.] label : value, value wraps within the remaining width
  const f = layout.flow;
  const m = layout.page.margins;
  const left = m.left, width = A4.w - m.left - m.right;
  const numW = f.numbered ? 8 : 0;
  let y = f.top;
  let n = 0;
  for (const row of f.fields) {
    if (!row.visible) continue;
    n++;
    const value = values[row.key] ?? '';
    const common = { size: f.fontSize, color: layout.font.color };
    if (f.numbered) drawText(page, fonts, `${n}.`, left, y, numW, common);
    const lh = drawText(page, fonts, row.label, left + numW, y, f.labelWidth - 3, { ...common, bold: f.labelBold });
    drawText(page, fonts, ':', left + numW + f.labelWidth - 3, y, 3, common);
    const vx = left + numW + f.labelWidth + 1;
    const vh = drawText(page, fonts, value || ' ', vx, y, width - (vx - left), { ...common, bold: f.valueBold, underline: f.underlineValues && !!value });
    y += Math.max(lh, vh) + f.lineGap;
  }

  if (opts.watermark) {
    const wm = opts.watermark.toUpperCase();
    const size = 72;
    const tw = fonts.bold.widthOfTextAtSize(wm, size);
    page.drawText(wm, {
      x: (A4.w * PT - tw * Math.cos(Math.PI / 6)) / 2, y: (A4.h * PT) / 2 - tw * Math.sin(Math.PI / 6) / 2,
      size, font: fonts.bold, color: rgb(0.75, 0.1, 0.1), opacity: 0.18, rotate: degrees(30),
    });
  }
  return Buffer.from(await doc.save());
}

async function drawItem(page: PDFPage, fonts: Fonts, it: Item, layout: Layout, values: Record<string, string>,
  get: (id: number | null | undefined) => Promise<{ kind: 'img' | 'pdf'; v: any } | null>) {
  if (it.type === 'LINE') {
    const y = (A4.h - it.y) * PT;
    page.drawLine({ start: { x: it.x * PT, y }, end: { x: (it.x + it.w) * PT, y: (A4.h - it.y - it.h) * PT }, thickness: 0.8, color: hex(it.color ?? layout.font.color) });
    return;
  }
  if (it.type === 'IMAGE') {
    const a = await get(it.assetId);
    if (!a) return;
    // Fit inside the box, keeping the aspect ratio, centred
    const iw = a.kind === 'img' ? a.v.width : a.v.width, ih = a.kind === 'img' ? a.v.height : a.v.height;
    const s = Math.min((it.w * PT) / iw, (it.h * PT) / ih);
    const w = iw * s, h = ih * s;
    const x = it.x * PT + (it.w * PT - w) / 2, y = (A4.h - it.y - it.h) * PT + (it.h * PT - h) / 2;
    if (a.kind === 'img') page.drawImage(a.v, { x, y, width: w, height: h });
    else page.drawPage(a.v, { x, y, width: w, height: h });
    return;
  }
  const text = fill(it.text ?? '', values);
  if (!text.trim()) return;
  drawText(page, fonts, text, it.x, it.y, it.w, {
    size: it.fontSize ?? layout.font.size, bold: it.bold, italic: it.italic, underline: it.underline, align: it.align, color: it.color ?? layout.font.color,
  });
}
