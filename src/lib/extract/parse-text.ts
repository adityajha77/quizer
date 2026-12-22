import type { Extraction, Flag, ParsedQuestion } from "../types";
import { answerInline, answerLine, explanationLine, labelIndex, resolveAnswer, same } from "./answers";
import { findKeys, type KeyBlock } from "./answer-key";
import { clean, cut, isEmphasised, type Line } from "./lines";
import { markerAt, readSequence, STYLES, styleById, type Marker, type Style } from "./markers";

interface Draft {
  num?: number;
  numDelim?: string;
  lines: { text: string; em: boolean }[];
  options: { index: number; text: string; marked: boolean; em: boolean }[];
  style?: Style;
  answer?: string;
  /** A letter found at the right side of the question line. */
  trail?: string;
  /** A final letter with only one space before it, as in "vitamin B". */
  weakTrail?: string;
  keyAnswer?: string;
  explanation?: string;
  mode: "body" | "explain";
  awaitingAnswer?: boolean;
  answered?: boolean;
  listNext?: number;
  at: number; // line where it started
}

const TICK = "✓✔☑✅√►→";
const LEAD_MARK = new RegExp(`^(?:[${TICK}]|\\*(?!\\*)|\\[[xX]\\])\\s*`, "u");
const TAIL_MARK = new RegExp(`\\s*(?:[${TICK}]+|\\*+|[(\\[]\\s*(?:correct|right|ans|answer|सही|उत्तर)(?:\\s+(?:answer|option))?\\s*[)\\]]|[-–]\\s*(?:correct|right)(?:\\s+answer)?)\\s*$`, "iu");
const NOISE = /^(?:page\s*[-:]?\s*\d+(?:\s*(?:of|\/)\s*\d+)?|\d+\s*\|\s*page|page\s*\|\s*\d+|-+\s*\d+\s*-+|[-_=*~•\s]{3,}|https?:\/\/\S+|www\.\S+)$/i;
const HEADING = /^(?:section|chapter|unit|part|module|topic|subject|time|max(?:imum)?\.?\s*marks|total\s*(?:marks|questions)|duration|instructions?|directions?|note|date|name|roll\s*no|multiple\s*choice\s*questions?|mcqs?)\b(?=.*[:\-–\d]|\s*\w{0,12}$)/i;
/** "Chapter 2: Vaccines" on a line of its own between questions. */
const TITLE = /^(?:section|chapter|unit|part|module|topic)\s*[-–:.]?\s*(?:\d{1,3}|[A-Z]|[IVX]{1,5})(?:\s*[-–:.)]\s*[^\t?]*)?$/i;
const BULLET = /^[•●○◦▪■□☐❑❖➢·‣-]\s+/;
const PLAUSIBLE_WRAP = /^[a-z(,;]/;

const NUM_PREFIX = /^(?:q(?:ue(?:s(?:tion)?)?)?|प्रश्न|प्र)\s*\.?\s*(?:no\.?|number|संख्या|सं\.?|क्र\.?)?\s*[-.:#]*\s*[([]?\s*([\d०-९]{1,4})\s*[)\]]?\s*(?:[:)–—।\]]|[-.](?![-.]))*\s*(.*)$/iu;
const NUM_DELIM = /^(?:([([])\s*([\d०-९]{1,4})\s*[)\]]\s*[.:]?|([\d०-९]{1,4})\s?([)\]:।–\t]|[.-](?![.-]))(?:[)\]:।–\t]|[.-](?![.-]))*)\s*(.*)$/u;
const NUM_BARE = /^(\d{1,4})\s+(\S.*)$/;

const toNumber = (s: string) => Number(s.replace(/[०-९]/g, (d) => String("०१२३४५६७८९".indexOf(d))));

interface Numbered {
  num: number;
  rest: string;
  delim: string;
  sure: boolean; // "Q5" or "5." rather than just "5"
}

function numbered(text: string): Numbered | null {
  let m = NUM_PREFIX.exec(text);
  if (m) return { num: toNumber(m[1]), rest: m[2], delim: "q", sure: true };
  m = NUM_DELIM.exec(text);
  if (m) {
    const n = m[2] ?? m[3];
    const delim = m[1] ? "wrap" : m[4];
    const rest = m[5];
    if (delim === "." && /^\d/.test(rest) && /^[\d०-९]{1,4}\.\d/.test(text)) return null; // 10.74 crore
    if (delim === ":" && /^\d/.test(rest)) return null; // 10:30
    if ((delim === "-" || delim === "–") && /^\d/.test(rest)) return null; // 1947-48
    return { num: toNumber(n), rest, delim, sure: delim !== "-" && delim !== "–" };
  }
  m = NUM_BARE.exec(text);
  return m ? { num: Number(m[1]), rest: m[2], delim: "bare", sure: false } : null;
}

export function parseLines(input: Line[]): Extraction {
  return new TextParser(input).run();
}

