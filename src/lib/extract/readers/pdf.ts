import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { toLine, type Line, type Segment } from "../lines";
import { markFor, mendBreaks, mendMarks, UNREADABLE } from "../mend";
import type { Block } from "../pipeline";

interface Piece {
  text: string;
  x: number;
  y: number;
  w: number;
  size: number;
  em: boolean;
}
interface Row {
  y: number;
  size: number;
  pieces: Piece[];
}

export interface PdfText {
  blocks: Block[];
  /** Pages with no text layer, such as scans. 1-based. */
  scannedPages: number[];
}

export async function readPdfDocument(doc: PDFDocumentProxy, ops: Record<string, number>, onPage?: (n: number, of: number) => void): Promise<PdfText> {
  const pages: { rows: Row[]; height: number }[] = [];
  const scannedPages: number[] = [];
  const shapes = new Map<string, string>(); // characters the file gives no letters for
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const { pieces, height } = await readPage(page, ops, shapes);
    if (pieces.reduce((c, p) => c + p.text.trim().length, 0) < 12) scannedPages.push(n);
    pages.push({ height, rows: columns(pieces).flatMap(toRows) });
    page.cleanup();
    onPage?.(n, doc.numPages);
  }
  const repeated = repeatedRows(pages);
  const lines: Line[] = [];
  const full = new Set<number>(); // lines that run to the right edge of the text
  for (const p of pages) {
    const right = Math.max(...p.rows.map(rowEnd));
    p.rows.forEach((row, i) => {
      if (repeated.has(rowKey(row, p.height))) return;
      const prev = p.rows[i - 1];
      if (prev && prev.y - row.y > Math.max(prev.size, row.size) * 2.1) lines.push(toLine(""));
      if (rowEnd(row) > right - row.size * 1.5) full.add(lines.length);
      lines.push(rowLine(row));
    });
  }
  return { blocks: [{ type: "lines", lines: mendBreaks(mendMarks(lines), (i) => full.has(i)) }], scannedPages };
}

const rowEnd = (r: Row) => Math.max(...r.pieces.map((p) => p.x + p.w));

async function readPage(page: PDFPageProxy, ops: Record<string, number>, shapes: Map<string, string>) {
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const bold = new Map<string, boolean>();
  let colours: ReturnType<typeof colourStream> | null = null;
  try {
    const list = await page.getOperatorList();
    colours = colourStream(list, ops);
  } catch {
    // Colours are only a hint, so carry on without them.
  }
  const isBold = (font: string) => {
    if (!bold.has(font)) {
      let on = false;
      try {
        // "name" needs fontExtraProperties when the document is opened.
        const f = page.commonObjs.has(font) ? (page.commonObjs.get(font) as { name?: string; bold?: boolean; black?: boolean }) : null;
        on = !!f && (!!f.bold || !!f.black || /bold|black|heavy|semibold|demi/i.test(f.name ?? ""));
      } catch {}
      bold.set(font, on);
    }
    return bold.get(font)!;
  };

  let at = 0;
  const pieces: Piece[] = [];
  for (const item of content.items) {
    if (!("str" in item) || !item.str) continue;
    const [a, b, , d, x, y] = item.transform as number[];
    if (Math.abs(b) > Math.abs(a)) continue; // sideways watermark text
    let coloured = false;
    let text = item.str;
    const bare = item.str.replace(/\s/g, "");
    if (colours && bare) {
      const hit = colours.text.indexOf(bare, at);
      if (hit >= 0 && hit - at < 400) {
        coloured = colours.colour[hit] !== colours.main && colours.colour[hit + bare.length - 1] !== colours.main;
        at = hit + bare.length;
        const { glyph } = colours;
        let k = hit - 1;
        if (UNREADABLE.test(text)) text = text.replace(/\S/g, (c) => (k++, UNREADABLE.test(c) ? markFor(shapes, glyph.get(k) ?? "?") : c));
      }
    }
    if (UNREADABLE.test(text)) text = text.replace(new RegExp(UNREADABLE, "g"), markFor(shapes, "?"));
    pieces.push({ text, x, y, w: item.width, size: Math.abs(d) || item.height || 10, em: isBold(item.fontName) || coloured });
  }
  return { pieces, height: viewport.height };
}

