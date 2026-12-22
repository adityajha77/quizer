import type { Extraction, ParsedQuestion } from "../types";
import { same } from "./answers";
import { toLine, type Line } from "./lines";
import { parseTable, role } from "./parse-table";
import { parseLines } from "./parse-text";

export type Block = { type: "lines"; lines: Line[] } | { type: "table"; rows: string[][] };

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
    const table = parseTable(b.rows);
    if (table) {
      flush();
      questions.push(...table);
    } else buffer.push(...tableLines(b.rows), toLine(""));
  }
  flush();
  return { questions, leftover };
}

export function tableLines(rows: string[][]): Line[] {
  return rows.flatMap((r) => {
    const cells = r.map((c) => (c ?? "").trim());
    while (cells.length && !cells.at(-1)) cells.pop();
    const filled = cells.filter(Boolean);
    if (!filled.length) return [toLine("")];
    // The header row of a table that is read as text.
    if (filled.length > 1 && filled.every((c) => role(c)) && filled.some((c) => role(c)!.role === "question")) return [];
    // One cell holding a whole question over several lines, often with its number and answer in cells beside it.
    const big = filled.findIndex((c) => c.includes("\n"));
    if (big >= 0) {
      const num = big === 1 ? /^(?:q\.?\s*)?(\d{1,4})\s*[.)]?$/i.exec(filled[0]) : null;
      const cellLines = filled.slice(num ? 1 : 0).flatMap((c, i, all) => {
        if (i > 0 && i === all.length - 1 && /^[([]?[A-Fa-f](?:\s*[,&/]\s*[A-Fa-f])*[)\].]?$/.test(c)) return [`Answer: ${c}`];
        return c.split(/\r?\n/);
      });
      if (num) cellLines[0] = `${num[1]}\t${cellLines[0].replace(new RegExp(`^${num[1]}\\s*[.)]\\s*`), "")}`;
      return [...cellLines, ""].map((l) => toLine(l));
    }
    return [toLine(filled.join("\t"))];
  });
}

/** Everything the parser saw, as plain text. This is what the optional AI reader gets. */
export function blocksToText(blocks: Block[]): string {
  return blocks
    .map((b) =>
      b.type === "lines"
        ? b.lines.map(markEmphasis).join("\n")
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