/** "- A) one   - B) two": the dashes are list bullets in front of real labels, so drop them. */
function plainLabels(input: Line[]): Line[] {
  const label = "(?=[([]?[A-Fa-f][)\\].:])";
  const bullet = "[-–—•*·▪●]\\s+";
  if (input.filter((l) => new RegExp(`^${bullet}${label}`).test(l.text)).length < 2) return input;
  const inner = new RegExp(`(?<=\\s)${bullet}(?=[([]?[B-Fb-f][)\\]])`, "g");
  const lead = new RegExp(`^${bullet}(?=[([]?[A-Fa-f][)\\].:]|\\*{0,2}(?:correct|ans|right))`, "i");
  return input.map((l) => {
    if (/^[-–—•*·]$/.test(l.text)) return { text: "", em: [] };
    const first = lead.exec(l.text);
    if (!first) return l;
    return cut(l, [[0, first[0].length], ...[...l.text.matchAll(inner)].map((m): [number, number] => [m.index, m.index + m[0].length])]);
  });
}

class TextParser {
  lines: Line[];
  drafts: Draft[] = [];
  leftover: string[] = [];
  cur: Draft | null = null;
  lastNum = 0;
  /** Last question number written as "5 Which…", without a dot. Lists inside questions never use this form. */
  lastBare = 0;

  constructor(input: Line[]) {
    this.lines = plainLabels(input).map((l) => (NOISE.test(l.text) ? { text: "", em: [] } : l));
  }

  run(): Extraction {
    const keys = findKeys(this.lines, (i) => this.questionAhead(i));
    let i = 0;
    let pendingKey: KeyBlock | null = null;
    let since = 0; // first draft not yet covered by a key
    for (const key of [...keys, null]) {
      const end = key ? key.from : this.lines.length;
      for (; i < end; i++) i = this.step(i, end);
      if (!key) break;
      this.close();
      i = key.to;
      if (since < this.drafts.length) {
        applyKey(this.drafts.slice(since), key);
        since = this.drafts.length;
      } else pendingKey = key;
    }
    this.close();
    if (pendingKey) applyKey(this.drafts.slice(since), pendingKey);

    let drafts = this.drafts;
    drafts.forEach(unlabelledOptions);
    const { kept, notes } = withoutNotes(drafts);
    drafts = kept;
    for (const d of notes) this.leftover.push(...d.lines.map((l) => l.text), ...d.options.map((o) => o.text));
    if (drafts.filter((d) => d.options.length >= 2).length === 0) {
      const blocks = this.blocks();
      if (blocks.length) {
        drafts = blocks;
        this.leftover = [];
      }
    }
    return { questions: finish(drafts), leftover: this.leftover };
  }

  /** Handles line i and returns the last line it used. */
  step(i: number, end: number): number {
    const line = this.lines[i];
    const raw = line.text;
    if (!raw) return i;
    const cur = this.cur;

    if (cur?.awaitingAnswer) {
      cur.awaitingAnswer = false;
      if (raw.length <= 80 && !numbered(raw)?.sure) {
        this.setAnswer(raw);
        return i;
      }
    }

    const ans = cur && (cur.lines.length || cur.options.length) ? answerLine(raw) : null;
    if (ans && cur) {
      cur.mode = "body";
      if (ans.explanation) cur.explanation = ans.explanation;
      if (ans.raw) this.setAnswer(ans.raw);
      else cur.awaitingAnswer = true;
      return i;
    }
    const why = cur && cur.options.length ? explanationLine(raw) : null;
    if (why !== null && cur) {
      cur.mode = "explain";
      cur.explanation = clean(`${cur.explanation ?? ""} ${why}`);
      return i;
    }

    // A letter alone on its line: an answer set apart from the text, or a label in its own table cell.
    const lone = /^[([]?([A-Fa-f])[)\].]?$/.exec(raw);
    if (lone && cur) {
      const idx = labelIndex(raw);
      const next = this.nextText(i);
      const isLabel = this.lines[next] && cur.lines.length > 0 && idx === cur.options.length && !(cur.options.length === 0 && this.startsRun(next)) && !this.freshAt(next, cur);
      if (isLabel && next < end) {
        const body = this.lines[next];
        cur.style ??= styleById("up-bare");
        this.addOption(cur, idx, body.text, isEmphasised(body, 0, body.text.length), LEAD_MARK.test(body.text));
        return next;
      }
      if (!cur.answer && !cur.trail) {
        cur.trail = lone[1];
        return i;
      }
    }

    if (this.takeOptions(i)) return i;

    const n = numbered(raw);
    if (n && this.isQuestionNumber(i, n)) {
      this.open(i, n);
      return i;
    }

    if (!cur) {
      if (HEADING.test(raw) && raw.length < 80) this.leftover.push(raw);
      else this.openPlain(i);
      return i;
    }

    if (cur.options.length > 0 && raw.length < 80 && TITLE.test(raw) && !this.startsRun(this.nextText(i))) {
      this.close();
      this.leftover.push(raw);
      return i;
    }

    if (cur.options.length === 0) {
      // A short title above the very first question.
      if (this.drafts.length === 0 && cur.num === undefined && cur.lines.length === 1 && this.blankBefore(i) && cur.lines[0].text.length < 60 && !/[?:.।]$|\.{3,}|_{2,}/.test(cur.lines[0].text) && this.ahead(i + 1) === "start") {
        this.leftover.push(cur.lines[0].text);
        this.cur = null;
        this.openPlain(i);
        return i;
      }
      this.addText(cur, line);
      return i;
    }

    // Text after options: the rest of the last option, an explanation, or a new question.
    const what = this.ahead(i + 1);
    if (what === "start") {
      const prev = cur.options.at(-1);
      const wraps = cur.mode === "body" && !cur.answered && !this.blankBefore(i) && PLAUSIBLE_WRAP.test(raw) && (prev?.text.length ?? 0) > 25 && !this.startsRun(this.nextText(i));
      if (!wraps) {
        this.close();
        this.openPlain(i);
        return i;
      }
    }
    if (cur.mode === "explain") cur.explanation = clean(`${cur.explanation ?? ""} ${raw}`);
    else if (HEADING.test(raw) && raw.length < 80) this.leftover.push(raw);
    else if (cur.answered || (this.blankBefore(i) && what !== "option")) this.leftover.push(raw);
    else {
      const last = cur.options.at(-1)!;
      const { text, marked } = this.optionTail(cur, raw);
      last.text = clean(`${last.text} ${text}`);
      last.marked ||= marked;
    }
    return i;
  }