/** Replays the page's drawing commands to learn the colour of each character. */
function colourStream(list: { fnArray: number[]; argsArray: unknown[] }, OPS: Record<string, number>) {
  let colour = "#000000";
  const stack: string[] = [];
  let text = "";
  const colours: string[] = [];
  const count = new Map<string, number>();
  const glyph = new Map<number, string>(); // which shape was drawn where no letter is known
  let font = "";
  list.fnArray.forEach((fn, i) => {
    const args = list.argsArray[i] as unknown[];
    if (fn === OPS.save) stack.push(colour);
    else if (fn === OPS.restore) colour = stack.pop() ?? colour;
    else if (fn === OPS.setFillRGBColor) colour = args.length >= 3 ? args.join(",") : String(args[0]);
    else if (fn === OPS.setFont) font = String(args[0]);
    else if (fn === OPS.showText)
      for (const g of (args[0] ?? []) as ({ unicode?: string; originalCharCode?: number } | number)[]) {
        if (typeof g !== "object" || !g?.unicode) continue;
        if (UNREADABLE.test(g.unicode)) glyph.set(text.length, `${font}:${g.originalCharCode}`);
        for (const ch of g.unicode.replace(/\s/g, "")) {
          for (let u = 0; u < ch.length; u++) colours.push(colour);
          text += ch;
          count.set(colour, (count.get(colour) ?? 0) + 1);
        }
      }
  });
  const main = [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? colour;
  return { text, colour: colours, main, glyph };
}

/** Splits a page set in two columns, reading the left one first. */
function columns(pieces: Piece[]): Piece[][] {
  const solid = pieces.filter((p) => p.text.trim());
  if (solid.length < 20) return [pieces];
  const left = Math.min(...solid.map((p) => p.x));
  const right = Math.max(...solid.map((p) => p.x + p.w));
  const width = right - left;
  const rows = toRows(solid);
  let best: { x: number; crossing: number } | null = null;
  for (let f = 0.38; f <= 0.62; f += 0.01) {
    const x = left + width * f;
    const crossing = rows.filter((r) => r.pieces.some((p) => p.x < x - 2 && p.x + p.w > x + 2)).length;
    if (!best || crossing < best.crossing) best = { x, crossing };
  }
  if (!best || best.crossing > rows.length * 0.08) return [pieces];
  const x = best.x;
  const L = solid.filter((p) => p.x + p.w / 2 < x);
  const R = solid.filter((p) => p.x + p.w / 2 >= x);
  const chars = (ps: Piece[]) => ps.reduce((n, p) => n + p.text.trim().length, 0);
  // An answer letter column, or options side by side, is not a page column.
  if (chars(R) < chars(L) * 0.25 || R.length < 8) return [pieces];
  const rRows = toRows(R).map((r) => rowLine(r).text);
  const starts = rRows.filter((t) => /^(?:q\w*\.?\s*)?\d{1,4}\s*[.)]/i.test(t) || /^[([]?[Aa][)\].]?\s/.test(t)).length;
  const laterOptions = rRows.filter((t) => /^[([]?[B-Fb-f][)\].]\s?/.test(t)).length;
  if (starts === 0 || (laterOptions > rRows.length * 0.8)) return [pieces];
  const top = solid.filter((p) => p.x < x - 2 && p.x + p.w > x + 2);
  const rest = (set: Piece[]) => set.filter((p) => !top.includes(p));
  const headY = Math.max(...rest(solid).map((p) => p.y));
  return [top.filter((p) => p.y >= headY), rest(L), rest(R), top.filter((p) => p.y < headY)].filter((g) => g.length);
}

