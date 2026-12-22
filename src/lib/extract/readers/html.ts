import { toLine, type Line, type Segment } from "../lines";
import type { Block } from "../pipeline";

const BLOCK = /^(?:p|div|h[1-6]|section|article|header|footer|main|blockquote|pre|dd|dt|dl|form|fieldset|label|figure)$/;
const BOLD = /^(?:strong|b|mark)$/;
const LETTERS = "ABCDEF";

/** An underlined gap is a blank to fill in: "The ____ package". */
function blank(el: Element): string | null {
  const t = el.textContent ?? "";
  if (el.tagName.toLowerCase() !== "u" || t.trim() || !/\t|[\s\u00a0]{3}/.test(t)) return null;
  return /^[.,;:?!)]/.test(el.nextSibling?.textContent ?? "") ? " ________" : " ________ ";
}
const isStrong = (el: Element) => BOLD.test(el.tagName.toLowerCase()) || /font-weight:\s*(?:bold|[6-9]00)|background(?:-color)?:\s*(?!transparent|white|#fff)/i.test(el.getAttribute("style") ?? "");

/** Word files (through mammoth) and web pages. Takes a parsed document so tests can pass their own. */
export function readHtml(root: Element): Block[] {
  const blocks: Block[] = [];
  let lines: Line[] = [];
  let segs: Segment[] = [];
  let single = 0; // running number for lists that Word split into one-item pieces
  const endLine = (force = false) => {
    if (segs.some((s) => s.text.trim()) || force) lines.push(toLine(segs));
    segs = [];
  };
  const walk = (node: Node, em: boolean, depth: number) => {
    if (node.nodeType === 3) {
      segs.push({ text: (node.nodeValue ?? "").replace(/[\r\n]+/g, " "), em });
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    if (/^(?:script|style|head|nav|noscript|template)$/.test(tag)) return;
    if (tag === "br") return endLine(true);
    if (tag === "img") return;
    if (tag === "table") {
      endLine();
      blocks.push({ type: "lines", lines });
      lines = [];
      const styled = [...el.querySelectorAll("tr")].map((tr) => [...tr.children].map(cellLines));
      blocks.push({ type: "table", rows: styled.map((r) => r.map((c) => c.map((l) => l.text).join("\n").trim())), styled });
      return;
    }
    if (tag === "ol" || tag === "ul") {
      endLine();
      const items = [...el.children].filter((c) => c.tagName.toLowerCase() === "li");
      const start = Number(el.getAttribute("start") ?? 1);
      items.forEach((li, i) => {
        let label = "• ";
        if (tag === "ol") {
          if (depth === 0) {
            const n = items.length === 1 ? ++single : start + i;
            label = `${n}. `;
          } else label = `${LETTERS[i] ?? i + 1}) `;
        }
        segs.push({ text: label });
        li.childNodes.forEach((c) => walk(c, em, depth + 1));
        endLine();
      });
      return;
    }
    const block = BLOCK.test(tag);
    if (block) endLine();
    const gap = blank(el);
    if (gap) return void segs.push({ text: gap, em });
    const strong = em || isStrong(el);
    el.childNodes.forEach((c) => walk(c, strong, depth));
    if (block) endLine();
  };
  walk(root, false, 0);
  endLine();
  blocks.push({ type: "lines", lines });
  return blocks.filter((b) => (b.type === "lines" ? b.lines.length : b.rows.length));
}

/** The text of one table cell, line by line. */
function cellLines(cell: Element): Line[] {
  const lines: Line[] = [];
  let segs: Segment[] = [];
  const end = () => {
    if (segs.some((s) => s.text.trim())) lines.push(toLine(segs));
    segs = [];
  };
  const walk = (node: Node, em: boolean) => {
    if (node.nodeType === 3) return void segs.push({ text: (node.nodeValue ?? "").replace(/[\r\n]+/g, " "), em });
    if (node.nodeType !== 1) return;
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    if (tag === "br") return end();
    const gap = blank(el);
    if (gap) return void segs.push({ text: gap, em });
    const block = BLOCK.test(tag) || /^(?:li|tr)$/.test(tag);
    if (block) end();
    el.childNodes.forEach((c) => walk(c, em || isStrong(el)));
    if (block) end();
  };
  cell.childNodes.forEach((c) => walk(c, isStrong(cell)));
  end();
  return lines;
}