  // ---- questions -------------------------------------------------------

  isQuestionNumber(i: number, n: Numbered): boolean {
    const cur = this.cur;
    if (n.delim === "q") return true;
    if (!n.sure) {
      if (n.num !== this.lastNum + 1 && !(n.delim === "bare" && this.lastBare && n.num === this.lastBare + 1)) return false;
      if (cur && cur.options.length < 2 && (cur.lines.length > 0 || cur.options.length > 0)) return false;
      return n.delim === "bare" ? /^(?:[\p{Lu}\p{Lo}"“'‘(_.…]|[-–—]{2,})/u.test(n.rest) : true;
    }
    if (!cur) return true;
    if (cur.options.length > 0) return n.num === this.lastNum + 1 || n.num === 1 || n.num > this.lastNum || cur.options.length >= 2;
    if (cur.lines.length === 0) return n.rest.length > 0 && n.num === (cur.num ?? 0) + 1;
    // No options yet: "1. … 2. … 3. …" may be statements inside the question.
    if (cur.listNext === n.num) {
      cur.listNext++;
      return false;
    }
    if (n.num === 1 && this.numberListAt(i, n)) {
      cur.listNext = 2;
      return false;
    }
    return true;
  }

  /** Is "1." at line i the start of a list inside the current question? */
  numberListAt(i: number, n: Numbered): boolean {
    let between = 0;
    for (let k = i + 1; k < Math.min(this.lines.length, i + 10); k++) {
      const t = this.lines[k].text;
      if (!t) continue;
      if (this.startsRun(k)) return false;
      const m = numbered(t);
      if (m && m.delim === n.delim && m.num === 2) return between < 2 || this.lettersAfterList(k, (x) => numbered(x)?.delim === n.delim, 10);
      between++;
    }
    return false;
  }

  open(i: number, n: Numbered) {
    this.close();
    this.lastNum = n.num;
    if (n.delim === "bare" || n.delim === "\t") this.lastBare = n.num;
    const d: Draft = { num: n.num, numDelim: n.delim, lines: [], options: [], mode: "body", at: i };
    this.cur = d;
    if (!n.rest) return;
    // The question itself is a picture, and only its answer is text.
    const only = n.rest.length < 40 ? answerLine(n.rest.replace(/^[-–•]\s+/, "")) : null;
    if (only?.raw) {
      d.answer = only.raw;
      return;
    }
    const from = this.lines[i].text.length - n.rest.length;
    const rest: Line = { text: n.rest, em: this.lines[i].em.slice(from) };
    this.addQuestionText(d, rest, i);
  }

  openPlain(i: number) {
    const d: Draft = { lines: [], options: [], mode: "body", at: i };
    this.cur = d;
    this.addQuestionText(d, this.lines[i], i);
  }

  /** First line of a question, which may also hold all the options. */
  addQuestionText(d: Draft, line: Line, i: number) {
    const next = this.nextText(i);
    if (!this.startsRun(next)) {
      for (const style of STYLES) {
        if (style.kind === "bare") continue;
        const need = style.kind === "weak" ? 3 : 2;
        const seq = readSequence(line.text, style, 0, 1);
        if (seq.length < need) continue;
        this.addText(d, slice(line, 0, seq[0].at));
        this.addRun(d, style, seq, line);
        return;
      }
    }
    this.addText(d, line);
  }

  addText(d: Draft, line: Line) {
    let text = line.text;
    const inline = answerInline(text);
    if (inline && text.slice(0, inline.at).trim()) {
      d.answer = inline.raw;
      if (inline.explanation) d.explanation = inline.explanation;
      text = text.slice(0, inline.at).trim();
    }
    const t = trailing(text);
    if (t && !d.trail && !d.answer) {
      if (t.weak) d.weakTrail = t.raw;
      else {
        d.trail = t.raw;
        text = t.text;
      }
    } else if (d.weakTrail && text) d.weakTrail = undefined; // the letter was mid-sentence
    if (t?.weak) d.weakTrail = t.raw;
    if (text) d.lines.push({ text: clean(text), em: isEmphasised(line, 0, line.text.length) });
  }

  close() {
    const d = this.cur;
    this.cur = null;
    if (!d) return;
    if (d.options.length === 0 && d.num === undefined && !d.answer && !d.trail) {
      // Could still be unlabelled options; blocks() looks at the raw lines again.
      this.leftover.push(...d.lines.map((l) => l.text));
      return;
    }
    this.drafts.push(d);
  }

  setAnswer(raw: string) {
    const d = this.cur!;
    d.answer = raw;
    if (d.options.length) d.answered = true;
  }

  // ---- options ---------------------------------------------------------

  /** Reads option labels on line i into the current question. */
  takeOptions(i: number): boolean {
    const cur = this.cur;
    if (!cur) return false;
    const full = this.lines[i];
    const lead = LEAD_MARK.exec(full.text);
    const line = lead ? slice(full, lead[0].length) : full;
    const marked = !!lead && !/^\*/.test(lead[0]) ? true : !!lead;

    if (cur.style) {
      const used = new Set(cur.options.map((o) => o.index));
      const want = cur.options.length ? Math.max(...used) + 1 : 0;
      if (cur.style.id === "bullet") {
        const b = BULLET.exec(line.text);
        if (!b) return false;
        this.addOption(cur, want, line.text.slice(b[0].length), isEmphasised(line, b[0].length, line.text.length), marked);
        return true;
      }
      let first = markerAt(line.text, cur.style, 0);
      let style = cur.style;
      if (!first) {
        // Files mix "A)" with "A." and "(A)". Accept a sibling style only for the exact next label.
        const family = cur.style.id.split("-")[0];
        for (const s of STYLES) {
          if (s.kind === "bare" || s.id.split("-")[0] !== family || s === cur.style) continue;
          const m = markerAt(line.text, s, 0);
          if (m && m.index === want) {
            first = m;
            style = s;
            break;
          }
        }
      }
      if (!first || used.has(first.index)) return false;
      if (style.kind === "bare" && first.index !== want && ![...Array(first.index).keys()].some((k) => !used.has(k))) return false;
      if (style.kind !== "strong" && first.index > want) return false;
      if (style.kind === "weak" && style.id.startsWith("num")) {
        const n = numbered(line.text);
        const nextQuestion = n && cur.num !== undefined && n.num === cur.num + 1 && n.delim === cur.numDelim;
        if (nextQuestion && cur.options.length >= 2) return false;
      }
      const seq = readSequence(line.text, style, first.index, 0, used);
      if (!seq.length || seq[0].at !== 0) return false;
      this.addRun(cur, style, this.ownLabels(i, style, seq), line, marked);
      return true;
    }

    if (cur.lines.length === 0 && cur.num === undefined) return false;
    const run = this.runAt(i, line);
    if (run) {
      this.addRun(cur, run.style, this.ownLabels(i, run.style, run.seq), line, marked);
      return true;
    }
    if (cur.lines.length && BULLET.test(line.text)) {
      const next = this.nextText(i);
      const more = this.lines[next] && BULLET.test(this.lines[next].text.replace(LEAD_MARK, ""));
      if (more && !this.lettersAfterList(i, (t) => BULLET.test(t))) {
        cur.style = { id: "bullet", kind: "weak", re: BULLET, index: () => 0 };
        return this.takeOptions(i);
      }
    }
    return false;
  }

  /** "(a) Only (b) is true" followed by a line that starts with "(b)": the inner label is just text. */
  ownLabels(i: number, style: Style, seq: Marker[]): Marker[] {
    const next = this.lines[this.nextText(i)]?.text.replace(LEAD_MARK, "");
    const below = next ? markerAt(next, style, 0)?.index : undefined;
    const cut = seq.findIndex((m, k) => k > 0 && m.index === below);
    return cut > 0 ? seq.slice(0, cut) : seq;
  }

  /** Does line i begin a run of options (A, then B)? */
  runAt(i: number, line: Line = this.lines[i]): { style: Style; seq: Marker[] } | null {
    if (!line?.text) return null;
    for (const style of STYLES) {
      const m = markerAt(line.text, style, 0);
      if (!m || m.index !== 0) continue;
      const seq = readSequence(line.text, style, 0, 0);
      if (!seq.length || seq[0].at !== 0) continue;
      if (seq.length < 2 && style.kind === "strong" && this.statements(i, style)) continue;
      if (style.kind === "weak") {
        if (seq.length < 2 && !this.partnerBelow(i, style, 5)) continue;
        if (this.lettersAfterList(i, (t) => !!markerAt(t, style, 0))) continue;
        // "1. Question" with the same numbering as the questions themselves.
        if (style.id.startsWith("num") && seq.length < 2 && !this.shortList(i, style)) continue;
      } else if (seq.length < 2 && !this.partnerBelow(i, style, style.kind === "bare" ? 3 : 6)) continue;
      return { style, seq };
    }
    return null;
  }

  /** "a) … b) …" followed straight away by "A … B …": the first list is statements, the second is the options. */
  statements(i: number, style: Style): boolean {
    let more = 0;
    let wraps = 0;
    for (let k = i + 1; k < this.lines.length; k++) {
      const t = this.lines[k].text;
      if (!t) continue;
      const m = markerAt(t, style, 0);
      if (m?.index === 0) return false;
      if (m) {
        more++;
        continue;
      }
      if (STYLES.some((s) => s.kind !== "weak" && s !== style && markerAt(t, s, 0)?.index === 0) && this.letterRun(k)) return more > 0;
      if (!PLAUSIBLE_WRAP.test(t) || ++wraps > 6) return false;
    }
    return false;
  }

  startsRun(i: number): boolean {
    const line = this.lines[i];
    if (!line?.text) return false;
    const lead = LEAD_MARK.exec(line.text);
    return !!this.runAt(i, lead ? slice(line, lead[0].length) : line);
  }

  /** Looks for the "B" that proves "A" is an option label. */
  partnerBelow(i: number, style: Style, within: number): boolean {
    let seen = 0;
    for (let k = i + 1; k < this.lines.length && seen < within; k++) {
      const t = this.lines[k].text.replace(LEAD_MARK, "");
      if (!t) continue;
      seen++;
      const m = markerAt(t, style, 0);
      if (m?.index === 1) return true;
      if (m?.index === 0) return false;
      if (style.kind === "strong") {
        const family = style.id.split("-")[0];
        if (STYLES.some((s) => s.kind === "strong" && s.id.split("-")[0] === family && markerAt(t, s, 0)?.index === 1)) return true;
      }
    }
    return false;
  }

  /** After this numbered list, do lettered options follow? Then the list is part of the question. */
  lettersAfterList(i: number, inList: (t: string) => boolean, most = 4): boolean {
    let outside = 0;
    for (let k = i + 1; k < this.lines.length && outside < most; k++) {
      const t = this.lines[k].text;
      if (!t) continue;
      if (STYLES.some((s) => s.kind !== "weak" && markerAt(t.replace(LEAD_MARK, ""), s, 0)?.index === 0) && this.letterRun(k)) return true;
      if (!inList(t)) {
        if (numbered(t)?.sure || answerLine(t)) return false;
        outside++;
      }
    }
    return false;
  }
  letterRun(k: number): boolean {
    const t = this.lines[k].text.replace(LEAD_MARK, "");
    return STYLES.some((s) => s.kind !== "weak" && markerAt(t, s, 0)?.index === 0 && (readSequence(t, s, 0, 0).length >= 2 || this.partnerBelow(k, s, s.kind === "bare" ? 3 : 6)));
  }

  /** Numbered options come one after another, without long gaps in between. */
  shortList(i: number, style: Style): boolean {
    let between = 0;
    for (let k = i + 1; k < this.lines.length; k++) {
      const t = this.lines[k].text;
      if (!t) continue;
      const m = markerAt(t, style, 0);
      if (m?.index === 1) return between < 2;
      if (++between > 3) return false;
    }
    return false;
  }

  addRun(d: Draft, style: Style, seq: Marker[], line: Line, marked = false) {
    d.style ??= style;
    d.mode = "body";
    seq.forEach((m, k) => {
      const to = seq[k + 1]?.at ?? line.text.length;
      const before = k > 0 && LEAD_MARK.test(line.text.slice(m.at - 2, m.at).trim());
      this.addOption(d, m.index, line.text.slice(m.body, to), isEmphasised(line, m.body, to), (k === 0 && marked) || before);
    });
  }

  addOption(d: Draft, index: number, body: string, em: boolean, marked: boolean) {
    const t = this.optionTail(d, body);
    d.options.push({ index, text: clean(t.text), em, marked: marked || t.marked });
  }

  /** Takes answers and tick marks off the end of an option. */
  optionTail(d: Draft, body: string): { text: string; marked: boolean } {
    let text = body.trim();
    const inline = answerInline(text);
    if (inline && !d.answer) {
      d.answer = inline.raw;
      d.answered = true;
      if (inline.explanation) d.explanation = inline.explanation;
      text = text.slice(0, inline.at).trim();
    }
    const right = /^(.*\S)\t[([]?([A-Fa-f])[)\]]?$/.exec(text);
    if (right && !d.trail && !d.answer) {
      d.trail = right[2];
      text = right[1];
    }
    const tail = TAIL_MARK.exec(text);
    const lead = LEAD_MARK.exec(text);
    if (tail && tail.index > 0) text = text.slice(0, tail.index);
    else if (lead && lead[0].length < text.length) text = text.slice(lead[0].length);
    return { text, marked: !!((tail && tail.index > 0) || (lead && lead[0].length < body.trim().length)) };
  }

  // ---- looking ahead ---------------------------------------------------

  nextText(i: number): number {
    let k = i + 1;
    while (k < this.lines.length && !this.lines[k].text) k++;
    return k;
  }
  blankBefore(i: number) {
    return i > 0 && !this.lines[i - 1].text;
  }
  /** Does line k begin a question that is not part of cur? */
  freshAt(k: number, cur: Draft) {
    const n = this.lines[k] && numbered(this.lines[k].text);
    return !!n?.sure && n.num === (cur.num ?? -5) + 1;
  }

  /** What comes next: a new run of options, more options of this question, a numbered question, or nothing. */
  ahead(i: number): "start" | "option" | "number" | "answer" | "end" {
    const style = this.cur?.style;
    const want = this.cur?.options.length ?? 0;
    let seen = 0;
    for (let k = i; k < this.lines.length && seen < 14; k++) {
      const t = this.lines[k].text;
      if (!t) continue;
      seen++;
      if (this.startsRun(k)) return "start";
      if (style && style.id !== "bullet" && markerAt(t, style, 0)?.index === want) return "option";
      if (this.cur && answerLine(t)) return "answer";
      const n = numbered(t);
      if (n?.sure || (n && n.num === this.lastNum + 1 && this.lastNum > 0)) return "number";
    }
    return "end";
  }

  questionAhead(i: number): boolean {
    let seen = 0;
    // "3) (b) because …" is a solution line, unless more labels follow on it.
    const here = this.lines[i].text;
    if (/^[([]?\d{1,4}\s*[.):\-)\]]*\s*[([][A-Fa-f][)\]]/.test(here) && !STYLES.some((s) => s.kind === "strong" && readSequence(here, s, 0, 1).length >= 2)) return false;
    for (let k = i; k < this.lines.length && seen < 6; k++) {
      const t = this.lines[k].text;
      if (!t) continue;
      if (this.startsRun(k)) return true;
      if (k === i && STYLES.some((s) => s.kind === "strong" && readSequence(t, s, 0, 1).length >= 2)) return true;
      if (k > i && /^\d{1,4}\s*[.):\-]?\s*[([]?[A-Fa-f][)\].:\s]/.test(t)) return false;
      seen++;
    }
    return false;
  }