/**
 * An "Answer" column holds one letter per question, set at its own height between two options.
 * Returns those letters, so each can join the nearest row instead of pulling two rows apart.
 */
function answerColumn(pieces: Piece[]): Set<Piece> {
  const lone = pieces.filter((p) => /^[([]?[A-Fa-f][)\]]?$/.test(p.text.trim()));
  if (lone.length < 3) return new Set();
  const left = Math.min(...pieces.map((p) => p.x));
  const right = Math.max(...pieces.map((p) => p.x + p.w));
  const far = lone.filter((p) => p.x > left + (right - left) * 0.6);
  return new Set(far.filter((p) => far.filter((q) => Math.abs(q.x - p.x) < p.size * 0.7).length >= 3));
}

function toRows(pieces: Piece[]): Row[] {
  const rows: Row[] = [];
  const solid = pieces.filter((p) => p.text.trim());
  const answers = answerColumn(solid);
  const sorted = solid.filter((p) => !answers.has(p)).sort((a, b) => b.y - a.y || a.x - b.x);
  for (const p of sorted) {
    const row = rows.at(-1);
    if (row && Math.abs(row.y - p.y) < Math.max(2, Math.min(row.size, p.size) * 0.45)) {
      row.pieces.push(p);
      row.size = Math.max(row.size, p.size);
    } else rows.push({ y: p.y, size: p.size, pieces: [p] });
  }
  for (const p of answers) {
    const near = rows.reduce<Row | null>((best, r) => (!best || Math.abs(r.y - p.y) < Math.abs(best.y - p.y) ? r : best), null);
    if (near && Math.abs(near.y - p.y) < p.size * 1.6 && !near.pieces.some((q) => answers.has(q))) near.pieces.push(p);
    else rows.push({ y: p.y, size: p.size, pieces: [p] });
  }
  if (answers.size) rows.sort((a, b) => b.y - a.y);
  for (const r of rows) r.pieces.sort((a, b) => a.x - b.x);
  return rows;
}

function rowLine(row: Row): Line {
  const out: Segment[] = [];
  let end: number | null = null;
  row.pieces.forEach((p, i) => {
    if (end !== null) {
      const gap = p.x - end;
      const lastLetter = i === row.pieces.length - 1 && /^[([]?[A-Fa-f][)\]]?$/.test(p.text.trim());
      if (gap > p.size * (lastLetter ? 1 : 1.7)) out.push({ text: "\t" });
      else if (gap > p.size * 0.14) out.push({ text: " " });
    }
    out.push({ text: p.text, em: p.em });
    end = p.x + p.w;
  });
  return toLine(out);
}

/** Page numbers change from page to page, so "Page 3 of 9" counts as the same row. Other text must match exactly. */
const rowKey = (r: Row, height: number) => {
  const text = r.pieces.map((p) => p.text).join(" ").replace(/\s+/g, " ").trim();
  const bare = text.replace(/\d+/g, "#");
  return `${Math.round((r.y / height) * 60)}|${/^(?:[-–|\s.]*(?:page|pg|p)?[-–|\s.:]*#[-–|\s./]*(?:(?:of|page)?\s*#?)?[-–|\s.]*)$/i.test(bare) ? bare : text}`;
};

/** Headers, footers and page numbers: the same row near the edge of many pages. */
function repeatedRows(pages: { rows: Row[]; height: number }[]): Set<string> {
  if (pages.length < 2) return new Set();
  const count = new Map<string, number>();
  for (const p of pages) {
    const keys = new Set(p.rows.filter((r) => (r.y > p.height * 0.9 || r.y < p.height * 0.1) && !/^[([]?[A-Fa-f][)\].\s]/.test(rowLine(r).text)).map((r) => rowKey(r, p.height)));
    for (const k of keys) count.set(k, (count.get(k) ?? 0) + 1);
  }
  const need = Math.max(2, Math.ceil(pages.length * 0.5));
  return new Set([...count].filter(([, n]) => n >= need).map(([k]) => k));
}
