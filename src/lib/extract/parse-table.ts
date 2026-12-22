import type { Flag, ParsedQuestion } from "../types";
import { labelIndex, resolveAnswer, same } from "./answers";
import { clean, isEmphasised, type Line } from "./lines";
import { markerAt, STYLES } from "./markers";

type Role = "num" | "question" | "option" | "options" | "answer" | "explanation";

export function role(cell: string): { role: Role; index?: number } | null {
  const c = clean(cell).toLowerCase().replace(/[_*]+/g, " ").replace(/\s+/g, " ").trim();
  if (!c || c.length > 45) return null;
  if (/^(?:s\.?\s*(?:no|n|r)\.?|sr\.?\s*(?:no\.?)?|sl\.?\s*(?:no\.?)?|serial.*|no\.?|#|id|q\.?\s*(?:no|id|#)\.?|question\s*(?:no|number|id|#)\.?|number|क्रम.*|क्र\.?.*)$/.test(c)) return { role: "num" };
  if (/^(?:explanation|reason|solution|rationale|description|hint|feedback|व्याख्या)/.test(c)) return { role: "explanation" };
  if (/^(?:correct|right|ans|answer|key|उत्तर|सही)/.test(c) && !/^answers? ?(?:[a-f]|[1-6])$/.test(c)) return { role: "answer" };
  if (/^(?:options|choices|answers|विकल्प)$/.test(c)) return { role: "options" };
  const o = /^(?:(?:options?|opts?|choices?|answers?|alternatives?|विकल्प)\s*[-:.#]*\s*)?[([]?\s*([a-f1-6कखगघ]|i{1,3}|iv|one|two|three|four|five|six)\s*[)\].]?$/.exec(c);
  if (o) {
    const word = ["one", "two", "three", "four", "five", "six"].indexOf(o[1]);
    return { role: "option", index: word >= 0 ? word : labelIndex(o[1]) };
  }
  if (/^(?:q|ques|mcqs?|questions?|question\s*(?:text|statement|title|description)|problem|statement|प्रश्न)$/.test(c) || /^questions?\b/.test(c)) return { role: "question" };
  return null;
}

interface Layout {
  start: number;
  question: number;
  options: number[];
  combined?: number;
  answer?: number;
  explanation?: number;
  num?: number;
}

function fromHeader(rows: string[][]): Layout | null {
  for (let r = 0; r < Math.min(rows.length, 12); r++) {
    const roles = rows[r].map(role);
    const find = (x: Role) => {
      const i = roles.findIndex((y) => y?.role === x);
      return i < 0 ? undefined : i;
    };
    const question = find("question");
    const options = roles
      .flatMap((x, i) => (x?.role === "option" ? [{ i, index: x.index! }] : []))
      .sort((a, b) => a.index - b.index)
      .map((x) => x.i);
    const combined = options.length ? undefined : find("options");
    if (question === undefined || (options.length < 2 && combined === undefined)) continue;
    return { start: r + 1, question, options, combined, answer: find("answer"), explanation: find("explanation"), num: find("num") };
  }
  return null;
}

/** No header: work out each column's job from what it holds. */
function fromContent(rows: string[][]): Layout | null {
  const full = rows.filter((r) => r.filter(Boolean).length >= 4);
  if (full.length < 1 || full.length < rows.filter((r) => r.some(Boolean)).length * 0.6) return null;
  const width = Math.max(...full.map((r) => r.length));
  const cols = Array.from({ length: width }, (_, c) => full.map((r) => r[c] ?? ""));
  const share = (c: string[], test: (v: string, i: number) => boolean) => c.filter((v, i) => test(v, i)).length / full.length;

  const num = share(cols[0], (v) => /^(?:q\.?\s*)?\d{1,4}[.)]?$/i.test(v)) > 0.8 && share(cols[0], (v, i) => i === 0 || parseInt(v.replace(/\D/g, "")) > parseInt((cols[0][i - 1] ?? "").replace(/\D/g, ""))) > 0.8 ? 0 : undefined;
  const question = num === 0 ? 1 : 0;
  const avg = (c: string[]) => c.reduce((n, v) => n + v.length, 0) / full.length;
  if (avg(cols[question]) < 8) return null;

  let answer: number | undefined;
  for (let c = width - 1; c > question; c--) {
    const letters = share(cols[c], (v) => /^[([]?[A-Fa-f][)\].]?$/.test(v) || /^(?:option|ans(?:wer)?)\s*[:\-]?\s*[a-f1-6]$/i.test(v));
    const repeats = share(cols[c], (v, i) => !!v && full[i].some((x, k) => k !== c && k > question && same(x) === same(v)));
    const digits = c === width - 1 || c === question + 1 ? share(cols[c], (v) => /^[1-6]$/.test(v)) : 0;
    const optionsLeft = width - question - 2;
    if (optionsLeft >= 2 && (letters > 0.8 || (repeats > 0.8 && c === width - 1) || (digits > 0.9 && optionsLeft >= 4))) {
      answer = c;
      break;
    }
  }
  const after = answer !== undefined && answer < width - 1 && answer > question + 1 ? answer : width;
  const options = Array.from({ length: after }, (_, c) => c).filter((c) => c > question && c !== answer && share(cols[c], Boolean) > 0.2);
  if (options.length < 2 || options.length > 6) return null;
  const explanation = answer !== undefined && after === answer && avg(cols[answer + 1]) > 10 ? answer + 1 : undefined;
  return { start: 0, question, options, answer, explanation, num };
}

const stripLabel = (cell: string, i: number) => {
  for (const s of STYLES) {
    if (s.kind !== "strong") continue;
    const m = markerAt(cell, s, 0);
    if (m?.index === i && m.body < cell.length) return cell.slice(m.body);
  }
  return cell;
};

/** Returns null when the table does not look like one question per row. */
export function parseTable(input: string[][], styled?: Line[][][]): ParsedQuestion[] | null {
  const rows = input.map((r) => r.map((c) => clean(c ?? "")));
  const layout = fromHeader(rows) ?? fromContent(rows);
  if (!layout) return null;
  const out: ParsedQuestion[] = [];
  // The one bold, highlighted or coloured option of each row. A whole column in bold says nothing.
  const marks = rows.map((_, r) => {
    const on = layout.options.flatMap((c, i) => (r >= layout.start && styled?.[r]?.[c]?.some((l) => l.text) && styled[r][c].every((l) => !l.text || isEmphasised(l, 0, l.text.length)) ? [i] : []));
    return on.length === 1 ? on[0] : -1;
  });
  const used = marks.filter((m) => m >= 0);
  const marksCount = used.length < 4 || new Set(used).size > 1;
  for (let r = layout.start; r < rows.length; r++) {
    const row = rows[r];
    const text = (row[layout.question] ?? "").replace(/^(?:q(?:uestion)?\.?\s*\d{1,4}\s*[.):\-]?|\d{1,4}\s*[.)](?!\d))\s*/i, "");
    let cells = layout.options.map((c) => row[c] ?? "");
    if (layout.combined !== undefined) cells = splitCombined(input[r][layout.combined] ?? "");
    if (!text && !cells.some(Boolean)) continue;
    if (role(text)?.role === "question") continue; // the header again

    const labelled = cells.map((c, i) => stripLabel(c, i));
    const slots = labelled.map((t, i) => ({ t: clean(t), i })).filter((o) => o.t);
    const options = slots.map((o) => o.t);
    const rawAnswer = layout.answer === undefined ? "" : (row[layout.answer] ?? "");
    const hit = resolveAnswer(rawAnswer, labelled.map(clean));
    let answer = hit.answer.map((a) => slots.findIndex((o) => o.i === a)).filter((a) => a >= 0);
    if (!answer.length && !rawAnswer && marksCount && marks[r] >= 0) answer = [slots.findIndex((o) => o.i === marks[r])].filter((a) => a >= 0);
    const flags: Flag[] = [];
    if (options.length < 2) flags.push("few-options");
    if (!answer.length) flags.push("no-answer");
    else if (hit.guess) flags.push("answer-guess");
    if (!text) flags.push("no-text");
    const explanation = (layout.explanation !== undefined && row[layout.explanation]) || hit.explanation;
    const num = layout.num !== undefined ? parseInt(row[layout.num].replace(/\D/g, "")) : NaN;
    out.push({ ...(Number.isFinite(num) ? { num } : {}), text, options, answer, ...(explanation ? { explanation } : {}), flags });
  }
  return out.length ? out : null;
}

function splitCombined(cell: string): string[] {
  for (const sep of [/\r?\n/, /\s*\|\s*/, /\s*;\s*/, /\t/]) {
    const parts = cell.split(sep).map(clean).filter(Boolean);
    if (parts.length >= 2) return parts;
  }
  const byLabel = cell.split(/\s*(?:^|\s)[([]?[A-Fa-f][).\]]\s+/).filter(Boolean);
  if (byLabel.length >= 2) return byLabel;
  return cell.split(/\s*,\s*/).filter(Boolean);
}