  // ---- no labels at all ------------------------------------------------

  /** Blocks split by blank lines: the first line asks, the others are the options. */
  blocks(): Draft[] {
    const out: Draft[] = [];
    let group: Line[] = [];
    const flush = () => {
      const g = group;
      group = [];
      if (g.length < 3) return;
      const d: Draft = { lines: [], options: [], mode: "body", at: 0 };
      const rest: Line[] = [];
      for (const l of g) {
        const a = answerLine(l.text);
        const e = explanationLine(l.text);
        if (a?.raw) d.answer = a.raw;
        else if (e !== null) d.explanation = clean(e);
        else rest.push(l);
      }
      let q = rest.findIndex((l) => /[?:।]\s*(\t.*)?$|\.{3,}|_{2,}/.test(l.text));
      if (q < 0 || q > 3) q = 0;
      const n = numbered(rest[0]?.text ?? "");
      if (n?.sure) {
        d.num = n.num;
        rest[0] = slice(rest[0], rest[0].text.length - n.rest.length);
      }
      const opts = rest.slice(q + 1);
      if (opts.length < 2 || opts.length > 6) return;
      rest.slice(0, q + 1).forEach((l) => this.addText(d, l));
      opts.forEach((l, k) => this.addOption(d, k, l.text, isEmphasised(l, 0, l.text.length), LEAD_MARK.test(l.text)));
      out.push(d);
    };
    for (const l of this.lines) {
      if (l.text) group.push(l);
      else flush();
    }
    flush();
    // Plain prose also comes in blocks. Ask for some sign that these are questions.
    const signs = out.filter((d) => /[?:]$|\.{3,}|_{2,}/.test(d.lines.map((l) => l.text).join(" ")) || d.answer || d.trail).length;
    return signs >= Math.max(1, out.length / 2) ? out : [];
  }
}



