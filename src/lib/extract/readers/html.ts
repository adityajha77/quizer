import { toLine, type Line, type Segment } from "../lines";
import type { Block } from "../pipeline";

const BLOCK = /^(?:p|div|h[1-6]|section|article|header|footer|main|blockquote|pre|dd|dt|dl|form|fieldset|label|figure)$/;
const BOLD = /^(?:strong|b|mark)$/;
const LETTERS = "ABCDEF";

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
      blocks.push({ type: "table", rows: tableRows(el) });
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
    const strong = em || BOLD.test(tag) || /font-weight:\s*(?:bold|[6-9]00)|background(?:-color)?:\s*(?!transparent|white|#fff)/i.test(el.getAttribute("style") ?? "");
    el.childNodes.forEach((c) => walk(c, strong, depth));
    if (block) endLine();
  };
  walk(root, false, 0);
  endLine();
  blocks.push({ type: "lines", lines });
  return blocks.filter((b) => (b.type === "lines" ? b.lines.length : b.rows.length));
}

function tableRows(table: Element): string[][] {
  return [...table.querySelectorAll("tr")].map((tr) =>
    [...tr.children].map((td) => {
      const parts = [...td.querySelectorAll("p, li")].map((p) => p.textContent ?? "");
      return (parts.length > 1 ? parts.join("\n") : (td.textContent ?? "")).trim();
    }),
  );
}
