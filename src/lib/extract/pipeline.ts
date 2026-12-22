import type { Extraction, ParsedQuestion } from "../types";
import { same } from "./answers";
import { mendWords } from "./mend";
import { cut, toLine, type Line } from "./lines";
import { parseTable, role } from "./parse-table";
import { parseLines } from "./parse-text";

export type Block =
  | { type: "lines"; lines: Line[] }
  /** `styled` holds the same cells as lines of text that know what was bold or highlighted. */
  | { type: "table"; rows: string[][]; styled?: Line[][][] };

/** Turns whatever a reader found into questions. Tables that are not one question per row are read as text. */
export function extractFromBlocks(blocks: Block[]): Extraction {
  const questions: ParsedQuestion[] = [];
  const leftover: string[] = [];
  let buffer: Line[] = [];
  const flush = () => {
    if (!buffer.length) return;
    const r = parseLines(buffer);
    questions.push(...r.questions);
    leftover.push(...r.leftover);
    buffer = [];
  };
  for (const b of blocks) {
    if (b.type === "lines") {
      buffer.push(...b.lines);
      continue;
    }
    const table = parseTable(b.rows, b.styled);
    if (table) {
      flush();
      questions.push(...table);
    } else buffer.push(...tableLines(b.rows, b.styled), toLine(""));
  }
  flush();
  // All text at once: what one question shows about the file helps with the others.
  const fixed = mendWords(questions.flatMap((q) => [q.text, ...q.options, q.explanation ?? ""]));
  let i = 0;
  for (const q of questions) {
    q.text = fixed[i++];
    q.options = q.options.map(() => fixed[i++]);
    const why = fixed[i++];
    if (q.explanation) q.explanation = why;
    if ([q.text, ...q.options].some((t) => t.includes("\uFFFD")) && !q.flags.includes("reworded")) q.flags.push("reworded");
  }
  return { questions, leftover };
}

export function tableLines(rows: string[][], styled?: Line[][][]): Line[] {
  return rows.flatMap((r, y) => {
    const parts = (styled?.[y] ?? r.map((c) => (c ?? "").split(/\r?\n/).map((l) => toLine(l)))).map(trimBlank).filter((c) => c.length);
    const filled = parts.map((c) => c.map((l) => l.text).join("\n"));
    if (!filled.length) return [toLine("")];
    // The header row of a table that is read as text.
    if (filled.length > 1 && filled.every((c) => role(c)) && filled.some((c) => role(c)!.role === "question")) return [];
    // One cell holding a whole question over several lines, often with its number and answer in cells beside it.
    const big = filled.findIndex((c) => c.includes("\n"));
    if (big >= 0) {
      const num = big === 1 ? /^(?:q\.?\s*)?(\d{1,4})\s*[.)]?$/i.exec(filled[0]) : null;
      const cellLines = parts.slice(num ? 1 : 0).flatMap((c, i, all) => {
        const only = c.length === 1 ? c[0].text : "";
        return i > 0 && i === all.length - 1 && /^[([]?[A-Fa-f](?:\s*[,&/]\s*[A-Fa-f])*[)\].]?$/.test(only) ? [toLine(`Answer: ${only}`)] : c;
      });
      if (num) {
        const again = new RegExp(`^${num[1]}\\s*[.)]\\s*`).exec(cellLines[0].text);
        cellLines[0] = joinLines([toLine(num[1]), cut(cellLines[0], again ? [[0, again[0].length]] : [])]);
      }
      return [...cellLines, toLine("")];
    }
    return [joinLines(parts.map((c) => c[0]))];
  });
}

function trimBlank(cell: Line[]): Line[] {
  const from = cell.findIndex((l) => l.text);
  return from < 0 ? [] : cell.slice(from, cell.findLastIndex((l) => l.text) + 1);
}
const joinLines = (parts: Line[]): Line => ({ text: parts.map((p) => p.text).join("\t"), em: parts.flatMap((p, i) => (i ? [false, ...p.em] : p.em)) });

/** Everything the parser saw, as plain text. This is what the optional AI reader gets. */
export function blocksToText(blocks: Block[]): string {
  return blocks
    .map((b) =>
      b.type === "lines"
        ? b.lines.map(markEmphasis).join("\n")
        : b.styled
          ? b.styled.map((r) => r.map((c) => trimBlank(c).map(markEmphasis).join(" ")).join("\t")).join("\n")
          : b.rows.map((r) => r.map((c) => (c ?? "").trim()).join("\t")).join("\n"),
    )
    .join("\n\n");
}

function markEmphasis(l: Line): string {
  if (!l.em.some(Boolean) || l.em.every(Boolean)) return l.text;
  let out = "";
  let on = false;
  for (let i = 0; i < l.text.length; i++) {
    if (l.em[i] !== on) {
      out += "**";
      on = l.em[i];
    }
    out += l.text[i];
  }
  return on ? `${out}**` : out;
}

/** Same question, same options: used to follow mistakes across tests. */
export const questionKey = (q: Pick<ParsedQuestion, "text" | "options">) => `${same(q.text)}|${q.options.map(same).sort().join("|")}`;

/** Should we offer the AI reader? */
export function looksWeak(q: ParsedQuestion[]): boolean {
  if (q.length === 0) return true;
  return q.filter((x) => x.flags.some((f) => f !== "duplicate" && f !== "image")).length / q.length > 0.3;
}