function slice(line: Line, from: number, to = line.text.length): Line {
  return { text: line.text.slice(from, to), em: line.em.slice(from, to) };
}

/** Finds the answer letter written at the right end of a question line. */
function trailing(text: string): { raw: string; text: string; weak?: boolean } | null {
  let m = /^(.*\S)\t\s*[([]?\s*([A-Fa-f1-6](?:\s?[,&/]\s?[A-Fa-f1-6])*|[A-F]{2,4})\s*[)\]]?\s*\.?$/.exec(text);
  if (m) return { raw: m[2], text: m[1] };
  m = /^(.*(?:[?:।.]|_{2,}|…|[-–—]{1,}|[)”"']))\s+[([]?\s*([A-F](?:\s?[,&/]\s?[A-F])*)\s*[)\]]?\s*\.?$/.exec(text);
  if (m) return { raw: m[2], text: m[1] };
  m = /^(.*\S)\s*[([]\s*([A-Fa-f])\s*[)\]]\s*\.?$/.exec(text);
  if (m) return { raw: m[2], text: m[1] };
  m = /^(.*\S)\s([A-F])$/.exec(text);
  return m ? { raw: m[2], text: m[1], weak: true } : null;
}

function applyKey(drafts: Draft[], key: KeyBlock) {
  const byNum = new Map<number, typeof key.entries>();
  for (const e of key.entries) byNum.set(e.num, [...(byNum.get(e.num) ?? []), e]);
  const seen = new Map<number, number>();
  const allNumbered = drafts.filter((d) => d.num !== undefined).length > drafts.length / 2;
  drafts.forEach((d, i) => {
    const num = allNumbered ? d.num : i + 1;
    if (num === undefined) return;
    const nth = seen.get(num) ?? 0;
    seen.set(num, nth + 1);
    const e = byNum.get(num)?.[nth];
    if (!e) return;
    d.keyAnswer = e.raw;
    d.explanation ??= e.explanation;
  });
}

/**
 * Many files hold pages of course notes around the questions. Their bullets and numbered lists look like
 * questions, so once a file clearly has real ones, lists of another kind without an answer are set aside.
 */
function withoutNotes(drafts: Draft[]): { kept: Draft[]; notes: Draft[] } {
  const family = (d: Draft) => d.style?.id.split("-")[0] ?? "";
  const shaped = (d: Draft) => d.options.length >= 2 && d.options.length <= 6 && family(d) !== "bullet" && family(d) !== "";
  const answered = (d: Draft) => !!(d.answer || d.trail || d.keyAnswer || d.options.filter((o) => o.marked || o.em).length === 1);
  const count = new Map<string, number>();
  for (const d of drafts) if (shaped(d) && answered(d)) count.set(family(d), (count.get(family(d)) ?? 0) + 1);
  const [main, n] = [...count].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
  if (n < 5) return { kept: drafts, notes: [] };
  const real = (d: Draft) => shaped(d) && family(d) === main;
  let start = drafts.findIndex((d) => real(d) && answered(d));
  // Keep a badly read question 1 or 2 just before the first good one.
  while (start > 0 && (real(drafts[start - 1]) || (drafts[start - 1].num !== undefined && drafts[start - 1].num === (drafts[start].num ?? 0) - 1))) start--;
  const isNote = (d: Draft, i: number) => !real(d) && !d.answer && !d.keyAnswer && !(d.trail && shaped(d)) && (i < start || family(d) === "bullet" || d.options.length > 6);
  return { kept: drafts.filter((d, i) => !isNote(d, i)), notes: drafts.filter(isNote) };
}

/** "1. Question?" followed by plain lines: treat those lines as the options. */
function unlabelledOptions(d: Draft) {
  if (d.options.length || d.lines.length < 3) return;
  let q = d.lines.findIndex((l) => /[?:।]$|\.{3,}|_{2,}/.test(l.text));
  if (q < 0) q = 0;
  const opts = d.lines.slice(q + 1);
  if (opts.length < 2 || opts.length > 6 || opts.some((o) => o.text.length > 200)) return;
  d.lines = d.lines.slice(0, q + 1);
  d.options = opts.map((o, index) => {
    const tail = TAIL_MARK.exec(o.text);
    const lead = LEAD_MARK.exec(o.text);
    const text = o.text.slice(lead?.[0].length ?? 0, tail && tail.index > 0 ? tail.index : undefined);
    return { index, text: clean(text), em: o.em, marked: !!(lead || (tail && tail.index > 0)) };
  });
}

const POINTS_AT_IMAGE = /\b(?:(?:figure|diagram|image|picture|graph|circuit)\s+(?:shown|given|below|above)|(?:given|following|shown)\s+(?:figure|diagram|image|picture|graph|circuit))\b/i;

function finish(drafts: Draft[]): ParsedQuestion[] {
  const real = drafts.filter((d) => d.options.length || d.answer || d.trail || d.keyAnswer || (d.num !== undefined && d.lines.length));
  const trailShare = real.filter((d) => d.trail).length / Math.max(1, real.length);
  const oneOf = (d: Draft, pick: (o: Draft["options"][number]) => boolean) => {
    const hit = d.options.filter(pick);
    return hit.length >= 1 && hit.length < d.options.length && hit.length <= Math.max(1, d.options.length / 2) ? hit : [];
  };
  // Files put together from several sources may write some answers out and mark others in bold.
  const unwritten = real.filter((d) => !d.answer && !d.trail && !d.keyAnswer);
  const emShare = unwritten.filter((d) => oneOf(d, (o) => o.em).length === 1).length / Math.max(1, unwritten.length);

  const seen = new Map<string, number>();
  const out: ParsedQuestion[] = [];
  for (const d of real) {
    const flags = new Set<Flag>();
    d.options.sort((a, b) => a.index - b.index);
    if (d.options.some((o, i) => o.index !== i || !o.text)) flags.add("missing-option");
    // Drop labels that had no text, and keep letters pointing at the right option.
    const kept = d.options.filter((o) => o.text);
    const letters = kept.map((o) => o.index);
    const options = kept.map((o) => o.text);
    let text = joinText(d.lines.map((l) => l.text));

    let explanation = d.explanation || undefined;
    let answer: number[] = [];
    const tryRaw = (raw: string | undefined) => {
      if (!raw || answer.length) return;
      if (!options.length && /^(?:true|false|t|f|सही|गलत|सत्य|असत्य)\b/i.test(raw)) {
        options.push("True", "False");
        letters.push(0, 1);
        answer = [/^(?:t|सही|सत्य)/i.test(raw) ? 0 : 1];
        return;
      }
      // Resolve against letters as written, so a gap (A, B, D) does not shift the answer.
      const slots: string[] = [];
      letters.forEach((l, i) => (slots[l] = options[i]));
      for (let i = 0; i < slots.length; i++) slots[i] ??= "";
      const r = resolveAnswer(raw, slots);
      const mapped = r.answer.map((a) => letters.indexOf(a)).filter((a) => a >= 0);
      if (!mapped.length) return;
      answer = mapped;
      explanation ??= r.explanation;
      if (r.guess) flags.add("answer-guess");
    };

    tryRaw(d.answer);
    tryRaw(d.trail);
    const marked = answer.length ? [] : oneOf(d, (o) => o.marked);
    if (marked.length) answer = marked.map((o) => kept.indexOf(o)).filter((i) => i >= 0);
    tryRaw(d.keyAnswer);
    if (!answer.length && d.weakTrail && trailShare >= 0.6) {
      tryRaw(d.weakTrail);
      if (answer.length) {
        text = text.replace(/\s[A-F]$/, "");
        flags.add("answer-guess");
      }
    }
    const em = answer.length ? [] : oneOf(d, (o) => o.em);
    if (em.length === 1 && kept.includes(em[0])) {
      answer = [kept.indexOf(em[0])];
      if (emShare < 0.6) flags.add("answer-guess");
    }

    if (options.length === 0 && /\btrue\s*(?:\/|or)\s*false\b|\bT\s*\/\s*F\b/i.test(text)) options.push("True", "False");
    if (options.length < 2) flags.add("few-options");
    if (!answer.length) flags.add("no-answer");
    if (!text) flags.add("no-text");
    if (POINTS_AT_IMAGE.test(text)) flags.add("image");

    const id = `${same(text)}|${options.map(same).sort().join("|")}`;
    if (text && seen.has(id)) {
      const first = out[seen.get(id)!];
      if (!first.answer.length && answer.length) {
        first.answer = answer.map((a) => first.options.findIndex((o) => same(o) === same(options[a]))).filter((x) => x >= 0);
        first.flags = first.flags.filter((f) => f !== "no-answer");
      }
      flags.add("duplicate");
    } else seen.set(id, out.length);

    out.push({ num: d.num, text, options, answer: [...new Set(answer)].sort(), ...(explanation ? { explanation } : {}), flags: [...flags] });
  }
  return out;
}

/** Keeps statement lists on their own lines and joins wrapped sentences. */
function joinText(lines: string[]): string {
  return lines
    .reduce((all, l) => {
      if (!all) return l;
      const list = /^(?:[([]?(?:\d{1,2}|[ivx]{1,4}|[IVX]{1,4}|[P-S])[.)\]:]|[([]?[a-f][)\]]|[•●○▪-]\s|(?:statement|assertion|reason|कथन)\b)/i.test(l);
      return `${all}${list ? "\n" : " "}${l}`;
    }, "")
    .trim();
}
